// Local content-addressed assets. No URL resolver or render-time network downloads.
const database=()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open("bimja-render-assets",1);
  req.onupgradeneeded=()=>req.result.createObjectStore("assets");
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
export async function sha256(bytes) {
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return "sha256:"+[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
}
export async function putAsset(file) {
  if(file.size>64*1024*1024 || !file.size)throw Error("Asset must be 1 byte to 64 MiB");
  const bytes=await file.arrayBuffer(),b=new Uint8Array(bytes);
  let mime;
  if(b[0]===137 && b[1]===80 && b[2]===78 && b[3]===71)mime="image/png";
  else if(b[0]===255 && b[1]===216 && b[2]===255)mime="image/jpeg";
  else if(new TextDecoder().decode(b.slice(0,4))==="RIFF"&&new TextDecoder().decode(b.slice(8,12))==="WEBP")mime="image/webp";
  else if(new TextDecoder().decode(b.slice(0,10)).startsWith("#?RADIANCE")||new TextDecoder().decode(b.slice(0,6))==="#?RGBE")mime="image/vnd.radiance";
  else if(b.length>=16 && b[0]===0xd7 && b[1]===0x41 && b[2]===2)mime="application/x-oidn-tza";
  else throw Error("Supported local assets: PNG, JPEG, WebP, Radiance HDR and OIDN v2 TZA weights");
  if(mime.startsWith("image/") && mime!=="image/vnd.radiance"){
    const bitmap=await createImageBitmap(new Blob([bytes],{type:mime}));
    const valid=bitmap.width<=8192&&bitmap.height<=8192;bitmap.close();
    if(!valid)throw Error("Image exceeds 8192 pixels per dimension");
  } else if(mime==="image/vnd.radiance") {
    const head=new TextDecoder().decode(b.slice(0,8192)),size=head.match(/[-+]Y\s+(\d+)\s+[-+]X\s+(\d+)/);
    if(!size || +size[1]>8192 || +size[2]>8192)throw Error("Unsupported or oversized HDR dimensions");
  }
  const hash=await sha256(bytes),db=await database();
  try{await new Promise((resolve,reject)=>{const tx=db.transaction("assets","readwrite");tx.objectStore("assets").put({bytes,mime},hash);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}finally{db.close();}
  return {hash,name:file.name,mime,bytes:bytes.byteLength,licence:"user-provided"};
}
export async function getAsset(hash) {
  if(!/^sha256:[0-9a-f]{64}$/.test(hash))throw Error("Invalid local asset reference");
  const db=await database();
  try{return await new Promise((resolve,reject)=>{const req=db.transaction("assets").objectStore("assets").get(hash);req.onsuccess=()=>req.result?resolve(req.result):reject(Error("Missing local asset "+hash+"; import the original file on this device"));req.onerror=()=>reject(req.error);});}finally{db.close();}
}
