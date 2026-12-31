import test from 'node:test';
import assert from 'node:assert/strict';
import { CAT_COATS, catCoat } from '../src/lib/cat-coats.js';

test('岛上小猫兼容未选毛色的旧偏好，异常值回退橘猫', () => {
  for (const id of [undefined, null, '', 'retired', '__proto__', 1, { id: 'blue' }]) {
    assert.equal(catCoat(id).id, 'orange');
  }
});

test('头像和模型使用同一组可显示的毛色，每个部位都可换色', () => {
  assert.deepEqual(CAT_COATS.map(({ id, name }) => [id, name]), [
    ['orange', '橘猫'], ['tuxedo', '奶牛猫'], ['blue', '蓝灰猫'], ['calico', '三花猫'],
  ]);
  for (const coat of CAT_COATS) {
    assert.equal(catCoat(coat.id), coat);
    for (const part of ['left', 'right', 'stripe', 'light', 'tail', 'tip', 'ear', 'whisker', 'scarf']) {
      assert.match(coat[part], /^#[0-9a-f]{6}$/i, `${coat.name} ${part}`);
    }
  }
  // 三花由左右额毛和白脸组成，橘猫与蓝灰猫能看见额纹。
  const { left, right, light } = catCoat('calico');
  assert.equal(new Set([left, right, light]).size, 3);
  for (const id of ['orange', 'blue']) assert.notEqual(catCoat(id).stripe, catCoat(id).left);
});
