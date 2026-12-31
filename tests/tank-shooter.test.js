import test from 'node:test';
import assert from 'node:assert/strict';
import { createTankGame, startTankGame, stepTankGame, tankPoint, TANK_FIELD, TANK_TYPES } from '../src/lib/tank-shooter.js';

// 单独检查一次交互时暂停后续波次，不改变车辆、掩体与炮弹的处理方式。
function sandbox() {
  return { ...startTankGame(createTankGame()), queue: [], waveDelay: 90 };
}

function advance(state, frames) {
  for (let frame = 0; frame < frames; frame++) state = stepTankGame(state);
  return state;
}

function target(type, index, id = 1) {
  const spec = TANK_TYPES[type];
  return { ...spec, type, index, id, ...tankPoint(index), hp: spec.hp, maxHp: spec.hp, speed: 0, reload: 20, heading: 0, angle: 0 };
}

function shell(point, friendly = true) {
  return { x: point.x, y: point.y, vx: 0, vy: 0, friendly };
}

test('触屏点按选最近的车，拖动掠过砖墙和敌车只改路线', () => {
  const state = sandbox();
  state.enemies = [target('heavy', 114), target('scout', 115, 2)];
  const near = stepTankGame(state, { ...tankPoint(115), x: 183, tapRadius: 30 });
  assert.equal(near.player.focus.id, 2);
  const edge = stepTankGame(state, { ...tankPoint(115), x: 225, tapRadius: 30 });
  assert.equal(edge.player.focus.id, 2);
  const moved = stepTankGame(near, { ...tankPoint(115), moveOnly: true });
  assert.equal(moved.player.focus, null);
  assert.equal(moved.player.path.at(-1), 115);
  const dragged = stepTankGame(moved, { ...tankPoint(104), moveOnly: true });
  assert.equal(dragged.player.focus, null);
  assert.equal(dragged.player.path.at(-1), 115);
});

test('静态地形复用，砖墙受击只更新受损格并保留上一帧', () => {
  const state = sandbox();
  const brick = state.blocks.find(block => block.type === 'brick');
  assert.equal(advance(state, 60).blocks, state.blocks);
  const hit = stepTankGame({ ...state, shells: [shell(brick)], effects: false });
  assert.notEqual(hit.blocks, state.blocks);
  assert.equal(hit.blocks.find(block => block.index === brick.index).hp, 1);
  assert.equal(brick.hp, 2);
  assert.equal(hit.particles.length, 0);
  assert.equal(stepTankGame(hit).blocks, hit.blocks);
});

test('后关迫击炮预判前方两格并锁定落点，多辆车不会同时叠圈', () => {
  const state = sandbox();
  state.stage = 2;
  state.player.path = [115, 114, 113];
  state.enemies = [23, 31].map(index => ({ ...target('mortar', index, index), predict: true, reload: 0 }));
  const next = stepTankGame(state);
  assert.equal(next.strikes.length, 1);
  assert.equal(next.strikes[0].x, tankPoint(114).x);
  assert.equal(next.strikes[0].y, tankPoint(114).y);
  const changed = advance(stepTankGame(next, tankPoint(127)), 45);
  assert.equal(changed.strikes[0].x, next.strikes[0].x);
  assert.equal(changed.strikes.length, 1);
});

test('开局等待操作，分批登陆，暂停冻结移动、射击与技能时间', () => {
  const ready = createTankGame();
  assert.equal(ready.status, 'ready');
  assert.equal(stepTankGame(ready, tankPoint(81)), ready);
  const started = startTankGame(ready);
  const first = advance(started, 65);
  assert.equal(first.enemies.length, 1);
  assert.equal(first.enemies[0].type, 'scout');
  assert.equal(first.queue.length, 2);
  assert.equal(ready.queue.length, 3);
  assert.equal(ready.elapsed, 0);
  const paused = { ...first, status: 'paused' };
  assert.equal(advance(paused, 120), paused);
});

test('三张守岛地图均可从出生点抵达每一块空地，路径不穿墙、不跨行', () => {
  const maps = new Set();
  for (const stage of [1, 2, 3]) {
    const state = stepTankGame({ ...sandbox(), stage, phase: 'intermission', waveDelay: 0 });
    const forbidden = new Set([state.base.index, ...state.blocks.map(block => block.index)]);
    maps.add([...forbidden].join(','));
    for (let index = 22; index < 165; index++) {
      if (forbidden.has(index) || index === state.player.index) continue;
      const next = stepTankGame(state, tankPoint(index));
      assert.equal(next.player.path.at(-1), index);
      let previous = state.player.index;
      for (const step of next.player.path) {
        const from = tankPoint(previous), to = tankPoint(step);
        assert.equal(Math.hypot(to.x - from.x, to.y - from.y), TANK_FIELD.cell);
        assert.ok(!forbidden.has(step));
        previous = step;
      }
    }
  }
  assert.equal(maps.size, 3);
});

test('点地面自动沿路线行驶，拖动时可折返，松手无需持续输入', () => {
  const state = sandbox();
  const moved = advance(stepTankGame(state, tankPoint(115)), 6);
  assert.ok(moved.player.y < state.player.y);
  const reversed = advance(stepTankGame(moved, tankPoint(127)), 30);
  assert.equal(reversed.player.index, 127);
  assert.equal(reversed.player.path.length, 0);
  assert.equal(state.player.path.length, 0);
  const edge = advance(stepTankGame(state, { x: -200, y: -300 }), 300);
  assert.equal(edge.player.index, 22);
});

test('砖墙可点选并在两发后打通，钢板挡住双方炮弹，浅滩只拦车', () => {
  const initial = sandbox();
  const brick = initial.blocks.find(item => item.index === 104);
  const shooting = stepTankGame(initial, brick);
  assert.equal(shooting.player.focus.index, 104);
  assert.equal(shooting.player.path.length, 0);
  assert.equal(advance(shooting, 10).blocks.find(item => item.index === 104).hp, 1);
  const opened = advance(shooting, 40);
  assert.equal(opened.player.focus, null);
  assert.ok(!opened.blocks.some(item => item.index === 104));
  assert.equal(advance(stepTankGame(opened, brick), 35).player.index, 104);
  for (const type of ['steel', 'water']) {
    const block = initial.blocks.find(item => item.type === type);
    const result = stepTankGame({ ...initial, shells: [shell(block), shell(block, false)] }, block);
    assert.equal(result.shells.length, type === 'steel' ? 0 : 2);
    assert.equal(result.player.path.length, 0);
    assert.equal(result.blocks.find(item => item.index === block.index).hp, Infinity);
  }
});

test('自动选择最近可见目标，点击远车可集火，受阻时回退到可见目标', () => {
  const state = sandbox();
  const close = target('scout', 125), far = target('heavy', 116, 2), blocked = target('mortar', 93, 3);
  state.enemies = [far, close, blocked];
  const auto = stepTankGame(state);
  assert.ok(auto.shells[0].vx < 0);
  const aimed = stepTankGame(state, far);
  assert.equal(aimed.player.focus.id, far.id);
  assert.ok(aimed.shells[0].vx > 0);
  const hidden = stepTankGame(state, blocked);
  assert.equal(hidden.player.blocked, true);
  assert.ok(hidden.shells[0].vx < 0);
  assert.equal(advance(auto, 35).enemies.some(item => item.id === close.id), false);
});

test('猫屋受威胁时自动回防，手动锁定仍优先', () => {
  const state = sandbox();
  state.blocks = [];
  const near = target('scout', 125), siege = { ...target('heavy', 150, 2), reload: 0 };
  state.enemies = [near, siege];
  const defended = stepTankGame(state);
  assert.ok(defended.enemies[1].siege);
  assert.ok(defended.shells[0].vx > 0);
  const focused = stepTankGame(state, near);
  assert.ok(focused.shells[0].vx < 0);
});

test('连续改道时优先沿等长路线继续走，避免走半格再折返', () => {
  const state = sandbox();
  state.blocks = [];
  const moved = advance(stepTankGame(state, tankPoint(115)), 5);
  const changed = stepTankGame(moved, { ...tankPoint(116), moveOnly: true });
  assert.deepEqual(changed.player.path, [115, 116]);
  assert.ok(changed.player.y < moved.player.y);
});

test('迫击炮只在预警结束后命中旧位置，玩家可以在落弹前驶离', () => {
  const state = sandbox();
  state.enemies = [{ ...target('mortar', 23), reload: 0 }];
  state.player.reload = 10;
  const warning = stepTankGame(state);
  assert.equal(warning.strikes.length, 1);
  assert.equal(warning.strikes[0].y, state.player.y);
  assert.equal(advance(warning, 75).lives, 3);
  assert.equal(advance(warning, 85).lives, 2);
  const safe = advance(stepTankGame(warning, tankPoint(103)), 85);
  assert.equal(safe.lives, 3);
  assert.equal(safe.strikes.length, 0);
});

test('敌车会攻击猫屋，命中冷却对玩家和猫屋分别生效，任一耗尽均结算', () => {
  const initial = sandbox();
  initial.enemies = [{ ...target('scout', 159), reload: 0 }];
  initial.player.reload = 20;
  const warning = stepTankGame(initial);
  assert.ok(warning.enemies[0].warning > 0);
  assert.equal(warning.shells.length, 0);
  const hit = advance(warning, 60);
  assert.equal(hit.base.hp, 3);
  assert.equal(hit.lives, 3);
  const double = stepTankGame({ ...hit, shells: [shell(hit.base, false), shell(hit.player, false), shell(hit.player, false)] });
  assert.equal(double.base.hp, 3);
  assert.equal(double.lives, 2);
  for (const type of ['base', 'player']) {
    const state = sandbox();
    state.lives = state.base.hp = 1;
    state.shells = [shell(state[type], false)];
    const end = stepTankGame(state);
    assert.equal(end.status, 'gameover');
    assert.equal(end.lives + end.base.hp, 1);
    assert.equal(stepTankGame(end), end);
  }
});

test('补给每关前两波各一次，优先维修，首领战无额外掉落', () => {
  const state = sandbox();
  function defeat(game) {
    const unit = { ...target('scout', 22), hp: 1 };
    return stepTankGame({ ...game, enemies: [unit], shells: [shell(unit), shell(unit)] });
  }
  const once = defeat(state);
  assert.equal(once.combo, 1);
  assert.deepEqual(once.drops.map(drop => drop.type), ['shield']);
  assert.equal(defeat(once).drops.length, 1);
  assert.equal(defeat({ ...state, wave: 2 }).drops[0].type, 'rapid');
  assert.equal(defeat({ ...state, wave: 3 }).drops.length, 0);
  state.lives = 2;
  state.base.hp = 2;
  const repair = defeat(state);
  assert.equal(repair.drops[0].type, 'repair');
  const picked = advance(stepTankGame(repair, repair.drops[0]), 300);
  assert.equal(picked.lives, 3);
  assert.equal(picked.base.hp, 3);
  assert.equal(picked.drops.length, 0);
  const shield = stepTankGame({ ...state, drops: [{ ...state.player, type: 'shield' }] });
  const defended = stepTankGame({ ...shield, shells: [shell(shield.player, false)] });
  assert.equal(defended.player.shield, 0);
  assert.equal(defended.lives, 2);
});

test('顶部登陆区击落的补给车也会把补给投到可到达的陆地', () => {
  const state = sandbox();
  for (let column = 0; column < 11; column++) {
    const unit = { ...target('scout', column), hp: 1 };
    const next = stepTankGame({ ...state, enemies: [unit], shells: [shell(unit)] });
    assert.equal(next.drops.length, 1);
    const drop = next.drops[0], index = Math.floor((drop.y - TANK_FIELD.margin) / TANK_FIELD.cell) * 11 + Math.floor(drop.x / TANK_FIELD.cell);
    assert.ok(index >= 22 && index !== state.base.index);
    assert.ok(!next.blocks.some(block => block.index === index));
  }
});

test('玩家堵在窄道时敌车会正面撞击并继续推进，不会互相卡住', () => {
  const state = sandbox();
  state.player.reload = 900;
  state.enemies = [{ ...target('scout', state.player.index - 11), hp: 3, maxHp: 3, speed: 100, reload: 900, next: state.player.index }];
  const hit = advance(state, 90);
  assert.equal(hit.lives, 2);
  assert.ok(hit.enemies[0].hp === 2);
  assert.ok(hit.enemies[0].index !== state.player.index - 11);
});

test('潮汐重炮半血召唤护卫并免伤，护卫清除后五路炮、双落弹区先预警', () => {
  let game = stepTankGame({ ...sandbox(), wave: 3, waveDelay: 0 });
  assert.equal(game.boss.tier, 1);
  assert.equal(game.boss.spread.length, 3);
  game.player.reload = 90;
  game.shells = Array.from({ length: game.boss.hp }, () => shell(game.boss));
  game = stepTankGame(game);
  assert.equal(game.boss.hp, game.boss.maxHp / 2);
  assert.equal(game.boss.tier, 2);
  assert.equal(game.boss.guarded, true);
  assert.equal(game.queue.length, 2);
  game = advance(game, 135);
  assert.equal(game.enemies.length, 2);
  assert.ok(game.shells.some(item => !item.friendly));
  game.shells = game.enemies.flatMap(unit => Array.from({ length: unit.hp }, () => shell(unit)));
  game = advance(game, 2);
  assert.equal(game.enemies.length, 0);
  assert.equal(game.boss.guarded, false);
  assert.equal(game.boss.spread.length, 5);
  game.boss.reload = 0;
  game = stepTankGame(game);
  assert.equal(game.strikes.length, 2);
  assert.ok(game.strikes.every(strike => strike.warning > 1));
  const blocks = game.blocks;
  game.shells = Array.from({ length: game.boss.hp }, () => shell(game.boss));
  game.base.hp = 2;
  game = stepTankGame(game);
  assert.equal(game.stage, 2);
  assert.equal(game.phase, 'intermission');
  assert.equal(game.strikes.length + game.shells.length, 0);
  game = advance(game, 120);
  assert.equal(game.wave, 1);
  assert.equal(game.base.hp, 3);
  assert.notDeepEqual(game.blocks, blocks);
});

test('按正常规则持续走位可守住首关，不操作会面临真实威胁', () => {
  let game = startTankGame(createTankGame());
  assert.equal(advance(game, 60 * 60).status, 'gameover');
  const types = new Set();
  for (let frame = 0; frame < 60 * 60 && game.stage === 1; frame++) {
    const input = frame % 120 === 0 ? tankPoint(frame % 240 ? 31 : 23) : undefined;
    game = stepTankGame(game, input);
    game.enemies.forEach(unit => types.add(unit.type));
  }
  assert.deepEqual(types, new Set(Object.keys(TANK_TYPES)));
  assert.equal(game.stage, 2);
  assert.ok(game.score > 3000);
});
