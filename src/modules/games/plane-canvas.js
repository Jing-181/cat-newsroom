import { ENEMY_TYPES, PLANE_FIELD, POWERUPS, wingmanPosition } from '../../lib/plane-shooter.js';
import { cachedBackground, circle, drawDrop, drawPilot, drawStars, ring, shape } from './arcade-canvas.js';

const { width, height } = PLANE_FIELD;
const stars = Array.from({ length: 42 }, (_, index) => ({
  x: (index * 137 + 20) % width, y: (index * 247) % height, size: index % 7 === 0 ? 1.6 : .8, speed: 12 + index % 4 * 9,
}));
const hulls = {
  scout: 'M0 15 -16 -4 -14 -11 0 -5 14 -11 16 -4Z',
  drone: 'M-17 8 -19 -8 -13 -13 -7 -4 0 -11 7 -4 13 -13 19 -8 17 8 9 7 0 16 -9 7Z',
  zigzag: 'M-22 5 -12 -9 -4 -6 0 -15 4 -6 12 -9 22 5 11 2 13 12 0 7 -13 12 -11 2Z',
  diver: 'M0 21 -7 6 -19 -1 -9 -4 -12 -17 0 -8 12 -17 9 -4 19 -1 7 6Z',
  sniper: 'M0 20 -6 5 -20 12 -15 -8 -6 -5 0 -18 6 -5 15 -8 20 12 6 5Z',
  gunship: 'M-25 9 -25 -7 -18 -16 -10 -9 0 -18 10 -9 18 -16 25 -7 25 9 14 14 10 9 0 18 -10 9 -14 14Z',
  supply: 'M-18 -7 Q-18 -15 -10 -15 H10 Q18 -15 18 -7 V5 L9 15 H-9 L-18 5Z',
};

function drawSky(context, ready) {
  const sky = context.createLinearGradient(0, 0, 86, height);
  sky.addColorStop(0, '#101e45');
  sky.addColorStop(.56, '#18557a');
  sky.addColorStop(1, ready ? '#46b6c2' : '#1b4661');
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  const glow = context.createRadialGradient(180, 212, 0, 180, 212, 290);
  glow.addColorStop(0, ready ? '#46e7e989' : '#279ab543');
  glow.addColorStop(1, '#1b698600');
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
}

function drawClouds(context, time, ready) {
  for (const star of stars) {
    const y = (star.y + time * star.speed) % height;
    context.fillStyle = star.size > 1 ? '#b6fffbb3' : '#dcffff87';
    context.fillRect(star.x, y, star.size, star.size * (ready ? 1 : 2));
  }
  // 云带沿边缘经过，中间给弹道和道具留出干净的背景。
  for (let index = 0; index < 8; index++) {
    const y = (index * 191 + time * 25) % (height + 120) - 60;
    context.save();
    context.translate(index % 2 ? width + 8 : -8, y);
    context.scale(index % 2 ? -1 : 1, 1);
    shape(context, 'M0 -26 Q26 -47 42 -17 Q69 -23 78 -5 Q96 -5 108 10 L0 10Z', '#b9f6ff0e');
    context.restore();
  }
}

// 渐变只铺一次，低负载时连同星光和云带一起缓存。
const drawBackdrop = cachedBackground(PLANE_FIELD, (brush, still) => {
  drawSky(brush, false);
  if (still) drawClouds(brush, 0, false);
});

function drawFighter(context, x, y, scale, time) {
  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  const flame = 1 + Math.sin(time * 25) * .14;
  for (const side of [-1, 1]) {
    context.save();
    context.translate(side * 11, 11);
    context.scale(1, flame);
    shape(context, 'M-4 0 Q-5 8 0 18 Q5 8 4 0Z', '#ff9849');
    shape(context, 'M-2 0 Q-3 6 0 13 Q3 6 2 0Z', '#fff7a1');
    context.restore();
  }
  shape(context, 'M-8 -10 Q0 -39 8 -10 L25 1 Q29 4 28 11 L13 9 10 14 0 19 -10 14 -13 9 -28 11 Q-29 4 -25 1Z', '#fff1cf', '#112944');
  shape(context, 'M-27 6 -19 1 -17 10 -27 11Z M27 6 19 1 17 10 27 11Z M-10 14 0 19 10 14 8 10 -8 10Z', '#ff9055');
  shape(context, 'M-13 11 -10 -7 0 -16 10 -7 13 11 0 16Z', '#28b6bc');
  drawPilot(context);
  context.restore();
}

function drawLaunch(context) {
  for (const radius of [86, 104]) ring(context, 180, 180, radius, '#97edec3d');
  drawStars(context);
  drawFighter(context, 66, 241, .85, 0);
  drawFighter(context, 294, 241, .85, 0);
  drawFighter(context, 180, 165, 3.15, 0);
  shape(context, 'M0 548 Q47 522 74 572 Q115 561 136 602 Q163 596 180 624 Q217 585 259 591 Q286 540 325 554 Q338 515 360 516 V640 H0Z', '#abe7e985');
  shape(context, 'M0 597 Q28 562 60 595 Q88 579 119 621 Q163 605 187 639 Q203 612 244 620 Q277 580 311 594 Q325 558 360 567 V640 H0Z', '#dcfff9ac');
}

function drawEnemy(context, enemy, time) {
  if (enemy.y < -30) return;
  const color = ENEMY_TYPES[enemy.type].color;
  context.save();
  context.translate(enemy.x, enemy.y);
  if (enemy.warning > 0 || enemy.diving) context.rotate(-enemy.angle);
  if (enemy.warning > 0) {
    context.save();
    context.setLineDash([7, 7]);
    context.strokeStyle = '#ffb6a9';
    context.lineWidth = 1.6;
    context.beginPath();
    context.moveTo(0, 18);
    context.lineTo(0, 780);
    context.stroke();
    context.restore();
    ring(context, 0, 0, enemy.radius + enemy.warning * 14, '#ffbea0');
  } else if (enemy.type === 'zigzag') context.rotate(Math.cos(time * 2.5 + enemy.phase) * -.32);
  shape(context, hulls[enemy.type], color, '#102844');
  if (enemy.type === 'supply') {
    shape(context, 'M-13 -9 H13 V8 H-13Z', '#235466');
    shape(context, 'M-2 -7 H2 V-3 H7 V2 H2 V6 H-2 V2 H-7 V-3 H-2Z', '#d1ff99');
  } else {
    if (enemy.type === 'gunship') shape(context, 'M-20 -8 H-14 V13 H-20Z M14 -8 H20 V13 H14Z', '#355489');
    circle(context, 0, 0, enemy.radius * .4, '#1b3050');
    circle(context, 0, 1, enemy.type === 'sniper' ? 4.5 : 3, enemy.warning > 0 ? '#ff6479' : '#fff2cb');
  }
  context.restore();
  if (enemy.hp < enemy.maxHp) {
    context.fillStyle = '#ffffff70';
    context.fillRect(enemy.x - 12, enemy.y - enemy.radius - 6, 24, 2);
    context.fillStyle = color;
    context.fillRect(enemy.x - 12, enemy.y - enemy.radius - 6, 24 * enemy.hp / enemy.maxHp, 2);
  }
}

// 预警和命中共用光束的中心、半径，倒计时结束前不造成伤害。
function drawBeam(context, beam) {
  context.save();
  context.translate(beam.x, 0);
  const radius = beam.radius;
  context.fillStyle = beam.warning > 0 ? '#ff666434' : '#ff4b72bd';
  context.fillRect(-radius, 0, radius * 2, height);
  if (beam.warning > 0) {
    context.setLineDash([8, 5]);
    context.lineWidth = 1.5;
    context.strokeStyle = '#ffae90';
    context.strokeRect(-radius, 0, radius * 2, height);
    context.setLineDash([]);
    for (let y = 46; y < height; y += 92) {
      circle(context, 0, y, 10, '#8b2643');
      ring(context, 0, y, 10 + beam.warning * 6, '#ffb590');
      context.fillStyle = '#ffddae';
      context.fillRect(-1.5, y - 6, 3, 7);
      circle(context, 0, y + 5, 1.6, '#ffddae');
    }
  } else {
    context.fillStyle = '#ffa576';
    context.fillRect(-11, 0, 22, height);
    context.fillStyle = '#fff1c5';
    context.fillRect(-5, 0, 10, height);
  }
  context.restore();
}

function drawRock(context, rock) {
  context.save();
  context.translate(rock.x, rock.y);
  const color = rock.steel ? '#8cb0d0' : '#ffb35c';
  shape(context, 'M-21 -8 -10 -21 8 -21 22 -9 20 12 8 22 -12 20 -23 6Z', color, '#102840');
  if (rock.steel) {
    shape(context, 'M-17 -6 -7 -16 6 -16 17 -6 15 10 6 16 -8 14 -17 6Z', '#425575');
    shape(context, 'M-11 0 0 -7 11 0 11 5 0 -2 -11 5Z M-10 8 0 2 10 8 6 11 0 7 -6 11Z', '#aac8de');
    for (const side of [-1, 1]) circle(context, side * 12, -9, 2, '#dbedfc');
  } else {
    shape(context, 'M-18 -6 -9 -17 8 -17 -2 -6 -9 7Z', '#ffe09a');
    shape(context, 'M-7 8 9 -10 19 -7 14 10 4 16Z', '#cf7340');
    if (rock.hp < 3) shape(context, 'M-7 -19 -2 -1 4 -2 -3 18 10 -6 1 -6Z', '#774038');
    if (rock.hp === 1) shape(context, 'M-16 16 -8 1 0 4 20 -10 4 9 -7 7Z', '#774038');
  }
  context.restore();
}

// 用薄荷色箭头标出整排浮岩的天然缺口，不覆盖实际弹道。
function drawGate(context, gate) {
  context.save();
  context.translate(gate.gapX, gate.y);
  context.fillStyle = '#75ffce20';
  context.fillRect(-28, -28, 56, 80);
  for (const side of [-1, 1]) {
    context.fillStyle = '#86ffcf96';
    context.fillRect(side * 28, -28, 1.5, 80);
  }
  shape(context, 'M-12 -1 0 -11 12 -1 12 5 0 -5 -12 5Z M-12 10 0 0 12 10 12 16 0 6 -12 16Z', '#87ffcf');
  context.restore();
}

function drawBoss(context, boss) {
  const color = ['#cf94ff', '#ff8db6', '#ff846c'][boss.tier - 1];
  const guarded = boss.pods.some(pod => pod.hp > 0);
  if (boss.aim) {
    context.save();
    context.translate(boss.x, boss.y);
    context.rotate(-Math.atan2(boss.aim.x - boss.x, boss.aim.y - boss.y));
    context.setLineDash([8, 6]);
    context.strokeStyle = '#ffbc95';
    context.lineWidth = 1.5;
    for (const offset of [-.16, 0, .16]) {
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(Math.sin(offset) * 780, Math.cos(offset) * 780);
      context.stroke();
    }
    context.restore();
    ring(context, boss.aim.x, boss.aim.y, 17, '#ffa67c', 2);
  }
  context.save();
  context.translate(boss.x, boss.y);
  if (guarded) {
    circle(context, 0, 0, 41, '#78d9fa42');
    ring(context, 0, 0, 41, '#78d9fa', 2);
  }
  shape(context, 'M-42 8 -51 -11 -33 -8 -30 -43 -9 -28 9 -28 30 -43 33 -8 51 -11 42 8 29 15 Q0 55 -29 15Z', color, '#181c44');
  shape(context, 'M-33 -12 -8 -2 0 -6 8 -2 33 -12 Q32 25 0 31 Q-32 25 -33 -12Z', '#242d58');
  shape(context, 'M-23 -1 -7 5 Q-19 14 -23 -1Z M23 -1 7 5 Q19 14 23 -1Z M-6 11 6 11 0 17Z', '#ffe6a6');
  for (let index = 0; index < boss.tier; index++) circle(context, (index - (boss.tier - 1) / 2) * 10, -16, 3, '#fff3bd');
  if (!guarded) {
    circle(context, 0, 17, 10, '#ff6a4c');
    circle(context, 0, 17, 6, boss.hitTimer > 0 ? '#fff' : '#ffefac');
    ring(context, 0, 17, 13, '#ffce70', 1.5);
  }
  context.restore();
  for (const pod of boss.pods) {
    if (pod.hp <= 0) continue;
    circle(context, pod.x, pod.y, pod.radius + 1, '#1c3050');
    ring(context, pod.x, pod.y, pod.radius, color, 3);
    circle(context, pod.x, pod.y, 8, pod.hitTimer > 0 ? '#fff' : '#ff9448');
    circle(context, pod.x, pod.y, 4, '#fff7bb');
    context.fillStyle = '#1b2c50';
    context.fillRect(pod.x - 14, pod.y + 20, 28, 4);
    context.fillStyle = '#ffdc71';
    context.fillRect(pod.x - 14, pod.y + 20, 28 * pod.hp / pod.maxHp, 4);
  }
}

export function drawPlaneScene(context, state, reducedMotion) {
  const time = reducedMotion ? 0 : state.elapsed;
  context.lineJoin = 'round';
  if (state.status === 'ready') {
    drawSky(context, true);
    drawClouds(context, 0, true);
    drawLaunch(context);
    return;
  }
  drawBackdrop(context, reducedMotion);
  if (!reducedMotion) drawClouds(context, time, false);
  const gate = state.rocks.find(rock => rock.gapX != null);
  if (gate) drawGate(context, gate);
  for (const beam of state.beams) drawBeam(context, beam);
  if (!reducedMotion) {
    for (const particle of state.particles) {
      circle(context, particle.x, particle.y, particle.size * particle.life / .38, particle.color);
    }
  }
  for (const bullet of state.bullets) {
    context.fillStyle = '#ffc45a';
    context.fillRect(bullet.x - 2, bullet.y - 7, 4, 13);
    context.fillStyle = '#fff7bc';
    context.fillRect(bullet.x - 1, bullet.y - 7, 2, 9);
  }
  for (const enemy of state.enemies) drawEnemy(context, enemy, time);
  if (state.boss) drawBoss(context, state.boss);
  for (const rock of state.rocks) drawRock(context, rock);
  for (const drop of state.drops) drawDrop(context, drop, POWERUPS[drop.type].color);
  const player = state.player;
  if (player.wingman > 0) {
    for (const side of [-1, 1]) {
      const wing = wingmanPosition(player, side);
      drawFighter(context, wing.x, wing.y, .42, time);
    }
  }
  if (player.shield) ring(context, player.x, player.y, 31, POWERUPS.shield.color, player.shield + 1);
  if (player.invincible > 0) context.globalAlpha = .64 + .15 * Math.sin(time * 20);
  drawFighter(context, player.x, player.y, 1, time);
  context.globalAlpha = 1;
  for (const bullet of state.enemyBullets) {
    circle(context, bullet.x, bullet.y, bullet.radius + 1, '#ff586d');
    circle(context, bullet.x, bullet.y, bullet.radius - 2, '#ffd3ae');
  }
}
