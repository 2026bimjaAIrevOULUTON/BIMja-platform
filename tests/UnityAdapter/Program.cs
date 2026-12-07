using System;
class Program {
 static void Main(){
  var t=new float[33];for(int i=0;i<33;i++)t[i]=Math.Min(1.05f,i/30f);
  void Check(float time,int expected){int actual=BimjaBakedFrame.Find(time,t.Length,i=>t[i]);if(actual!=expected)throw new Exception($"Time {time}: expected {expected}, got {actual}");}
  Check(0,0);Check(-1,0);Check(1,30);Check(1.04f,31);Check(1.05f,32);Check(2,32);Check(.5f,15);Check(1.05f,32);
  foreach(var value in new[]{float.NaN,float.PositiveInfinity}){try{BimjaBakedFrame.Find(value,33,i=>t[i]);throw new Exception("Nonfinite time accepted");}catch(ArgumentException){}}
  Console.WriteLine("Unity timestamp selector: fractional endpoint, ordinary frames, clamping, backward seek and nonfinite refusal passed. This is not Unity Editor qualification.");
 }
}
