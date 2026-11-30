import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=ts.transpileModule(fs.readFileSync(new URL('../src/hooks/use-site-detail-query.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function queryFor(...args) {
 const exported={};
 vm.runInNewContext(source,{exports:exported,URLSearchParams,require:name=>name==='@tanstack/react-query'?{useQuery:query=>query}:{apiFetch:async path=>path}});
 return exported.useSiteDetailQuery(...args);
}
test('period queries retain both dates and request the fixed chart limit',async()=>{
 const from='2026-04-30T15:00:00.000Z',to='2026-10-13T00:00:00.000Z';
 const query=queryFor('001',from,to);
 const url=new URL(await query.queryFn(),'https://fixture.invalid');
 assert.equal(url.searchParams.get('from'),from);
 assert.equal(url.searchParams.get('to'),to);
 assert.equal(url.searchParams.get('take'),'100');
 assert.equal(url.searchParams.has('page'),false);
 assert.deepEqual(Array.from(query.queryKey),['siteDetail','001',100,from,to]);
});
test('latest mode requests the fixed limit without period parameters',async()=>{
 const url=new URL(await queryFor('008').queryFn(),'https://fixture.invalid');
 assert.equal(url.pathname,'/sites/008');
 assert.equal(url.search,'?take=100');
});
test('period changes preserve the same hospital data without exposing another hospital',()=>{
 const previous={site:{siteDb:'001'},rows:[{hepres:1.002}]};
 const query=queryFor('001','2026-11-01T00:00:00Z','2026-11-30T00:00:00Z');
 assert.equal(query.placeholderData(previous,{queryKey:['siteDetail','001',100,null,null]}),previous);
 assert.equal(query.placeholderData(previous,{queryKey:['siteDetail','008',100,null,null]}),undefined);
 assert.equal(query.placeholderData(previous,undefined),undefined);
 assert.equal(queryFor('008').placeholderData(previous,{queryKey:['siteDetail','001',100,null,null]}),undefined);
});
