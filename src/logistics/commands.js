import {parseScenario,evaluate,validate,bake} from './engine.js';
import {pilot} from './pilot.js';
const fail=m=>{throw Object.assign(Error(m),{code:'bad_arg'});};
export function installLogistics(bus){
 const get=()=>bus.extra.logistics||fail('Import a logistics scenario first');
 bus.register('logistics_import',a=>{const s=parseScenario(a.demo?pilot():a.scenario);bus.extra.logistics=s;return {name:s.name,equipment:s.equipment.length,validation:validate(s)};});
 bus.register('logistics_validate',()=>validate(get()),{kind:'read'});
 bus.register('logistics_state',a=>evaluate(get(),a.time??0),{kind:'read'});
 bus.register('logistics_export',a=>({filename:'logistics-bake.json',mime:'application/json',content:JSON.stringify(a.bake===false?get():bake(get(),a.fps??30))}),{kind:'read'});
 bus.register('logistics_preview',()=>fail('Preview requires an attached browser'),{kind:'view'});
}
