import { TANK_FIELD, TANK_SUPPLIES, tankPoint } from '../../lib/tank-shooter.js';
import { cachedBackground, circle, drawDrop, drawPilot, drawStars, ring, shape } from './arcade-canvas.js';

const { width, height, cell } = TANK_FIELD;
const ink = '#102b46';
const mint = '#77f8da';
const cream = '#ffefc8';

function panel(context, left, top, sizeX, sizeY, radius, color) {
  context.beginPath();
  context.roundRect(left, top, sizeX, sizeY, radius);
  context.fillStyle = color;
  context.fill();
}

// 迎战画面用侧视履带和炮塔，战斗中切换到俯视图，驾驶员保持同一套造型。
function drawLaunch(context) {
  const sky = context.createLinearGradient(0, 0, 60, height);
  sky.addColorStop(0, '#142548');
  sky.addColorStop(.58, '#166180');
  sky.addColorStop(1, '#50beb4');
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  for (let index = 0; index < 68; index++) {
    circle(context, (index * 113) % width, (index * 47) % height, index % 4 ? .8 : 1.6, '#b3f7fb8f');
  }
  context.save();
  context.translate(18, -16);
  for (const radius of [86, 104]) ring(context, 180, 166, radius, '#97edec3d');
  drawStars(context);
  context.translate(180, 179);
  context.rotate(-.065);
  panel(context, -79, 13, 158, 43, 21, ink);
  panel(context, -73, 19, 146, 31, 16, '#43748b');
  for (const offset of [-54, -27, 0, 27, 54]) {
    circle(context, offset, 34, 12, '#163750');
    circle(context, offset, 34, 8, '#a4ced2');
    circle(context, offset, 34, 4, '#266275');
  }
  context.save();
  context.translate(29, -26);
  context.rotate(-.35);
  panel(context, 0, -11, 78, 22, 4, ink);
  panel(context, 0, -7, 78, 14, 3, '#ffe7b6');
  panel(context, 62, -16, 27, 32, 6, ink);
  panel(context, 66, -12, 19, 24, 3, '#ff9456');
  context.restore();
  shape(context, 'M-58 0 -48 -40 Q-43 -49 -31 -49 H29 Q43 -48 46 -36 L55 0Z', '#5cddcc', ink);
  shape(context, 'M-35 -41 -93 -66 -84 -49 -103 -40 -52 -34Z', '#ff7e59', ink);
  context.save();
  context.translate(-8, -48);
  context.scale(3.15, 3.15);
  drawPilot(context);
  context.restore();
  shape(context, 'M-94 11 -72 -13 H63 L90 6 84 19 H-86Z', cream, ink);
  shape(context, 'M-59 -6 H51 L65 11 H-73Z', '#20acae');
  shape(context, 'M-8 -5 0 0 8 -5 V3 L0 9 -8 3Z', '#ffdf75');
  for (const side of [-1, 1]) circle(context, side * 74, 7, 6, '#ff9759');
  context.restore();
  shape(context, 'M0 463 51 509 70 499 137 553 179 529 200 550 296 482 314 499 396 440 V588 H0Z', '#72d7ca80');
  shape(context, 'M0 525 Q74 506 134 561 Q239 526 261 556 Q349 490 396 509 V588 H0Z', '#afe9c6');
  shape(context, 'M0 557 Q80 543 212 574 Q356 533 396 548 V588 H0Z', '#267371');
  for (const [left, top, scale] of [[19, 565, 1.2], [50, 561, .9], [336, 559, .76], [364, 564, 1.35]]) {
    context.save();
    context.translate(left, top);
    context.scale(scale, scale);
    shape(context, 'M0 -63 -15 -35 -8 -35 -20 -14 -5 -14 -5 0 H5 V-14 H20 L8 -35 H15Z', '#267371');
    context.restore();
  }
}

function drawTerrain(context, blocks) {
  const sand = context.createLinearGradient(0, 0, 0, height);
  sand.addColorStop(0, '#153c5c');
  sand.addColorStop(.55, '#236062');
  sand.addColorStop(1, '#153749');
  context.fillStyle = sand;
  context.fillRect(0, 0, width, height);
  for (let index = 0; index < 165; index++) {
    const { x, y } = tankPoint(index);
    context.fillStyle = index % 2 ? '#a6ffe509' : '#102c430d';
    context.fillRect(x - cell / 2, y - cell / 2, cell, cell);
    context.fillStyle = '#afffe939';
    context.fillRect(x - cell / 2 - 1, y - cell / 2 - 1, 2, 2);
    if (index % 13 === 0 || index % 17 === 0) {
      context.fillStyle = '#87d8b943';
      context.fillRect(x - 4, y, 2, 4);
      context.fillRect(x, y - 3, 2, 6);
      context.fillRect(x + 4, y + 1, 2, 3);
    }
  }
  for (const block of blocks) if (block.type !== 'water') drawBlock(context, block, 0);
}

// 只缓存当前地图，水纹、登陆预警和猫屋耐久仍按实况绘制。
const drawMap = cachedBackground(TANK_FIELD, drawTerrain);
function drawGround(context, state, time) {
  drawMap(context, state.blocks);
  for (const spawn of state.queue) {
    if (spawn.delay > 1.2) continue;
    const { x, y } = tankPoint(spawn.index);
    ring(context, x, y, 12 + spawn.delay * 10, '#ffb372', 1.6);
    context.save();
    context.translate(x, y + Math.sin(time * 8) * 2);
    shape(context, 'M-9 -7 0 -2 9 -7 V-2 L0 4 -9 -2Z M-9 1 0 6 9 1 V6 L0 12 -9 6Z', '#ffb372');
    context.restore();
  }
  for (const block of state.blocks) if (block.type === 'water') drawBlock(context, block, time);
  drawBase(context, state.base);
}

function drawBlock(context, block, time) {
  context.save();
  context.translate(block.x, block.y);
  if (block.type === 'water') {
    context.fillStyle = '#1980a3';
    context.fillRect(-18, -18, cell, cell);
    context.fillStyle = '#4bc2c8';
    context.fillRect(-18, -18, cell, 3);
    for (const line of [-1, 0, 1]) {
      panel(context, -7 + Math.sin(time * 2 + block.index + line * 2) * 7, line * 8, 14, 2, 1, '#86e5e4');
    }
  } else if (block.type === 'brick') {
    panel(context, -17, -17, 34, 36, 4, '#753f3b');
    for (const row of [-1, 0, 1]) {
      const split = row === 0 ? -5 : 5;
      for (const [start, end] of [[-16, split - 1], [split + 1, 16]]) {
        panel(context, start, row * 11 - 5, end - start, 10, 2, row === 0 ? '#d2714c' : '#e78456');
        panel(context, start, row * 11 - 5, end - start, 2, 1, '#ffc380');
      }
    }
    if (block.hp === 1) shape(context, 'M-9 -17 -1 -5 -6 1 7 17 3 4 10 1 2 -3 4 -7Z', '#663b3b');
  } else {
    panel(context, -17, -17, 34, 36, 5, '#122c47');
    panel(context, -16, -16, 32, 30, 4, '#99bbd1');
    panel(context, -13, -12, 26, 24, 3, '#456783');
    shape(context, 'M-8 -5 -5 -8 0 -3 5 -8 8 -5 3 0 8 5 5 8 0 3 -5 8 -8 5 -3 0Z', '#89aec8');
    for (const side of [-1, 1]) circle(context, 11 * side, -11, 1.6, '#d0eaf5');
  }
  context.restore();
}

function drawBase(context, base) {
  context.save();
  context.translate(base.x, base.y);
  ring(context, 0, 0, 25, base.invincible > 0 ? '#ff7788' : '#70f2ce65', 2);
  panel(context, -17, -7, 34, 26, 4, ink);
  panel(context, -15, -8, 30, 24, 3, cream);
  shape(context, 'M-21 -6 -15 -11 -16 -21 -7 -17 0 -22 7 -17 16 -21 15 -11 21 -6 21 -3 H-21Z', '#ff9c56', ink);
  panel(context, -8, 0, 16, 17, 6, '#22637a');
  circle(context, 0, 10, 3, cream);
  for (const offset of [-3, 0, 3]) circle(context, offset, offset ? 6 : 4.5, 1.1, cream);
  for (let index = 0; index < base.maxHp; index++) panel(context, index * 10 - 19, 24, 8, 4, 2, index < base.hp ? mint : '#102b46');
  context.restore();
}

// 车体朝行驶方向，炮塔独立瞄准。重甲、迫击炮和首领能通过轮廓识别。
function drawTank(context, unit, time) {
  const boss = unit.type === 'boss', player = !unit.type, heavy = unit.type === 'heavy';
  const color = player ? '#49e5c6' : unit.color;
  context.save();
  context.translate(unit.x, unit.y);
  if (unit.shield || unit.guarded) {
    circle(context, 0, 0, unit.radius + 6, '#72eaff28');
    ring(context, 0, 0, unit.radius + 6, '#8af6ff', 2);
  }
  if (unit.invincible > 0) context.globalAlpha = .72 + .17 * Math.sin(time * 22);
  const scale = boss ? 2 : heavy ? 1.13 : player ? 1.04 : .92;
  context.scale(scale, scale);
  context.save();
  context.rotate((unit.heading ?? Math.PI / 2) + Math.PI / 2);
  panel(context, -15, -13, 30, 30, 6, '#0d283c99');
  for (const side of [-1, 1]) {
    panel(context, side * 11 - 4, -14, 8, 28, 3, ink);
    for (let row = -2; row <= 2; row++) panel(context, side * 11 - 3, row * 5 - 2, 6, 3, 1, '#456981');
  }
  panel(context, -10, -13, 20, 26, 4, color);
  panel(context, -7, -12, 14, 3, 1, cream);
  for (const side of [-1, 1]) circle(context, side * 6, 10, 1.7, '#ff684e');
  context.restore();
  context.save();
  context.rotate(unit.angle + Math.PI / 2);
  for (const offset of boss || heavy ? [-5, 5] : [0]) {
    const size = unit.type === 'mortar' ? 10 : 6;
    panel(context, offset - size / 2 - 1, -20, size + 2, 18, 2, ink);
    panel(context, offset - size / 2, -19, size, 16, 1, unit.warning > 0 ? '#ff5a60' : color);
    panel(context, offset - size / 2 - 1, -19, size + 2, 4, 1, cream);
  }
  circle(context, 0, 0, 10, ink);
  circle(context, 0, 0, 8, color);
  context.restore();
  if (player) {
    context.translate(0, 2);
    context.scale(.67, .67);
    drawPilot(context);
  } else if (boss) {
    shape(context, 'M-9 -2 -9 -10 -4 -6 4 -6 9 -10 9 -2 Q9 7 0 8 Q-9 7 -9 -2Z', '#282e53');
    shape(context, 'M-7 -3 -2 -1 -4 1Z M7 -3 2 -1 4 1Z', '#ffdd85');
    circle(context, 0, 4, 1.8, unit.guarded ? mint : '#ff6d60');
  } else {
    circle(context, 0, 0, 5, ink);
    circle(context, 0, 0, 2.5, unit.warning > 0 ? '#ff4c6a' : cream);
  }
  context.restore();
  if (!player && !boss && unit.hp < unit.maxHp) {
    panel(context, unit.x - 12, unit.y + 19, 24, 3, 1, ink);
    panel(context, unit.x - 12, unit.y + 19, 24 * unit.hp / unit.maxHp, 3, 1, color);
  }
}

function drawWarnings(context, state, units) {
  context.save();
  context.setLineDash([6, 5]);
  for (const unit of units) {
    if (!(unit.warning > 0)) continue;
    // 瞄准猫屋时把危险标记落在基地上，窄屏也能分辨回防时机。
    if (unit.siege) ring(context, state.base.x, state.base.y, 26 + unit.warning * 10, '#ff887e', 3);
    context.strokeStyle = unit.siege ? '#ff887e' : '#ff9c94';
    context.lineWidth = unit.siege ? 2.4 : 1.6;
    for (const offset of unit.spread || (unit.type === 'heavy' ? [-.1, .1] : [0])) {
      context.beginPath();
      context.moveTo(unit.x, unit.y);
      context.lineTo(unit.x + Math.cos(unit.angle + offset) * 730, unit.y + Math.sin(unit.angle + offset) * 730);
      context.stroke();
    }
  }
  for (const strike of state.strikes) {
    // 外圈标出车体中心必须离开的范围，内圈收缩表示倒计时。
    ring(context, strike.x, strike.y, strike.radius + state.player.radius, '#ffb99a', 1.5);
    circle(context, strike.x, strike.y, strike.radius, '#ff526b55');
    ring(context, strike.x, strike.y, strike.radius, '#ff8b7d', 2);
    ring(context, strike.x, strike.y, strike.radius * strike.warning / strike.duration, '#ffdf80', 2);
  }
  context.restore();
}

function drawOrders(context, state, units) {
  const { player, blocks } = state;
  if (player.path.length) {
    context.save();
    context.strokeStyle = mint;
    context.lineWidth = 2;
    context.setLineDash([4, 6]);
    context.beginPath();
    context.moveTo(player.x, player.y);
    for (const step of player.path) {
      const point = tankPoint(step);
      context.lineTo(point.x, point.y);
    }
    context.stroke();
    context.restore();
    const last = tankPoint(player.path.at(-1));
    ring(context, last.x, last.y, 8, mint, 2);
  }
  if (!player.focus) return;
  const focus = player.focus.id ? units.find(unit => unit.id === player.focus.id) : blocks.find(item => item.index === player.focus.index);
  if (focus) ring(context, focus.x, focus.y, (focus.radius || 16) + 6, '#ffda76', 2);
}

export function drawTankScene(context, state, reducedMotion) {
  context.lineJoin = 'round';
  if (state.status === 'ready') return drawLaunch(context);
  const time = reducedMotion ? 0 : state.elapsed;
  const units = state.boss ? [...state.enemies, state.boss] : state.enemies;
  drawGround(context, state, time);
  drawWarnings(context, state, units);
  drawOrders(context, state, units);
  for (const drop of state.drops) drawDrop(context, drop, TANK_SUPPLIES[drop.type].color);
  for (const unit of units) drawTank(context, unit, time);
  drawTank(context, state.player, time);
  for (const shell of state.shells) {
    circle(context, shell.x, shell.y, 5, shell.friendly ? '#ffc359' : '#ff4c72');
    circle(context, shell.x, shell.y, 2.6, shell.friendly ? '#fffab9' : '#ffd5cc');
  }
  if (!reducedMotion) for (const spark of state.particles) circle(context, spark.x, spark.y, 9 * spark.life, spark.color);
}
