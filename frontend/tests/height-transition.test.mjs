import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function harness(reduced = false) {
  const exported = {}, animations = [];
  const source = ts.transpileModule(fs.readFileSync(new URL('../src/lib/height-transition.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(source, { exports: exported, window: { matchMedia: () => ({ matches: reduced }) } });
  const element = { style: { overflow: 'visible', boxSizing: '' }, animate(frames, options) {
    const animation = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };
    animations.push(animation); return animation;
  } };
  return { run: exported.transitionHeight, element, animations };
}
test('height transitions restore original styles after finishing or interruption', () => {
  const h = harness(); let finishes = 0;
  const cancel = h.run(h.element, 80, 300, () => finishes++);
  assert.equal(h.element.style.overflow, 'hidden');
  assert.equal(h.animations[0].frames[1].height, '300px');
  h.animations[0].onfinish();
  assert.equal(finishes, 1);
  assert.equal(h.element.style.overflow, 'visible');
  assert.equal(h.element.style.boxSizing, '');
  h.run(h.element, 300, 80, () => finishes++ )();
  assert.equal(finishes, 1);
  assert.equal(h.animations[1].onfinish, null);
  assert.equal(h.element.style.overflow, 'visible');
  cancel();
});
test('reduced motion, unsupported browsers and unchanged height finish immediately', () => {
  for (const kind of ['reduced', 'unsupported', 'same']) {
    const h = harness(kind === 'reduced'); let finishes = 0;
    if (kind === 'unsupported') delete h.element.animate;
    assert.equal(h.run(h.element, 80, kind === 'same' ? 80 : 300, () => finishes++), null);
    assert.equal(finishes, 1);
    assert.equal(h.animations.length, 0);
  }
});

test('six quick periods preserve Korean time and clamp calendar month ends', () => {
  const source = fs.readFileSync(new URL('../src/components/site/site-detail-client.tsx', import.meta.url), 'utf8');
  const block = source.slice(source.indexOf('const QUICK_PERIODS'), source.indexOf('type ViewMode'));
  const exported = {};
  vm.runInNewContext(ts.transpileModule(block + '\nexport { QUICK_PERIODS, quickPeriodStart };', { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: exported });
  assert.deepEqual(Array.from(exported.QUICK_PERIODS, p => p.label), ['1주','2주','3주','1달','2달','3달']);
  const end = new Date('2026-03-31T00:30:00+09:00');
  const expected = ['2026-03-23T15:30:00.000Z','2026-03-16T15:30:00.000Z','2026-03-09T15:30:00.000Z','2026-02-27T15:30:00.000Z','2026-01-30T15:30:00.000Z','2025-12-30T15:30:00.000Z'];
  exported.QUICK_PERIODS.forEach((period, index) => assert.equal(exported.quickPeriodStart(end, period).toISOString(), expected[index]));
  assert.equal(exported.quickPeriodStart(new Date('2028-03-31T00:30:00+09:00'), {months:1}).toISOString(), '2028-02-28T15:30:00.000Z');
});
