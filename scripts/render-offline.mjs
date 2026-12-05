// Optional external Blender/Cycles adapter. Blender is user-installed, never bundled.
// Usage: node scripts/render-offline.mjs --probe [--blender /path/to/blender]
// Render: --scene model.glb --manifest render-manifest.json --out frames [--blender ...]
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
const args=process.argv.slice(2),get=(key,fallback)=>{const i=args.indexOf(key);return i<0?fallback:args[i+1];};
const executable=get("--blender","blender");
const probe=spawnSync(executable,["--version"],{encoding:"utf8",timeout:15000,windowsHide:true});
const version=probe.stdout?.match(/Blender (\d+)\.(\d+)\.(\d+)/);
const available=probe.status===0&&!!version;
if(args.includes("--probe")){
  console.log(JSON.stringify({available,executable,version:version?.[0]||null,cycles:"requires render smoke test",reason:available?null:probe.error?.message||probe.stderr||"Blender not found"}));
  process.exit(available?0:2);
}
if(!available)throw Error("Blender unavailable. Install Blender locally or provide --blender; PNG manifests remain usable.");
if(+version[1]<4)throw Error("Blender 4.x or later is required; run a smoke render before production.");
const scene=path.resolve(get("--scene","")),input=path.resolve(get("--manifest","")),out=path.resolve(get("--out","render-frames"));
if(!args.includes("--scene")||!args.includes("--manifest")||!fs.existsSync(scene)||!fs.existsSync(input))throw Error("--scene existing.glb and --manifest existing.json are required");
if(!/\.glb$/i.test(scene))throw Error("Use a self-contained GLB; external glTF assets are not resolved");
const data=fs.readFileSync(scene);
if(data.readUInt32LE(0)!==0x46546c67)throw Error("Not a GLB");
const jsonLength=data.readUInt32LE(12),document=JSON.parse(data.subarray(20,20+jsonLength).toString("utf8").trim());
for(const value of [...document.images||[],...document.buffers||[]])if(value.uri&&!value.uri.startsWith("data:"))throw Error("GLB has an external asset URI");
const manifest=JSON.parse(fs.readFileSync(input,"utf8"));
if(manifest.schema!=="bimja-render-manifest@1"||!Array.isArray(manifest.frames)||!manifest.frames.length||manifest.frames.length>2000)throw Error("Unsupported manifest");
if(new Set(manifest.frames.map(f=>f.image)).size!==manifest.frames.length)throw Error("Duplicate frame names");
for(const frame of manifest.frames){
  if(!/^frame_\d{6}\.png$/.test(frame.image))throw Error("Unsafe frame filename");

}
for(const [key,max]of [["width",7680],["height",4320]])if(!Number.isInteger(manifest[key])||manifest[key]<64||manifest[key]>max)throw Error("Invalid "+key);
fs.mkdirSync(out,{recursive:true});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bimja-cycles-"));
const job={scene,out,manifest,environment:manifest.environment?.file==="environment.hdr"?path.join(path.dirname(input),"environment.hdr"):null};
if(manifest.sceneSHA256&&manifest.sceneSHA256!=="sha256:"+createHash("sha256").update(data).digest("hex"))throw Error("Scene hash does not match manifest");
for(const frame of manifest.frames)if(fs.existsSync(path.join(out,frame.image)))throw Error("Output exists; choose a new directory to preserve previous evidence");
fs.writeFileSync(path.join(temp,"job.json"),JSON.stringify(job));
const script=`import bpy, json, os, sys, _cycles
from mathutils import Vector
with open(sys.argv[sys.argv.index("--")+1], encoding="utf8") as stream:
    job=json.load(stream)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=job["scene"])
scene=bpy.context.scene
scene.render.engine="CYCLES"
scene.cycles.device="CPU"
scene.cycles.samples=min(4096,max(1,int(job["manifest"].get("profile",{}).get("samples",64))))
denoising=bool(getattr(_cycles,"with_openimagedenoise",False))
scene.cycles.use_denoising=denoising
with open(os.path.join(job["out"],"engine-capabilities.json"),"w",encoding="utf8") as stream:
    json.dump({"denoising":denoising,"denoiser":"OpenImageDenoise" if denoising else None,"note":None if denoising else "Installed Cycles build has no OpenImageDenoiser; raw samples rendered"},stream)
scene.render.resolution_x=job["manifest"]["width"]
scene.render.resolution_y=job["manifest"]["height"]
scene.render.resolution_percentage=100
scene.render.image_settings.file_format="PNG"
camera_data=bpy.data.cameras.new("BIMja Render Camera")
camera=bpy.data.objects.new("BIMja Render Camera", camera_data)
scene.collection.objects.link(camera)
scene.camera=camera
world=bpy.data.worlds.new("BIMja Environment")
scene.world=world
world.use_nodes=True
nodes=world.node_tree.nodes
background=nodes.get("Background")
background.inputs["Color"].default_value=(0.25,0.25,0.25,1)
background.inputs["Strength"].default_value=0.5
if job.get("environment"):
    texture=nodes.new("ShaderNodeTexEnvironment")
    texture.image=bpy.data.images.load(job["environment"])
    world.node_tree.links.new(texture.outputs["Color"],background.inputs["Color"])
objects={}
for obj in scene.objects:
    key=str(obj.get("bimjaId",obj.name))
    objects.setdefault(key,[]).append(obj)
original_materials={obj.name:list(obj.data.materials) for obj in scene.objects if obj.type=="MESH"}
active=bpy.data.materials.new("BIMja active");active.diffuse_color=(1,0.35,0,1)
variance=bpy.data.materials.new("BIMja variance");variance.diffuse_color=(0.4,0.1,0.8,1)
def y_up(v):
    return Vector((v[0],-v[2],v[1]))
for frame in job["manifest"]["frames"]:
    timeline=frame.get("timeline")
    if timeline:
        for key,status in timeline["elements"].items():
            for obj in objects.get(job["manifest"].get("elementMap",{}).get(key,key),[]):
                obj.hide_render=status in ("hidden","removed")
                if obj.type=="MESH":
                    obj.data.materials.clear()
                    changed=timeline.get("variance") and timeline["variance"].get(key,{}).get("different")
                    if changed or status=="active":
                        obj.data.materials.append(variance if changed else active)
                    else:
                        for mat in original_materials.get(obj.name,[]): obj.data.materials.append(mat)
    state=frame.get("camera")
    if not state:
        raise RuntimeError("Offline render requires a camera path in the manifest")
    camera.location=y_up(state["position"])
    camera.rotation_euler=(y_up(state["target"])-camera.location).to_track_quat("-Z","Y").to_euler()
    camera_data.type="PERSP"
    camera_data.angle_y=state["fov"]*3.141592653589793/180
    scene.cycles.seed=int(frame.get("seed",job["manifest"].get("seed",1))) % 2147483647
    scene.render.filepath=os.path.join(job["out"],frame["image"])
    bpy.ops.render.render(write_still=True)
`;
fs.writeFileSync(path.join(temp,"render.py"),script);
try{
  const result=spawnSync(executable,["--background","--factory-startup","--python-exit-code","1","--python",path.join(temp,"render.py"),"--",path.join(temp,"job.json")],{encoding:"utf8",timeout:3600000,maxBuffer:16*1024*1024,windowsHide:true});
  const capabilitiesPath=path.join(out,"engine-capabilities.json");
  const capabilities=fs.existsSync(capabilitiesPath)?JSON.parse(fs.readFileSync(capabilitiesPath,"utf8")):{};
  const output={...manifest,...capabilities,engine:"blender-cycles",blenderVersion:version[0],device:"CPU",sceneSHA256:createHash("sha256").update(data).digest("hex"),incomplete:result.status!==0};
  for(const frame of output.frames){const file=path.join(out,frame.image);if(fs.existsSync(file))frame.sha256="sha256:"+createHash("sha256").update(fs.readFileSync(file)).digest("hex");}
  fs.writeFileSync(path.join(out,"render-manifest.json"),JSON.stringify(output,null,2));
  if(result.status!==0||output.frames.some(frame=>!frame.sha256))throw Error("Blender failed or omitted frames; completed frames retained. "+(result.error?.message||result.stderr.slice(-3000)||result.stdout.slice(-3000)));
  console.log(JSON.stringify({out,frames:output.frames.length,blenderVersion:version[0]}));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
