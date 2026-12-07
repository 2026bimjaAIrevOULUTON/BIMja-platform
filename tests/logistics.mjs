import assert from 'node:assert/strict';
import {parseScenario,evaluate,validate,bake,equipmentPose} from '../src/logistics/engine.js';
import {pilot} from '../src/logistics/pilot.js';
import {Bus} from '../src/core/bus.js';
import {installCore} from '../src/core/handlers.js';
const s=parseScenario(pilot());
const expected=evaluate(s,50);for(const fps of [24,30,60]){for(let t=0;t<50;t+=1/fps)evaluate(s,t);assert.deepEqual(evaluate(s,50),expected);}evaluate(s,119);assert.deepEqual(evaluate(s,50),expected);
assert.equal(evaluate(s,0).equipment.some(e=>e.id==='EX01'),false);assert.equal(evaluate(s,21).cuts.length,0);assert.equal(evaluate(s,40).cuts.length,2);assert.equal(evaluate(s,120).ledger.balance,0);assert.equal(evaluate(s,120).ledger.bank_m3,660);assert.equal(evaluate(s,120).ledger.compacted_m3,153);assert.equal(evaluate(s,120).ledger.stock.spoil,465);
assert.deepEqual(bake(s,1).frames[50],expected);assert.throws(()=>bake(s,100));assert.throws(()=>evaluate(s,NaN));assert.throws(()=>evaluate(s,-1));
for(const mutate of [x=>x.equipment[0].size[0]=-1,x=>x.equipment[0].poses[0].joints.boom=300,x=>x.routes[0].points[1]=x.routes[0].points[0],x=>x.equipment[1].moves[0].route='missing',x=>x.equipment[1].moves[0].start=1,x=>x.terrain[0].swell=0,x=>x.zones[0].id=x.equipment[0].id]){const x=pilot();mutate(x);assert.throws(()=>parseScenario(x));}
let x=pilot();x.routes[0].width=1;assert.ok(validate(parseScenario(x)).findings.some(f=>f.rule==='road-width'));x=pilot();x.routes[0].closures=[{start:40,end:50}];assert.ok(validate(parseScenario(x)).findings.some(f=>f.rule==='closed-route'));
x=pilot();x.transactions.push({t:1,kind:'export',from:'spoil',amount:10});assert.ok(validate(parseScenario(x)).findings.some(f=>f.rule==='yard-capacity'));
// Endpoints clear, fast crossing through the middle of an emergency zone still detected.
x=pilot();x.equipment=x.equipment.filter(e=>e.id==='TR01');x.equipment[0].at=[-10,8,0];x.equipment[0].moves=[{route:'haul-out',start:40,end:60}];x.zones=[{id:'crossing',type:'emergency',start:45,end:55,min:[0,5,-1],max:[1,10,4],capacity:0}];x.terrain=[];x.transactions=[];x.loads=[];x=parseScenario(x);assert.ok(validate(x).findings.some(f=>f.rule==='zone-swept-conflict'));x.zones[0].min=[100,100,0];x.zones[0].max=[105,105,4];assert.ok(!validate(x).findings.some(f=>f.rule==='zone-swept-conflict'));
const b=installCore(new Bus());const run=(name,args={})=>b.execute({name,args,actor:'human'});assert.ok(run('logistics_import',{demo:true}).ok);assert.deepEqual(run('logistics_state',{time:50}).data,expected);assert.equal(run('logistics_validate').data.certified,false);assert.equal(JSON.parse(run('logistics_export',{fps:1}).data.content).frames.length,121);const before=JSON.stringify(b.extra.logistics);assert.equal(run('logistics_import',{scenario:{}}).ok,false);assert.equal(JSON.stringify(b.extra.logistics),before);
console.log('logistics: determinism, seeking, ledger, schema, joint limits, route closures, swept crossing, safe control, command rollback passed');

{const x=pilot();x.loads[0].end=45;assert.ok(validate(parseScenario(x)).findings.some(f=>f.rule==='loading-interlock'));x.loads[0].reach=1;assert.ok(validate(parseScenario(x)).findings.some(f=>f.rule==='loading-reach'));}
{const x=pilot();x.terrain.push({...x.terrain[0],id:'overlap'});assert.throws(()=>parseScenario(x));}

{const x={...pilot(),duration:1.05,equipment:[],routes:[],zones:[],terrain:[],transactions:[],phases:[],loads:[]};const b=bake(parseScenario(x),30);assert.equal(b.frames.length,33);assert.equal(b.frames.at(-1).time,1.05);}
