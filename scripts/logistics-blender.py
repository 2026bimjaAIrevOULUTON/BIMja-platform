"""External Blender 4.3 adapter: blender -b --python scripts/logistics-blender.py -- bake.json output.blend
Original procedural proxies. No Blender code is shipped inside the browser runtime.
"""
import bpy, json, sys, math
from mathutils import Vector
args=sys.argv[sys.argv.index('--')+1:]
data=json.load(open(args[0])); s=data['scenario']; fps=data['fps']
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
def cube(name,at,size,color):
 bpy.ops.mesh.primitive_cube_add(size=1,location=at);o=bpy.context.object;o.name=name;o.dimensions=size;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 m=bpy.data.materials.new(name+' material');m.diffuse_color=(*color,1);m.use_nodes=True;m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(*color,1);o.data.materials.append(m);return o
rigs={}; joints={}
def empty(name,parent=None,at=(0,0,0)):
 bpy.ops.object.empty_add(location=at);o=bpy.context.object;o.name=name;o.parent=parent;return o

for e in s['equipment']:
 bpy.ops.object.empty_add();root=bpy.context.object;root.name=e['id'];root['logistics_id']=e['id'];root['licence']=e['licence']
 l,w,h=e['size'];body=cube(e['id']+' chassis',(0,0,h/2),(l,w,h),(.85,.52,.04));body.parent=root
 rigs[e['id']]=root
 slew=empty(e['id']+'.slew',root,(0,0,1.3));boom=empty(e['id']+'.boom',slew);stick=empty(e['id']+'.stick',boom,(8 if e['type']=='crane' else 4,0,0));bucket=empty(e['id']+'.bucket',stick,(3,0,0));bed=empty(e['id']+'.bed',root,(-l*.4,0,1))
 joints[e['id']]={'slew':slew,'boom':boom,'stick':stick,'bucket':bucket,'bed':bed}
 if e['type'] in ['excavator','crane','loader']:
  length=8 if e['type']=='crane' else 4
  arm=cube(e['id']+'.arm',(length/2,0,0),(length,.45,.4),(.85,.52,.04));arm.parent=boom
  if e['type']!='crane':
   arm=cube(e['id']+'.stickmesh',(1.5,0,0),(3,.35,.3),(.85,.52,.04));arm.parent=stick
   tool=cube(e['id']+'.bucketmesh',(.3,0,-.2),(1,1,.7),(.25,.25,.25));tool.parent=bucket
  else:
   load=cube(e['id']+'.load',(0,0,-4),(2,1,.5),(.4,.45,.5));load.parent=stick;joints[e['id']]['load']=load
 if e['type']=='tipper':
  tray=cube(e['id']+'.tray',(l*.3,0,.3),(l*.65,w,.3),(.85,.52,.04));tray.parent=bed

for c in s['terrain']:
 cube(c['id'],[(a+b)/2 for a,b in zip(c['min'],c['max'])],[b-a for a,b in zip(c['min'],c['max'])],(.35,.22,.1))
for z in s['zones']:
 mid=[(a+b)/2 for a,b in zip(z['min'],z['max'])];cube(z['id'],(mid[0],mid[1],-.08),(z['max'][0]-z['min'][0],z['max'][1]-z['min'][1],.1),(.2,.32,.3))
for i,f in enumerate(data['frames']):
 present={e['id']:e for e in f['equipment']}
 for id,o in rigs.items():
  e=present.get(id)
  for part in [o,*o.children_recursive]:
   part.hide_render=e is None;part.hide_viewport=e is None;part.keyframe_insert('hide_render',frame=i+1);part.keyframe_insert('hide_viewport',frame=i+1)
  if e:
   o.location=e['position'];o.rotation_euler=(0,0,e['yaw']);o.keyframe_insert('location',frame=i+1);o.keyframe_insert('rotation_euler',frame=i+1)
   for key,joint in joints[id].items():
    value=e.get('joints',{}).get(key,0)
    if key=='load':joint.location.z=-e.get('joints',{}).get('hoist',4);joint.keyframe_insert('location',frame=i+1)
    else:joint.rotation_euler=(0,-math.radians(value),0) if key!='slew' else (0,0,math.radians(value));joint.keyframe_insert('rotation_euler',frame=i+1)
 for c in s['terrain']:
  o=bpy.data.objects[c['id']];o.hide_render=c['id'] in f['cuts'];o.hide_viewport=o.hide_render;o.keyframe_insert('hide_render',frame=i+1);o.keyframe_insert('hide_viewport',frame=i+1)
scene=bpy.context.scene;scene.render.fps=fps;scene.frame_end=len(data['frames']);scene.render.engine='CYCLES';scene.cycles.samples=32
scene.render.resolution_x=1920;scene.render.resolution_y=1080;scene.render.resolution_percentage=100
bpy.ops.object.light_add(type='AREA',location=(0,0,45));bpy.context.object.data.energy=30000;bpy.context.object.data.shape='DISK';bpy.context.object.data.size=40
bpy.ops.object.camera_add(location=(65,-75,65));cam=bpy.context.object;cam.rotation_euler=(Vector((0,0,0))-cam.location).to_track_quat('-Z','Y').to_euler();scene.camera=cam;cam.data.lens=48
scene.world.color=(.35,.35,.35);scene['evaluator']=data['evaluator'];scene['input_fingerprint']=data['fingerprint'];scene['qualification']='Procedural rig tracks; manufacturer geometry and material fidelity require asset-specific mapping'
scene.frame_set(1);bpy.ops.wm.save_as_mainfile(filepath=args[1])
print('LOGISTICS_ADAPTER_OK',len(rigs),len(data['frames']))
