using System;
class WatchTest {
 static void Main(){
  var w=new PlayerWatch();
  Action<long,bool,bool,bool,string> check=(now,running,manual,enabled,expected)=>{
   var result=w.Decide(now,running,manual,enabled);
   if(result!=expected)throw new Exception(result+" != "+expected);
  };
  check(1,false,false,false,"waiting");
  check(100,false,true,true,"manual");
  check(130,true,false,true,"running");
  check(180,false,false,true,"waiting");
  check(195,false,false,true,"started");
  check(230,false,false,true,"waiting");
  check(255,false,false,true,"started");
  check(315,false,false,true,"started");
  check(400,false,false,true,"limited");
  check(795,false,false,true,"started");
  Console.WriteLine("Watchdog decisions passed");
 }
}
