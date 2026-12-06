// Disposable-device checks; never destroy the live viewer's renderer/device.
import {Scene,PerspectiveCamera,Mesh,BoxGeometry,MeshStandardMaterial,DirectionalLight,AmbientLight,Color} from 'three/webgpu';
import {createQuality} from './quality.js';
const pixels=async url=>{
 const bitmap=await createImageBitmap(await(await fetch(url)).blob()),c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;
 const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();const data=ctx.getImageData(0,0,c.width,c.height).data,colors=new Set();let warm=0,opaque=0;
 for(let i=0;i<data.length;i+=4){const [r,g,b,a]=data.slice(i,i+4);colors.add(`${r},${g},${b}`);if(a>240)opaque++;if(r>25&&r>g*1.3&&r>b*1.3)warm++;}
 const total=c.width*c.height,stats={width:c.width,height:c.height,distinctColors:colors.size,warmFraction:warm/total,opaqueFraction:opaque/total};
 // A flat-shaded cube can legitimately have few distinct colors. Require both the
 // orange model and background, not an arbitrary anti-aliasing/color-count score.
 if(colors.size<3||stats.warmFraction<0.05||stats.warmFraction>0.9||stats.opaqueFraction<0.9)throw Error('GPU fixture lacks expected cube/background pixels: '+JSON.stringify(stats));
 return stats;
};
export async function qualifyGPU(effects={}){
 const report={schema:'bimja-device-check@1',timestamp:new Date().toISOString(),userAgent:navigator.userAgent,hardwareAttested:false,scope:'Synthetic smoke checks only; project visual acceptance and physical-device identification still required',checks:[]};
 const scene=new Scene();scene.background=new Color('#101010');const geometry=new BoxGeometry(),material=new MeshStandardMaterial({color:'#cc4400',roughness:0.4});scene.add(new Mesh(geometry,material),new AmbientLight(0xffffff,1));const light=new DirectionalLight(0xffffff,3);light.position.set(2,3,4);scene.add(light);const camera=new PerspectiveCamera(45,1,0.1,100);camera.position.set(2,1.5,3);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 let q;
 try{
  for(const mode of ['webgpu','quality']){
   const start=performance.now();try{q=await createQuality({width:mode==="webgpu"?65:64,height:64,mode});report.adapter=q.adapterInfo;const image=await q.render(scene,camera,{samples:4,timeout:60000});report.checks.push({name:mode,status:'passed',milliseconds:performance.now()-start,...await pixels(image)});}catch(e){report.checks.push({name:mode,status:'failed',reason:e.message});}finally{q?.dispose();q=null;}
  }
  const selected=effects.denoise==='oidn'||effects.upscaler==='fsr';
  if(selected){const start=performance.now();try{q=await createQuality({width:64,height:64,mode:'quality',effects});const image=await q.render(scene,camera,{samples:4,timeout:120000});report.checks.push({name:'selected-effects',effects:{denoise:effects.denoise,upscaler:effects.upscaler},status:'passed',milliseconds:performance.now()-start,...await pixels(image)});}catch(e){report.checks.push({name:'selected-effects',status:'failed',reason:e.message});}finally{q?.dispose();q=null;}}
  else report.checks.push({name:'selected-effects',status:'not-run',reason:'Enable OIDN with local weights and/or FSR to test those paths'});
  try{let loss;const observed=new Promise(resolve=>loss=resolve);q=await createQuality({width:64,height:64,mode:'webgpu',onLoss:loss});q.device.destroy();let timer;try{await Promise.race([observed,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('No device-loss event')),5000))]);}finally{clearTimeout(timer);}let refused=false;try{await q.render(scene,camera);}catch{refused=true;}if(!refused)throw Error('Lost device accepted a render');report.checks.push({name:'device-loss-refusal',status:'passed'});}catch(e){report.checks.push({name:'device-loss-refusal',status:'failed',reason:e.message});}finally{q?.dispose();q=null;}
 }finally{geometry.dispose();material.dispose();}
 report.status=report.checks.some(c=>c.status==='failed')?'failed':report.checks.some(c=>c.status==='not-run')?'partial':'passed';return report;
}
