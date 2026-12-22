// Optional WebGPU engines. Imported only for a requested quality render.
import { withCredit } from "../../app/credit.js";
import {portableTextureViews} from "./texture-compat.js";
import { WebGPURenderer, Scene, PerspectiveCamera, Mesh, BoxGeometry, MeshStandardMaterial, ACESFilmicToneMapping } from "three/webgpu";
export async function createQuality({width,height,mode,exposure=1,effects={},onLoss=()=>{}}) {
  if(!globalThis.isSecureContext||!navigator.gpu)throw Error("WebGPU unavailable; use WebGL realtime");
  const adapter=await navigator.gpu.requestAdapter();if(!adapter)throw Error("No WebGPU adapter");
  const features=["core-features-and-limits","shader-f16","float32-filterable","float32-blendable","bgra8unorm-storage"].filter(f=>adapter.features.has(f));
  const requiredLimits=Object.fromEntries(["maxStorageBuffersPerShaderStage","maxStorageTexturesPerShaderStage","maxSampledTexturesPerShaderStage"].map(k=>[k,adapter.limits[k]]));
  const device=portableTextureViews(await adapter.requestDevice({requiredFeatures:features,requiredLimits}));
  if((effects.denoise==="oidn"||effects.upscaler==="fsr")&&mode!=="quality"){device.destroy();throw Error("OIDN/FSR require path-traced quality mode");}
  let disposed=false;
  let lost=null,renderer,tracer,denoiser,upscaler,denoiseError=null,liveScene=null,liveCamera=null;
  device.addEventListener("uncapturederror",event=>{if(disposed)return;lost=event.error?.message||"WebGPU validation failed";onLoss(lost);});
  device.lost.then(info=>{if(disposed)return;lost=info.message||"WebGPU device lost";onLoss(lost);});
  const dispose=()=>{disposed=true;denoiser?.dispose();upscaler?.dispose();tracer?.dispose();renderer?.dispose();device.destroy();};
  try {
    renderer=new WebGPURenderer({device,antialias:true,alpha:true});
    renderer.setSize(width,height);renderer.toneMapping=ACESFilmicToneMapping;renderer.toneMappingExposure=exposure;
    await renderer.init();
    const smoke=new Scene(),g=new BoxGeometry(),m=new MeshStandardMaterial(),c=new PerspectiveCamera(45,1,0.1,10);c.position.z=3;smoke.add(new Mesh(g,m));
    try{await renderer.renderAsync(smoke,c);await device.queue.onSubmittedWorkDone();}finally{g.dispose();m.dispose();}
    if(lost)throw Error(lost);
    if(mode==="quality"){const {WebGPUPathTracer}=await import("three-gpu-pathtracer/webgpu");tracer=new WebGPUPathTracer(renderer);tracer.stableNoise=true;tracer.adaptiveFrameBudget=false;tracer.dynamicLowRes=false;tracer.renderDelay=0;tracer.fadeDuration=0;}
    if(tracer && effects.denoise==="oidn") {
      if(!effects.weightsUrl?.startsWith("blob:"))throw Error("Import local OIDN auxiliary TZA weights before enabling denoising");
      const [{OIDNDenoiser},{initUNetFromURL}]=await Promise.all([import("three-gpu-pathtracer/webgpu"),import("oidn-webgpu")]);
      denoiser=new OIDNDenoiser({initUNetFromURL,auxWeightsUrl:effects.weightsUrl,useAuxiliaryBuffers:true,maxTileSize:256});
      denoiser.addEventListener("error",e=>{denoiseError=e.error||Error("OIDN failed");});tracer.setDenoiser(denoiser);
    }
    if(tracer && effects.upscaler==="fsr") {
      const [{FSRUpscaler},{Upscaler}]=await Promise.all([import("three-gpu-pathtracer/webgpu"),import("@pmndrs/upscaler")]);
      upscaler=new FSRUpscaler({Upscaler});tracer.setUpscaler(upscaler);tracer.renderScale=effects.renderScale??0.67;
    }
    // Copy the presented texture before yielding: the browser may clear its swapchain
    // at the next task/frame, making canvas.toDataURL() blank after a GPU await.
    async function capture(){
      const texture=renderer.getContext().getCurrentTexture(),stride=Math.ceil(width*4/256)*256;
      const buffer=device.createBuffer({size:stride*height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      try{
        const encoder=device.createCommandEncoder();encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow:stride,rowsPerImage:height},{width,height,depthOrArrayLayers:1});device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);const bytes=new Uint8Array(buffer.getMappedRange()),rgba=new Uint8ClampedArray(width*height*4),bgra=texture.format.startsWith("bgra");
        for(let y=0;y<height;y++)for(let x=0;x<width;x++){const from=y*stride+x*4,to=(y*width+x)*4;rgba[to]=bytes[from+(bgra?2:0)];rgba[to+1]=bytes[from+1];rgba[to+2]=bytes[from+(bgra?0:2)];rgba[to+3]=bytes[from+3];}
        const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;canvas.getContext("2d").putImageData(new ImageData(rgba,width,height),0,0);return withCredit(canvas).toDataURL("image/png");
      }finally{buffer.destroy();}
    }
    return {renderer,device,adapterInfo:{vendor:adapter.info?.vendor||null,architecture:adapter.info?.architecture||null,device:adapter.info?.device||null,description:adapter.info?.description||null,isFallbackAdapter:adapter.info?.isFallbackAdapter??adapter.isFallbackAdapter??null},
    async setLive(scene,camera,samples=64){liveScene=scene;liveCamera=camera;if(tracer){tracer.maxSamples=samples;await tracer.setScene(scene,camera);}},
    async tick(camera){if(lost)throw Error(lost);if(denoiseError)throw denoiseError;if(tracer){if(camera)tracer.updateCamera();tracer.renderSample();}else await renderer.renderAsync(liveScene,liveCamera);await device.queue.onSubmittedWorkDone();},
    async render(scene,camera,{samples=64,signal,timeout=180000}={}) {
      if(lost)throw Error(lost);
      device.pushErrorScope("out-of-memory");device.pushErrorScope("validation");
      let failure,dataURL;
      const watchdog=setTimeout(()=>{lost="Quality render timed out; reduce size/samples";device.destroy();},timeout);
      try {
        if(tracer){
          tracer.maxSamples=samples;await tracer.setScene(scene,camera);tracer.reset();
          const start=performance.now();
          while(true){
            if(signal?.aborted)throw Error("Render cancelled");
            if(lost)throw Error(lost);if(denoiseError)throw denoiseError;
            if(performance.now()-start>timeout)throw Error("Quality render timed out; reduce size/samples");
            tracer.renderSample();await device.queue.onSubmittedWorkDone();
            const frameError=await device.popErrorScope();device.pushErrorScope("validation");if(frameError)throw Error(frameError.message);
            const counts=await tracer.getSampleCountsAsync();if(counts.finished>=1 && (!denoiser || denoiser.complete))break;
            await new Promise(resolve=>requestAnimationFrame(resolve));
          }
          // The final count readback must reach the presentation state (fade/FSR) before capture.
          tracer.renderSample();tracer.renderTo();dataURL=await capture();
        }else{renderer.render(scene,camera);dataURL=await capture();}
      }catch(e){failure=e;}
      let validation,oom;
      try{validation=await device.popErrorScope();oom=await device.popErrorScope();}catch(e){failure ||= e;}finally{clearTimeout(watchdog);}
      if(failure||validation||oom||lost)throw failure||Error(validation?.message||oom?.message||lost);
      return dataURL;
    },dispose};
  }catch(e){dispose();throw e;}
}
