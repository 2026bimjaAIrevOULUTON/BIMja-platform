// Geometry for ordinary authored elements, in model mm/Z-up. Hosted openings remain voids.
import { solidOf, massSolid } from "../author/solids.js";
import { dist, norm, sub, add, mul, perp } from "../author/geom.js";
export function clashSolids(model,e) {
  if(e.kind==="mass")return e.shape==="group"?e.parts.map(p=>solidOf({kind:"mass",...p})):[solidOf(e)];
  if(e.kind==="wall"){
    const dir=norm(sub(e.b,e.a)),side=mul(perp(dir),model.type("wall",e.type).thickness/2),H=model.wallHeight(e);
    const {ea,eb}=model.wallExtents(e),parts=[];
    const piece=(from,to,base,top)=>{
      if(to-from<1||top-base<1)return;
      const a=add(e.a,mul(dir,from)),b=add(e.a,mul(dir,to));
      parts.push(massSolid({outline:[add(a,side),add(b,side),sub(b,side),sub(a,side)],base,height:top-base}));
    };
    let cursor=-ea;
    for(const s of model.hosted(e.id).map(o=>model.openingSpan(o)).sort((a,b)=>a.from-b.from)){
      piece(cursor,s.from,0,H);piece(s.from,s.to,0,s.sill);piece(s.from,s.to,s.sill+s.height,H);cursor=s.to;
    }
    piece(cursor,dist(e.a,e.b)+eb,0,H);return parts;
  }
  if(e.kind==="floor"||e.kind==="roof"){
    const thickness=model.type(e.kind,e.type).thickness;
    let outline=e.boundary;
    if(e.kind==="roof"&&e.overhang)outline=outline.map((p,i)=>{
      const n1=mul(perp(norm(sub(p,outline[(i-1+outline.length)%outline.length]))),-1),n2=mul(perp(norm(sub(outline[(i+1)%outline.length],p))),-1);
      const bis=norm(add(n1,n2)),c=bis[0]*n1[0]+bis[1]*n1[1]||1;
      return add(p,mul(bis,e.overhang/Math.max(c,0.3)));
    });
    return [massSolid({outline,base:e.kind==="floor"?(e.offset||0)-thickness:0,height:thickness})];
  }
  return [];
}
