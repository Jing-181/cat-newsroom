import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaneGame, ENEMY_TYPES, PLANE_FIELD, startPlaneGame, stepPlaneGame, validPlaneState } from '../src/lib/plane-shooter.js';

const fixedRandom = () => .1;

// 隔离波次生成，逐帧检查拾取、碰撞和移动。
function emptyField() {
  return { ...startPlaneGame(createPlaneGame(fixedRandom)), enemies: [], waveDelay: 20 };
}

function advance(game, frames) {
  for (let frame = 0; frame < frames; frame++) game = stepPlaneGame(game, {}, 1 / 60, fixedRandom);
  return game;
}

test('飞机大战创建时有第一波敌机，开始后才推进时间', () => {
  const ready = createPlaneGame(fixedRandom);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.wave, 1);
  assert.ok(ready.enemies.length > 0);
  assert.equal(stepPlaneGame(ready, { x: 40 }, 1).elapsed, 0);
  assert.equal(startPlaneGame(ready).status, 'playing');
});

test('飞机大战自动射击并限制飞机在战场内', () => {
  const playing = startPlaneGame(createPlaneGame(fixedRandom));
  const next = stepPlaneGame(playing, { x: -100 }, .25, fixedRandom);
  assert.equal(next.player.x, 28);
  assert.ok(next.bullets.length > 0);
  assert.ok(next.bullets.every(bullet => Number.isFinite(bullet.x) && Number.isFinite(bullet.y)));
});

test('飞机大战击落敌机会加分并可能掉落道具', () => {
  const playing = startPlaneGame(createPlaneGame(fixedRandom));
  playing.enemies = [{ id: 1, type: 'scout', x: playing.player.x, y: playing.player.y - 70, hp: 1, maxHp: 1, radius: 14, speed: 0, points: 50, drift: 0, phase: 0 }];
  playing.fireTimer = 0;
  const armed = stepPlaneGame(playing, {}, .01, fixedRandom);
  const next = stepPlaneGame(armed, {}, .1, fixedRandom);
  assert.ok(next.score > 0);
  assert.equal(next.enemies.length, 0);
  assert.equal(next.combo, 1);
});

test('飞机大战状态校验拒绝损坏存档', () => {
  assert.equal(validPlaneState({ score: 10, best: 20, stage: 2 }), true);
  assert.equal(validPlaneState({ best: 20, stage: 2 }), true);
  assert.equal(validPlaneState({ score: '10', best: 20, stage: 2 }), false);
  assert.equal(validPlaneState({ score: 10, best: 20, stage: 0 }), false);
});

test('自由飞行支持斜向走位、上下边界和只更新一个坐标', () => {
  const initial = emptyField();
  const forward = stepPlaneGame(initial, { x: 80, y: 125 });
  assert.deepEqual([forward.player.x, forward.player.y], [80, 125]);
  const top = stepPlaneGame(forward, { y: -9 });
  assert.deepEqual([top.player.x, top.player.y], [80, 30]);
  const back = stepPlaneGame(top, { x: 999, y: 999 });
  assert.deepEqual([back.player.x, back.player.y], [PLANE_FIELD.width - 28, PLANE_FIELD.height - 30]);
  assert.equal(initial.player.y, 570);
  const paused = { ...back, status: 'paused' };
  assert.equal(stepPlaneGame(paused, { x: 20, y: 20 }), paused);
});

test('高空道具经过九秒仍能接住，错过时完整离开画面才消失', () => {
  const game = emptyField();
  game.drops.push({ type: 'wingman', x: 48, y: 40, radius: 14 });
  const nearTail = advance(game, 9 * 60);
  assert.ok(nearTail.drops[0].y > 550);
  const caught = stepPlaneGame(nearTail, { x: 48 });
  assert.equal(caught.drops.length, 0);
  assert.equal(caught.player.wingman, 12);
  assert.equal(caught.score, 25);
  const edge = advance(nearTail, 90);
  assert.ok(edge.drops[0].y > PLANE_FIELD.height);
  assert.equal(advance(edge, 10).drops.length, 0);
  assert.equal(edge.score, 0);
});

test('快速横移沿完整航迹拾取补给，也不能一帧跳过整排钢岩', () => {
  const game = emptyField();
  game.player.x = 35;
  game.drops = [{ type: 'shield', x: 180, y: 570, radius: 14 }];
  const picked = stepPlaneGame(game, { x: 325 });
  assert.equal(picked.player.shield, 1);
  assert.equal(picked.drops.length, 0);
  picked.rocks = [{ x: 180, y: 570, radius: 25, hp: Infinity, speed: 0, steel: true }];
  const hit = stepPlaneGame(picked, { x: 35 });
  assert.equal(hit.player.shield, 0);
  assert.equal(hit.lives, 3);
  assert.equal(hit.rocks.length, 1);
});

test('快速横移不能穿过敌弹或敌机躲避伤害', () => {
  const game = emptyField();
  game.player.x = 35;
  game.enemyBullets = [{ x: 180, y: 570, vx: 0, vy: 0, radius: 5 }];
  assert.equal(stepPlaneGame(game, { x: 325 }).lives, 2);
  game.enemyBullets = [];
  game.enemies = [{ ...ENEMY_TYPES.scout, type: 'scout', x: 180, y: 570, hp: 1, maxHp: 1, radius: 14 }];
  assert.equal(stepPlaneGame(game, { x: 325 }).lives, 2);
});

test('多重弹按一、三、五路升级，护盾优先于生命消耗', () => {
  let game = emptyField();
  for (const [stage, expected] of [[1, 3], [1, 3], [2, 5], [3, 5]]) {
    game.stage = stage;
    game.drops = [{ type: 'multi', radius: 14, x: 180, y: 570 }];
    game = stepPlaneGame(game);
    assert.equal(game.player.multi, expected);
  }
  game.drops = [{ type: 'shield', radius: 14, x: 180, y: 570 }];
  game = stepPlaneGame(game);
  game.enemyBullets = [{ x: 180, y: 570, vx: 0, vy: 0, radius: 5 }];
  const protectedGame = stepPlaneGame(game);
  assert.equal(protectedGame.player.shield, 0);
  assert.equal(protectedGame.lives, 3);
  assert.ok(protectedGame.player.invincible > 0);
});

test('战场两侧的僚机都能从可见机位开火，暂停时保留剩余时间', () => {
  for (const x of [0, PLANE_FIELD.width]) {
    const game = emptyField();
    game.player.wingman = 12;
    const next = stepPlaneGame(game, { x, y: PLANE_FIELD.height });
    const wings = next.bullets.filter(bullet => bullet.radius === 3);
    assert.equal(wings.length, 2);
    assert.ok(wings.every(wing => wing.x >= 13 && wing.x <= PLANE_FIELD.width - 13 && wing.y < PLANE_FIELD.height));
    const paused = { ...next, status: 'paused' };
    assert.equal(advance(paused, 120).player.wingman, next.player.wingman);
  }
});

test('最后一条生命耗尽即结算，同一帧多次命中只扣一次', () => {
  const game = emptyField();
  game.lives = 1;
  game.enemyBullets = Array.from({ length: 3 }, () => ({ x: 180, y: 570, radius: 5, vx: 0, vy: 0 }));
  const end = stepPlaneGame(game);
  assert.equal(end.status, 'gameover');
  assert.equal(end.lives, 0);
  assert.equal(stepPlaneGame(end, { x: 30, y: 90 }), end);
});

test('补给机必掉道具，同帧多发子弹只计一次击落', () => {
  const game = startPlaneGame(createPlaneGame(fixedRandom));
  const supply = game.enemies.find(enemy => enemy.type === 'supply');
  game.enemies = [{ ...supply, y: 90 }];
  game.bullets = Array.from({ length: 4 }, () => ({ x: 180, y: 90, vx: 0, vy: 0, radius: 4, damage: 1 }));
  const hit = stepPlaneGame(game, {}, 1 / 60, () => .99);
  assert.equal(hit.combo, 1);
  assert.deepEqual(hit.drops.map(drop => drop.type), ['multi']);
  const nextWave = stepPlaneGame(hit);
  assert.equal(nextWave.wave, 2);
  assert.equal(nextWave.drops.length, 1);
});

test('俯冲和狙击先预警再按原方向出击，重炮发射扇形弹', () => {
  for (const type of ['diver', 'sniper', 'gunship']) {
    const game = emptyField();
    game.enemies = [{ ...ENEMY_TYPES[type], type, x: 60, y: 125, shotTimer: 0 }];
    game.player.x = 305;
    const locked = stepPlaneGame(game);
    if (type === 'gunship') {
      assert.deepEqual(locked.enemyBullets.map(item => Math.sign(item.vx)), [-1, 0, 1]);
      continue;
    }
    assert.ok(locked.enemies[0].warning > 0);
    assert.equal(locked.enemyBullets.length, 0);
    // 先沿安全纵线让开俯冲机，再从上方横移；快速跨过目标时也会触发沿途碰撞。
    const moved = stepPlaneGame(locked, { x: 305, y: 80 });
    const attack = advance(stepPlaneGame(moved, { x: 30, y: 80 }), 55);
    if (type === 'diver') assert.ok(attack.enemies[0].x > 60 && attack.enemies[0].diving);
    else assert.ok(attack.enemyBullets[0].vx > 0 && attack.enemyBullets[0].vy > 0);
  }
});

function bossEncounter() {
  const game = emptyField();
  game.wave = 3;
  game.waveDelay = 0;
  game.fireTimer = 90;
  return advance(game, 80);
}

function hitAt(point, damage = 1) {
  return { x: point.x, y: point.y, vx: 0, vy: 0, radius: 4, damage };
}

test('首关锁定错开，后关摆翼机从左右斜射', () => {
  const game = emptyField();
  game.enemies = ['diver', 'sniper'].map((type, index) => ({ ...ENEMY_TYPES[type], type, x: 60 + index * 240, y: 118, shotTimer: 0 }));
  const warned = stepPlaneGame(game);
  assert.ok(warned.enemies[0].warning > .8);
  assert.ok(!warned.enemies[1].warning);
  const later = advance(warned, 60);
  assert.ok(later.enemies[0].diving && later.enemies[1].warning > 0);
  game.enemies = [60, 300].map(x => ({ ...ENEMY_TYPES.zigzag, type: 'zigzag', x, y: 120, shotTimer: 0 }));
  assert.ok(stepPlaneGame(game).enemyBullets.every(bullet => bullet.vx === 0));
  assert.deepEqual(stepPlaneGame({ ...game, stage: 2 }).enemyBullets.map(bullet => Math.sign(bullet.vx)), [1, -1]);
});

test('首领换阶段清理旧光束，岩阵经过时保留绿色通道', () => {
  const game = bossEncounter();
  game.stage = 2;
  game.beams = [{ x: 150, radius: 18, warning: .7, life: .52 }];
  game.boss.pods.forEach(pod => { pod.hp = 0; });
  game.bullets = [hitAt(game.boss, 100)];
  const next = stepPlaneGame(game);
  assert.equal(next.beams.length, 0);
  assert.ok(next.boss.shotTimer > .8);
  const gap = next.rocks[0].gapX;
  next.rocks.forEach(rock => { rock.y = 430; });
  next.boss.shotTimer = 0;
  const warned = stepPlaneGame(next, { x: gap });
  assert.equal(warned.beams.length, 1);
  assert.ok(Math.abs(warned.beams[0].x - gap) >= 52);
  next.boss.tier = 3;
  const pair = stepPlaneGame(next, { x: gap });
  assert.equal(pair.beams.length, 2);
  assert.ok(pair.beams.every(beam => Math.abs(beam.x - gap) >= 52));
  assert.equal(Math.abs(pair.beams[0].x - pair.beams[1].x), 126);
});

test('关闭粒子不改变拾取、得分或碰撞', () => {
  const game = emptyField();
  game.drops = [{ type: 'rapid', radius: 14, x: 180, y: 570 }];
  game.enemyBullets = [hitAt(game.player)];
  const full = stepPlaneGame(game);
  assert.ok(full.particles.length > 0);
  const light = stepPlaneGame({ ...game, effects: false });
  assert.deepEqual(light, { ...full, particles: [], effects: false });
});

test('三波覆盖七种敌机，首领三种形态结束后从下一关第一波开始', () => {
  let game = startPlaneGame(createPlaneGame(fixedRandom));
  const types = new Set();
  for (const wave of [1, 2, 3]) {
    assert.equal(game.wave, wave);
    game.enemies.forEach(enemy => types.add(enemy.type));
    game = stepPlaneGame({ ...game, enemies: [] }, {}, 1 / 60, fixedRandom);
  }
  assert.equal(types.size, 7);
  assert.deepEqual(types, new Set(Object.keys(ENEMY_TYPES)));
  assert.equal(game.phase, 'boss');
  game = bossEncounter();
  for (const tier of [1, 2, 3]) {
    assert.equal(game.boss.tier, tier);
    assert.ok(game.boss.pods.every(pod => pod.hp > 0));
    game.bullets = [hitAt(game.boss, 100)];
    const armored = stepPlaneGame(game);
    assert.equal(armored.boss.hp, game.boss.hp);
    armored.bullets = armored.boss.pods.map(pod => hitAt(pod, 10));
    game = stepPlaneGame(armored);
    assert.ok(game.boss.pods.every(pod => pod.hp === 0));
    assert.ok(armored.boss.pods.every(pod => pod.hp > 0));
    game.bullets = [hitAt(game.boss, 100), hitAt(game.boss, 100)];
    game = stepPlaneGame(game);
  }
  assert.equal(game.boss, null);
  assert.equal(game.beams.length + game.rocks.length + game.enemyBullets.length, 0);
  game = advance(game, 75);
  assert.equal(game.stage, 2);
  assert.equal(game.wave, 1);
  assert.equal(game.phase, 'wave');
  assert.equal(game.enemies[0].type, 'scout');
});

test('首领左右炮台独立受击，齐射不能瞬间熔掉同一部件', () => {
  const game = bossEncounter();
  game.bullets = game.boss.pods.flatMap(pod => [hitAt(pod), hitAt(pod), hitAt(pod)]);
  const next = stepPlaneGame(game);
  assert.ok(next.boss.pods.every(pod => pod.hp === pod.maxHp - 1));
  const recovered = advance(next, 5);
  recovered.bullets = [hitAt(recovered.boss.pods[0])];
  assert.equal(stepPlaneGame(recovered).boss.pods[0].hp, next.boss.pods[0].hp - 1);
});

test('首领扇射后锁定旧位置，第三形态双轨有预警、安全间隙和结束时间', () => {
  let game = bossEncounter();
  game.boss.shotTimer = 0;
  game = stepPlaneGame(game);
  assert.equal(game.enemyBullets.length, 7);
  game.boss.shotTimer = 0;
  game = stepPlaneGame(game, { x: 92 });
  assert.equal(game.boss.aim.x, 92);
  game = stepPlaneGame(game, { x: 240 });
  assert.equal(game.boss.aim.x, 92);
  game = advance(game, 41);
  assert.equal(game.boss.aim, null);
  assert.ok(game.enemyBullets.some(bullet => bullet.vx < -15));
  game = bossEncounter();
  game.boss.tier = 3;
  game.boss.shotTimer = 0;
  const warned = stepPlaneGame(game, { x: 95 });
  assert.deepEqual(warned.beams.map(beam => beam.x), [95, 221]);
  assert.equal(advance(warned, 50).lives, 3);
  assert.equal(advance(warned, 60).lives, 2);
  const safe = advance(stepPlaneGame(warned, { x: 158 }), 90);
  assert.equal(safe.lives, 3);
  assert.equal(safe.beams.length, 0);
  assert.ok(safe.enemyBullets.some(bullet => bullet.vx > 0));
});

test('浮岩挡住双方子弹，金岩可破、钢岩避让，碰撞消耗护盾', () => {
  const game = emptyField();
  const rock = { x: 180, y: 250, radius: 25, hp: 3, speed: 0, steel: false };
  game.rocks = [rock];
  game.enemyBullets = [hitAt(rock)];
  game.bullets = [hitAt(rock)];
  const hit = stepPlaneGame(game);
  assert.equal(hit.rocks[0].hp, 2);
  assert.equal(hit.enemyBullets.length, 0);
  hit.bullets = [hitAt(rock), hitAt(rock)];
  assert.equal(stepPlaneGame(hit).rocks.length, 0);
  game.rocks = [{ ...rock, hp: Infinity, steel: true }];
  game.player.shield = 1;
  const collided = stepPlaneGame(game, { y: 250 });
  assert.equal(collided.player.shield, 0);
  assert.equal(collided.lives, 3);
  assert.equal(collided.rocks.length, 1);
});

test('普通掉落概率降至 5% 且每关至多一次，首关补给不重复升到五路', () => {
  let game = emptyField();
  function kill(type, chance) {
    const enemy = { ...ENEMY_TYPES[type], type, x: 180, y: 200, hp: 1 };
    game.enemies = [enemy];
    game.bullets = [hitAt(enemy)];
    game = stepPlaneGame(game, {}, 1 / 60, () => chance);
  }
  kill('scout', .05);
  assert.equal(game.drops.length, 0);
  kill('drone', .049);
  assert.equal(game.drops.length, 1);
  game.drops = [];
  kill('scout', 0);
  assert.equal(game.drops.length, 0);
  kill('supply', 0);
  assert.equal(game.drops[0].type, 'multi');
  game = stepPlaneGame(game, { y: 210 });
  assert.equal(game.player.multi, 3);
  kill('supply', 0);
  assert.equal(game.player.multi, 3);
  assert.equal(game.player.rapid, 8);
});

test('第二关起的首领岩阵左右轮换，能走绿色缺口或打碎金岩开路', () => {
  for (const stage of [2, 3]) {
    let game = bossEncounter();
    game.stage = stage;
    game.boss.pods.forEach(part => { part.hp = 0; });
    game.bullets = [hitAt(game.boss, 100)];
    game = stepPlaneGame(game);
    assert.equal(game.boss.tier, 2);
    assert.equal(game.rocks.length, 4);
    const gap = game.rocks[0].gapX;
    assert.equal(gap, stage === 2 ? 252 : 108);
    assert.ok(game.rocks.every(rock => Math.abs(rock.x - gap) > rock.radius + 28));
    const amber = game.rocks.find(rock => !rock.steel);
    assert.equal(amber.x, PLANE_FIELD.width - gap);
    game.boss.shotTimer = 15;
    game = advance(game, 150);
    game.bullets = [hitAt(game.rocks.find(rock => !rock.steel), 3)];
    const safe = stepPlaneGame(game, { x: gap, y: game.rocks[0].y });
    assert.equal(safe.lives, 3);
    assert.equal(safe.rocks.length, 3);
    assert.ok(safe.rocks.every(rock => rock.steel));
  }
});
