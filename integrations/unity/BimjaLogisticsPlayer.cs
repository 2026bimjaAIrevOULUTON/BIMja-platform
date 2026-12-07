// External Unity adapter. Import a logistics-bake.json TextAsset and bind stable IDs in the inspector.
// Source: metres right-handed Z-up. Unity: metres left-handed Y-up (x,z,y).
// No Unity Editor qualification is claimed until the project-specific acceptance scene is run.
using System;
using UnityEngine;
public sealed class BimjaLogisticsPlayer : MonoBehaviour {
 [Serializable] public class Pose { public string id; public float[] position; public float yaw; public Joints joints; }
 [Serializable] public class Joints { public float slew,boom,stick,bucket,bed,hoist; }
 [Serializable] public class Frame { public float time; public Pose[] equipment; public string[] cuts; }
 [Serializable] public class Bake { public int version,fps; public string evaluator,units,up,fingerprint; public Frame[] frames; }
 [Serializable] public class Binding { public string id; public Transform root,slew,boom,stick,bucket,bed,load; }
 [Serializable] public class Cut { public string id; public GameObject terrain; }
 public TextAsset json; public Binding[] equipment; public Cut[] terrain; public bool play; public float time;
 Bake bake;
 void Awake(){bake=JsonUtility.FromJson<Bake>(json.text);if(bake.version!=1||bake.units!="m"||bake.up!="Z"||bake.frames.Length==0)throw new ArgumentException("Unsupported BIMja bake");Seek(0);}
 void Update(){if(play)Seek(Mathf.Min(bake.frames[bake.frames.Length-1].time,time+Time.deltaTime));}
 public void Seek(float seconds){time=Mathf.Clamp(seconds,0,bake.frames[bake.frames.Length-1].time);int index=BimjaBakedFrame.Find(time,bake.frames.Length,i=>bake.frames[i].time);var frame=bake.frames[index];
  foreach(var b in equipment){var p=Array.Find(frame.equipment,x=>x.id==b.id);b.root.gameObject.SetActive(p!=null);if(p==null)continue;b.root.localPosition=new Vector3(p.position[0],p.position[2],p.position[1]);b.root.localRotation=Quaternion.Euler(0,-p.yaw*Mathf.Rad2Deg,0);if(p.joints==null)continue;
   if(b.slew)b.slew.localRotation=Quaternion.Euler(0,-p.joints.slew,0);if(b.boom)b.boom.localRotation=Quaternion.Euler(0,0,p.joints.boom);if(b.stick)b.stick.localRotation=Quaternion.Euler(0,0,p.joints.stick);if(b.bucket)b.bucket.localRotation=Quaternion.Euler(0,0,p.joints.bucket);if(b.bed)b.bed.localRotation=Quaternion.Euler(0,0,p.joints.bed);if(b.load)b.load.localPosition=new Vector3(0,-p.joints.hoist,0);
  }
  foreach(var c in terrain)c.terrain.SetActive(Array.IndexOf(frame.cuts,c.id)<0);
 }
}
