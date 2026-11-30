import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function provider(controlled=true,path='/',search='') {
 const listeners=new Map(),events=new Map(),destinations=[];let reloads=0,cleanup;
 const exports={};const source=ts.transpileModule(fs.readFileSync(new URL('../src/components/provider/pwa-provider.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(source,{exports,Date,process:{env:{NODE_ENV:'production'}},navigator:{serviceWorker:{controller:controlled?{}:null,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)}},document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}},window:{location:{pathname:path,search,reload:()=>reloads++,assign:href=>destinations.push(href)},addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),setTimeout:()=>1,setInterval:()=>2,clearTimeout(){},clearInterval(){}},require:name=>name==='react'?{useEffect:fn=>cleanup=fn()}:{usePathname:()=>path}});
 exports.default();return {listeners,events,destinations,reloads:()=>reloads,cleanup:()=>cleanup?.()};
}
test('worker changes preserve the active page and update checks are cleaned up',()=>{
 for(const controlled of [true,false]){
  const h=provider(controlled);
  assert.ok(h.events.has('pageshow'));
  h.listeners.get('controllerchange')?.();
  assert.deepEqual(h.destinations,[]);
  assert.equal(h.reloads(),0);
  h.cleanup();
  assert.equal(h.events.size,0);
 }
});
test('invitation and reset forms skip update checks',()=>{
 for(const path of ['/accept-invite','/reset-password'])assert.equal(provider(true,path).events.size,0);
});
