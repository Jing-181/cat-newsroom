// 战场始终使用同一套逻辑坐标，窗口缩放不影响速度和碰撞范围。
export const PLANE_FIELD = Object.freeze({ width: 360, height: 640 });
export const POWERUPS = {
  multi: { name: '多重弹', color: '#ffda76' },
  rapid: { name: '速射', color: '#ffa076' },
  wingman: { name: '僚机', color: '#c2adff' },
  shield: { name: '护盾', color: '#6befce' },
};
export const POWERUP_TYPES = Object.freeze(Object.keys(POWERUPS));
export const ENEMY_TYPES = {
  scout:   { hp: 1, speed: 83, radius: 14, points: 50,  color: '#ffd16c' },
  drone:   { hp: 2, speed: 65, radius: 17, points: 90,  color: '#64dfcc' },
  zigzag:  { hp: 2, speed: 69, radius: 17, points: 120, color: '#e9a2fc' },
  diver:   { hp: 2, speed: 94, radius: 15, points: 130, color: '#ff916b' },
  sniper:  { hp: 3, speed: 55, radius: 18, points: 160, color: '#ff86ac' },
  gunship: { hp: 5, speed: 50, radius: 23, points: 220, color: '#8cbaff' },
  supply:  { hp: 2, speed: 76, radius: 18, points: 100, color: '#a7ec80' },
};

// 每行依次为机型、航线横坐标、进场前的距离。第一波就有一架必掉道具的补给机。
const formations = [
  [['scout', 180, 32], ['scout', 84, 84], ['scout', 276, 84],
    ['supply', 180, 166], ['drone', 57, 220], ['drone', 303, 220]],
  [['zigzag', 86, 36], ['zigzag', 274, 36], ['diver', 180, 155],
    ['sniper', 68, 150], ['scout', 232, 290], ['scout', 310, 345], ['diver', 126, 446]],
  [['gunship', 180, 36], ['drone', 49, 105], ['drone', 311, 105], ['sniper', 252, 152],
    ['zigzag', 102, 194], ['supply', 193, 292], ['diver', 310, 397], ['diver', 50, 482]],
];
const { width, height } = PLANE_FIELD;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);
const playerRadius = 12;
const multiLimit = stage => stage === 1 ? 3 : 5;
const lanePosition = (stage, lane) => stage % 2 ? lane : width - lane;
const bossPatterns = [
  ['fan', 'lock', 'fan'],
  ['beam', 'fan', 'lock'],
  ['beam', 'crossfire', 'lock'],
];

// 快速甩鼠标时，一帧可能跨过整块浮岩或整件补给，检查航迹到目标的最近点。
function crosses(from, to, point, radius) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return distance(to, point) <= radius;
  const along = clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared, 0, 1);
  return Math.hypot(from.x + dx * along - point.x, from.y + dy * along - point.y) <= radius;
}

// 亮色浮岩可击碎，钢岩只能绕开。每组留出至少一条完整航线。
function sendRocks(state, lanes, gap) {
  for (const [lane, material, delay = 0] of lanes) {
    const steel = material === 'steel';
    state.rocks.push({
      x: lanePosition(state.stage, lane), y: -32 - delay, steel,
      gapX: gap == null ? null : lanePosition(state.stage, gap),
      hp: steel ? Infinity : 3, radius: steel ? 25 : 22, speed: 89 + Math.min(35, state.stage * 4),
    });
  }
}

// 第二关起的岩阵留一条直通的缺口，另一条可用火力打穿。落点随关卡左右交换。
function sendGate(state) {
  const lanes = [36, 108, 180, 252, 324];
  sendRocks(state, lanes.filter(lane => lane !== 108).map(lane => [lane, lane === 252 ? 'amber' : 'steel']), 108);
  announce(state, '穿过绿箭头 · 或打碎金岩');
}

export function planePosition(x, y) {
  return { x: clamp(x, 28, width - 28), y: clamp(y, 30, height - 30) };
}

// 靠墙时僚机收拢到机尾，子弹从实际机位发出。
export function wingmanPosition(player, side) {
  const x = clamp(player.x + side * 34, 13, width - 13);
  const offset = Math.abs(x - player.x) < 28 ? 24 : 12;
  return { x, y: Math.min(height - 14, player.y + offset) };
}

export function createPlaneGame(random = Math.random) {
  const state = {
    status: 'ready', stage: 1, wave: 1, phase: 'wave', score: 0, lives: 3,
    combo: 0, comboTimer: 0, elapsed: 0, fireTimer: 0, waveDelay: 0,
    message: '', messageTimer: 0, nextId: 1,
    player: { x: width / 2, y: height - 70, shield: 0, multi: 1, rapid: 0, wingman: 0, invincible: 0 },
    enemies: [], bullets: [], enemyBullets: [], drops: [], particles: [], boss: null,
    bonusDropped: false, rocks: [], beams: [], lockDelay: 0,
  };
  spawnWave(state, random);
  return state;
}

export function startPlaneGame(state) {
  return state.status === 'ready' ? { ...state, status: 'playing' } : state;
}

function announce(state, message) {
  state.message = message;
  state.messageTimer = 1.5;
}

function spawnWave(state, random) {
  if (state.wave === 2) sendRocks(state, [[180, 'amber', 66], [57, 'amber', 228]]);
  if (state.wave === 3) sendRocks(state, [[104, 'steel'], [266, 'amber', 28], [212, 'steel', 270]]);
  state.enemies = formations[state.wave - 1].map(([type, lane, offset]) => {
    const template = ENEMY_TYPES[type];
    const x = lanePosition(state.stage, lane);
    return {
      ...template, type, id: state.nextId++, x, y: -offset, lane: x, maxHp: template.hp,
      speed: template.speed + Math.min(58, (state.stage - 1) * 5),
      phase: random() * Math.PI * 2, shotTimer: (state.stage === 1 && state.wave === 1 ? 1.2 : .7) + random() * .8,
    };
  });
}

function advanceWave(state, random) {
  if (state.enemies.length || state.boss || state.waveDelay > 0) return;
  if (state.phase === 'intermission') {
    state.phase = 'wave';
    state.bonusDropped = false;
    spawnWave(state, random);
  } else if (state.wave < formations.length) {
    state.wave++;
    spawnWave(state, random);
    announce(state, state.wave === 2 ? '击碎金色浮岩' : '绕开钢岩 · 可挡弹');
  } else {
    const hp = 42 + Math.min(6, state.stage) * 6;
    state.phase = 'boss';
    state.boss = { x: width / 2, y: -60, hp, maxHp: hp, radius: 36, direction: 1 };
    startBossTier(state, 1);
  }
}

function burst(state, point, color, count, size = 3) {
  if (state.effects === false) return;
  for (let index = 0; index < count; index++) {
    const angle = index * Math.PI * 2 / count;
    const speed = 40 + (index % 3) * 27;
    state.particles.push({ x: point.x, y: point.y, color, size, life: .38, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
  }
}

function damagePlayer(state) {
  if (state.player.invincible > 0) return;
  if (state.player.shield > 0) {
    state.player.shield--;
    state.player.invincible = .8;
    announce(state, '护盾抵挡一次攻击');
    burst(state, state.player, POWERUPS.shield.color, 10);
    return;
  }
  state.lives--;
  state.combo = 0;
  state.player.invincible = 1.3;
  announce(state, '受击 · 生命 −1');
  burst(state, state.player, '#ff9678', 10);
  if (!state.lives) state.status = 'gameover';
}

function collectDrop(state, drop) {
  const player = state.player;
  if (drop.type === 'multi') player.multi = Math.min(multiLimit(state.stage), player.multi + 2);
  if (drop.type === 'rapid') player.rapid = 8;
  if (drop.type === 'wingman') player.wingman = 12;
  if (drop.type === 'shield') player.shield = Math.min(2, player.shield + 1);
  state.score += 25;
  announce(state, `${POWERUPS[drop.type].name} +25`);
  burst(state, drop, POWERUPS[drop.type].color, 10);
}

function fire(state) {
  const player = state.player;
  for (let index = 0; index < player.multi; index++) {
    const offset = index - (player.multi - 1) / 2;
    state.bullets.push({ x: player.x + offset * 6, y: player.y - 23, vx: offset * 34, vy: -470, radius: 4, damage: 1 });
  }
  if (player.wingman > 0) {
    for (const side of [-1, 1]) {
      const wing = wingmanPosition(player, side);
      state.bullets.push({ x: wing.x, y: wing.y - 8, vx: -side * 8, vy: -410, radius: 3, damage: 1 });
    }
  }
  state.fireTimer = player.rapid > 0 ? .09 : .19;
}

function shoot(state, origin, angle, speed, offset = 0) {
  state.enemyBullets.push({ x: origin.x + offset, y: origin.y, vx: Math.sin(angle) * speed, vy: Math.cos(angle) * speed, radius: 5 });
}

// 俯冲机和狙击机先锁定一次位置，预警期间玩家可以变向躲开。
function moveEnemy(state, enemy, delta) {
  if (enemy.warning > 0) {
    enemy.warning -= delta;
    if (enemy.warning > 0) return;
    if (enemy.type === 'diver') enemy.diving = true;
    else shoot(state, enemy, enemy.angle, 245);
    enemy.shotTimer = 2.1;
    return;
  }
  if (enemy.diving) {
    enemy.x += Math.sin(enemy.angle) * 238 * delta;
    enemy.y += Math.cos(enemy.angle) * 238 * delta;
    return;
  }
  enemy.y += enemy.speed * delta;
  const sway = enemy.type === 'zigzag' ? 60 : enemy.type === 'drone' ? 24 : 10;
  const frequency = enemy.type === 'zigzag' ? 2.5 : 1.6;
  if (enemy.lane != null) enemy.x = enemy.lane + Math.sin(state.elapsed * frequency + enemy.phase) * sway;
  if (enemy.y < enemy.radius || enemy.y > height * .7 || enemy.type === 'supply') return;
  // 俯冲和狙击错开锁定，避免同一瞬间要求玩家向两个方向躲避。
  const firstStage = state.stage === 1;
  if (enemy.type === 'diver') {
    if (enemy.y > 100 && !state.lockDelay) {
      enemy.angle = Math.atan2(state.player.x - enemy.x, Math.max(200, state.player.y - enemy.y));
      enemy.warning = firstStage ? .84 : .7;
      state.lockDelay = firstStage ? .95 : .55;
    }
    return;
  }
  enemy.shotTimer -= delta;
  if (enemy.shotTimer > 0) return;
  const speed = firstStage ? 136 + state.wave * 7 : 150 + Math.min(80, state.stage * 8);
  if (enemy.type === 'sniper') {
    if (state.lockDelay) return;
    enemy.angle = Math.atan2(state.player.x - enemy.x, state.player.y - enemy.y);
    enemy.warning = firstStage ? .9 : .8;
    state.lockDelay = firstStage ? .95 : .55;
  } else if (enemy.type === 'gunship') {
    for (const angle of [-.38, 0, .38]) shoot(state, enemy, angle, speed);
  } else if (enemy.type === 'drone') {
    for (const offset of [-10, 10]) shoot(state, enemy, 0, speed, offset);
  } else if (enemy.type === 'zigzag' && !firstStage) {
    // 后关摆翼机从两侧斜射，不能一直沿着同一条纵线躲弹。
    shoot(state, enemy, enemy.x < width / 2 ? .28 : -.28, speed);
  } else shoot(state, enemy, 0, speed);
  enemy.shotTimer = Math.max(1.6, 2.65 - state.stage * .1);
}

// 每段护甲有独立炮台。即使同一帧多发齐射，也只能打掉当前这段核心血量。
function startBossTier(state, tier) {
  const boss = state.boss;
  const hp = 3 + tier + Math.min(4, state.stage - 1);
  boss.tier = tier;
  boss.round = 0;
  boss.hitTimer = 0;
  // 换装时收起旧激光，给切换目标和辨认下一轮攻击留出时间。
  state.beams = [];
  boss.shotTimer = tier === 1 ? .65 : state.stage === 1 ? 1.15 : .85;
  boss.aim = null;
  boss.pods = [-1, 1].map(side => ({ x: boss.x + side * 54, y: boss.y + 11, side, radius: 15, hp, maxHp: hp, hitTimer: 0 }));
  if (tier === 2 && state.stage >= 2) sendGate(state);
  else announce(state, ['先拆两翼 · 再打核心', '红线锁定 · 横移避开', '双轨雷击 · 留意空隙'][tier - 1]);
}

function bossAttack(state) {
  const boss = state.boss;
  const pattern = bossPatterns[boss.tier - 1][boss.round % 3];
  const speed = 149 + boss.tier * 14 + Math.min(45, state.stage * 5);
  if (pattern === 'beam') {
    // 岩阵还在场时给绿色通道留出空间，双轨仍保持固定间距。
    const gate = state.rocks.find(rock => rock.gapX != null);
    const lane = clamp(state.player.x, 30, width - 30);
    let lanes = boss.tier === 2 ? [lane] : [lane, lane < width / 2 ? lane + 126 : lane - 126];
    if (gate && lanes.some(x => Math.abs(x - gate.gapX) < 52)) {
      lanes = boss.tier === 2 ? [width - gate.gapX] : [117, 243].map(x => x + (gate.gapX < width / 2 ? 66 : -66));
    }
    for (const x of lanes) state.beams.push({ x, radius: 18, warning: .95, life: .52 });
  } else if (pattern === 'lock') {
    if (!boss.aim) {
      boss.aim = { x: state.player.x, y: state.player.y };
      boss.shotTimer = .68;
      return;
    }
    const angle = Math.atan2(boss.aim.x - boss.x, boss.aim.y - boss.y);
    for (const offset of [-.16, 0, .16]) shoot(state, boss, angle + offset, speed + 57);
    boss.aim = null;
  } else if (pattern === 'crossfire') {
    for (const side of [-1, 1]) {
      for (let ray = 0; ray < 5; ray++) shoot(state, boss, -side * (.11 + ray * .18), speed, side * 48);
    }
  } else {
    const count = boss.tier + 1;
    for (let ray = -count; ray <= count; ray++) shoot(state, boss, ray * .24, speed);
  }
  for (const pod of boss.pods) {
    if (pod.hp > 0) shoot(state, pod, 0, speed - 25);
  }
  if (boss.round % 3 === 1 && state.rocks.length < 2) {
    const left = boss.direction === 1;
    sendRocks(state, [[left ? 90 : 270, boss.tier === 1 ? 'amber' : 'steel'], [left ? 238 : 122, 'amber', 95]]);
  }
  boss.round++;
  boss.shotTimer = Math.max(1.12, 2.08 - boss.tier * .18 - state.stage * .05);
}

function moveBoss(state, delta) {
  const boss = state.boss;
  boss.hitTimer = Math.max(0, boss.hitTimer - delta);
  if (boss.y < 94) boss.y = Math.min(94, boss.y + 120 * delta);
  else {
    const speed = 25 + boss.tier * 11 + Math.min(30, state.stage * 3);
    if (!boss.aim) boss.x = clamp(boss.x + boss.direction * speed * delta, 83, width - 83);
    if (boss.x <= 83 || boss.x >= width - 83) boss.direction = boss.x <= 83 ? 1 : -1;
    boss.shotTimer -= delta;
  }
  for (const pod of boss.pods) {
    pod.hitTimer = Math.max(0, pod.hitTimer - delta);
    pod.x = boss.x + pod.side * 54;
    pod.y = boss.y + 11 + Math.sin(state.elapsed * 2.2) * 6 * pod.side;
  }
  if (boss.shotTimer <= 0) bossAttack(state);
}

function hitBoss(state, bullet) {
  const boss = state.boss;
  if (!boss || boss.y < boss.radius) return false;
  const pod = boss.pods.find(part => part.hp > 0 && distance(bullet, part) <= bullet.radius + part.radius);
  if (pod) {
    // 护甲按部件独立吸收一簇弹丸，散射和僚机仍能同时命中两翼。
    if (pod.hitTimer > 0) return true;
    pod.hitTimer = .075;
    pod.hp = Math.max(0, pod.hp - bullet.damage);
    if (pod.hp <= 0) {
      burst(state, pod, '#ffb95c', 11, 5);
      state.score += 120;
      if (boss.pods.every(part => part.hp <= 0)) announce(state, '护甲解除 · 攻击核心');
    }
    return true;
  }
  if (distance(bullet, boss) > bullet.radius + boss.radius) return false;
  if (boss.hitTimer > 0 || boss.pods.some(part => part.hp > 0)) return true;
  boss.hitTimer = .075;
  const floor = boss.maxHp / 3 * (3 - boss.tier);
  boss.hp = Math.max(floor, boss.hp - bullet.damage);
  if (!boss.hp) finishBoss(state);
  else if (boss.hp === floor) startBossTier(state, boss.tier + 1);
  return true;
}

function finishEnemy(state, enemy, random) {
  state.combo++;
  state.comboTimer = 2.2;
  state.score += enemy.points + Math.min(200, state.combo * 10);
  burst(state, enemy, ENEMY_TYPES[enemy.type].color, 8, 4);
  // 每关两架补给机之外最多再掉一件。首关只升到三路，后续关卡再解锁五路。
  const supply = enemy.type === 'supply';
  if (!supply && (state.bonusDropped || state.drops.length || random() >= .05)) return;
  if (!supply) state.bonusDropped = true;
  const upgrade = state.player.multi < multiLimit(state.stage) && !state.drops.some(drop => drop.type === 'multi');
  const support = POWERUP_TYPES.filter(type => type !== 'multi' && (type !== 'shield' || state.player.shield < 2));
  const fresh = support.filter(type => !state.player[type] && !state.drops.some(drop => drop.type === type));
  const choices = fresh.length ? fresh : support;
  const type = supply && upgrade ? 'multi' : choices[Math.floor(random() * choices.length)];
  state.drops.push({ id: state.nextId++, x: clamp(enemy.x, 22, width - 22), y: enemy.y, type, radius: 14 });
}

function finishBoss(state) {
  state.score += 1200 + state.stage * 250;
  burst(state, state.boss, '#ffe4a1', 24, 7);
  state.stage++;
  state.wave = 1;
  state.phase = 'intermission';
  state.boss = null;
  state.enemyBullets = [];
  state.rocks = [];
  state.beams = [];
  state.waveDelay = 1.1;
  announce(state, `首领击破 · 第 ${state.stage} 关`);
}

function resolveHits(state, previousPlayer, random) {
  const cover = bullet => state.rocks.find(rock => rock.hp > 0 && distance(rock, bullet) <= rock.radius + bullet.radius);
  state.bullets = state.bullets.filter(bullet => {
    if (bullet.y < -12 || bullet.x < -8 || bullet.x > width + 8) return false;
    const rock = cover(bullet);
    if (rock) {
      rock.hp -= bullet.damage;
      burst(state, bullet, rock.steel ? '#b6d8ff' : '#ffcc75', rock.hp <= 0 ? 10 : 3);
      return false;
    }
    // 只计入已进场、尚未击落的目标，避免一轮齐射重复加分和掉落。
    const enemy = state.enemies.find(target => target.hp > 0 && target.y >= target.radius && distance(bullet, target) <= bullet.radius + target.radius);
    if (enemy) {
      enemy.hp -= bullet.damage;
      if (enemy.hp <= 0) finishEnemy(state, enemy, random);
    } else if (!hitBoss(state, bullet)) return true;
    burst(state, bullet, '#fff0a8', 3, 2);
    return false;
  });
  state.enemies = state.enemies.filter(enemy => {
    if (enemy.hp <= 0 || enemy.y > height + enemy.radius || enemy.x < -enemy.radius || enemy.x > width + enemy.radius) return false;
    if (!crosses(previousPlayer, state.player, enemy, enemy.radius + playerRadius)) return true;
    damagePlayer(state);
    return false;
  });
  if (state.boss && [state.boss, ...state.boss.pods].some(part => part.hp > 0 && crosses(previousPlayer, state.player, part, part.radius + playerRadius))) damagePlayer(state);
  state.rocks = state.rocks.filter(rock => {
    if (rock.hp <= 0 || rock.y > height + rock.radius) return false;
    if (!crosses(previousPlayer, state.player, rock, rock.radius + playerRadius)) return true;
    damagePlayer(state);
    return rock.steel;
  });
  for (const beam of state.beams) {
    if (beam.warning <= 0 && Math.abs(beam.x - state.player.x) < beam.radius + playerRadius) damagePlayer(state);
  }
  state.enemyBullets = state.enemyBullets.filter(bullet => {
    if (bullet.y > height + 10 || bullet.y < -10 || bullet.x < -10 || bullet.x > width + 10) return false;
    if (cover(bullet)) return false;
    if (!crosses(previousPlayer, state.player, bullet, bullet.radius + playerRadius)) return true;
    damagePlayer(state);
    return false;
  });
}

function advancePoint(point, delta) {
  return { ...point, x: point.x + point.vx * delta, y: point.y + point.vy * delta };
}

export function stepPlaneGame(previous, input = {}, delta = 1 / 60, random = Math.random) {
  if (previous.status !== 'playing') return previous;
  const remaining = timer => Math.max(0, timer - delta);
  const player = previous.player;
  const position = planePosition(Number.isFinite(input.x) ? input.x : player.x, Number.isFinite(input.y) ? input.y : player.y);
  const state = {
    ...previous, elapsed: previous.elapsed + delta,
    player: { ...player, ...position, invincible: remaining(player.invincible), rapid: remaining(player.rapid), wingman: remaining(player.wingman) },
    bullets: previous.bullets.map(item => advancePoint(item, delta)),
    enemyBullets: previous.enemyBullets.map(item => advancePoint(item, delta)),
    enemies: previous.enemies.map(enemy => ({ ...enemy })),
    boss: previous.boss && { ...previous.boss, pods: previous.boss.pods.map(pod => ({ ...pod })) },
    rocks: previous.rocks.map(rock => ({ ...rock, y: rock.y + rock.speed * delta })),
    beams: previous.beams.map(beam => beam.warning > 0 ? { ...beam, warning: remaining(beam.warning) } : { ...beam, life: remaining(beam.life) }).filter(beam => beam.life > 0),
    drops: previous.drops.map(drop => ({ ...drop, y: drop.y + 58 * delta })),
    particles: previous.particles.filter(item => item.life > delta).map(item => ({ ...advancePoint(item, delta), life: item.life - delta })),
    fireTimer: remaining(previous.fireTimer), comboTimer: remaining(previous.comboTimer),
    messageTimer: remaining(previous.messageTimer), waveDelay: remaining(previous.waveDelay), lockDelay: remaining(previous.lockDelay),
  };
  if (!state.comboTimer) state.combo = 0;
  if (!state.fireTimer) fire(state);
  advanceWave(state, random);
  for (const enemy of state.enemies) moveEnemy(state, enemy, delta);
  if (state.boss) moveBoss(state, delta);
  resolveHits(state, player, random);
  if (state.status === 'gameover') return state;
  // 高空掉落也能落到机尾。只有拾取或完整飞出屏幕才移除，不按秒过期。
  state.drops = state.drops.filter(drop => {
    if (drop.y - drop.radius > height) return false;
    if (!crosses(player, state.player, drop, drop.radius + 16)) return true;
    collectDrop(state, drop);
    return false;
  });
  return state;
}

export function validPlaneState(value) {
  // 兼容早期只保存 best 和 stage 的最高分记录。
  return Boolean(value && typeof value === 'object' && (value.score === undefined || Number.isFinite(value.score))
    && Number.isFinite(value.best) && value.best >= 0 && Number.isInteger(value.stage) && value.stage > 0);
}
