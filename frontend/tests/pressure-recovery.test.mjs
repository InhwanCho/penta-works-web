import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const source = fs.readFileSync(
  new URL("../src/lib/pressure-recovery.ts", import.meta.url),
  "utf8",
);
const analysis = {};
new Function(
  "exports",
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText,
)(analysis);
const start = Date.parse("2026-12-10T09:00:00+09:00") / 1000;
function samples(peak, end) {
  return Array.from({ length: 50 }, (_, index) => {
    const time = start + (index - 2) * 1800;
    return { time, pressure: index < 2 ? 2 : index < 20 ? peak : end };
  });
}
test("Korean morning windows preserve overshoot and rising pressure", () => {
  for (const [end, rate] of [
    [2, 100],
    [1.75, 150],
    [2.75, -50],
  ]) {
    const [row] = analysis.recoveries(samples(2.5, end), start + 86400, 7);
    assert.equal(row.date, "2026-12-10");
    assert.equal(row.rate, rate);
    assert.equal(row.delta, end - 2);
  }
});
test("small rises retain morning change and incomplete nights are excluded", () => {
  const points = samples(2.01, 2.1);
  assert.equal(analysis.recoveries(points, start + 86400, 7)[0].rate, null);
  assert.equal(analysis.recoveries(points.slice(2), start + 86400, 7).length, 0);
  assert.equal(analysis.recoveries(points, start + 86399, 7).length, 0);
});
