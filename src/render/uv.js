// Triangle-space semantic face selectors and explicit/derived UV provenance.
export function faceOf(normal) {
  const [x,y,z]=normal, ax=Math.abs(x),ay=Math.abs(y),az=Math.abs(z);
  return ay>=ax&&ay>=az?(y>=0?"top":"bottom"):ax>=az?(x>=0?"east":"west"):(z>=0?"south":"north");
}
export function projectUV(position,normal,{projection="box",scale=[1,1],offset=[0,0],rotation=0}={},existing) {
  let u,v;
  if(projection==="existing"&&existing){[u,v]=existing;}
  else if(projection==="planar"){u=position[0];v=-position[2];}
  else {const face=faceOf(normal);[u,v]=["top","bottom"].includes(face)?[position[0],-position[2]]:["east","west"].includes(face)?[-position[2],position[1]]:[position[0],position[1]];}
  const a=rotation*Math.PI/180, x=u/scale[0],y=v/scale[1];
  return [x*Math.cos(a)-y*Math.sin(a)+offset[0],x*Math.sin(a)+y*Math.cos(a)+offset[1]];
}
// Decode indexed IFC triangle UVs by source coordinates, not web-ifc vertex order.
// Ambiguous topology is refused instead of silently assigning incorrect UVs.
export function indexedUV({positions,index,sourcePoints,coordIndex,texCoords,texCoordIndex,tolerance=1e-5}) {
  if(coordIndex.length!==texCoordIndex.length)throw Error("IFC UV face count mismatch");
  const key=p=>p.map(v=>Math.round(v/tolerance)).join(",");
  const faces=new Map();
  coordIndex.forEach((face,i)=>{
    if(face.length!==3||texCoordIndex[i].length!==3)throw Error("Only triangular IFC texture maps supported");
    const map=new Map(face.map((v,k)=>{
      const p=sourcePoints[v-1],uv=texCoords[texCoordIndex[i][k]-1];
      if(!p||!uv||uv.length!==2||!uv.every(Number.isFinite))throw Error("Invalid IFC UV index");
      return [key(p),uv];
    }));
    const signature=[...map.keys()].sort().join("|");
    if(faces.has(signature))throw Error("Ambiguous duplicate IFC face");
    faces.set(signature,map);
  });
  const expandedPositions=[],uv=[];
  for(let i=0;i<index.length;i+=3){
    const ps=[0,1,2].map(k=>Array.from(positions.slice(index[i+k]*3,index[i+k]*3+3)));
    const map=faces.get(ps.map(key).sort().join("|"));if(!map)throw Error("IFC texture topology does not match tessellation");
    for(const p of ps){expandedPositions.push(...p);const t=map.get(key(p));if(!t)throw Error("IFC UV vertex mismatch");uv.push(...t);}
  }
  return {positions:new Float32Array(expandedPositions),uv:new Float32Array(uv),source:"ifc-explicit"};
}
