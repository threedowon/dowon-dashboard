using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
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
    public static Json Post(string route,object value,string token=null,int timeout=12000){
        var serializer=new JavaScriptSerializer();
        var req=(HttpWebRequest)WebRequest.Create(Endpoint+route);
        req.Method="POST";req.ContentType="application/json";req.Timeout=timeout;req.ReadWriteTimeout=timeout;
        req.AllowAutoRedirect=false;
        if(token!=null)req.Headers["Authorization"]="Bearer "+token;
        var bytes=Encoding.UTF8.GetBytes(serializer.Serialize(value));
        using(var s=req.GetRequestStream())s.Write(bytes,0,bytes.Length);
        using(var r=req.GetResponse())using(var reader=new StreamReader(r.GetResponseStream()))
            return serializer.Deserialize<Json>(reader.ReadToEnd());
    }
    // Read OS counters directly so each heartbeat avoids two WMI queries.
    [DllImport("kernel32.dll")]
    static extern bool GetSystemTimes(out long idle,out long kernel,out long user);
    [StructLayout(LayoutKind.Sequential)]
    struct Memory {
        internal uint size,load;
        internal ulong total,available,page,freePage,virtualSize,freeVirtual,extended;
    }
    [DllImport("kernel32.dll")]
    static extern bool GlobalMemoryStatusEx(ref Memory status);
    static long lastIdle,lastTotal;
    static double? Cpu(){
        long idle,kernel,user;
        if(!GetSystemTimes(out idle,out kernel,out user))return null;
        if(lastTotal==0){
            lastIdle=idle;lastTotal=kernel+user;
            System.Threading.Thread.Sleep(150);
            if(!GetSystemTimes(out idle,out kernel,out user))return null;
        }
        long delta=kernel+user-lastTotal,busy=delta-(idle-lastIdle);
        lastIdle=idle;lastTotal=kernel+user;
        if(delta<=0)return null;
        return Math.Round(Math.Max(0,Math.Min(100,100.0*busy/delta)),1);
    }
    public static Json Sample(string id,string session,int sequence){
        double? cpu=Cpu();long? total=null,free=null;
        var memory=new Memory{size=(uint)Marshal.SizeOf(typeof(Memory))};
        if(GlobalMemoryStatusEx(ref memory)){
            total=(long)memory.total;free=(long)memory.available;
        }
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
    public static string[] Usage(Json sample){
        string cpu=Text(sample,"cpuPercent");
        string ram=sample["memoryTotal"]==null?"—":(1-Convert.ToDouble(sample["memoryAvailable"])/Convert.ToDouble(sample["memoryTotal"])).ToString("P0");
        var volumes=(List<Json>)sample["disks"];
        return new[]{cpu==""?"—":cpu+"%",ram,volumes.Count==0?"—":
            String.Join("   ",volumes.Select(d=>Text(d,"name")+" "+(1-Convert.ToDouble(d["free"])/Convert.ToDouble(d["total"])).ToString("P0")))};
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

// This user-session watchdog may only relaunch the existing local Player shortcut.
// No executable path, command or profile list is accepted from the network.
internal sealed class PlayerWatch {
    [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
    internal static long Uptime {get{return (long)(GetTickCount64()/1000);}}
    readonly Queue<long> attempts=new Queue<long>();
    long? absent;
    internal string Decide(long now,bool running,bool manual,bool recover){
        if(running||manual||!recover){absent=null;return running?"running":manual?"manual":"waiting";}
        if(!absent.HasValue)absent=now;
        if(now-absent.Value<15)return "waiting";
        while(attempts.Count>0&&now-attempts.Peek()>=600)attempts.Dequeue();
        if(attempts.Count>=3)return "limited";
        if(attempts.Count>0&&now-attempts.Last()<60)return "waiting";
        attempts.Enqueue(now);return "started";
    }
    static bool Running(){
        int session=Process.GetCurrentProcess().SessionId;
        foreach(var p in Process.GetProcessesByName("SceneCast Player"))
            using(p){try{if(p.SessionId==session)return true;}catch(InvalidOperationException){}}
        return false;
    }
    internal void Check(Json sample,bool enabled,bool recover){
        long now=Uptime;
        sample["uptime"]=now;sample["profiles"]=0;sample["action"]="off";
        if(!enabled)return;
        try{
            string link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"SceneCast Player - Profiles.lnk");
            if(!File.Exists(link)){sample["action"]="missing";return;}
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic shortcut=shell.CreateShortcut(link);
            string target=shortcut.TargetPath,args=shortcut.Arguments;
            var match=System.Text.RegularExpressions.Regex.Match(args,@"\A--profiles=([\w-]{1,40}(?:,[\w-]{1,40}){0,7}) --scenecast-login\z");
            if(!match.Success||!System.Text.RegularExpressions.Regex.IsMatch(target,@"^[a-zA-Z]:\\")||
               !File.Exists(target)||!String.Equals(FileVersionInfo.GetVersionInfo(target).ProductName,"SceneCast Player",StringComparison.OrdinalIgnoreCase)){
                sample["action"]="invalid";return;
            }
            sample["profiles"]=match.Groups[1].Value.Split(',').Length;
            var stop=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SceneCast","manual-stop.json");
            bool manual=File.Exists(stop)&&File.GetLastWriteTimeUtc(stop)>DateTime.UtcNow.AddSeconds(-now-2);
            string action=Decide(now,Running(),manual,recover);
            if(action=="started"){
                using(var process=Process.Start(new ProcessStartInfo(target,args){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(target)})){}
            }
            sample["action"]=action;
        }catch(Exception){sample["action"]="failed";}
    }
}

internal sealed class MonitorForm:Form {
    readonly PlayerWatch playerWatch=new PlayerWatch();
    bool watchEnabled;
    DateTime recoverUntil;
    internal static readonly string FileName=Path.Combine(Setup.Root,"connection.dat");
    readonly NotifyIcon tray=new NotifyIcon();
    readonly Icon[] trayIcons=new Icon[4],windowIcons=new Icon[4];
    LinkState? linkState;
    [DllImport("user32.dll")]
    static extern uint InSendMessageEx(IntPtr reserved);
    protected override void WndProc(ref Message message){
        // The caption asks on the UI thread. Explorer requests icons across threads.
        const int WM_GETICON=0x7F, ICON_BIG=1;
        if(message.Msg==WM_GETICON&&linkState.HasValue&&!quit&&InSendMessageEx(IntPtr.Zero)!=0){
            var icons=message.WParam==new IntPtr(ICON_BIG)?windowIcons:trayIcons;
            message.Result=icons[(int)linkState.Value].Handle;
            return;
        }
        base.WndProc(ref message);
    }
    void SetStatus(LinkState state,string message){
        if(quit||IsDisposed||(linkState==state&&status.Text==message))return;
        status.Text=message;
        tray.Text=Text+" · "+message;
        if(linkState==state)return;
        int i=(int)state;
        if(trayIcons[i]==null){
            trayIcons[i]=MonitorIcon.Create(state,SystemInformation.SmallIconSize.Width);
            windowIcons[i]=MonitorIcon.Create(state,SystemInformation.IconSize.Width);
        }
        linkState=state;tray.Icon=trayIcons[i];Icon=windowIcons[i];
    }
    readonly Label status,project,content,pcName,cpu,ram,disk;
    readonly TextBox input=new TextBox();
    readonly Button connect=new Button(),disconnect=new Button();
    readonly Timer tick=new Timer{Interval=750};
    Json config;
    bool pairing,sending,quit,revoked;
    DateTime next=DateTime.MinValue;
    string session=Guid.NewGuid().ToString();
    int seq;
    readonly CheckBox bootOption=new CheckBox{AutoSize=true,Text="로그인 전 부팅 감시",Margin=new Padding(0,0,0,6)};
    void UpdateBoot(){
        try{
            bool owned=BootIntegration.Owned,installed=BootIntegration.Installed;
            bootOption.Checked=owned&&installed;
            bootOption.Text=bootOption.Checked?"로그인 전 부팅 감시"+(config==null||revoked?" · 연결 대기":""):
                installed?"부팅 감시 서비스 연결 설정":"로그인 전 부팅 감시";
            if(owned)BootIntegration.Sync(revoked?null:config);
        }catch(Exception){bootOption.Text="부팅 감시 설정 오류 · 다시 선택하세요";}
    }
    void Identity(){
        project.Text=config==null?"—":Collector.Text(config,"projectName");
        content.Text=config==null?"—":Content(config);
        pcName.Text=config==null?"—":Collector.Text(config,"name");
    }
    void ShowWindow(){Show();WindowState=FormWindowState.Normal;Activate();}
    void Display(){
        Identity();UpdateBoot();
        connect.Text=config==null?"연결":"연결 변경";disconnect.Enabled=config!=null;
        if(config==null)SetStatus(LinkState.Offline,"연결 안 됨");
        else SetStatus(LinkState.Connecting,"수신 확인 중…");
    }
    void Receive(string code){ShowWindow();input.Text=code;if(code!="")Pair();}
    async void Pair(){
        if(pairing)return;
        string code=Setup.Parse(input.Text);
        if(code==""){MessageBox.Show(this,"16자리 연결 코드를 입력하세요.");return;}
        var previous=linkState.Value;
        string previousText=status.Text;
        SetStatus(LinkState.Connecting,"연결 정보 확인 중…");
        pairing=true;connect.Enabled=disconnect.Enabled=input.Enabled=false;
        try{
            var preview=await Task.Run(()=>Collector.Post("pc-pair",new {action="preview",code}));
            var legacy=Collector.Legacy();
            var notes=new List<string>();
            if(config!=null)notes.Add("연결하면 현재 PC의 기존 연결이 교체됩니다.");
            if(legacy.Length>0)notes.Add("기존 수집기의 실행과 자동 시작을 중지합니다.");
            notes.Add("이 PC의 상태를 대시보드에 전송할까요?");
            using(var dialog=ConnectionDialog(preview,notes)){
                if(dialog.ShowDialog(this)!=DialogResult.Yes){SetStatus(previous,previousText);return;}
            }
            var result=await Task.Run(()=>Collector.Post("pc-pair",new {action="connect",code}));
            watchEnabled=false;recoverUntil=DateTime.MinValue;
            Collector.Save(FileName,result);config=result;session=Guid.NewGuid().ToString();seq=0;
            revoked=false;next=DateTime.MinValue;input.Clear();Display();
            foreach(string folder in legacy)Collector.Retire(folder);
        }catch(WebException){SetStatus(config==null?LinkState.Error:previous,config==null?"연결 코드 확인 실패":previousText);MessageBox.Show(this,"코드가 만료되었거나 서버에 연결하지 못했습니다. 네트워크를 확인하고 새 코드를 받으세요.");}
        catch(Exception e){SetStatus(LinkState.Error,"연결 설정 오류");MessageBox.Show(this,"연결 설정을 확인하세요.\n"+e.Message);}
        finally{pairing=false;connect.Enabled=input.Enabled=true;disconnect.Enabled=config!=null;}
    }
    async void Poll(){
        if(pairing||quit)return;
        if(File.Exists(Setup.Inbox)){
            try{var code=Setup.Parse(File.ReadAllText(Setup.Inbox));File.Delete(Setup.Inbox);Receive(code);}catch(IOException){}
            return;
        }
        if(sending||DateTime.UtcNow<next||(!Visible&&(config==null||revoked)))return;
        sending=true;
        var current=config;
        string sid=session;
        int n=seq++;
        try{
            var sample=await Task.Run(()=>Collector.Sample(Collector.Text(current,"pcId"),sid,n));
            if(quit)return;
            var usage=Collector.Usage(sample);cpu.Text=usage[0];ram.Text=usage[1];disk.Text=usage[2];
            if(current==null||current!=config||revoked||pairing)return;
            if(linkState==LinkState.Error)SetStatus(LinkState.Connecting,"다시 연결 중…");
            await Task.Run(()=>playerWatch.Check(sample,watchEnabled,DateTime.UtcNow<recoverUntil));
            if(current!=config||quit||pairing)return;
            var result=await Task.Run(()=>Collector.Post("pc-heartbeat",sample,Collector.Text(current,"token")));
            if(current!=config||quit||pairing)return;
            watchEnabled=Collector.Text(result,"playerWatch")=="True";
            recoverUntil=Collector.Text(result,"playerRecovery")=="True"?DateTime.UtcNow.AddSeconds(35):DateTime.MinValue;
            if(Convert.ToBoolean(result["accepted"]))SetStatus(LinkState.Online,"대시보드 연결됨");
            else SetStatus(LinkState.Connecting,"상태 수신 대기 중");
            var info=result["info"] as Json;
            if(info!=null&&info.Any(item=>Collector.Text(current,item.Key)!=Convert.ToString(item.Value))){
                foreach(var item in info)current[item.Key]=item.Value;
                Collector.Save(FileName,current);Identity();
            }
        }catch(WebException e){
            if(current!=config||pairing||quit)return;
            var r=e.Response as HttpWebResponse;
            revoked=r!=null&&r.StatusCode==HttpStatusCode.Unauthorized;
            if(r!=null)r.Close();
            if(revoked)UpdateBoot();
            SetStatus(LinkState.Error,revoked?"등록 만료 · 새 코드로 연결하세요":"연결 실패 · 자동 재시도 중");
        }catch(Exception){if(current!=null&&current==config&&!pairing)SetStatus(LinkState.Error,"상태 확인 실패 · 재시도 중");}
        finally{sending=false;next=current==config?DateTime.UtcNow.AddSeconds(watchEnabled&&PlayerWatch.Uptime<120?5:15):DateTime.MinValue;}
    }
    static string Content(Json p){
        string value=Collector.Text(p,"contentName");
        return value==""?"프로젝트 공용":value;
    }
    bool Confirm(string title,string message){
        return MessageBox.Show(this,message,title,MessageBoxButtons.YesNo,MessageBoxIcon.None,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
    }
    static Label Row(TableLayoutPanel grid,string key,string text){
        int index=grid.RowCount++;
        grid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        var gap=new Padding(0,2,0,2);
        var label=new Label{AutoSize=true,Text=key,Margin=new Padding(0,gap.Top,12,2)};
        var value=new Label{AutoSize=true,Text=text,UseMnemonic=false,Margin=gap,Anchor=AnchorStyles.Left|AnchorStyles.Right};
        grid.Controls.Add(label,0,index);grid.Controls.Add(value,1,index);
        return value;
    }
    internal static Form ConnectionDialog(Json preview,List<string> notes){
        var dialog=new Form{Text="연결 확인",Font=SystemFonts.MessageBoxFont,AutoScaleMode=AutoScaleMode.Font,
            ShowIcon=false,ShowInTaskbar=false,MinimizeBox=false,MaximizeBox=false,
            FormBorderStyle=FormBorderStyle.FixedDialog,StartPosition=FormStartPosition.CenterParent};
        var grid=new TableLayoutPanel{Dock=DockStyle.Top,AutoSize=true,ColumnCount=2,Padding=new Padding(12),BackColor=SystemColors.Window,ForeColor=SystemColors.WindowText};
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        Row(grid,"프로젝트",Collector.Text(preview,"projectName"));
        Row(grid,"담당 콘텐츠",Content(preview));
        Row(grid,"PC 이름",Collector.Text(preview,"name"));
        foreach(string note in notes){
            var line=new Label{AutoSize=true,Text=note,UseMnemonic=false,Margin=new Padding(0,8,0,2),Anchor=AnchorStyles.Left|AnchorStyles.Right};
            grid.Controls.Add(line,0,grid.RowCount++);grid.SetColumnSpan(line,2);
        }
        var buttons=new FlowLayoutPanel{Dock=DockStyle.Bottom,AutoSize=true,FlowDirection=FlowDirection.RightToLeft,Padding=new Padding(8)};
        var yes=new Button{Text="예(&Y)",DialogResult=DialogResult.Yes,FlatStyle=FlatStyle.System,AutoSize=true};
        var no=new Button{Text="아니요(&N)",DialogResult=DialogResult.No,FlatStyle=FlatStyle.System,AutoSize=true};
        buttons.Controls.Add(no);buttons.Controls.Add(yes);
        dialog.AcceptButton=no;dialog.CancelButton=no;
        dialog.Controls.Add(grid);dialog.Controls.Add(buttons);
        dialog.ClientSize=new Size(dialog.Font.Height*20,grid.Height+buttons.Height);
        dialog.Load+=(s,e)=>dialog.ClientSize=new Size(dialog.ClientSize.Width,grid.Height+buttons.Height);
        dialog.ActiveControl=no;
        return dialog;
    }
    public MonitorForm(string code,bool hidden){
        // Native dialog metrics follow the Windows system font and display scaling.
        ShowIcon=false;ShowInTaskbar=true;
        Text=Setup.Name;Font=SystemFonts.MessageBoxFont;AutoScaleMode=AutoScaleMode.Font;
        StartPosition=FormStartPosition.CenterScreen;MaximizeBox=false;AutoScroll=true;
        int unit=Font.Height;
        MinimumSize=new Size(18*unit,14*unit);
        ClientSize=new Size(22*unit,24*unit);
        var panel=new TableLayoutPanel{Dock=DockStyle.Top,AutoSize=true,ColumnCount=2,Padding=new Padding(12)};
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        Controls.Add(panel);
        status=Row(panel,"상태","연결 대기 중");
        Row(panel,"컴퓨터 이름",Environment.MachineName);
        project=Row(panel,"프로젝트","—");content=Row(panel,"담당 콘텐츠","—");pcName=Row(panel,"PC 이름","—");
        cpu=Row(panel,"CPU","—");ram=Row(panel,"메모리","—");disk=Row(panel,"디스크","—");
        var startup=new CheckBox{AutoSize=true,Text="Windows 로그인 시 자동 실행",Checked=Setup.Startup,Margin=new Padding(0,10,0,6)};
        startup.CheckedChanged+=(s,e)=>Setup.Startup=startup.Checked;
        panel.Controls.Add(startup,0,panel.RowCount++);panel.SetColumnSpan(startup,2);
        bootOption.AutoCheck=false;
        bootOption.Click+=(s,e)=>{
            if(pairing)return;
            bool enable=!bootOption.Checked;
            if(!Confirm("부팅 감시 서비스",enable?"관리자 권한으로 부팅 감시 서비스를 설치할까요?":"로그인 전 부팅 보고를 중지하고 서비스를 제거할까요?"))return;
            if(!BootIntegration.Change(enable))MessageBox.Show(this,"부팅 감시 설정을 변경하지 못했습니다.");
            UpdateBoot();
        };
        panel.Controls.Add(bootOption,0,panel.RowCount++);panel.SetColumnSpan(bootOption,2);
        var codeLabel=new Label{AutoSize=true,Text="연결 코드",Anchor=AnchorStyles.Left,Margin=Padding.Empty};
        panel.Controls.Add(codeLabel,0,panel.RowCount++);
        input.MaxLength=32;input.CharacterCasing=CharacterCasing.Upper;input.Dock=DockStyle.Fill;
        input.Margin=new Padding(0,2,0,2);panel.Controls.Add(input,1,panel.RowCount-1);
        var close=new Button{Text="닫기"};
        var actions=new FlowLayoutPanel{AutoSize=true,Dock=DockStyle.Fill,Margin=new Padding(0,8,0,0)};
        foreach(var button in new[]{connect,disconnect,close}){
            button.AutoSize=true;button.FlatStyle=FlatStyle.System;button.Margin=new Padding(0,0,4,0);actions.Controls.Add(button);
        }
        panel.Controls.Add(actions,0,panel.RowCount++);panel.SetColumnSpan(actions,2);
        // Keep the typed values and action buttons visible as rows wrap.
        bool fitting=false;
        Action fit=()=>{
            if(fitting||!IsHandleCreated||WindowState!=FormWindowState.Normal)return;
            fitting=true;
            try{
                var area=Screen.FromControl(this).WorkingArea;
                int frame=Height-ClientSize.Height;
                int width=Width;
                int desired=panel.Height;
                int height=Math.Min(area.Height,desired+frame);
                SetBounds(Left,Math.Max(area.Top,Math.Min(Top,area.Bottom-height)),width,height);
            }finally{fitting=false;}
        };
        Shown+=(s,e)=>fit();
        panel.SizeChanged+=(s,e)=>fit();
        disconnect.Text="연결 해제";connect.Click+=(s,e)=>Pair();AcceptButton=connect;
        disconnect.Click+=(s,e)=>{
            if(!Confirm("연결 해제","상태 전송을 중지하고 저장된 연결 키를 삭제할까요?\n대시보드의 PC와 기록은 유지됩니다."))return;
            try{BootIntegration.Sync(null);File.Delete(FileName);}
            catch(Exception){MessageBox.Show(this,"부팅 감시 또는 연결 설정을 지우지 못했습니다. 연결 해제를 다시 시도하세요.");return;}
            config=null;watchEnabled=false;recoverUntil=DateTime.MinValue;input.Clear();Display();
        };
        close.Click+=(s,e)=>Hide();
        var menu=new ContextMenuStrip();
        menu.Items.Add("열기",null,(s,e)=>ShowWindow());
        menu.Items.Add("설치 제거",null,(s,e)=>{
            if(pairing)return;
            if(!Confirm("진단 프로그램 제거","이 계정의 진단 프로그램과 연결 설정을 삭제할까요?\n대시보드의 PC와 기록은 유지됩니다."))return;
            try{Setup.Uninstall();quit=true;Close();}catch(Exception ex){MessageBox.Show(ex.Message);}
        });
        menu.Items.Add("종료",null,(s,e)=>{if(!pairing){quit=true;Close();}});
        tray.ContextMenuStrip=menu;tray.DoubleClick+=(s,e)=>ShowWindow();
        FormClosing+=(s,e)=>{
            if(!quit&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;Hide();return;}
            if(config==null||revoked||pairing)return;
            // Windows can end the session before delivery. Bound the wait and never block shutdown on retries.
            var current=config;
            var sid=session;
            int n=seq++;
            string ending=e.CloseReason==CloseReason.WindowsShutDown?"shutdown":"exit";
            try{
                Task.Run(()=>{
                    try{
                        var sample=Collector.Sample(Collector.Text(current,"pcId"),sid,n);
                        sample["ending"]=ending;
                        Collector.Post("pc-heartbeat",sample,Collector.Text(current,"token"),1200);
                    }catch(Exception){}
                }).Wait(1500);
            }catch(Exception){}
        };
        FormClosed+=(s,e)=>{
            quit=true;tick.Stop();tray.Dispose();Icon=null;
            foreach(var icon in trayIcons)if(icon!=null)icon.Dispose();
            foreach(var icon in windowIcons)if(icon!=null)icon.Dispose();
        };
        if(File.Exists(FileName))try{config=Collector.Read(FileName);}catch{MessageBox.Show("연결 설정을 읽지 못했습니다. 새 코드로 연결하세요.");}
        Display();tray.Visible=true;
        tick.Tick+=(s,e)=>Poll();
        Shown+=(s,e)=>{if(hidden)Hide();if(code!="")Receive(code);tick.Start();Poll();};
    }
}
