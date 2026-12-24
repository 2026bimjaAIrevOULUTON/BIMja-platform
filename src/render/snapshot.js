import * as THREE from "three";
// Line work that belongs in a picture: the imported site plan and contours, not the grid, outlines or gizmos.
const isSiteLine=o=>{if(!o.isLine&&!o.isPoints)return false;for(let p=o;p;p=p.parent)if(p.name==="site"||p.userData.siteLine)return true;return false;};
export function hasSiteLines(scene){let found=false;scene.traverseVisible(o=>{found||=isSiteLine(o);});return found;}
/** lines: copy the site's line work too. A path tracer and the offline package take surfaces only. */
export function snapshotViewer(viewer,{includeHidden=false,lines=false}={}) {
  viewer.scene.updateMatrixWorld(true);
  const scene=new THREE.Scene();const bg=viewer.scene.background;scene.background=bg?.isTexture?bg:(bg?.clone()??null);
  scene.environment=viewer.scene.environment;
  scene.environmentIntensity=viewer.scene.environmentIntensity;scene.backgroundIntensity=viewer.scene.backgroundIntensity;
  if(viewer.scene.environmentRotation)scene.environmentRotation.copy(viewer.scene.environmentRotation);
  const geometries=[],materials=[],ids=[],geometryCache=new Map(),materialCache=new Map();
  const copyMaterial=m=>{if(!materialCache.has(m)){const copy=m.clone();if(m.clippingPlanes)copy.clippingPlanes=m.clippingPlanes.map(p=>p.clone());materials.push(copy);materialCache.set(m,copy);}return materialCache.get(m);};
  viewer.scene[includeHidden?"traverse":"traverseVisible"](o=>{
    if(o.isLight){const light=o.clone();o.getWorldPosition(light.position);if(o.target&&light.target){o.target.getWorldPosition(light.target.position);scene.add(light.target);}scene.add(light);return;}
    const line=lines&&isSiteLine(o);if(!line&&!o.isMesh||o.userData.isSpace||o.userData.batch)return;
    if(!geometryCache.has(o.geometry)){const copy=o.geometry.clone();geometryCache.set(o.geometry,copy);geometries.push(copy);}
    const geometry=geometryCache.get(o.geometry),material=Array.isArray(o.material)?o.material.map(copyMaterial):copyMaterial(o.material);
    const mesh=line?new o.constructor(geometry,material):new THREE.Mesh(geometry,material);mesh.renderOrder=o.renderOrder;mesh.matrixAutoUpdate=false;mesh.matrix.copy(o.matrixWorld);mesh.matrixWorld.copy(o.matrixWorld);
    mesh.visible=o.visible;for(let parent=o.parent;parent;parent=parent.parent)mesh.visible=mesh.visible&&parent.visible;
    mesh.userData={bimjaId:String(o.userData.authoredId??o.userData.expressID??o.userData.bimjaId??o.uuid)};mesh.name=mesh.userData.bimjaId;mesh.castShadow=o.castShadow;mesh.receiveShadow=o.receiveShadow;scene.add(mesh);
    if(line){mesh.userData.siteLine=true;return;}
    ids.push(String(o.userData.authoredId??o.userData.expressID??o.userData.bimjaId??o.uuid));
  });
  const camera=viewer.camera.clone();camera.updateMatrixWorld();
  return {scene,camera,ids,dispose(){geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}};
}
export function resourceLedger(scene,width=1280,height=720) {
  const geometries=new Set(),textures=new Set(),materials=new Set();let geometryBytes=0,textureBytes=0,triangles=0;
  scene.traverseVisible(o=>{
    if(o.userData.batch||!o.isMesh&&!isSiteLine(o))return;
    const g=o.geometry;
    if(o.isMesh)triangles+=(g.index?.count ?? g.attributes.position?.count ?? 0)/3;
    if(!geometries.has(g)){geometries.add(g);for(const a of Object.values(g.attributes))geometryBytes+=a.array.byteLength;geometryBytes+=g.index?.array.byteLength||0;}
    for(const m of [].concat(o.material)){materials.add(m);for(const value of Object.values(m)){const src=value?.isTexture?(value.source||value.image||value):null;if(src&&!textures.has(src)){textures.add(src);textureBytes+=(value.image?.width||0)*(value.image?.height||0)*4*4/3;}}}
  });
  if(scene.environment&&!textures.has(scene.environment.source||scene.environment)){textures.add(scene.environment.source||scene.environment);textureBytes+=(scene.environment.image?.width||0)*(scene.environment.image?.height||0)*16*4/3;}
  const renderTargetBytes=width*height*16*6;
  return {triangles:Math.round(triangles),geometries:geometries.size,materials:materials.size,textures:textures.size,
    geometryBytes,textureBytes:Math.ceil(textureBytes),renderTargetBytes,estimatedBytes:Math.ceil(geometryBytes*3+textureBytes+renderTargetBytes),
    note:"Conservative resource estimate, not available VRAM."};
}
