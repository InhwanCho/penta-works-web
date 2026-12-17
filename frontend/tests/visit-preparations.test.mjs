import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const api={};
const source=fs.readFileSync(new URL('../src/components/workspace/visit-preparations.ts',import.meta.url),'utf8');
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:api});
const now="2026-12-17T12:00";
const visit=(id,day,siteId="A")=>({id,siteId,startAt:day+"T09:00",endAt:day+"T17:00"});
const items=[{siteId:"A",done:false},{siteId:"A",done:true},{siteId:"B",done:false},{siteId:null,done:false}];
test("one nearest visit per site, independent of sort order and calendar month",()=>{
 const result=api.nextVisits([visit(9,"2027-05-12"),visit(5,"2027-02-02"),visit(3,"2027-02-02"),visit(2,"2027-02-02","B"),visit(1,"2026-12-18",null)],items,now);
 assert.deepEqual([...result.visits.keys()],[3,2]);
 assert.equal(result.visits.get(3).items.length,2);
 assert.equal(result.dates.size,1);
});
test("ongoing visits appear today only, then unfinished items move forward",()=>{
 const ongoing={...visit(1,"2026-12-16"),endAt:"2026-12-18T10:00"};
 const rows=[ongoing,visit(2,"2026-12-18")];
 assert.deepEqual([...api.nextVisits(rows,items,now).dates],["2026-12-17"]);
 assert.deepEqual([...api.nextVisits(rows,items,"2026-12-18T10:01").visits.keys()],[2]);
});
test("completed lists, non-visits and past schedules have no markers",()=>{
 const rows=[visit(1,"2026-12-16"),{...visit(2,"2026-12-18"),targetKind:"GENERAL"},visit(3,"2026-12-20","C")];
 assert.equal(api.nextVisits(rows,items,now).dates.size,0);
 assert.equal(api.nextVisits([visit(4,"2026-12-17")],[items[1]],now).dates.size,0);
});
