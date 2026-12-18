using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class Setup {
    const string Magic = "DWPCSETUPv1!";
    static string configJson;
    static Dictionary<string, object> config;
    static readonly string[] Files = {"install.ps1", "install.cmd", "pc-monitor.ps1", "uninstall.ps1", "uninstall.cmd", "README.md"};
    [STAThread]
    static int Main(string[] args) {
        bool verify = args.Length == 1 && args[0] == "--verify";
        bool unattended = args.Length == 1 && args[0] == "--install-unattended";
        try {
            ReadConfiguration();
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read)) {
                foreach (string file in Files) if (archive.GetEntry(file) == null) throw new Exception("설치 파일 구성이 올바르지 않습니다.");
            }
            if (verify) return 0;
            if (unattended) { Install(); return 0; }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(CreateForm());
            return 0;
        } catch (Exception ex) {
            if (unattended) Console.Error.WriteLine(ex.ToString());
            if (!verify && !unattended) MessageBox.Show(ex.Message, "Dowon PC Monitor", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
    static void ReadConfiguration() {
        byte[] bytes;
        using (var file = File.OpenRead(Assembly.GetExecutingAssembly().Location)) {
            if (file.Length < 16) throw new Exception("PC 등록 화면에서 전용 설치 파일을 다운로드하세요.");
            file.Seek(-16, SeekOrigin.End);
            using (var reader = new BinaryReader(file, Encoding.UTF8)) {
                int size = reader.ReadInt32();
                if (Encoding.ASCII.GetString(reader.ReadBytes(12)) != Magic || size < 2 || size > 16384 || size > file.Length - 16)
                    throw new Exception("PC 등록 화면에서 전용 설치 파일을 다운로드하세요.");
                file.Seek(-16-size, SeekOrigin.End); bytes = reader.ReadBytes(size);
            }
        }
        configJson = new UTF8Encoding(false, true).GetString(bytes);
        config = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(configJson);
        Guid id;
        if (config == null || !config.ContainsKey("pcId") || !Guid.TryParse(Convert.ToString(config["pcId"]), out id)
            || !config.ContainsKey("kind") || Convert.ToString(config["kind"]) != "pc-monitor"
            || !config.ContainsKey("endpoint") || Convert.ToString(config["endpoint"]) != "https://api.3dowon.com"
            || !config.ContainsKey("projectId") || !System.Text.RegularExpressions.Regex.IsMatch(Convert.ToString(config["projectId"]), "\\A[A-Za-z0-9_-]{1,80}\\z")
            || !config.ContainsKey("name") || Convert.ToString(config["name"]).Length > 80
            || !config.ContainsKey("token") || !System.Text.RegularExpressions.Regex.IsMatch(Convert.ToString(config["token"]), "\\A[A-Za-z0-9_-]{40,100}\\z"))
            throw new Exception("이 PC의 연결 설정이 올바르지 않습니다. 대시보드에서 다시 발급하세요.");
    }
    static Form CreateForm() {
        var form = new Form {Text="Dowon PC Monitor 설치", ClientSize=new Size(570,415), StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, MinimizeBox=false, BackColor=Color.FromArgb(248,249,245), Font=new Font("Malgun Gothic",10)};
        var title=new Label {Text="PC 상태 수집기 설치",Font=new Font("Malgun Gothic",19,FontStyle.Bold),Location=new Point(28,25),AutoSize=true};
        string name=config.ContainsKey("name")?Convert.ToString(config["name"]):"PC";
        if(name.Length>80)name=name.Substring(0,80);
        var subtitle=new Label {Text=name,Location=new Point(30,74),Size=new Size(510,30),ForeColor=Color.FromArgb(61,111,85)};
        var description=new Label {Text="이 PC의 응답 상태 · CPU · 메모리 · 디스크 용량을\n프로젝트 현황 대시보드로 전송합니다.\n\n현재 Windows 사용자로 설치되며 로그인 시 자동 실행됩니다.\nPlayer나 Signal Tester를 꺼도 수집은 계속됩니다.\n파일 내용과 사용자 활동은 수집하지 않습니다.",Location=new Point(30,116),Size=new Size(510,145)};
        var status=new Label {Text="이 설치 파일은 위에 표시된 PC 등록 전용입니다.",Location=new Point(30,270),Size=new Size(510,80),ForeColor=Color.DimGray};
        var install=new Button {Text="이 PC에 설치",Location=new Point(355,365),Size=new Size(185,36),BackColor=Color.FromArgb(62,110,83),ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
        var cancel=new Button {Text="닫기",Location=new Point(240,365),Size=new Size(100,36)};cancel.Click+=(s,e)=>form.Close();
        bool installing=false;
        form.FormClosing+=(s,e)=>{if(installing)e.Cancel=true;};
        install.Click+=async(s,e)=>{
            installing=true;install.Enabled=false;cancel.Enabled=false;status.Text="설치 후 서버 수신을 확인하고 있습니다… (최대 약 35초)";
            try {
                string result=await Task.Run((Func<string>)Install);
                status.Text=result;
                install.Text="대시보드 열기";
                install.Visible=false;
                var open=new Button {Text="대시보드 열기",Location=install.Location,Size=install.Size};
                open.Click+=(sender,eventArgs)=>Process.Start(new ProcessStartInfo {FileName="https://dashboard.3dowon.com/?opsPage=programs&opsProject="+Uri.EscapeDataString(Convert.ToString(config["projectId"]))+"#operations",UseShellExecute=true});
                form.Controls.Add(open);
            } catch {status.Text="설치하지 못했습니다. 파일 접근 권한을 확인한 뒤 다시 시도하세요.";install.Enabled=true;}
            finally {installing=false;cancel.Enabled=true;}
        };
        form.Controls.AddRange(new Control[]{title,subtitle,description,status,install,cancel});
        return form;
    }
    static string WaitForConnection(string statusPath, int timeoutMs) {
        var timer=Stopwatch.StartNew();
        while(timer.ElapsedMilliseconds<timeoutMs) {
            try {
                var result=new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(statusPath,Encoding.UTF8));
                string state=Convert.ToString(result["state"]),message=Convert.ToString(result["message"]);
                if(state=="connected")return "설치 완료 · "+message;
                if(state=="error")return "설치는 완료됐지만 아직 연결되지 않았습니다.\n"+message;
            } catch(IOException) {} catch(UnauthorizedAccessException) {} catch(ArgumentException) {} catch(KeyNotFoundException) {}
            System.Threading.Thread.Sleep(500);
        }
        return "설치는 완료됐지만 아직 첫 수신이 확인되지 않았습니다.\n대시보드의 수신 상태 확인 버튼과 설치 폴더의 monitor.log를 확인하세요.";
    }
    static string Install() {
        string directory=Path.Combine(Path.GetTempPath(),"DowonPcSetup-"+Guid.NewGuid().ToString("N"));
        var acl=new DirectorySecurity();acl.SetAccessRuleProtection(true,false);
        foreach(var sid in new[]{WindowsIdentity.GetCurrent().User,new SecurityIdentifier("S-1-5-18")})
            acl.AddAccessRule(new FileSystemAccessRule(sid,FileSystemRights.FullControl,InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));
        Directory.CreateDirectory(directory,acl);
        try {
            using(var resource=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            using(var archive=new ZipArchive(resource,ZipArchiveMode.Read)) {
                foreach(string name in Files) archive.GetEntry(name).ExtractToFile(Path.Combine(directory,name));
            }
            File.WriteAllText(Path.Combine(directory,"pc-monitor.connection.json"),configJson,new UTF8Encoding(true));
            var start=new ProcessStartInfo {
                FileName=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),"WindowsPowerShell\\v1.0\\powershell.exe"),
                Arguments="-NoProfile -ExecutionPolicy Bypass -File \""+Path.Combine(directory,"install.ps1")+"\"",
                UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,RedirectStandardOutput=true,RedirectStandardError=true
            };
            // Windows PowerShell 5.1 cannot load PowerShell 7's inherited modules.
            start.EnvironmentVariables["PSModulePath"]=Path.Combine(Path.GetDirectoryName(start.FileName),"Modules")+";"+Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"WindowsPowerShell\\Modules");
            using(var process=Process.Start(start)) {
                var output=process.StandardOutput.ReadToEndAsync();var error=process.StandardError.ReadToEndAsync();
                if(!process.WaitForExit(120000)){process.Kill();throw new Exception("Installation timeout");}
                Task.WaitAll(output,error);
                if(process.ExitCode!=0)throw new Exception("Installation failed: "+error.Result);
            }
            string target=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DowonPcMonitor",Convert.ToString(config["pcId"]));
            return WaitForConnection(Path.Combine(target,"connection-status.json"),35000);
        } finally {
            // Only this freshly created private temporary directory is removed.
            try {Directory.Delete(directory,true);} catch {}
        }
    }
}
