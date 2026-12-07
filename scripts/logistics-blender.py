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
rigs={}
for e in s['equipment']:
 bpy.ops.object.empty_add();root=bpy.context.object;root.name=e['id'];root['logistics_id']=e['id'];root['licence']=e['licence']
 l,w,h=e['size'];body=cube(e['id']+' chassis',(0,0,h/2),(l,w,h),(.85,.52,.04));body.parent=root
 rigs[e['id']]=root
for c in s['terrain']:
 cube(c['id'],[(a+b)/2 for a,b in zip(c['min'],c['max'])],[b-a for a,b in zip(c['min'],c['max'])],(.35,.22,.1))
for z in s['zones']:
 mid=[(a+b)/2 for a,b in zip(z['min'],z['max'])];cube(z['id'],(mid[0],mid[1],-.08),(z['max'][0]-z['min'][0],z['max'][1]-z['min'][1],.1),(.2,.32,.3))
for i,f in enumerate(data['frames']):
 present={e['id']:e for e in f['equipment']}
 for id,o in rigs.items():
  e=present.get(id);o.hide_render=e is None;o.hide_viewport=e is None
  o.keyframe_insert('hide_render',frame=i+1);o.keyframe_insert('hide_viewport',frame=i+1)
  if e:o.location=e['position'];o.rotation_euler=(0,0,e['yaw']);o.keyframe_insert('location',frame=i+1);o.keyframe_insert('rotation_euler',frame=i+1)
 for c in s['terrain']:
  o=bpy.data.objects[c['id']];o.hide_render=c['id'] in f['cuts'];o.hide_viewport=o.hide_render;o.keyframe_insert('hide_render',frame=i+1);o.keyframe_insert('hide_viewport',frame=i+1)
scene=bpy.context.scene;scene.render.fps=fps;scene.frame_end=len(data['frames']);scene.render.engine='CYCLES';scene.cycles.samples=32
scene.render.resolution_x=1920;scene.render.resolution_y=1080;scene.render.resolution_percentage=100
bpy.ops.object.light_add(type='AREA',location=(0,0,45));bpy.context.object.data.energy=30000;bpy.context.object.data.shape='DISK';bpy.context.object.data.size=40
bpy.ops.object.camera_add(location=(65,-75,65));cam=bpy.context.object;cam.rotation_euler=(Vector((0,0,0))-cam.location).to_track_quat('-Z','Y').to_euler();scene.camera=cam;cam.data.lens=48
scene.world.color=(.35,.35,.35);scene['evaluator']=data['evaluator'];scene['input_fingerprint']=data['fingerprint'];scene['qualification']='Procedural proxies; joint rigs and material fidelity require asset-specific mapping'
scene.frame_set(1);bpy.ops.wm.save_as_mainfile(filepath=args[1])
print('LOGISTICS_ADAPTER_OK',len(rigs),len(data['frames']))
