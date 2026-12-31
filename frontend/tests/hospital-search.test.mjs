import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const exports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL("../src/lib/hospital-search.ts", import.meta.url),"utf8"), {
  compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
}).outputText,{exports});
const {hospitalNameMatcher: match} = exports;
test("initials match consecutive syllables anywhere in a hospital name",()=>{
  for(const q of ["ㅇㄷ","ㄷㅂ","ㅇㄷㅂㅇ"," ㅇ ㄷ "])assert.ok(match(q)("일등 병원"));
  assert.ok(match("ㄲㅊ")("서울까치의원"));
  assert.ok(!match("ㅇㅂ")("일등병원"));
  assert.ok(!match("ㅇㄸ")("일등병원"));
});
test("normal substring, Latin case, literals and clearing work",()=>{
  assert.ok(match("일등")("일등병원"));
  assert.ok(match("s신경1")("S신경1"));
  assert.ok(match(" ")("일등병원"));
  assert.ok(!match(".*")("일등병원"));
});
test("Dubeolsik keys match Korean initials while preserving literal English names",()=>{
  for (const query of ["ㅂㄹㅅㄹ", "qftf", "qf tf", "qㄹtf"]) assert.ok(match(query)("바른사랑"));
  assert.ok(match("Rc")("서울까치의원"));
  assert.ok(match("QFTF")("Qftf Clinic"));
  assert.ok(!match("qftf")("바른서울"));
  assert.ok(!match("qk")("바른사랑"));
});
