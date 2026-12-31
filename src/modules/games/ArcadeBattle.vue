<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { Play, RotateCcw, Trophy } from 'lucide-vue-next';
import { createPlayer } from '../../lib/motion/player.js';
import { spaceByKey } from '../../lib/isle.js';
import ArcadeRoom from './ArcadeRoom.vue';

// 空战与坦克共用帧循环和输入坐标换算，具体的走位、射击和计分留在各自规则层。
const props = defineProps({ game: { type: Object, required: true } });
const game = props.game;
const title = spaceByKey[game.mode].title;
const instructions = matchMedia('(pointer: coarse)').matches && game.touchInstructions ? game.touchInstructions : game.instructions;
const storageKey = `cat-newsroom-games-${game.mode}-v1`;
const canvas = ref(null), primary = ref(null);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const highScore = ref(readHighScore());
let state = game.create();
let target, drag, context, observer, bounds;
let previousTime = 0, lastHudAt = 0, pendingTime = 0, lastDrawAt = 0;
let slowFrames = 0, inputPending = false;
let lightweight = navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4 || !!navigator.connection?.saveData;
const tick = 1 / 60;
// 每次整体替换仪表快照，图标组件与游戏对象无需深度代理。
const hud = shallowRef(snapshot());
const clock = createPlayer({ duration: 3600, watchVisibility: false, onFrame: frame });

function readHighScore() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
    return Number.isSafeInteger(saved.best) && saved.best > 0 ? saved.best : 0;
  } catch { return 0; }
}

function snapshot() {
  const { status, score, stage, wave, lives, combo, message, messageTimer } = state;
  return {
    status, score, lives, combo, message: messageTimer > 0 ? message : '',
    stageText: `第 ${stage} 关 · ${state.phase === 'boss' ? '首领战' : `第 ${wave} 波`}`,
    progress: state.phase === 'boss' ? 100 : wave * 25,
    ...game.describe(state),
  };
}

function updateHud() {
  lastHudAt = state.elapsed;
  hud.value = snapshot();
  if (state.score <= highScore.value) return;
  highScore.value = state.score;
  try { localStorage.setItem(storageKey, JSON.stringify({ best: state.score, stage: state.stage })); } catch {}
}

function draw() {
  if (context) game.draw(context, state, reduced.matches || lightweight);
  lastDrawAt = state.elapsed;
  inputPending = false;
}

function resizeCanvas() {
  const element = canvas.value;
  if (!element) return;
  bounds = element.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  // 限制高像素密度手机的填充量，不改变触控坐标与命中范围。
  const budget = lightweight ? 240000 : 480000;
  const ratio = Math.min(window.devicePixelRatio || 1, lightweight ? 1.25 : 1.5, Math.sqrt(budget / (bounds.width * bounds.height)));
  const width = Math.floor(bounds.width * ratio), height = Math.floor(bounds.height * ratio);
  if (context && element.width === width && element.height === height) return;
  element.width = width;
  element.height = height;
  context = element.getContext('2d', { alpha: false });
  context.setTransform(element.width / game.field.width, 0, 0, element.height / game.field.height, 0, 0);
  draw();
}

function frame(time) {
  // 固定步长让高刷屏和短暂掉帧时的射速、碰撞与拾取保持一致。
  const interval = time - previousTime;
  pendingTime += Math.min(.1, Math.max(0, interval));
  previousTime = time;
  // 持续掉帧才降档，战斗规则保持 60 步，操作优先于省帧。
  slowFrames = interval > .026 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
  if (!lightweight && slowFrames >= 20) {
    lightweight = true;
    resizeCanvas();
  }
  if (pendingTime < tick) return;
  state.effects = !lightweight && !reduced.matches;
  while (pendingTime >= tick) {
    state = game.step(state, target, tick);
    if (!game.follow) target = undefined;
    pendingTime -= tick;
  }
  if (!lightweight || inputPending || state.status === 'gameover' || state.elapsed - lastDrawAt >= tick * 1.9) draw();
  if (state.status === 'gameover') {
    clock.stop();
    updateHud();
    nextTick(() => primary.value?.focus({ preventScroll: true }));
  } else if (state.elapsed - lastHudAt >= .15 || state.score !== hud.value.score || state.lives !== hud.value.lives) updateHud();
}

function pointerDown(event) {
  if (state.status !== 'playing' || !event.isPrimary || event.button !== 0 || drag) return;
  if (event.currentTarget !== canvas.value && (!game.follow || event.pointerType === 'mouse')) return;
  bounds = canvas.value.getBoundingClientRect();
  canvas.value.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  if (game.follow || event.pointerType === 'mouse') pointerMove(event);
}

function pointerMove(event) {
  if (state.status !== 'playing' || !event.isPrimary || (drag && drag.id !== event.pointerId)) return;
  const scaleX = game.field.width / bounds.width, scaleY = game.field.height / bounds.height;
  if (!game.follow) {
    if (!drag) return;
    // 手指轻颤仍算点按。拖动中只下达移动指令，不会误锁路过的砖墙。
    const touch = event.pointerType !== 'mouse';
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= (touch ? 7 : 3)) drag.moved = true;
    if (!drag.moved && event.type !== (touch ? 'pointerup' : 'pointerdown')) return;
    target = {
      x: (event.clientX - bounds.left) * scaleX, y: (event.clientY - bounds.top) * scaleY,
      moveOnly: !!drag.moved, tapRadius: touch ? Math.min(30, 22 * scaleX) : 0,
    };
  } else if (event.pointerType === 'mouse') {
    // 居中战场可能只平移而不触发 ResizeObserver，悬停直接用画布内坐标。
    target = game.follow(event.offsetX * scaleX, event.offsetY * scaleY);
  } else if (drag) {
    target = game.follow(target.x + (event.clientX - drag.x) * scaleX, target.y + (event.clientY - drag.y) * scaleY);
    drag.x = event.clientX;
    drag.y = event.clientY;
  } else return;
  inputPending = true;
}

function pointerEnd(event) {
  if (drag?.id !== event.pointerId) return;
  if (event.type === 'pointerup') pointerMove(event);
  drag = null;
}

function begin() {
  if (state.status === 'gameover') state = game.create();
  state = state.status === 'paused' ? { ...state, status: 'playing' } : game.start(state);
  target = game.follow?.(state.player.x, state.player.y);
  previousTime = pendingTime = slowFrames = 0;
  drag = null;
  updateHud();
  draw();
  clock.play();
  canvas.value.focus({ preventScroll: true });
}

function pause() {
  if (state.status !== 'playing') return;
  clock.stop();
  drag = null;
  state.status = 'paused';
  updateHud();
  nextTick(() => primary.value?.focus({ preventScroll: true }));
}

function restart() {
  state = game.create();
  begin();
}

function visibilityChanged() {
  if (document.hidden) pause();
}

onMounted(() => {
  resizeCanvas();
  observer = new ResizeObserver(resizeCanvas);
  observer.observe(canvas.value);
  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener('blur', pause);
});
onBeforeUnmount(() => {
  clock.destroy();
  observer?.disconnect();
  document.removeEventListener('visibilitychange', visibilityChanged);
  window.removeEventListener('blur', pause);
});
</script>

<template>
  <ArcadeRoom :mode="game.mode" :status="hud.status" :ratio="game.field.width / game.field.height" :score="hud.score" :best="highScore"
    :lives="hud.lives" :combo="hud.combo" :stage-text="hud.stageText" :progress="hud.progress" :hint="hud.hint" @pause="pause">
    <canvas ref="canvas" tabindex="-1" :aria-label="`${title}战场，${instructions}`"
      @pointerdown="pointerDown" @pointermove="pointerMove" @pointerup="pointerEnd" @pointercancel="pointerEnd" @lostpointercapture="pointerEnd" @contextmenu.prevent></canvas>
    <template v-if="hud.status === 'playing'">
      <div v-if="hud.meter" class="battle-meter" role="meter" :aria-label="hud.meter.name" :aria-valuenow="hud.meter.hp" :aria-valuemax="hud.meter.max">
        <span>{{ hud.meter.name }}</span><i><b :style="{ width: `${hud.meter.hp / hud.meter.max * 100}%` }"></b></i>
      </div>
      <span v-if="hud.message" class="battle-notice" role="status">{{ hud.message }}</span>
    </template>
    <div v-else class="battle-overlay" :class="{ launch: hud.status === 'ready' }">
      <div class="battle-intro">
        <h1>{{ hud.status === 'ready' ? title : hud.status === 'paused' ? game.pauseTitle : hud.result }}</h1>
        <p v-if="hud.status === 'ready'">{{ instructions }}</p>
        <p v-else>{{ hud.stageText }} · {{ hud.score.toLocaleString() }} 分</p>
        <button ref="primary" class="arcade-primary" type="button" autofocus @click="begin"><Play :size="16" fill="currentColor" />{{ game.labels[hud.status] }}</button>
        <button v-if="hud.status === 'paused'" class="battle-restart" type="button" @click="restart"><RotateCcw :size="15" />重新开始</button>
        <small v-else class="arcade-mobile"><Trophy :size="13" />最高分 {{ highScore.toLocaleString() }}</small>
      </div>
    </div>
    <template #controls>
      <div class="battle-stats" :class="{ flight: game.follow }" aria-label="战场状态" @pointerdown="pointerDown" @contextmenu.prevent>
        <div v-for="item in hud.items" :key="item.label" :class="{ equipped: item.active }" :style="{ color: item.color }" :title="item.label" :aria-label="`${item.label} ${item.value}`">
          <component :is="item.icon" :size="17" /><span>{{ item.label }}</span><b>{{ item.value }}</b>
        </div>
      </div>
    </template>
  </ArcadeRoom>
</template>

<style scoped>
canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; touch-action: none; outline: none; cursor: crosshair; -webkit-touch-callout: none; }
.battle-overlay { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; background: #09213bd9; backdrop-filter: blur(5px); }
.battle-overlay.launch { padding-top: 36%; background: transparent; backdrop-filter: none; }
.battle-intro { display: grid; justify-items: center; gap: clamp(6px, 3cqw, 14px); }
.battle-intro h1 { color: #fff5d9; font: 800 clamp(21px, 11cqw, 46px)/1.25 var(--font); letter-spacing: .06em; text-shadow: 0 3px #134067; }
.battle-intro p { max-width: 94cqw; font-size: clamp(11px, 4cqw, 15px); color: var(--ink-text); text-shadow: 0 1px 3px #0d294b; text-wrap: balance; }
.battle-intro .arcade-primary { margin-top: clamp(4px, 3cqw, 16px); }
.battle-intro .battle-restart { font-size: 13px; }
.battle-meter, .battle-notice { position: absolute; pointer-events: none; font-size: 11px; font-weight: 700; }
.battle-meter { top: 4px; left: 5%; right: 5%; display: flex; gap: 9px; align-items: center; color: #ffe4c5; text-shadow: 0 1px 3px #0d294b; }
.battle-meter i { flex: 1; height: 6px; overflow: hidden; border-radius: var(--radius-pill); background: #ffffff38; }
.battle-meter b { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #ff808c, #ffcf67); transition: width var(--dur-fast) var(--ease-out); }
.battle-notice { left: 50%; bottom: 1%; transform: translateX(-50%); padding: 2px 10px; white-space: nowrap; background: #092539db; color: #fff5cf; border-radius: var(--radius-pill); }
.battle-stats { display: grid; gap: 6px; }
.battle-stats.flight { touch-action: none; -webkit-touch-callout: none; }
.battle-stats > div { display: flex; align-items: center; gap: 8px; padding: 0 12px; height: clamp(34px, 6cqh, 46px); border-radius: var(--radius-control); background: #ffffff09; font-size: 13px; }
.battle-stats span { color: var(--ink-text); }
.battle-stats b { margin-left: auto; color: var(--ink-text-mute); }
.battle-stats .equipped { background: color-mix(in srgb, currentColor 11%, transparent); }
.battle-stats .equipped b { color: inherit; }
@container arcade (height < 560px) or (width < 705px) {
  .battle-stats { grid-template-columns: 1fr 1fr; }
  .battle-stats > div { padding: 0 6px; font-size: 11px; gap: 3px; height: 34px; }
  .battle-stats svg { width: 14px; }
}
@container arcade (height < 285px) or (width < 485px) {
  .battle-stats { grid-template-columns: repeat(4, 1fr); }
  .battle-stats span { display: none; }
}
@container arcade ((width < 685px) and (orientation: portrait)) or (width < 445px) {
  .battle-stats { grid-template-columns: repeat(4, 1fr); gap: 0; }
  .battle-stats.flight { min-height: 48px; align-items: center; }
  .battle-stats > div, .battle-stats .equipped { justify-content: center; gap: 5px; padding: 0; font-size: 12px; background: none; }
  .battle-stats span { display: none; }
  .battle-stats b { margin: 0; }
}
@container field (width < 220px) {
  .battle-intro h1 { font-size: 19px; }
  .battle-intro p { font-size: 10px; }
  .battle-intro .battle-restart { font-size: 11px; }
  .battle-meter, .battle-notice { font-size: 9px; }
}
@container field (width < 152px) {
  .battle-intro p, .arcade-mobile { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .battle-meter b { transition: none; }
}
</style>
