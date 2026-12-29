using System;
using System.Diagnostics;
using System.IO;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;
using Json=System.Collections.Generic.Dictionary<string,object>;

internal static class BootIntegration {
    const string Service="DowonPlayerBoot";
    const string Key=@"SOFTWARE\3Dowon\PlayerBoot";
    const string SystemKey=@"SYSTEM\CurrentControlSet\Services\"+Service;
    static readonly string Folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"3Dowon Player Boot");
    static readonly string Binary=Path.Combine(Folder,"BootReporter.exe");
    static string User {get{return WindowsIdentity.GetCurrent().User.Value;}}
    internal static bool Installed {
        get {using(var k=Registry.LocalMachine.OpenSubKey(SystemKey))return k!=null;}
    }
    internal static bool Owned {
        get {
            try{using(var k=Registry.LocalMachine.OpenSubKey(Key))return k!=null&&(string)k.GetValue("Owner")==User;}
            catch(UnauthorizedAccessException){return false;}
            catch(System.Security.SecurityException){return false;}
        }
    }
    static string Digest(string text){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(text))).Replace("-","").ToLowerInvariant();
    }
    internal static string[] Payload(Json config){
        if(config==null)return null;
        var id=Guid.Parse(Collector.Text(config,"pcId"));
        var token=Collector.Text(config,"token");
        if(String.IsNullOrEmpty(token))throw new InvalidDataException();
        return new[]{id.ToString(),Digest("player-boot-v1:"+Digest(token))};
    }
    internal static void Sync(Json config){
        if(!Owned)return;
        using(var k=Registry.LocalMachine.OpenSubKey(Key,RegistryKeyPermissionCheck.ReadWriteSubTree,RegistryRights.SetValue)){
            if(config==null)k.DeleteValue("Report",false);
            else k.SetValue("Report",Payload(config),RegistryValueKind.MultiString);
        }
    }
    internal static bool Change(bool enable){
        try{
            var start=new ProcessStartInfo(Application.ExecutablePath,(enable?"--install-boot ":"--remove-boot ")+User){
                UseShellExecute=true,Verb="runas",WorkingDirectory=Environment.SystemDirectory
            };
            using(var proc=Process.Start(start)){
                proc.WaitForExit();
                return proc.ExitCode==0;
            }
        }catch(System.ComponentModel.Win32Exception e){
            if(e.NativeErrorCode!=1223)MessageBox.Show("관리자 권한 요청에 실패했습니다.",Setup.Name);
            return false;
        }
    }
    static void Control(string args){
        using(var p=Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"sc.exe"),args){
            UseShellExecute=false,CreateNoWindow=true
        })){
            p.WaitForExit();
            if(p.ExitCode!=0)throw new InvalidOperationException("서비스 등록 변경 실패 ("+p.ExitCode+")");
        }
    }
    static void CheckFile(string file){
        if(File.Exists(file)&&(File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0)throw new IOException("설치 파일 경로를 확인하세요.");
    }
    // The elevated entry point accepts only an account SID. No user-selected paths or commands.
    internal static int Configure(bool enable,string sid){
        if(!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator))return 5;
        var account=new SecurityIdentifier(sid);
        if(!account.IsAccountSid())return 5;
        bool exists=Installed;
        if(exists)using(var k=Registry.LocalMachine.OpenSubKey(SystemKey)){
            if(!String.Equals(((string)k.GetValue("ImagePath")??"").Trim('"'),Binary,StringComparison.OrdinalIgnoreCase)||
               !String.Equals((string)k.GetValue("ObjectName"),@"NT AUTHORITY\LocalService",StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("기존 부팅 서비스의 경로와 계정을 확인하세요.");
        }
        using(var k=Registry.LocalMachine.OpenSubKey(Key)){
            if(k!=null&&(string)k.GetValue("Owner")!=account.Value)throw new InvalidOperationException("다른 Windows 계정에서 등록한 서비스입니다.");
        }
        if(Directory.Exists(Folder)&&(File.GetAttributes(Folder)&FileAttributes.ReparsePoint)!=0)throw new IOException("설치 폴더 경로를 확인하세요.");
        CheckFile(Binary);
        string legacy=Path.Combine(Folder,"boot.dat");
        CheckFile(legacy);
        if(exists)using(var svc=new ServiceController(Service)){
            if(svc.Status!=ServiceControllerStatus.Stopped){
                if(svc.Status!=ServiceControllerStatus.StopPending)svc.Stop();
                svc.WaitForStatus(ServiceControllerStatus.Stopped,TimeSpan.FromSeconds(20));
            }
        }
        if(!enable){
            if(exists)Control("delete "+Service);
            Registry.LocalMachine.DeleteSubKey(Key,false);
            File.Delete(legacy);File.Delete(Binary);
            return 0;
        }
        Directory.CreateDirectory(Folder);
        string temp=Path.Combine(Folder,Guid.NewGuid().ToString("N")+".tmp");
        try{
            using(var src=typeof(BootIntegration).Assembly.GetManifestResourceStream("BootReporter.exe"))
            using(var dst=new FileStream(temp,FileMode.CreateNew,FileAccess.Write))src.CopyTo(dst);
            if(File.Exists(Binary))File.Replace(temp,Binary,null);
            else File.Move(temp,Binary);
        }finally{File.Delete(temp);}
        var security=new RegistrySecurity();
        security.SetAccessRuleProtection(true,false);
        foreach(var type in new[]{WellKnownSidType.LocalSystemSid,WellKnownSidType.BuiltinAdministratorsSid,WellKnownSidType.LocalServiceSid})
            security.AddAccessRule(new RegistryAccessRule(new SecurityIdentifier(type,null),
                type==WellKnownSidType.LocalServiceSid?RegistryRights.ReadKey:RegistryRights.FullControl,AccessControlType.Allow));
        security.AddAccessRule(new RegistryAccessRule(account,RegistryRights.ReadKey|RegistryRights.SetValue,AccessControlType.Allow));
        using(var k=Registry.LocalMachine.CreateSubKey(Key,RegistryKeyPermissionCheck.ReadWriteSubTree,security)){
            k.SetValue("Owner",account.Value);
        }
        if(!exists)Control("create "+Service+" binPath= \"\\\""+Binary+"\\\"\" start= auto obj= \"NT AUTHORITY\\LocalService\" DisplayName= \"3Dowon Player Boot\"");
        else Control("config "+Service+" start= auto");
        File.Delete(legacy);
        using(var svc=new ServiceController(Service)){
            svc.Start();svc.WaitForStatus(ServiceControllerStatus.Running,TimeSpan.FromSeconds(20));
        }
        return 0;
    }
}
