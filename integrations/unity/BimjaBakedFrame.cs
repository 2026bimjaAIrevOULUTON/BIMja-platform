using System;
// Timestamp selection is independent of Unity and of presentation frame rate.
public static class BimjaBakedFrame {
 public static int Find(float time, int count, Func<int,float> timestamp) {
  if(count<=0||float.IsNaN(time)||float.IsInfinity(time))throw new ArgumentException("Finite time and at least one frame required");
  int low=0,high=count;
  while(low<high){int middle=low+(high-low)/2;if(timestamp(middle)<=time)low=middle+1;else high=middle;}
  return Math.Max(0,low-1);
 }
}
