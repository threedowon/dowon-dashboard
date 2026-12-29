using System;
using System.IO;
using System.Net;
using System.Text;
using System.ServiceProcess;
using System.Threading;
using System.Runtime.InteropServices;

// Runs without an interactive desktop. Only reports the boot, never launches UI.
sealed class BootReporter:ServiceBase {
    [DllImport("kernel32.dll")] static extern ulong GetTickCount64();
    readonly ManualResetEvent stop=new ManualResetEvent(false);
    static void Main(){Run(new BootReporter{ServiceName="DowonPlayerBoot"});}
    protected override void OnStart(string[] args){ThreadPool.QueueUserWorkItem(_=>Report());}
    protected override void OnStop(){stop.Set();}
    void Report(){
        for(int i=0;i<60&&!stop.WaitOne(0);i++){
            try{
                string[] cfg;
                using(var key=Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\3Dowon\PlayerBoot")){
                    if(key!=null)cfg=key.GetValue("Report") as string[];
#if LEGACY_BOOT_FILE
                    else cfg=File.ReadAllLines(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"boot.dat"));
#else
                    else return;
#endif
                }
                if(cfg==null||cfg.Length!=2||!System.Text.RegularExpressions.Regex.IsMatch(cfg[1],@"\A[a-f0-9]{64}\z"))return;
                var uptime=GetTickCount64()/1000;
                if(uptime>900)return;
                var req=(HttpWebRequest)WebRequest.Create("https://api.3dowon.com/native/operations/pc-boot");
                req.Method="POST";req.AllowAutoRedirect=false;req.Timeout=8000;req.ReadWriteTimeout=8000;
                req.ContentType="application/json";req.Headers["Authorization"]="Bearer "+cfg[1];
                var b=Encoding.UTF8.GetBytes("{\"pcId\":\""+Guid.Parse(cfg[0])+"\",\"uptime\":"+uptime+"}");
                using(var s=req.GetRequestStream())s.Write(b,0,b.Length);
                using(var r=req.GetResponse())return;
            }catch(Exception){if(stop.WaitOne(10000))return;}
        }
    }
}
