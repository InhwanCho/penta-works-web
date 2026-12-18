import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const api={};
for(const file of ['pm-planning','visit-preparations','work-planning']){
  const source=fs.readFileSync(new URL('../src/components/workspace/'+file+'.ts',import.meta.url),'utf8');
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:api});
}
const now='2026-12-17T09:00';
function appointment(id,date,siteId='A',serviceType='PM'){
  return {id,siteId,serviceType,startAt:date+'T00:00',endAt:date+'T23:59'};
}
test('only matching linked PM replaces a deadline',()=>{
 const future=appointment(1,'2027-12-20');
 const linked={...appointment(2,'2026-12-21'),pmDue:'2026-12-18'};
 const rows=[future,linked,{...appointment(3,'2026-12-19'),targetKind:'GENERAL'}, {...appointment(4,'2026-12-22'),personalKind:'leave'},appointment(5,'2026-12-20','B','REPAIR')];
 const visits=api.hospitalVisits(rows,now);
 assert.deepEqual(Array.from(visits,r=>r.id),[1,2,5]);
 assert.deepEqual([...api.linkedPmDates(visits)],['A:2026-12-18']);
 assert.equal(api.linkedPmDates(api.hospitalVisits(rows,'2026-12-22T00:00')).size,0);
});
test('booked visit wins over calculated PM on the same day',()=>{
 const items=[{siteId:'A',done:false}];
 const auto=appointment(-1,'2026-12-19');
 const repair={...appointment(7,'2026-12-19','A','REPAIR'),startAt:'2026-12-19T10:00'};
 for(const rows of [[auto,repair],[repair,auto]])assert.deepEqual([...api.nextVisits(rows,items,now).visits.keys()],[7]);
});
test('calculated PM competes with other visits for the single checklist',()=>{
  const items=[{siteId:'A',done:false}];
  const auto=appointment(-1,'2026-12-19');
  const other=appointment(2,'2026-12-20','A','REPAIR');
  assert.deepEqual([...api.nextVisits([auto,other],items,now).visits.keys()],[-1]);
  assert.deepEqual([...api.nextVisits([appointment(-1,'2026-12-21'),other],items,now).visits.keys()],[2]);
});
test('completion supersedes an expired override and recalculates the date',()=>{
  assert.equal(api.nextDue('2026-12-17','2026-12-16',2),'2027-02-17');
});
