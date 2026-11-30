import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

test('moving between details resets drawer scroll, while data refreshes preserve it', () => {
  const exports = {}, refs = [], dependencies = [], effects = [];
  let refIndex = 0, effectIndex = 0;
  const source = ts.transpileModule(fs.readFileSync(new URL('../src/components/workspace/workspace-drawer.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(source, { exports, require(name) {
    if (name.includes('overlay-navigation')) return { isWorkspaceOverlay: href => /^\/(work(?:\/(?:new|\d+))?|schedule)(?:[?#]|$)/.test(href), openWorkspaceOverlay: href => overlays.push(href) };
    if (name.includes('use-mobile-workspace')) return { useMobileWorkspace: () => true };
    if (name === 'react') return {
      useId: () => 'title', useState: value => [value, () => {}], useEffect() {},
      useRef(value) { return refs[refIndex++] ??= { current: value }; },
      useLayoutEffect(fn, deps) {
        const index = effectIndex++;
        if (!dependencies[index] || deps.some((value, i) => value !== dependencies[index][i])) effects.push(fn);
        dependencies[index] = deps;
      },
    };
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
    return {};
  } });
  const dialog = { scrollTop: 120, scrollLeft: 5 }, content = { scrollTop: 500, scrollLeft: 10 };
  function render(scrollKey) {
    refIndex = effectIndex = 0;
    const tree = exports.default({ title: '상세', scrollKey, onClose() {} });
    tree.props.ref.current = dialog;
    tree.props.children[2].props.ref.current = content;
    effects.splice(0).forEach(fn => fn());
  }
  render('/work/42');
  assert.equal(content.scrollTop, 0);
  content.scrollTop = 700;
  render('/work/42');
  assert.equal(content.scrollTop, 700);
  render('/sites/11');
  for (const node of [dialog, content]) {
    assert.equal(node.scrollTop, 0);
    assert.equal(node.scrollLeft, 0);
  }
});

function harness(mobile = true) {
  let maximized = false;
  const exports = {}, effects = [], overlays = [];
  const document = { body: { style: { overflow: 'auto' } }, activeElement: null };
  class Element { closest() { return null; } }
  const source = ts.transpileModule(fs.readFileSync(new URL('../src/components/workspace/workspace-drawer.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(source, { exports, document, window: {}, Element, HTMLElement: Element, require(name) {
    if (name.includes('overlay-navigation')) return { isWorkspaceOverlay: href => /^\/(work(?:\/(?:new|\d+))?|schedule)(?:[?#]|$)/.test(href), openWorkspaceOverlay: href => overlays.push(href) };
    if (name.includes('use-mobile-workspace')) return { useMobileWorkspace: () => mobile };
    if (name === 'react') return {
      useId: () => 'title', useRef: value => ({ current: value }), useState: value => typeof value === "boolean" ? [maximized, update => { maximized = typeof update === "function" ? update(maximized) : update; }] : [value, () => {}], useEffect: fn => effects.push(fn), useLayoutEffect: fn => effects.push(fn),
    };
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
    return {};
  } });
  function mount(withContent = false) {
    let closes = 0;
    const opened = [];
    const tree = exports.default({ title: '날짜', children: null, onClose: () => closes++, onOpenDetail: href => opened.push(href) });
    const dialog = { showModal() {}, close() {}, focus() {}, getBoundingClientRect: () => ({ top: 300, left: 0, right: 390, bottom: 844 }) };
    tree.props.ref.current = dialog;
    const listeners = new Map();
    const content = { scrollTop: 0, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
    if (withContent) tree.props.children[2].props.ref.current = content;
    const cleanups = effects.splice(0).map(fn => fn());
    const cleanup = () => cleanups.forEach(fn => fn?.());
    return { tree, dialog, content, listeners, cleanup, opened, count: () => closes };
  }
  return { mount, document, Element, overlays };
}
test('stacked drawers retain scroll lock until all close, including parent-first route cleanup', () => {
  for (const parentFirst of [false, true]) {
    const h = harness(), parent = h.mount(), child = h.mount();
    (parentFirst ? parent : child).cleanup();
    assert.equal(h.document.body.style.overflow, 'hidden');
    (parentFirst ? child : parent).cleanup();
    assert.equal(h.document.body.style.overflow, 'auto');
  }
});
test('downward drag dismisses; upward, short and cancelled gestures preserve the drawer', () => {
  const h = harness(), drawer = h.mount();
  const grip = drawer.tree.props.children[0].props;
  const event = y => ({ pointerId: 1, clientY: y, target: new h.Element(), currentTarget: { setPointerCapture() {} } });
  grip.onPointerDown(event(100)); grip.onPointerUp(event(115));
  grip.onPointerDown(event(100)); grip.onPointerUp(event(10));
  grip.onPointerDown(event(100)); grip.onPointerCancel(); grip.onPointerUp(event(220));
  assert.equal(drawer.count(), 0);
  grip.onPointerDown(event(100)); grip.onPointerUp(event(200));
  assert.equal(drawer.count(), 1);
  drawer.cleanup();
});
test('backdrop and Escape close while clicks inside the drawer do not', () => {
  const h = harness(), drawer = h.mount(), props = drawer.tree.props;
  const click = (x, y) => {
    const event = { button: 0, target: drawer.dialog, currentTarget: drawer.dialog, clientX: x, clientY: y };
    props.onPointerDownCapture(event); props.onClick(event);
  };
  click(20, 400); assert.equal(drawer.count(), 0);
  click(20, 200); assert.equal(drawer.count(), 1);
  props.onCancel({ target: {}, currentTarget: drawer.dialog }); assert.equal(drawer.count(), 1);
  props.onCancel({ target: drawer.dialog, currentTarget: drawer.dialog, preventDefault() {}, stopPropagation() {} }); assert.equal(drawer.count(), 2);
  drawer.cleanup();
});
test('workspace links open stacked overlays while site details and modified clicks navigate', () => {
  const h = harness(), drawer = h.mount();
  const click = (href, extra = {}) => {
    const target = new h.Element();
    target.closest = () => ({ getAttribute: () => href });
    let prevented = false;
    drawer.tree.props.children[2].props.onClickCapture({ button: 0, target, preventDefault() { prevented = true; }, stopPropagation() {}, ...extra });
    return prevented;
  };
  assert.equal(click('/work/7'), true);
  assert.equal(click('/sites/001#inspection-plan'), false);
  assert.equal(click('/schedule?date=2026-10-26#schedule-1'), true);
  assert.equal(click('/work/new?date=2026-10-26'), true);
  assert.equal(click('/schedule?date=2026-10-26&edit=1'), true);
  assert.equal(click('/work/7', { ctrlKey: true }), false);
  assert.equal(drawer.opened.length, 0);
  assert.equal(h.overlays.length, 4);
  drawer.cleanup();
});

test('desktop keeps centered dialogs and stacked overlays without drag dismissal', () => {
  const h = harness(false), drawer = h.mount();
  assert.match(drawer.tree.props.className, /workspace-desktop-dialog/);
  assert.doesNotMatch(drawer.tree.props.className, / workspace-drawer /);
  const grip = drawer.tree.props.children[0].props;
  const event = y => ({ pointerId: 1, clientY: y, target: new h.Element(), currentTarget: { setPointerCapture() {} } });
  grip.onPointerDown(event(100)); grip.onPointerUp(event(220));
  assert.equal(drawer.count(), 0);
  const target = new h.Element(); target.closest = () => ({ getAttribute: () => '/work/7' });
  drawer.tree.props.children[2].props.onClickCapture({ button: 0, target, preventDefault() {}, stopPropagation() {} });
  assert.equal(drawer.opened.length, 0);
  assert.equal(h.overlays.length, 1);
  drawer.cleanup();
});

test('mobile dismissal accepts a gentle 40px drag or a short fast downward flick', () => {
 const h = harness(), drawer = h.mount(), grip = drawer.tree.props.children[0].props;
 const event = (y, at) => ({ pointerId: 1, clientY: y, timeStamp: at, target: new h.Element(), currentTarget: { setPointerCapture() {} } });
 grip.onPointerDown(event(100,0)); grip.onPointerUp(event(139,500)); assert.equal(drawer.count(),0);
 grip.onPointerDown(event(100,1000)); grip.onPointerUp(event(140,1800)); assert.equal(drawer.count(),1);
 grip.onPointerDown(event(100,2000)); grip.onPointerUp(event(120,2030)); assert.equal(drawer.count(),2);
 grip.onPointerDown(event(100,3000)); grip.onPointerUp(event(110,3010)); assert.equal(drawer.count(),2);
 grip.onPointerDown(event(100,4000)); grip.onPointerUp(event(80,4020)); assert.equal(drawer.count(),2);
 drawer.cleanup();
});

test('the mobile body supports downward pull dismissal while preserving scrolling and controls', () => {
 const h = harness(), drawer = h.mount(true);
 const target = new h.Element(); target.parentElement = drawer.content;
 let prevented = 0;
 const event = (x,y,at) => ({target,timeStamp:at,cancelable:true,touches:[{identifier:1,clientX:x,clientY:y}],changedTouches:[{identifier:1,clientX:x,clientY:y}],preventDefault(){prevented++;}});
 const emit = (name,...args) => drawer.listeners.get(name)?.(...args);
 emit('touchstart',event(30,400,0));emit('touchmove',event(31,450,300));emit('touchend',event(31,450,500));
 assert.equal(drawer.count(),1);assert.equal(prevented,1);
 let clickBlocked=false;
 drawer.tree.props.children[2].props.onClickCapture({preventDefault(){clickBlocked=true;},stopPropagation(){}});
 assert.equal(clickBlocked,true);
 drawer.content.scrollTop=80;
 emit('touchstart',event(30,400,1000));emit('touchmove',event(30,480,1200));emit('touchend',event(30,480,1400));
 assert.equal(drawer.count(),1);
 drawer.content.scrollTop=0;
 emit('touchstart',event(30,400,2000));emit('touchmove',event(100,410,2200));emit('touchend',event(100,410,2400));
 assert.equal(drawer.count(),1);
 target.closest=()=>({});
 emit('touchstart',event(30,400,3000));emit('touchmove',event(30,480,3200));emit('touchend',event(30,480,3400));
 assert.equal(drawer.count(),1);
 drawer.cleanup();assert.equal(drawer.listeners.size,0);
});


test('desktop only dismisses clicks that start and finish outside the modal', () => {
  const h = harness(false), drawer = h.mount(), props = drawer.tree.props;
  const event = (y, extra = {}) => ({ button: 0, target: drawer.dialog, currentTarget: drawer.dialog, clientX: 20, clientY: y, ...extra });
  // Native dialog retargets an inside-to-outside drag click to the dialog itself.
  props.onPointerDownCapture(event(400, { target: new h.Element() })); props.onClick(event(200));
  assert.equal(drawer.count(), 0);
  props.onPointerDownCapture(event(400)); props.onClick(event(200));
  assert.equal(drawer.count(), 0);
  props.onPointerDownCapture(event(200)); props.onClick(event(400));
  assert.equal(drawer.count(), 0);
  props.onPointerDownCapture(event(200)); props.onPointerCancelCapture(); props.onClick(event(200));
  assert.equal(drawer.count(), 0);
  props.onPointerDownCapture(event(200, { button: 2 })); props.onClick(event(200));
  assert.equal(drawer.count(), 0);
  props.onPointerDownCapture(event(200)); props.onClick(event(200));
  assert.equal(drawer.count(), 1);
  props.onClick(event(200)); assert.equal(drawer.count(), 1);
  props.onCancel({ target: drawer.dialog, currentTarget: drawer.dialog, preventDefault() {}, stopPropagation() {} }); assert.equal(drawer.count(), 2);
  drawer.tree.props.children[1].props.children.at(-1).props.onClick();
  assert.equal(drawer.count(), 3);
  drawer.cleanup();
});

test('mobile maximize button sits before close, toggles full viewport mode and disables swipe dismissal', () => {
  const h = harness(), drawer = h.mount();
  const maximize = drawer.tree.props.children[1].props.children.at(-2);
  assert.equal(maximize.props['aria-label'], '화면 최대화');
  assert.equal(maximize.props['aria-pressed'], false);
  maximize.props.onClick(); drawer.cleanup();
  const full = h.mount(true);
  assert.match(full.tree.props.className, /workspace-drawer-maximized/);
  const restore = full.tree.props.children[1].props.children.at(-2);
  assert.equal(restore.props['aria-label'], '화면 축소');
  assert.equal(restore.props['aria-pressed'], true);
  assert.equal(full.listeners.size, 0);
  const grip = full.tree.props.children[0].props;
  const event = y => ({ pointerId: 1, clientY: y, target: new h.Element(), currentTarget: { setPointerCapture() {} } });
  grip.onPointerDown(event(100)); grip.onPointerUp(event(220));
  assert.equal(full.count(), 0);
  restore.props.onClick(); full.cleanup();
  const restored = h.mount();
  assert.doesNotMatch(restored.tree.props.className, /workspace-drawer-maximized/);
  restored.cleanup();
  const desktop = harness(false).mount();
  assert.equal(desktop.tree.props.children[1].props.children.at(-2), false);
  desktop.cleanup();
});
