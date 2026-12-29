using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle(Setup.Name)]
[assembly: System.Reflection.AssemblyProduct(Setup.Name)]

internal static class Setup {
    internal static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DowonPcMonitor");
    static readonly string App=Path.Combine(Root,"DowonMonitor.exe");
    static readonly string Menu=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),Name+".lnk");
    const string Protocol=@"Software\Classes\dowon-monitor";
    const string Run=@"Software\Microsoft\Windows\CurrentVersion\Run";
    const string LegacyName="Dowon PC Monitor";
    internal const string Name="3Dowon PC Monitor";
    static string Quoted {get{return "\""+App+"\"";}}
    internal static bool Startup {
        get {return Registry.GetValue(@"HKEY_CURRENT_USER\"+Run,Name,null)!=null||Registry.GetValue(@"HKEY_CURRENT_USER\"+Run,LegacyName,null)!=null;}
        set {using(var k=Registry.CurrentUser.CreateSubKey(Run)){
            if(value)k.SetValue(Name,Quoted+" --tray");else k.DeleteValue(Name,false);
            k.DeleteValue(LegacyName,false);
        }}
    }
    internal static string Parse(string input) {
        var m=Regex.Match(input.Trim(),@"\A(?:dowon-monitor://connect/)?([A-HJ-NP-Z2-9]{16}|[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){3})/?\z",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        return m.Success?m.Groups[1].Value.Replace("-","").ToUpperInvariant():"";
    }
    internal static Form InstallDialog(bool existing,out CheckBox boot){
        var dialog=new Form{Text=Name+" 설치",Font=System.Drawing.SystemFonts.MessageBoxFont,
            AutoScaleMode=AutoScaleMode.Font,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,
            FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,StartPosition=FormStartPosition.CenterScreen};
        var box=new FlowLayoutPanel{AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,FlowDirection=FlowDirection.TopDown,
            WrapContents=false,Padding=new Padding(18),Dock=DockStyle.Fill};
        box.Controls.Add(new Label{AutoSize=true,Text="현재 Windows 계정에 PC Monitor를 설치합니다.\n설치 후 대시보드에서 ‘진단 프로그램 열고 연결’을 누르세요."});
        boot=new CheckBox{AutoSize=true,Text="로그인 전 부팅 감시 서비스 설치 (관리자 권한 필요)",Checked=existing,Margin=new Padding(3,18,3,6)};
        box.Controls.Add(boot);
        box.Controls.Add(new Label{AutoSize=true,ForeColor=System.Drawing.SystemColors.GrayText,
            Text="PC를 연결하면 다음 부팅부터 Windows 시작을 보고합니다.\nPlayer는 Windows 로그인 후 실행됩니다."+(existing?"\n선택을 해제하면 기존 부팅 감시 서비스를 제거합니다.":"")});
        var buttons=new FlowLayoutPanel{AutoSize=true,Anchor=AnchorStyles.Right,Margin=new Padding(0,18,0,0)};
        var ok=new Button{AutoSize=true,Text="설치",DialogResult=DialogResult.OK};
        var cancel=new Button{AutoSize=true,Text="취소",DialogResult=DialogResult.Cancel};
        buttons.Controls.AddRange(new Control[]{ok,cancel});box.Controls.Add(buttons);
        dialog.AcceptButton=ok;dialog.CancelButton=cancel;dialog.Controls.Add(box);
        return dialog;
    }
    static bool Install(){
        bool existing=BootIntegration.Installed,enable;
        CheckBox boot;
        using(var dialog=InstallDialog(existing,out boot)){
            if(dialog.ShowDialog()!=DialogResult.OK)return false;
            enable=boot.Checked;
        }
        bool first=!File.Exists(App);
        File.Copy(Application.ExecutablePath,App,true);
        using(var k=Registry.CurrentUser.CreateSubKey(Protocol)){
            k.SetValue("","URL:"+Name);k.SetValue("URL Protocol","");
            using(var cmd=k.CreateSubKey(@"shell\open\command"))cmd.SetValue("",Quoted+" \"%1\"");
        }
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic shortcut=shell.CreateShortcut(Menu);
        shortcut.TargetPath=App;shortcut.WorkingDirectory=Root;shortcut.Save();
        string oldMenu=Path.Combine(Path.GetDirectoryName(Menu),LegacyName+".lnk");
        if(File.Exists(oldMenu)&&String.Equals((string)shell.CreateShortcut(oldMenu).TargetPath,App,StringComparison.OrdinalIgnoreCase))File.Delete(oldMenu);
        Startup=first||Startup;
        if((existing||enable)&&!BootIntegration.Change(enable))
            MessageBox.Show("PC Monitor는 설치했습니다. 부팅 감시 변경은 완료되지 않았습니다.\n관리 창에서 다시 선택하세요.",Name);
        return true;
    }
    internal static void Uninstall(){
        if(BootIntegration.Owned&&!BootIntegration.Change(false))throw new InvalidOperationException("부팅 감시 서비스 제거를 취소하여 PC Monitor를 유지합니다.");
        Startup=false;
        Registry.CurrentUser.DeleteSubKeyTree(Protocol,false);
        File.Delete(Menu);File.Delete(MonitorForm.FileName);File.Delete(Inbox);
        // Move the running binary out of the installation path until Windows releases it.
        string retired=Path.Combine(Path.GetTempPath(),"DowonMonitor-"+Guid.NewGuid().ToString("N")+".tmp");
        File.Move(App,retired);
    }
    internal static readonly string Inbox=Path.Combine(Root,"open.request");
    [STAThread] static int Main(string[] args){
        Application.EnableVisualStyles();
        try{
            if(args.Length==1&&args[0]=="--verify")return Parse("dowon-monitor://connect/ABCDEFGHJKLMNPQR").Length==16?0:1;
            if(args.Length==2&&(args[0]=="--install-boot"||args[0]=="--remove-boot")){
                try{return BootIntegration.Configure(args[0]=="--install-boot",args[1]);}
                catch(Exception ex){MessageBox.Show("부팅 감시 서비스를 변경하지 못했습니다.\n"+ex.Message,Name);return 1;}
            }
            Directory.CreateDirectory(Root);
            bool installed=String.Equals(Application.ExecutablePath,App,StringComparison.OrdinalIgnoreCase);
            string arg=args.Length==1?args[0]:"";
            string code=Parse(arg);
            if(args.Length>1||(arg!=""&&arg!="--tray"&&code==""))return 2;
            bool owner,launch=false;
            using(var mutex=new Mutex(true,@"Local\DowonPcMonitor.UI."+System.Security.Principal.WindowsIdentity.GetCurrent().User.Value,out owner)){
                if(!owner){
                    if(!installed){MessageBox.Show("PC Monitor가 실행 중입니다. 트레이 메뉴에서 종료한 뒤 설치 파일을 다시 실행하세요.",Name);return 0;}
                    if(arg!="--tray")File.WriteAllText(Inbox,code.Length>0?code:"show");
                    return 0;
                }
                if(!installed)launch=Install();
                else {
                    File.Delete(Inbox);
                    using(var form=new MonitorForm(code,arg=="--tray"))Application.Run(form);
                }
                mutex.ReleaseMutex();
            }
            if(launch)Process.Start(App);
            return 0;
        }catch(Exception e){MessageBox.Show("진단 프로그램을 실행하지 못했습니다.\n"+e.Message,Name);return 1;}
    }
}
