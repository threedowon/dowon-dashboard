#Requires -Version 5.1
# Against the local preview only. No installation, registry writes or production traffic.
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$base='http://127.0.0.1:8788'
$work=Join-Path ([IO.Path]::GetTempPath()) ('dowon-monitor-test-'+[guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
function Invoke-MonitorFixture($route,$payload){
    Invoke-RestMethod "$base/api/operations/$route" -Method Post -ContentType application/json -Body ($payload | ConvertTo-Json)
}
$project='dfesta-japan'
$pc=Invoke-MonitorFixture 'pcs' @{name='Collector test';projectId=$project;registrationOnly=$true}
try {
    $client=Join-Path $work 'Monitor.cs'
    $harness=Join-Path $work 'Test.cs'
    $exe=Join-Path $work 'Test.exe'
    (Get-Content (Join-Path $root 'pc-monitor\Monitor.cs') -Encoding UTF8 -Raw).Replace('https://api.3dowon.com/',$base+'/') | Set-Content $client -Encoding UTF8
    @"
using System;
using System.IO;
using System.Windows.Forms;
class Test {
    [STAThread] public static void Main(){
        foreach(bool existing in new[]{false,true}){
            CheckBox check;
            using(var form=Setup.InstallDialog(existing,out check)){
                if(check.Checked!=existing||form.AcceptButton==null||form.CancelButton==null)throw new Exception("Setup defaults");
                check.Checked=!existing;
                form.ShowInTaskbar=false;form.Opacity=0;form.Show();form.PerformLayout();
                if(check.Right>check.Parent.ClientSize.Width||check.Bottom>check.Parent.ClientSize.Height)throw new Exception("Setup layout");
                form.Close();
            }
        }
        Console.WriteLine("Setup checkbox defaults and layout passed.");
        var code=Setup.Parse("dowon-monitor://connect/"+Console.ReadLine());
        if(code.Length!=16||Setup.Parse("dowon-monitor://connect/"+code+"?bad")!="")throw new Exception("Protocol");
        var preview=Collector.Post("pc-pair",new {code,action="preview"});
        if(preview.ContainsKey("token"))throw new Exception("Preview contains secret");
        var config=Collector.Post("pc-pair",new {code,action="connect"});
        string path=Path.Combine(Application.StartupPath,"test.dat");
        Collector.Save(path,config);
        var saved=Collector.Read(path);
        var boot=BootIntegration.Payload(saved);
        if(BootIntegration.Payload(null)!=null||boot[1]==Collector.Text(saved,"token"))throw new Exception("Boot key isolation");
        var beacon=Collector.Post("pc-boot",new {pcId=boot[0],uptime=3},boot[1]);
        if(!Convert.ToBoolean(beacon["ok"]))throw new Exception("Boot rejected");
        Console.WriteLine("Boot report accepted by local fixture.");
        var sample=Collector.Sample(Collector.Text(saved,"pcId"),Guid.NewGuid().ToString(),0);
        var result=Collector.Post("pc-heartbeat",sample,Collector.Text(saved,"token"));
        if(!Convert.ToBoolean(result["accepted"]))throw new Exception("Heartbeat rejected");
        Console.WriteLine("Protocol, preview, pairing, DPAPI and heartbeat passed.");
    }
}
"@ | Set-Content $harness -Encoding UTF8
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /main:Test /reference:System.ServiceProcess.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.Management.dll /reference:System.Security.dll /reference:Microsoft.CSharp.dll "/out:$exe" (Join-Path $root 'pc-monitor\BootIntegration.cs') (Join-Path $root 'pc-monitor\Setup.cs') (Join-Path $root 'pc-monitor\MonitorIcon.cs') $client $harness
    if($LASTEXITCODE){throw 'Compilation failed.'}
    foreach($round in 1,2){
        $issued=Invoke-MonitorFixture 'pc-code' @{projectId=$project;pcId=$pc.pcId}
        $issued.code | & $exe
        if($LASTEXITCODE){throw 'PC connection failed.'}
    }
} finally {
    if($pc.pcId){Invoke-MonitorFixture 'pc-delete' @{projectId=$project;pcId=$pc.pcId;deletePrograms=$true} | Out-Null}
    foreach($name in 'test.dat','Test.exe','Monitor.cs','Test.cs'){
        $file=Join-Path $work $name
        if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}
    }
    [IO.Directory]::Delete($work)
}
