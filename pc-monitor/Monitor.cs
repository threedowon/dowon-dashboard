using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Management;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Json=System.Collections.Generic.Dictionary<string,object>;

internal static class Collector {
    const string Endpoint="https://api.3dowon.com/native/operations/";
    public static string Text(Json j,string k){
        return j!=null&&j.ContainsKey(k)?Convert.ToString(j[k]):"";
    }
    public static Json Post(string route,object value,string token=null){
        var serializer=new JavaScriptSerializer();
        var req=(HttpWebRequest)WebRequest.Create(Endpoint+route);
        req.Method="POST";req.ContentType="application/json";req.Timeout=12000;req.ReadWriteTimeout=12000;
        req.AllowAutoRedirect=false;
        if(token!=null)req.Headers["Authorization"]="Bearer "+token;
        var bytes=Encoding.UTF8.GetBytes(serializer.Serialize(value));
        using(var s=req.GetRequestStream())s.Write(bytes,0,bytes.Length);
        using(var r=req.GetResponse())using(var reader=new StreamReader(r.GetResponseStream()))
            return serializer.Deserialize<Json>(reader.ReadToEnd());
    }
    public static Json Sample(string id,string session,int sequence){
        double? cpu=null;long? total=null,free=null;
        try{
            using(var q=new ManagementObjectSearcher("SELECT PercentProcessorTime FROM Win32_PerfFormattedData_PerfOS_Processor WHERE Name='_Total'"))
            using(var rows=q.Get())foreach(ManagementObject row in rows)cpu=Math.Min(100,Convert.ToDouble(row["PercentProcessorTime"]));
            using(var q=new ManagementObjectSearcher("SELECT TotalVisibleMemorySize,FreePhysicalMemory FROM Win32_OperatingSystem"))
            using(var rows=q.Get())foreach(ManagementObject row in rows){
                total=Convert.ToInt64(row["TotalVisibleMemorySize"])*1024;free=Convert.ToInt64(row["FreePhysicalMemory"])*1024;
            }
        }catch(ManagementException){total=free=null;}
        var disks=new List<Json>();
        foreach(var d in DriveInfo.GetDrives()){
            try{
                if(d.DriveType==DriveType.Fixed&&d.IsReady&&d.TotalSize>0)
                    disks.Add(new Json{{"name",d.Name.Substring(0,2)},{"total",d.TotalSize},{"free",d.TotalFreeSpace}});
            }catch(IOException){}catch(UnauthorizedAccessException){}
        }
        return new Json{{"pcId",id},{"sessionId",session},{"sequence",sequence},{"includeIdentity",true},
            {"sampledAt",DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ",System.Globalization.CultureInfo.InvariantCulture)},
            {"hostname",Environment.MachineName},{"cpuPercent",cpu},{"memoryTotal",total},{"memoryAvailable",free},{"disks",disks}};
    }
    public static string Usage(Json sample){
        string cpu=Text(sample,"cpuPercent");
        string ram=sample["memoryTotal"]==null?"—":(1-Convert.ToDouble(sample["memoryAvailable"])/Convert.ToDouble(sample["memoryTotal"])).ToString("P0");
        var volumes=(List<Json>)sample["disks"];
        return "CPU  "+(cpu==""?"—":cpu+"%")+"     메모리  "+ram+"\n디스크  "+
            String.Join("   ",volumes.Select(d=>Text(d,"name")+" "+(1-Convert.ToDouble(d["free"])/Convert.ToDouble(d["total"])).ToString("P0")));
    }
    public static void Save(string path,Json config){
        byte[] bytes=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(config));
        string tmp=path+".tmp";
        File.WriteAllBytes(tmp,ProtectedData.Protect(bytes,null,DataProtectionScope.CurrentUser));
        if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
    }
    public static Json Read(string path){
        var bytes=ProtectedData.Unprotect(File.ReadAllBytes(path),null,DataProtectionScope.CurrentUser);
        return new JavaScriptSerializer().Deserialize<Json>(Encoding.UTF8.GetString(bytes));
    }
    public static string[] Legacy(){
        return Directory.GetDirectories(Setup.Root).Where(d=>{
            Guid id;
            return Guid.TryParseExact(Path.GetFileName(d),"D",out id)&&File.Exists(Path.Combine(d,"pc-monitor.connection.json"));
        }).ToArray();
    }
    public static void Retire(string folder){
        string script=Path.Combine(folder,"pc-monitor.ps1");
        using(var q=new ManagementObjectSearcher("SELECT ProcessId,CommandLine FROM Win32_Process WHERE Name='powershell.exe'"))
        using(var rows=q.Get())foreach(ManagementObject row in rows){
            if(Convert.ToString(row["CommandLine"]).IndexOf("-File \""+script+"\"",StringComparison.OrdinalIgnoreCase)>=0){
                using(var process=Process.GetProcessById(Convert.ToInt32(row["ProcessId"])))process.Kill();
            }
        }
        File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"Dowon PC Monitor "+Path.GetFileName(folder)+".lnk"));
        File.Move(Path.Combine(folder,"pc-monitor.connection.json"),Path.Combine(folder,"retired-"+Guid.NewGuid().ToString("N")+".json"));
    }
}

internal sealed class MonitorForm:Form {
    internal static readonly string FileName=Path.Combine(Setup.Root,"connection.dat");
    readonly NotifyIcon tray=new NotifyIcon();
    readonly Label status=new Label(),identity=new Label(),metrics=new Label();
    readonly TextBox input=new TextBox();
    readonly Button connect=new Button(),disconnect=new Button();
    readonly Timer tick=new Timer{Interval=750};
    Json config;
    bool pairing,sending,quit,revoked;
    DateTime next=DateTime.MinValue;
    string session=Guid.NewGuid().ToString();
    int seq;
    static string Details(Json p){
        return "프로젝트    "+Collector.Text(p,"projectName")+"\n콘텐츠       "+
         (String.IsNullOrEmpty(Collector.Text(p,"contentName"))?"공용":Collector.Text(p,"contentName"))+"\nPC 이름     "+Collector.Text(p,"name");
    }
    void ShowWindow(){Show();WindowState=FormWindowState.Normal;Activate();}
    void Display(){
        identity.Text="컴퓨터       "+Environment.MachineName+"\n"+(config==null?"대시보드에서 발급한 연결 코드를 입력하세요.":Details(config));
        connect.Text=config==null?"연결":"연결 변경";disconnect.Enabled=config!=null;
        status.Text=config==null?"연결 대기 중":"수신 확인 중…";
    }
    void Receive(string code){ShowWindow();input.Text=code;if(code!="")Pair();}
    async void Pair(){
        if(pairing)return;
        string code=Setup.Parse(input.Text);
        if(code==""){MessageBox.Show(this,"16자리 연결 코드를 입력하세요.");return;}
        pairing=true;connect.Enabled=disconnect.Enabled=input.Enabled=false;
        try{
            var preview=await Task.Run(()=>Collector.Post("pc-pair",new {action="preview",code}));
            var legacy=Collector.Legacy();
            string note=legacy.Length>0?"\n기존 PowerShell 수집기와 자동 실행을 중지합니다.":"";
            if(MessageBox.Show(this,Details(preview)+"\n\n이 PC에 연결할까요? 기존 연결은 교체됩니다."+note,Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
            var result=await Task.Run(()=>Collector.Post("pc-pair",new {action="connect",code}));
            Collector.Save(FileName,result);config=result;session=Guid.NewGuid().ToString();seq=0;
            revoked=false;next=DateTime.MinValue;input.Clear();Display();
            foreach(string folder in legacy)Collector.Retire(folder);
        }catch(WebException){MessageBox.Show(this,"코드가 만료되었거나 서버에 연결하지 못했습니다. 네트워크를 확인하고 새 코드를 받으세요.");}
        catch(Exception e){MessageBox.Show(this,"연결 설정을 확인하세요.\n"+e.Message);}
        finally{pairing=false;connect.Enabled=input.Enabled=true;disconnect.Enabled=config!=null;}
    }
    async void Poll(){
        if(pairing||quit)return;
        if(File.Exists(Setup.Inbox)){
            try{var code=Setup.Parse(File.ReadAllText(Setup.Inbox));File.Delete(Setup.Inbox);Receive(code);}catch(IOException){}
            return;
        }
        if(sending||DateTime.UtcNow<next)return;
        sending=true;
        var current=config;
        string sid=session;
        int n=seq++;
        try{
            var sample=await Task.Run(()=>Collector.Sample(Collector.Text(current,"pcId"),sid,n));
            if(quit)return;
            metrics.Text=Collector.Usage(sample);
            if(current==null||current!=config||revoked||pairing)return;
            var result=await Task.Run(()=>Collector.Post("pc-heartbeat",sample,Collector.Text(current,"token")));
            if(current!=config||quit)return;
            status.Text=Convert.ToBoolean(result["accepted"])?"● 대시보드 연결됨":"상태 수신 대기 중";
            var info=result["info"] as Json;
            if(info!=null&&Details(info)!=Details(current)){
                foreach(var item in info)current[item.Key]=item.Value;
                Collector.Save(FileName,current);identity.Text="컴퓨터       "+Environment.MachineName+"\n"+Details(current);
            }
        }catch(WebException e){
            if(current!=config)return;
            var r=e.Response as HttpWebResponse;
            revoked=r!=null&&r.StatusCode==HttpStatusCode.Unauthorized;
            if(r!=null)r.Close();
            status.Text=revoked?"등록 만료 · 새 코드로 연결하세요":"연결 실패 · 자동 재시도 중";
        }catch(Exception){status.Text="상태 확인 실패 · 재시도 중";}
        finally{sending=false;next=current==config?DateTime.UtcNow.AddSeconds(15):DateTime.MinValue;}
    }
    public MonitorForm(string code,bool hidden){
        Text="Dowon PC Monitor";Font=new Font("Malgun Gothic",10);BackColor=Color.FromArgb(249,249,245);
        StartPosition=FormStartPosition.CenterScreen;AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(490,490);MinimumSize=Size;
        var panel=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new Padding(20)};
        Controls.Add(panel);
        var title=new Label{Text=Text,Font=new Font(Font.FontFamily,18,FontStyle.Bold)};
        status.ForeColor=Color.FromArgb(41,99,70);
        foreach(var label in new[]{title,status,identity,metrics}){
            label.AutoSize=true;label.MaximumSize=new Size(425,0);label.Margin=new Padding(0,0,0,14);panel.Controls.Add(label);
        }
        metrics.Text="PC 상태 확인 중…";
        var startup=new CheckBox{AutoSize=true,Text="Windows 시작 시 자동 실행",Checked=Setup.Startup};
        startup.CheckedChanged+=(s,e)=>Setup.Startup=startup.Checked;
        input.Width=415;input.MaxLength=32;input.CharacterCasing=CharacterCasing.Upper;
        panel.Controls.Add(startup);panel.Controls.Add(new Label{Text="일회용 연결 코드",AutoSize=true,Margin=new Padding(0,12,0,4)});panel.Controls.Add(input);
        var actions=new FlowLayoutPanel{Width=430,Height=55};
        var close=new Button{Text="닫기"};
        foreach(var b in new[]{connect,disconnect,close}){b.Size=new Size(130,38);actions.Controls.Add(b);}
        panel.Controls.Add(actions);
        connect.BackColor=Color.FromArgb(41,99,70);connect.ForeColor=Color.White;connect.FlatStyle=FlatStyle.Flat;
        disconnect.Text="연결 해제";connect.Click+=(s,e)=>Pair();AcceptButton=connect;
        disconnect.Click+=(s,e)=>{
            if(MessageBox.Show(this,"이 컴퓨터의 전송을 중지하고 저장된 키를 지울까요? 대시보드 기록은 유지됩니다.",Text,MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
            File.Delete(FileName);config=null;input.Clear();Display();
        };
        close.Click+=(s,e)=>Hide();
        var menu=new ContextMenuStrip();
        menu.Items.Add("열기",null,(s,e)=>ShowWindow());
        menu.Items.Add("설치 제거",null,(s,e)=>{
            if(pairing||MessageBox.Show("이 계정의 진단 프로그램과 연결 설정을 제거할까요?",Text,MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
            try{Setup.Uninstall();quit=true;Close();}catch(Exception ex){MessageBox.Show(ex.Message);}
        });
        menu.Items.Add("종료",null,(s,e)=>{if(!pairing){quit=true;Close();}});
        tray.Icon=SystemIcons.Application;tray.Text=Text;tray.ContextMenuStrip=menu;tray.Visible=true;tray.DoubleClick+=(s,e)=>ShowWindow();
        FormClosing+=(s,e)=>{if(!quit&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;Hide();}};
        FormClosed+=(s,e)=>{tick.Stop();tray.Dispose();};
        if(File.Exists(FileName))try{config=Collector.Read(FileName);}catch{MessageBox.Show("연결 설정을 읽지 못했습니다. 새 코드로 연결하세요.");}
        Display();
        tick.Tick+=(s,e)=>Poll();
        Shown+=(s,e)=>{if(hidden)Hide();if(code!="")Receive(code);tick.Start();Poll();};
    }
}
