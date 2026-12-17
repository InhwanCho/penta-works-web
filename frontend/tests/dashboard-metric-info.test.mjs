import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = name => fs.readFileSync(new URL("../src/components/dashboard/"+name, import.meta.url),"utf8");
const api = {};
vm.runInNewContext(ts.transpileModule(read("metric-series.ts"), {
  compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020}
}).outputText,{exports:api});

test("metric detail uses the workspace drawer without timed dismissal",()=>{
  const src = read("dashboard-metric-info.tsx");
  assert.match(src, /<WorkspaceDrawer/);
  assert.match(src, /dashboard\/metrics\//);
  assert.doesNotMatch(src, /setTimeout|setInterval/);
});
test("only helium metrics have lower bounds",()=>{
  const policy = {tolerance:50,pressureCritical:2.5,gradientCritical:28};
  for(const key of ["actemp","achumi","gctemp","cctemp","ccflow"])
    assert.equal(api.limits(key,12,policy).lower,null);
  assert.equal(api.limits("hepres",1,policy).lower,.5);
  assert.equal(api.limits("heleve",60,policy).upper,90);
  assert.equal(api.limits("gctemp",-2,policy).upper,-1);
  assert.equal(api.limits("hepres",null,policy).critical,2.5);
});
test("period, missing samples and collection gaps are respected",()=>{
  const points = [90,1,null,2,3,4].map((value,i)=>({time:[1,10,11,12,13,15][i]*api.hour,value}));
  const series = {until:15*api.hour,points};
  assert.equal(api.stats(points,9*api.hour),"1 ~ 4");
  assert.equal(api.plot(series,6,60,[]).paths.length,3);
  assert.equal(api.plot(series,24,60,[]).paths.length,4);
  assert.equal(api.plot({...series,points:[]},6,60,[]),null);
  assert.equal(api.stamp("2026-12-16T23:00:00Z"),"12.17 08:00");
});
