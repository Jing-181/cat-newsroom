// 猫屿坦克用格子规划路线，移动和炮弹碰撞仍按战场坐标逐帧计算。
const columns = 11, rows = 15, cell = 36, margin = 24;
export const TANK_FIELD = Object.freeze({ width: columns * cell, height: rows * cell + margin * 2, cell, margin });
export const TANK_TYPES = {
  scout: { hp: 2, speed: 59, radius: 13, points: 90, color: '#ffb65e', reload: 2.4 },
  heavy: { hp: 5, speed: 32, radius: 16, points: 200, color: '#f5848f', reload: 2.7 },
  mortar: { hp: 3, speed: 38, radius: 14, points: 170, color: '#ca9bff', reload: 3.4 },
};
export const TANK_SUPPLIES = {
  shield: { name: '护盾', color: '#6befce' },
  rapid: { name: '速射', color: '#ffa076' },
  repair: { name: '维修', color: '#bded86' },
};

// 每幅地图顶部两排为登陆区，最下面的猫屋居中。砖墙、钢板和浅滩分别用 #、X、~ 表示。
const maps = [
  ['..##...##..', '.....X.....', '.X..#.#..X.', '...~~.~~...', '.#.......#.',
    '..XX...XX..', '.....#.....', '.##.....##.', '...X...X...', '....###....', '...#...#...'],
  ['.#...#...#.', '...X...X...', '.~~..#..~~.', '....#.#....', '..#.....#..',
    '.X..~~~..X.', '...#...#...', '.##..X..##.', '...........', '...#.#.#...', '....#.#....'],
  ['..#..~..#..', '.X..#.#..X.', '...#...#...', '..~~...~~..', '.#...X...#.',
    '....#.#....', '..X.....X..', '...~~.~~...', '.#.......#.', '..X.###.X..', '...#...#...'],
];
const waves = [
  [['scout', 1], ['scout', 9], ['heavy', 5]],
  [['heavy', 9], ['scout', 1], ['mortar', 5], ['scout', 9]],
  [['mortar', 1], ['scout', 5], ['heavy', 9], ['scout', 1], ['heavy', 5]],
];
const address = (column, row) => row * columns + column;
const baseCell = address(5, 13);
const playerCell = address(5, 11);
const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);
const angleTo = (first, second) => Math.atan2(second.y - first.y, second.x - first.x);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function tankPoint(index) {
  return { x: (index % columns + .5) * cell, y: margin + (Math.floor(index / columns) + .5) * cell };
}

function terrain(stage) {
  const blocks = [];
  maps[(stage - 1) % maps.length].forEach((line, row) => {
    [...line].forEach((symbol, column) => {
      if (symbol === '.') return;
      const index = address(column, row + 3);
      const type = { '#': 'brick', X: 'steel', '~': 'water' }[symbol];
      blocks.push({ ...tankPoint(index), index, type, hp: type === 'brick' ? 2 : Infinity });
    });
  });
  return blocks;
}

function announce(state, text) {
  state.message = text;
  state.messageTimer = 1.85;
}

function queueWave(state, entries, delay = .6) {
  state.queue = entries.map(([type, column], order) => ({
    type, index: address(state.stage % 2 ? column : columns - column - 1, 0),
    delay: delay + order * Math.max(1.15, 2 - (state.stage - 1) * .12),
  }));
}

function newPlayer() {
  return { ...tankPoint(playerCell), index: playerCell, radius: 13, speed: 174, heading: -Math.PI / 2,
    angle: -Math.PI / 2, path: [], shield: 0, rapid: 0, invincible: 0, reload: 0, focus: null };
}

export function createTankGame() {
  const state = {
    status: 'ready', stage: 1, wave: 1, phase: 'wave', elapsed: 0, score: 0, lives: 3,
    combo: 0, comboTimer: 0, message: '', messageTimer: 0, nextId: 1, waveDelay: 0,
    player: newPlayer(), base: { ...tankPoint(baseCell), index: baseCell, hp: 4, maxHp: 4, radius: 17, invincible: 0 },
    blocks: terrain(1), enemies: [], boss: null, shells: [], strikes: [], particles: [], drops: [], supplyGiven: false,
  };
  queueWave(state, waves[0]);
  return state;
}

export function startTankGame(state) {
  return state.status === 'ready' ? { ...state, status: 'playing' } : state;
}

// 只在下达指令或敌车抵达路口时寻路，不能从地图左边绕到同一行的右边。
function route(state, from, to, enemy = false) {
  if (from === to) return [];
  const blocked = new Set(state.blocks.map(block => block.index));
  if (!enemy) blocked.add(baseCell);
  else for (const unit of state.enemies) {
    if (unit.index === from) continue;
    blocked.add(unit.index);
    if (unit.next != null) blocked.add(unit.next);
  }
  if (blocked.has(to)) return [];
  const visited = new Map([[from, null]]);
  const frontier = [from];
  for (let cursor = 0; cursor < frontier.length; cursor++) {
    const current = frontier[cursor], column = current % columns;
    for (const next of [current + columns, current - 1, current + 1, current - columns]) {
      if (next < (enemy ? 0 : columns * 2) || next >= columns * rows || Math.abs(next % columns - column) > 1) continue;
      if (blocked.has(next) || visited.has(next)) continue;
      visited.set(next, current);
      if (next === to) {
        const path = [];
        for (let step = to; step !== from; step = visited.get(step)) path.unshift(step);
        return path;
      }
      frontier.push(next);
    }
  }
  return [];
}

// 点击敌车或砖块锁定火力，点空地才改变行驶路线。拖动途中保留已迈出的半格。
function command(state, input) {
  const player = state.player;
  const units = state.boss ? [...state.enemies, state.boss] : state.enemies;
  // 触屏扩大点按范围；重叠时优先离指尖最近的目标。
  let enemy, nearest = Infinity;
  if (!input.moveOnly) for (const unit of units) {
    const gap = distance(input, unit);
    if (gap < nearest && gap <= Math.max(unit.radius + 8, input.tapRadius || 0)) {
      enemy = unit;
      nearest = gap;
    }
  }
  if (enemy) {
    if (enemy.guarded) return announce(state, '先击毁护卫车');
    player.focus = { id: enemy.id };
    return;
  }
  const index = address(clamp(Math.floor(input.x / cell), 0, columns - 1), clamp(Math.floor((input.y - margin) / cell), 2, rows - 1));
  const block = state.blocks.find(item => item.index === index);
  if (block && input.moveOnly) return;
  if (block?.type === 'brick') {
    player.focus = { index };
    return;
  }
  if (block) return announce(state, block.type === 'water' ? '浅滩拦车 · 炮弹可以飞过' : '钢板挡弹 · 从侧面绕行');
  if (index === baseCell) return;
  player.focus = null;
  if ((player.path.at(-1) ?? player.index) === index) return;
  const first = player.path[0];
  const path = route(state, player.index, index);
  if (index !== player.index && !path.length) return;
  // 转弯先回到格心，避免斜穿墙角。沿原方向拖动时不折返。
  if (first != null && path[0] !== first && distance(player, tankPoint(player.index)) > .1) {
    const forward = route(state, first, index);
    if (forward.length && forward.length < path.length) {
      player.path = [first, ...forward];
      return;
    }
    path.unshift(player.index);
  }
  player.path = path;
}

function moveTo(unit, index, delta) {
  const position = tankPoint(index);
  const remaining = distance(unit, position);
  unit.heading = angleTo(unit, position);
  if (remaining <= unit.speed * delta) {
    Object.assign(unit, position, { index });
    return true;
  }
  unit.x += Math.cos(unit.heading) * unit.speed * delta;
  unit.y += Math.sin(unit.heading) * unit.speed * delta;
  return false;
}

// 射线与墙面取同一外沿，水面只拦履带。瞄准时可忽略作为目标的那一块砖。
const shellRadius = 3;
function clearShot(state, from, to, pierceBrick = false) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const edge = cell / 2 - 1 + shellRadius;
  return !state.blocks.some(block => {
    if (block === to || block.type === 'water' || block.hp <= 0 || (pierceBrick && block.type === 'brick')) return false;
    const offsetX = block.x - from.x, offsetY = block.y - from.y;
    if ((!dx && Math.abs(offsetX) > edge) || (!dy && Math.abs(offsetY) > edge)) return false;
    const startX = dx ? (offsetX - Math.sign(dx) * edge) / dx : -Infinity;
    const endX = dx ? (offsetX + Math.sign(dx) * edge) / dx : Infinity;
    const startY = dy ? (offsetY - Math.sign(dy) * edge) / dy : -Infinity;
    const endY = dy ? (offsetY + Math.sign(dy) * edge) / dy : Infinity;
    return Math.max(startX, startY, 0) <= Math.min(endX, endY, 1);
  });
}

function fire(state, origin, angle, speed, friendly) {
  state.shells.push({ x: origin.x, y: origin.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, friendly });
}

function drivePlayer(state, delta) {
  const player = state.player;
  if (player.path.length && moveTo(player, player.path[0], delta)) player.path.shift();
  const targets = [...state.enemies];
  if (state.boss && !state.boss.guarded) targets.push(state.boss);
  const chosen = player.focus?.index != null ? state.blocks.find(item => item.index === player.focus.index)
    : targets.find(unit => unit.id === player.focus?.id);
  if (!chosen) player.focus = null;
  const blocked = chosen && !clearShot(state, player, chosen);
  if (blocked && !player.blocked) announce(state, '射线受阻 · 换个位置');
  player.blocked = !!blocked;
  // 仍以手动锁定为先，自动炮塔优先拦截已经对准猫屋的敌车。
  let target = chosen && !blocked ? chosen : null;
  if (!target) {
    let priority = Infinity;
    for (const unit of targets) {
      const rank = distance(player, unit) - (unit.siege ? TANK_FIELD.width + TANK_FIELD.height : 0);
      if (rank >= priority || !clearShot(state, player, unit)) continue;
      priority = rank;
      target = unit;
    }
  }
  if (!target) {
    if (player.path.length) player.angle = player.heading;
    return;
  }
  // 炮弹有飞行时间，跟踪横向移动的车辆时稍微提前瞄准。
  const lead = distance(player, target) / 460;
  const speed = target.warning > 0 ? 0 : target === state.boss ? (target.tier === 1 ? 43 : 61) * target.direction : target.next != null ? target.speed : 0;
  const heading = target.heading ?? 0;
  const aim = { x: target.x + Math.cos(heading) * speed * lead, y: target.y + Math.sin(heading) * speed * lead };
  player.angle = angleTo(player, speed && clearShot(state, player, aim) ? aim : target);
  if (player.reload > 0) return;
  fire(state, player, player.angle, 460, true);
  player.reload = player.rapid > 0 ? .16 : .34;
}

function spawnEnemies(state, delta) {
  state.queue = state.queue.filter(spawn => {
    spawn.delay -= delta;
    if (spawn.delay > 0) return true;
    const spec = TANK_TYPES[spawn.type];
    state.enemies.push({ ...tankPoint(spawn.index), ...spec, id: state.nextId++, type: spawn.type, index: spawn.index,
      speed: spec.speed + Math.min(24, (state.stage - 1) * 3), maxHp: spec.hp, reload: 1.3, angle: Math.PI / 2, heading: Math.PI / 2 });
    return false;
  });
}

function markStrike(state, point, radius, warning) {
  state.strikes.push({ x: point.x, y: point.y, radius, warning, duration: warning });
}

// 后关迫击炮交替瞄准当前位置与前方两格，红圈生成后不追踪玩家。
function artilleryTarget(state, unit) {
  const path = state.player.path;
  if (state.stage === 1 || !unit.predict || path.length < 2) return state.player;
  return tankPoint(path[1]);
}

function driveEnemy(state, unit, delta) {
  const artillery = unit.type === 'mortar';
  const heavy = unit.type === 'heavy';
  const range = distance(unit, state.base);
  if (unit.warning > 0) {
    unit.warning -= delta;
    if (unit.warning <= 0) {
      for (const offset of heavy ? [-.1, .1] : [0]) fire(state, unit, unit.angle + offset, heavy ? 164 : 185, false);
      unit.reload = TANK_TYPES[unit.type].reload - Math.min(.55, (state.stage - 1) * .1);
      unit.siege = false;
    }
    return;
  }
  const siege = !artillery && range < 175 && clearShot(state, unit, state.base, heavy);
  const target = siege ? state.base : state.player;
  unit.reload -= delta;
  if (unit.reload <= 0 && artillery) {
    if (!state.strikes.length) {
      markStrike(state, artilleryTarget(state, unit), 40, state.stage === 1 ? 1.35 : 1.2);
      unit.predict = !unit.predict;
      unit.reload = TANK_TYPES.mortar.reload;
    }
  } else if (unit.reload <= 0 && (siege || (distance(unit, target) < 318 && clearShot(state, unit, target)))) {
    unit.angle = angleTo(unit, target);
    unit.siege = siege;
    unit.warning = (heavy ? .82 : .56) + (state.stage === 1 ? .15 : 0);
    return;
  }
  if (unit.next == null && !siege && !(artillery && unit.y >= 186)) {
    // 路被队友占住时稍后再试，避免每一帧都搜索整张地图。
    unit.retry = (unit.retry || 0) - delta;
    if (unit.retry <= 0) {
      const next = route(state, unit.index, baseCell, true)[0];
      if (next != null && next !== baseCell) unit.next = next;
      else unit.retry = .2;
    }
  }
  if (unit.next != null && moveTo(unit, unit.next, delta)) unit.next = null;
  unit.angle = artillery || siege ? angleTo(unit, target) : unit.heading;
}

// 半血时两辆护卫车接管护盾。交叉炮和迫击炮瞄准预警出现时的位置。
function driveBoss(state, delta) {
  const boss = state.boss;
  boss.guarded = state.enemies.length + state.queue.length > 0;
  if (boss.warning > 0) {
    boss.warning -= delta;
    if (boss.warning <= 0) {
      for (const offset of boss.spread) fire(state, boss, boss.angle + offset, 190, false);
    }
    return;
  }
  const speed = boss.tier === 1 ? 43 : 61;
  boss.x += boss.direction * speed * delta;
  if (boss.x <= 46 || boss.x >= TANK_FIELD.width - 46) boss.direction *= -1;
  boss.angle = angleTo(boss, state.player);
  boss.reload -= delta;
  if (boss.reload > 0) return;
  if (boss.round % 2 === 0) boss.warning = .8;
  else {
    markStrike(state, state.player, 46, state.stage === 1 ? 1.35 : 1.15);
    if (boss.tier === 2) {
      const side = state.player.x < TANK_FIELD.width / 2 ? 1 : -1;
      const ahead = state.stage > 1 && state.player.path.length >= 3 ? tankPoint(state.player.path[2]) : null;
      const fallback = { x: state.player.x + side * 105, y: state.player.y };
      markStrike(state, ahead && distance(ahead, state.player) > 95 ? ahead : fallback, 38, 1.55);
    }
  }
  boss.round++;
  boss.reload = boss.tier === 1 ? 1.85 : 1.5;
}

function burst(state, origin, color, count = 8) {
  if (state.effects === false) return;
  for (let index = 0; index < count; index++) {
    const angle = Math.PI * 2 * index / count, speed = 55 + (index % 3) * 29;
    state.particles.push({ x: origin.x, y: origin.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, color, life: .35 });
  }
}

// 补给落在可到达的陆地格；敌车在顶部登陆区被击落时，改投最近的空地。
function supplySpot(state, unit) {
  const occupied = new Set([baseCell, ...state.blocks.map(block => block.index)]);
  let best = null;
  for (let index = columns * 2; index < columns * rows; index++) {
    if (occupied.has(index)) continue;
    if (state.enemies.some(other => other !== unit && other.hp > 0 && other.index === index)) continue;
    const point = tankPoint(index), gap = distance(point, unit);
    if (!best || gap < best.gap) best = { ...point, gap };
  }
  return best;
}

function damage(state, unit) {
  if (unit.invincible > 0 || state.status !== 'playing') return;
  unit.invincible = 1.35;
  if (unit.shield) {
    unit.shield--;
    announce(state, '护盾抵挡一次攻击');
    burst(state, unit, TANK_SUPPLIES.shield.color);
    return;
  }
  if (unit === state.base) {
    unit.hp--;
    announce(state, '猫屋受击 · 快回防');
  } else {
    state.lives--;
    state.combo = 0;
    announce(state, '装甲受损 · 生命 −1');
  }
  burst(state, unit, '#ff9176');
  if (!state.lives || !state.base.hp) state.status = 'gameover';
}

function hitEnemy(state, unit) {
  if (unit.guarded) return;
  unit.hp--;
  if (unit === state.boss && unit.hp === unit.maxHp / 2) {
    unit.tier = 2;
    unit.guarded = true;
    unit.warning = 0;
    unit.reload = 1;
    unit.spread = [-.44, -.22, 0, .22, .44];
    queueWave(state, [['scout', 1], ['heavy', 9]], .1);
    announce(state, '击毁护卫车 · 解除首领护盾');
  }
  if (unit.hp > 0) return;
  state.combo++;
  state.comboTimer = 3.5;
  state.score += unit.points + Math.min(200, state.combo * 10);
  burst(state, unit, unit.color, 14);
  // 前两波各有一份补给，修复优先。进入下一张地图才清理未捡的补给。
  if (state.phase !== 'wave' || state.wave > 2 || state.supplyGiven) return;
  state.supplyGiven = true;
  const type = state.lives < 3 || state.base.hp < state.base.maxHp ? 'repair' : state.wave === 1 ? 'shield' : 'rapid';
  const spot = supplySpot(state, unit);
  if (spot) state.drops.push({ ...spot, type });
}

function resolveShells(state, delta) {
  state.shells = state.shells.filter(shell => {
    shell.x += shell.vx * delta;
    shell.y += shell.vy * delta;
    if (shell.x < 0 || shell.x > TANK_FIELD.width || shell.y < 0 || shell.y > TANK_FIELD.height) return false;
    const edge = cell / 2 - 1 + shellRadius;
    const block = state.blocks.find(item => item.type !== 'water' && Math.abs(shell.x - item.x) <= edge && Math.abs(shell.y - item.y) <= edge);
    if (block) {
      // 地形仅在砖墙受击时换引用，让未变化的地图复用同一张底图。
      if (block.type === 'brick') {
        state.blocks = block.hp === 1 ? state.blocks.filter(item => item !== block)
          : state.blocks.map(item => item === block ? { ...item, hp: item.hp - 1 } : item);
      }
      burst(state, shell, block.type === 'brick' ? '#ffbc82' : '#bedaf3', block.hp === 1 ? 9 : 3);
      return false;
    }
    const touches = unit => distance(shell, unit) <= shellRadius + unit.radius;
    if (shell.friendly) {
      const target = state.enemies.find(unit => unit.hp > 0 && touches(unit)) || (state.boss?.hp > 0 && touches(state.boss) && state.boss);
      if (!target) return true;
      hitEnemy(state, target);
    } else if (touches(state.player)) damage(state, state.player);
    else if (touches(state.base)) damage(state, state.base);
    else return true;
    burst(state, shell, '#ffdf8e', 4);
    return false;
  });
  state.enemies = state.enemies.filter(unit => unit.hp > 0);
}

function collectSupplies(state) {
  state.drops = state.drops.filter(drop => {
    if (distance(state.player, drop) > 24) return true;
    if (drop.type === 'shield') state.player.shield = 1;
    if (drop.type === 'rapid') state.player.rapid = 9;
    if (drop.type === 'repair') {
      state.base.hp = Math.min(state.base.maxHp, state.base.hp + 1);
      state.lives = Math.min(3, state.lives + 1);
    }
    state.score += 25;
    announce(state, `${TANK_SUPPLIES[drop.type].name} +25`);
    burst(state, drop, TANK_SUPPLIES[drop.type].color);
    return false;
  });
}

function advanceWave(state) {
  if (state.boss?.hp === 0) {
    state.stage++;
    state.wave = 1;
    state.phase = 'intermission';
    state.boss = null;
    state.shells = [];
    state.strikes = [];
    state.waveDelay = 1.8;
    announce(state, `守岛成功 · 前往第 ${state.stage} 关`);
    return;
  }
  if (state.boss || state.enemies.length || state.queue.length || state.waveDelay > 0) return;
  state.supplyGiven = false;
  if (state.phase === 'intermission') {
    state.blocks = terrain(state.stage);
    state.drops = [];
    state.base.hp = Math.min(state.base.hp + 1, state.base.maxHp);
    state.player = { ...newPlayer(), shield: state.player.shield, rapid: state.player.rapid };
    state.phase = 'wave';
  } else if (state.wave < waves.length) {
    state.wave++;
    announce(state, state.wave === 2 ? '红圈是落弹区 · 及时驶离' : '重甲车来袭 · 留意猫屋');
  } else {
    state.phase = 'boss';
    const hp = 16 + Math.min(6, state.stage) * 4;
    state.boss = { id: state.nextId++, x: TANK_FIELD.width / 2, y: 65, type: 'boss', hp, maxHp: hp, tier: 1,
      direction: 1, angle: Math.PI / 2, radius: 30, points: 1400, color: '#ff877c', reload: 1.2, round: 0, spread: [-.25, 0, .25] };
    announce(state, '潮汐重炮 · 躲开红线与落弹区');
    return;
  }
  queueWave(state, waves[state.wave - 1], 1.2);
}

// 帧与帧之间不共享可变的棋局对象，暂停时不消耗任何计时器。
export function stepTankGame(previous, input, delta = 1 / 60) {
  if (previous.status !== 'playing') return previous;
  const remaining = time => Math.max(0, time - delta);
  const copy = item => ({ ...item });
  const player = previous.player;
  const state = {
    ...previous, elapsed: previous.elapsed + delta, messageTimer: remaining(previous.messageTimer),
    waveDelay: remaining(previous.waveDelay), comboTimer: remaining(previous.comboTimer),
    player: { ...player, path: [...player.path], invincible: remaining(player.invincible), rapid: remaining(player.rapid), reload: remaining(player.reload) },
    base: { ...previous.base, invincible: remaining(previous.base.invincible) }, boss: previous.boss && copy(previous.boss),
    enemies: previous.enemies.map(copy), queue: previous.queue.map(copy), shells: previous.shells.map(copy),
    particles: previous.particles.filter(item => item.life > delta).map(item => ({ ...item, x: item.x + item.vx * delta, y: item.y + item.vy * delta, life: item.life - delta })),
    strikes: previous.strikes.map(copy), drops: [...previous.drops],
  };
  if (!state.comboTimer) state.combo = 0;
  if (state.phase === 'intermission') {
    advanceWave(state);
    return state;
  }
  if (Number.isFinite(input?.x) && Number.isFinite(input?.y)) command(state, input);
  spawnEnemies(state, delta);
  for (const enemy of state.enemies) driveEnemy(state, enemy, delta);
  if (state.boss) driveBoss(state, delta);
  drivePlayer(state, delta);
  resolveShells(state, delta);
  // 玩家堵路时敌车正面撞上：双方各掉一点，避免窄道里互相卡住。
  if (state.status === 'playing' && state.player.invincible <= 0) {
    const ram = state.enemies.find(unit => unit.hp > 0 && distance(unit, state.player) < unit.radius + state.player.radius + 2);
    if (ram) {
      hitEnemy(state, ram);
      damage(state, state.player);
      state.enemies = state.enemies.filter(unit => unit.hp > 0);
    }
  }
  state.strikes = state.strikes.filter(strike => {
    strike.warning -= delta;
    if (strike.warning > 0) return true;
    burst(state, strike, '#ff9970', 14);
    if (distance(state.player, strike) <= strike.radius + state.player.radius) damage(state, state.player);
    return false;
  });
  if (state.status === 'playing') {
    collectSupplies(state);
    advanceWave(state);
  }
  return state;
}
