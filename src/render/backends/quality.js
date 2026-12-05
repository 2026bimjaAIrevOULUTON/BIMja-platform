// Optional WebGPU engines. Imported only for a requested quality render.
import { WebGPURenderer, Scene, PerspectiveCamera, Mesh, BoxGeometry, MeshStandardMaterial, ACESFilmicToneMapping } from "three/webgpu";
export async function createQuality({width,height,mode,exposure=1,onLoss=()=>{}}) {
  if(!globalThis.isSecureContext||!navigator.gpu)throw Error("WebGPU unavailable; use WebGL realtime");
  const adapter=await navigator.gpu.requestAdapter();if(!adapter)throw Error("No WebGPU adapter");
  const device=await adapter.requestDevice();
  let disposed=false;
  let lost=null,renderer,tracer,liveScene=null,liveCamera=null;
  device.lost.then(info=>{if(disposed)return;lost=info.message||"WebGPU device lost";onLoss(lost);});
  const dispose=()=>{disposed=true;tracer?.dispose();renderer?.dispose();device.destroy();};
  try {
    renderer=new WebGPURenderer({device,antialias:true,alpha:true});
    renderer.setSize(width,height);renderer.toneMapping=ACESFilmicToneMapping;renderer.toneMappingExposure=exposure;
    await renderer.init();
    const smoke=new Scene(),g=new BoxGeometry(),m=new MeshStandardMaterial(),c=new PerspectiveCamera(45,1,0.1,10);c.position.z=3;smoke.add(new Mesh(g,m));
    try{await renderer.renderAsync(smoke,c);await device.queue.onSubmittedWorkDone();}finally{g.dispose();m.dispose();}
    if(mode==="quality"){const {WebGPUPathTracer}=await import("three-gpu-pathtracer/webgpu");tracer=new WebGPUPathTracer(renderer);tracer.stableNoise=true;tracer.dynamicLowRes=false;tracer.renderDelay=0;tracer.fadeDuration=0;}
    return {renderer,device,
    async setLive(scene,camera,samples=64){liveScene=scene;liveCamera=camera;if(tracer){tracer.maxSamples=samples;await tracer.setScene(scene,camera);}},
    async tick(camera){if(lost)throw Error(lost);if(tracer){if(camera)tracer.updateCamera();tracer.renderSample();}else await renderer.renderAsync(liveScene,liveCamera);await device.queue.onSubmittedWorkDone();},
    async render(scene,camera,{samples=64,signal,timeout=180000}={}) {
      if(lost)throw Error(lost);
      device.pushErrorScope("out-of-memory");device.pushErrorScope("validation");
      let failure;
      try {
        if(tracer){
          tracer.maxSamples=samples;await tracer.setScene(scene,camera);tracer.reset();
          const start=performance.now();
          while(true){
            if(signal?.aborted)throw Error("Render cancelled");
            if(lost)throw Error(lost);
            if(performance.now()-start>timeout)throw Error("Quality render timed out; reduce size/samples");
            tracer.renderSample();await device.queue.onSubmittedWorkDone();
            if((await tracer.getSampleCountsAsync()).finished>=1)break;
            await new Promise(resolve=>requestAnimationFrame(resolve));
          }
          tracer.renderTo();await device.queue.onSubmittedWorkDone();
        }else{await renderer.renderAsync(scene,camera);await device.queue.onSubmittedWorkDone();}
      }catch(e){failure=e;}
      const validation=await device.popErrorScope(),oom=await device.popErrorScope();
      if(failure||validation||oom||lost)throw failure||Error(validation?.message||oom?.message||lost);
      return renderer.domElement.toDataURL("image/png");
    },dispose};
  }catch(e){dispose();throw e;}
}
