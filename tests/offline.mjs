import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const events = {};
vm.runInNewContext(readFileSync('public/sw.js','utf8'), {URL, self:{addEventListener:(name, fn)=>events[name]=fn,location:{origin:'https://bimja.test'}}});
for(const path of ['/api/projects/p/analytics/fact.csv','/api/projects/p/blobs/abcdef12','/api/me','/api/projects/p/analytics/table.json']) {
 let intercepted=false;
 events.fetch({request:{method:'GET',url:'https://bimja.test'+path},respondWith:()=>intercepted=true});
 assert.equal(intercepted,false,'private API must bypass offline caching: '+path);
}
console.log('ok offline: authenticated API responses bypass the service worker cache');
