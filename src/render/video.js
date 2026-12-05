// Minimal single-track WebM muxer for deterministic WebCodecs VP9 output.
// One cluster per frame avoids signed 16-bit timecode overflow on long sequences.
const bytes=(...xs)=>{const out=new Uint8Array(xs.reduce((n,x)=>n+x.length,0));let p=0;for(const x of xs){out.set(x,p);p+=x.length;}return out;};
const hex=n=>Uint8Array.from(n.match(/../g).map(x=>parseInt(x,16)));
const uint=n=>{const a=[];do{a.unshift(n%256);n=Math.floor(n/256);}while(n);return Uint8Array.from(a);};
const size=n=>{for(let len=1;len<=8;len++)if(n<2**(7*len)-1){const a=new Uint8Array(len);for(let i=len-1;i>=0;i--){a[i]=n%256;n=Math.floor(n/256);}a[0]|=1<<(8-len);return a;}throw Error("WebM too large");};
const el=(id,value)=>bytes(hex(id),size(value.length),value),text=s=>new TextEncoder().encode(s),num=(id,n)=>el(id,uint(n));
const float=n=>{const a=new Uint8Array(8);new DataView(a.buffer).setFloat64(0,n);return a;};
export function muxWebM(chunks,{width,height,fps}){
  const header=el("1a45dfa3",bytes(num("4286",1),num("42f7",1),num("42f2",4),num("42f3",8),el("4282",text("webm")),num("4287",4),num("4285",2)));
  const info=el("1549a966",bytes(num("2ad7b1",1000000),el("4d80",text("BIMja")),el("5741",text("BIMja")),el("4489",float(chunks.length*1000/fps))));
  const track=el("1654ae6b",el("ae",bytes(num("d7",1),num("73c5",1),num("83",1),el("86",text("V_VP9")),num("23e383",Math.round(1e9/fps)),el("e0",bytes(num("b0",width),num("ba",height))))));
  const clusters=chunks.map(c=>el("1f43b675",bytes(num("e7",Math.round(c.timestamp/1000)),el("a3",bytes(new Uint8Array([0x81,0,0,c.key?0x80:0]),c.data)))));
  return bytes(header,el("18538067",bytes(info,track,...clusters)));
}
export function videoRuntimeReason(){
  const ua=globalThis.navigator?.userAgent||"";
  if(/AppleWebKit/.test(ua)&&!/(Chrome|Chromium|Edg|OPR)/.test(ua))return "VP9 WebCodecs is disabled on WebKit pending device validation after a native Linux codec-probe crash; PNG frames remain available";
  return !globalThis.VideoEncoder?"WebCodecs unavailable; PNG frames retained":null;
}
export async function createVideo({width,height,fps}){
  const reason=videoRuntimeReason();if(reason)throw Error(reason);
  const config={codec:"vp09.00.10.08",width,height,framerate:fps,bitrate:Math.min(20000000,width*height*fps),latencyMode:"realtime"};
  if(!(await VideoEncoder.isConfigSupported(config)).supported)throw Error("VP9 encoding unsupported; PNG frames retained");
  const chunks=[];let error=null;
  const encoder=new VideoEncoder({output(chunk){const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);chunks.push({data,timestamp:chunk.timestamp,key:chunk.type==="key"});},error(e){error=e;}});
  encoder.configure(config);
  return {async add(png,index){
    if(error)throw error;
    const bitmap=await createImageBitmap(new Blob([png],{type:"image/png"}));
    const frame=new VideoFrame(bitmap,{timestamp:Math.round(index*1e6/fps),duration:Math.round(1e6/fps)});
    try{encoder.encode(frame,{keyFrame:index%Math.max(1,Math.round(fps*2))===0});await encoder.flush();if(error)throw error;}
    finally{frame.close();bitmap.close();}
  },async finish(){await encoder.flush();if(error)throw error;return muxWebM(chunks,{width,height,fps});},
  dispose(){if(encoder.state!=="closed")encoder.close();}};
}
