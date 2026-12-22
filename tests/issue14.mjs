import { fileURLToPath } from "node:url";
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {cobieSheets, authoredSpaceOf} from '../src/cost/cost.js';
import {applyHandoverRelations} from '../src/cost/ifc-relations.js';
import {Bus} from '../src/core/bus.js';import {installCore} from '../src/core/handlers.js';
import {authoredRecords} from '../src/author/records.js';
import {exportIFC} from '../src/author/ifc-export.js';import {createApi,openModel} from '../src/ifc.js';
import {toPDF} from '../src/docs/render.js';
const records=new Map([
 [1,{id:1,globalId:'room1',ifcClass:'IfcSpace',name:'Plant',storey:'L1'}],
 [2,{id:2,globalId:'room2',ifcClass:'IfcSpace',name:'Plant',storey:'L2'}],
 [3,{id:3,ifcClass:'IfcPump',name:'Pump',type:'Pump type',storey:'L1'}],
 [4,{id:4,ifcClass:'IfcPump',name:'Pump',type:'Pump type',storey:'L2'}],
 [5,{id:5,ifcClass:'IfcPump',name:'Pump (2)',type:'Pump type',storey:'L2'}]
]);
applyHandoverRelations(records,{spatial:[{parent:1,children:[3]},{parent:2,children:[4]}],groups:[{id:10,ifcClass:'IfcDistributionSystem',name:'CHW',children:[3,4]}]});
let rows=cobieSheets(records,{});
assert.deepEqual(rows.Component.map(r=>r[0]),['Pump','Pump (2)','Pump (2) (2)']);
assert.deepEqual(rows.Component.map(r=>r[4]),['Plant','Plant (2)','n/a']);
assert.equal(rows.System[0][4],'Pump,Pump (2)');assert.equal(rows.Issue.length,2);
assert.equal(rows.Issue[0][8],'Pump (2) (2)');
rows=cobieSheets(records,{assets:{5:{space:'room2',system:'Domestic water'}}});assert.equal(rows.Issue.length,0);assert.equal(rows.System.length,2);
assert.equal(cobieSheets(records,{assets:{5:{space:'2',system:'Domestic water'}}}).Component[2][4],'Plant (2)');
assert.deepEqual(rows,cobieSheets(records,{assets:{5:{space:'room2',system:'Domestic water'}}}));
// A solid whose vertices lie in a concave room can still bridge its outside notch.
const notch={id:'room',kind:'room',level:'L',boundary:[[0,0],[4000,0],[4000,4000],[3000,4000],[3000,1000],[1000,1000],[1000,4000],[0,4000]]};
const bridge={id:'pump',kind:'mass',level:'L',outline:[[500,500],[3500,500],[3500,3500],[500,3500]],height:500};
const fake={data:{elements:{pump:bridge}},elements:[notch,bridge],levelAbove:()=>null};
assert.deepEqual(authoredSpaceOf(fake)({id:'pump'}),[],'crossing a concave notch must not invent equipment containment');
// Actual authored equipment inside a room, then explicit IFC relations reopened with web-ifc.
const b=installCore(new Bus()),run=(name,args)=>{const r=b.execute({name,args,actor:'human'});assert.ok(r.ok,JSON.stringify(r));return r.data;};
run('walls',{points:[[0,0],[5000,0],[5000,5000],[0,5000]],closed:true});
run('room',{name:'Plant room',at:[2500,2500]});
const pump=run('mass',{outline:[[1000,1000],[1500,1000],[1500,1500],[1000,1500]],height:1000,ifc_class:'IfcPump',system:'CHW',name:'Pump'});
let exported=run('cobie',{format:'json'});assert.equal(exported.summary.System,1);assert.notEqual(exported.sheets.Component[0][4],'n/a');
const text=exportIFC(b.model);const space=+text.match(/#(\d+)=IFCSPACE\(/i)[1],part=+text.match(/#(\d+)=IFCPUMP\(/i)[1];const max=Math.max(...[...text.matchAll(/#(\d+)=/g)].map(m=>+m[1]));
const extra=`#${max+1}=IFCSYSTEM('0000000000000000000001',$,'CHW',$,$);\n#${max+2}=IFCRELASSIGNSTOGROUP('0000000000000000000002',$,$,$,(#${part}),$,#${max+1});\n#${max+3}=IFCRELREFERENCEDINSPATIALSTRUCTURE('0000000000000000000003',$,$,$,(#${part}),#${space});\n`;
const ifc=text.replace(/ENDSEC;\s*END-ISO-10303-21;/,extra+'ENDSEC;\nEND-ISO-10303-21;');
const api=await createApi(fileURLToPath(new URL('../node_modules/web-ifc/', import.meta.url))),m=openModel(api,new TextEncoder().encode(ifc));
rows=cobieSheets(m.index.elements,{});assert.ok(rows.System.length);const component=rows.Component.find(r=>r[0]==='Pump');assert.ok(component);assert.notEqual(component[4],'n/a');api.CloseModel(m.modelID);
fs.mkdirSync('dist-test',{recursive:true});
const pdf=toPDF([{w:210,h:297,items:[{t:'text',text:'BIMja café £ 123',at:[10,20],h:5},{t:'text',text:'Bold embedded',at:[10,30],h:5,bold:true}]}]);
fs.writeFileSync('dist-test/embedded-fonts.pdf',pdf);
const check=spawnSync('python3',['ci/pdf_fonts_check.py','dist-test/embedded-fonts.pdf'],{encoding:'utf8'});assert.equal(check.status,0,check.stderr+check.stdout);
console.log('ok issue14: embedded font streams and extraction, duplicate-safe COBie keys, system/space links, element exceptions and actual IFC relationship import');
