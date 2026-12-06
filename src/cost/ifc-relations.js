// Preserve explicit IFC spatial and system relationships. No geometric room guessing for imported IFC.
export function applyHandoverRelations(elements, { spatial = [], boundaries = [], aggregates = [], groups = [] } = {}) {
  const spaces=new Set([...elements.values()].filter(e=>e.ifcClass==='IfcSpace').map(e=>e.id));
  const refs=new Map(), add=(id,space)=>{if(!refs.has(id))refs.set(id,new Set());refs.get(id).add(space);};
  for(const r of spatial)if(spaces.has(r.parent))for(const id of r.children)add(id,r.parent);
  for(const r of boundaries)if(spaces.has(r.space))add(r.element,r.space);
  for(let pass=0;pass<elements.size;pass++){let changed=false;for(const r of aggregates)for(const space of refs.get(r.parent)||[])for(const child of r.children){if(!refs.get(child)?.has(space)){add(child,space);changed=true;}}if(!changed)break;}
  for(const e of elements.values())e.spaceRefs=[...(refs.get(e.id)||[])].sort((a,b)=>String(a).localeCompare(String(b)));
  const byId=new Map(groups.map(g=>[g.id,g]));
  for(const group of groups){if(!/Ifc(Distribution)?System|IfcDistributionCircuit/.test(group.ifcClass))continue;
    const visited=new Set(),walk=id=>{if(visited.has(id))return;visited.add(id);const nested=byId.get(id);if(nested)for(const child of nested.children)walk(child);const e=elements.get(id);if(e){e.systems ||= [];if(!e.systems.some(s=>s.id===group.id))e.systems.push({id:group.id,name:group.name,globalId:group.globalId,ifcClass:group.ifcClass,category:group.category,description:group.description});}};
    for(const id of group.children)walk(id);
  }
}
