import { indexedUV } from "./uv.js";
const val=x=>x&&typeof x==="object"&&"value" in x?x.value:x;
const nested=x=>Array.isArray(x)?x.map(nested):val(x);
export function extractIfcUV(api,modelID,webifc,meshes) {
  const diagnostics=[];
  const code=webifc.IFCINDEXEDTRIANGLETEXTUREMAP;
  if(!code)return [{status:"unsupported",reason:"Parser does not expose indexed triangle texture maps"}];
  const ids=api.GetLineIDsWithType(modelID,code);
  const maps=new Map();
  for(let i=0;i<ids.size();i++){
    const mapId=ids.get(i);
    try{
      const map=api.GetLine(modelID,mapId),target=val(map.MappedTo);
      const face=api.GetLine(modelID,target),coordinates=api.GetLine(modelID,val(face.Coordinates)),texture=api.GetLine(modelID,val(map.TexCoords));
      const entry={mapId,target,sourcePoints:nested(coordinates.CoordList),coordIndex:nested(face.CoordIndex),
        texCoords:nested(texture.TexCoordsList),texCoordIndex:nested(map.TexCoordIndex)};
      if(maps.has(target))maps.set(target,null);else maps.set(target,entry);
    }catch(error){diagnostics.push({mapId,status:"unsupported",reason:error.message});}
  }
  const used=new Set();
  for(const mesh of meshes)for(const g of mesh.geometries){
    const entry=maps.get(g.geometryExpressID);if(!entry)continue;used.add(entry.target);
    let result;
    for(const scale of [1,0.001,1000]){
      try{result=indexedUV({...entry,positions:g.positions,index:g.index,sourcePoints:entry.sourcePoints.map(p=>p.map(v=>v*scale))});break;}catch{}
    }
    if(!result){diagnostics.push({elementId:mesh.expressID,mapId:entry.mapId,status:"unsupported",reason:"Texture topology does not match web-ifc tessellation; no UVs guessed"});continue;}
    const normals=new Float32Array(g.index.length*3);
    for(let i=0;i<g.index.length;i++)normals.set(g.normals.slice(g.index[i]*3,g.index[i]*3+3),i*3);
    g.positions=result.positions;g.normals=normals;g.uv=result.uv;g.index=Uint32Array.from({length:g.positions.length/3},(_,i)=>i);
    g.uvSource="ifc-explicit";
    diagnostics.push({elementId:mesh.expressID,mapId:entry.mapId,status:"mapped",source:"ifc-explicit"});
  }
  for(const [target,entry]of maps)if(!used.has(target))diagnostics.push({mapId:entry?.mapId,target,status:"unsupported",reason:entry?"IFC representation ID not exposed by tessellator":"Multiple texture maps need an explicit UV channel selection"});
  return diagnostics;
}
