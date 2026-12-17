import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync(new URL("../src/lib/relative-day.ts",import.meta.url),"utf8");
const api = {};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText, {exports:api, Date});
test("date labels preserve the original date and include the Korean weekday", () => {
  assert.equal(api.withWeekday("2026-12-14"),"2026-12-14 (월)");
  assert.equal(api.withWeekday("2026-12-20","12월 20일"),"12월 20일 (일)");
  assert.equal(api.withWeekday(null),"");
  assert.equal(api.withWeekday("미정"),"미정");
});
test("timestamps switch weekdays at midnight in Seoul", () => {
  assert.equal(api.weekdayLabel(new Date("2026-12-16T14:59:59Z")),"(수)");
  assert.equal(api.weekdayLabel(new Date("2026-12-16T15:00:00Z")),"(목)");
  assert.match(api.koreanTimestamp("2026-12-31T15:00:00Z"),/2027-01-01\s\(금\) 00:00:00/);
});
