import test from 'node:test';
import assert from 'node:assert/strict';
import { bindFocusGestures } from '../src/lib/workout-gestures.js';

function setup(t) {
  const original = globalThis.window;
  globalThis.window = new EventTarget();
  const root = new EventTarget();
  const calls = [];
  const dispose = bindFocusGestures(root, { step: d => calls.push(d) });
  t.after(() => { dispose(); globalThis.window = original; });
  const emit = (type, x = 0, y = 0, kind = '') => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, {
      target: { value: { closest: selector => selector === 'dialog' ? null : kind === 'input' ? {} : null } },
      touches: { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] },
    });
    root.dispatchEvent(event);
    return event;
  };
  return { calls, emit, dispose };
}


test('横向滑动只切一次；纵向/输入/取消不切组', t => {
  const { calls, emit } = setup(t);
  emit('touchstart', 300, 0); assert.equal(emit('touchmove', 100, 0).defaultPrevented, true); emit('touchend');
  assert.deepEqual(calls, [1]);
  emit('touchstart', 300, 0); assert.equal(emit('touchmove', 280, 100).defaultPrevented, false); emit('touchmove', 0, 100); emit('touchend');
  emit('touchstart', 300, 0, 'input'); emit('touchmove', 100, 0); emit('touchend');
  emit('touchstart', 300, 0); emit('touchmove', 100, 0); emit('touchcancel'); emit('touchend');
  assert.deepEqual(calls, [1]);
});

test('位移不够不算切组；左滑往前、右滑往后', t => {
  const { calls, emit } = setup(t);
  emit('touchstart', 200, 0); emit('touchmove', 170, 0); emit('touchend');
  assert.deepEqual(calls, [], '小幅横移是手指抖动，不该翻组');
  emit('touchstart', 200, 0); emit('touchmove', 300, 0); emit('touchend');
  emit('touchstart', 200, 0); emit('touchmove', 100, 0); emit('touchend');
  assert.deepEqual(calls, [-1, 1]);
});

test('滚动或卸载会取消进行中的手势，不再切组', t => {
  const { calls, emit, dispose } = setup(t);
  emit('touchstart', 300, 0);
  window.dispatchEvent(new Event('scroll'));
  emit('touchend');
  assert.deepEqual(calls, []);
  emit('touchstart', 300, 0);
  dispose();
  emit('touchend');
  assert.deepEqual(calls, []);
});
