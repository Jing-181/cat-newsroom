<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw, Undo2 } from 'lucide-vue-next';
import { BOARD_SIZE, createInitialBoard, playTurn, validState } from '../../lib/game-2048.js';
import ArcadeRoom from './ArcadeRoom.vue';
import MergeBadge from './MergeBadge.vue';

const storageKey = 'cat-newsroom-games-2048-v1';
const emit = defineEmits(['navigate']);
const directions = [
  ['left', '向左移动', ArrowLeft], ['up', '向上移动', ArrowUp],
  ['down', '向下移动', ArrowDown], ['right', '向右移动', ArrowRight],
];
const names = ['小猫', '橘猫', '奶牛猫', '蓝灰猫', '三花猫', '鱼干', '铃铛', '风车', '小岛', '猫屿', '猫屿王'];
const boardRef = ref(null);
const undoStack = shallowRef([]);
const moving = ref(false);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let pointerStart, animationTimer, queuedMove;
let nextTileId = 0;

function freshGame(best = 0) {
  return { board: createInitialBoard(), score: 0, best, moves: 0, won: false, over: false, keepPlaying: false };
}

function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (validState(saved)) return { ...saved, moves: saved.moves || 0, won: !!saved.won && !saved.keepPlaying };
  } catch {}
  return freshGame();
}

function saveGame() {
  try { localStorage.setItem(storageKey, JSON.stringify(game.value)); } catch {}
}

const game = shallowRef(loadGame());
const createTiles = board => board.flatMap((value, index) => value ? [{ id: nextTileId++, index, value }] : []);
const tiles = shallowRef(createTiles(game.value.board));
const maxTile = computed(() => Math.max(...game.value.board));
const progress = computed(() => Math.min(100, Math.round(Math.log2(Math.max(2, maxTile.value)) / 11 * 100)));
const tileName = value => names[Math.log2(value) - 1] || '新发现';
const tilePosition = index => ({ '--col': index % BOARD_SIZE, '--row': Math.floor(index / BOARD_SIZE) });

// 先移动两个来源格，再替换为一只新猫。下一步可以在滑动期间提前输入。
function move(direction) {
  if (game.value.over || game.value.won) return;
  if (moving.value) {
    queuedMove = direction;
    return;
  }
  const previous = game.value;
  const { state, movement, spawn } = playTurn(previous, direction);
  game.value = state;
  if (!movement.moved) return;
  saveGame();
  undoStack.value = [previous, ...undoStack.value].slice(0, 8);
  const sources = new Map(tiles.value.map(tile => [tile.index, tile]));
  const landed = [];
  tiles.value = movement.transitions.flatMap(({ sources: indices, target, value }) => {
    const merged = indices.length > 1;
    landed.push({ id: merged ? nextTileId++ : sources.get(indices[0]).id, index: target, value, merged });
    return indices.map(index => ({ ...sources.get(index), index: target, merged: false }));
  });
  landed.push({ id: nextTileId++, index: spawn.index, value: spawn.value });
  moving.value = true;
  animationTimer = window.setTimeout(() => {
    tiles.value = landed.sort((first, second) => first.index - second.index);
    moving.value = false;
    if (queuedMove) {
      const next = queuedMove;
      queuedMove = null;
      animationTimer = window.setTimeout(() => move(next), 0);
    }
  }, reduced.matches ? 0 : 150);
}

function restore(state, stack) {
  clearTimeout(animationTimer);
  moving.value = false;
  queuedMove = null;
  game.value = state;
  tiles.value = createTiles(state.board);
  undoStack.value = stack;
  saveGame();
  boardRef.value?.focus({ preventScroll: true });
}

function reset() { restore(freshGame(game.value.best), []); }
function undo() {
  const [previous, ...rest] = undoStack.value;
  if (previous) restore({ ...previous, best: game.value.best }, rest);
}
function continueGame() {
  game.value = { ...game.value, won: false, keepPlaying: true };
  saveGame();
  boardRef.value?.focus({ preventScroll: true });
}

function keydown(event) {
  if (event.defaultPrevented || event.isComposing || !event.target.closest?.('[data-game="games"]')) return;
  const direction = { ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', ArrowLeft: 'left' }[event.key];
  if (!direction) return;
  event.preventDefault();
  move(direction);
}

function pointerDown(event) {
  if (!event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
  pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
  boardRef.value.setPointerCapture(event.pointerId);
}

function pointerUp(event) {
  if (pointerStart?.id !== event.pointerId) return;
  const dx = event.clientX - pointerStart.x;
  const dy = event.clientY - pointerStart.y;
  pointerStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
  move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
}

onMounted(() => window.addEventListener('keydown', keydown));
onBeforeUnmount(() => {
  clearTimeout(animationTimer);
  window.removeEventListener('keydown', keydown);
});
</script>

<template>
  <ArcadeRoom mode="games" status="puzzle" :ratio="1" :score="game.score" :best="game.best" :stage-text="`已走 ${game.moves} 步`"
    :progress="progress" hint="滑动棋盘或点方向键，合并相同的小猫。拼出 2048 后还能继续挑战。" @navigate="emit('navigate', $event)">
    <template #stage><span class="game-target">{{ tileName(maxTile) }} · {{ maxTile }}</span></template>
    <div ref="boardRef" class="game-board" role="grid" tabindex="0" autofocus aria-label="猫窝 2048 棋盘，可用方向按钮、鼠标拖动或键盘方向键操作"
      @pointerdown="pointerDown" @pointerup="pointerUp" @pointercancel="pointerStart = null" @lostpointercapture="pointerStart = null" @contextmenu.prevent>
      <div class="game-grid" aria-hidden="true"><i v-for="index in BOARD_SIZE * BOARD_SIZE" :key="index"></i></div>
      <TransitionGroup name="game-tile" tag="div" class="game-tiles">
        <div v-for="tile in tiles" :key="tile.id" class="game-tile" role="gridcell" :aria-label="`${tile.value}，${tileName(tile.value)}`"
          :class="[`level-${Math.min(11, Math.log2(tile.value))}`, { merged: tile.merged, large: tile.value >= 1024 }]"
          :style="tilePosition(tile.index)">
          <MergeBadge :value="tile.value" />
          <strong>{{ tile.value }}</strong><small>{{ tileName(tile.value) }}</small>
        </div>
      </TransitionGroup>
      <div v-if="!moving && (game.won || game.over)" class="game-overlay" role="status">
        <h2>{{ game.won ? '猫屿拼出来了！' : '这局先到这里' }}</h2>
        <p>{{ game.moves }} 步 · {{ game.score.toLocaleString() }} 分</p>
        <button v-if="game.won && !game.over" type="button" class="arcade-primary" @click="continueGame">继续挑战</button>
        <button v-else type="button" class="arcade-primary" @click="reset">重新开始</button>
      </div>
    </div>
    <template #controls>
      <div class="game-controls" aria-label="棋盘操作">
        <button v-for="[direction, label, icon] in directions" :key="direction" type="button" :aria-label="label" @click="move(direction)"><component :is="icon" :size="19" /></button>
        <button class="game-tool" type="button" aria-label="撤销一步" title="撤销一步" :disabled="!undoStack.length" @click="undo"><Undo2 :size="17" /><span>撤销</span></button>
        <button class="game-tool" type="button" aria-label="新局" title="新局" @click="reset"><RotateCcw :size="16" /><span>新局</span></button>
      </div>
    </template>
  </ArcadeRoom>
</template>

<style scoped>
.game-board { position: absolute; inset: 0; background: linear-gradient(150deg, #163654, #17636c); touch-action: none; cursor: grab; outline: none; -webkit-touch-callout: none; }
.game-board:active { cursor: grabbing; }
.game-grid { position: absolute; inset: 3cqw; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-template-rows: repeat(4, minmax(0, 1fr)); gap: 1.8cqw; pointer-events: none; }
.game-tiles { --gap: 1.8cqw; position: absolute; inset: 3cqw; pointer-events: none; }
.game-grid i, .game-tile { border-radius: min(var(--radius-control), 3cqw); }
.game-grid i { background: #c8ffef1e; }
.game-tile {
  --cell: calc((100% - var(--gap) * 3) / 4);
  position: absolute; left: calc(var(--col) * (var(--cell) + var(--gap))); top: calc(var(--row) * (var(--cell) + var(--gap)));
  display: grid; place-content: center; justify-items: center; width: var(--cell); height: var(--cell); color: #45332d; text-align: center; white-space: nowrap;
  transition: left var(--dur-fast) var(--ease-out), top var(--dur-fast) var(--ease-out);
}
.game-tile svg { width: 11cqw; height: 6.8cqw; margin-bottom: .55cqw; color: #ffa85c; }
.game-tile strong { font: 800 7.6cqw/1 var(--font-sans); letter-spacing: -.045em; }
.game-tile.large strong { font-size: 6.3cqw; }
.game-tile small { margin-top: .6cqw; opacity: .84; font: 700 2.7cqw/1.1 var(--font-sans); }
.level-1 { background: linear-gradient(145deg, #fff4c7, #ffd877); }
.level-1 svg { color: #fff5e3; }
.level-2 { background: linear-gradient(145deg, #ffd477, #ffad4d); }
.level-3 { background: linear-gradient(145deg, #f6f5e5, #d9d8c7); }
.level-3 svg { color: #fff5e3; }
.level-4 { background: linear-gradient(145deg, #c9e0ff, #83acd4); color: #23445a; }
.level-4 svg { color: #a8b8da; }
.level-5 { background: linear-gradient(145deg, #ffd5e0, #ef8fa6); }
.level-6 { background: linear-gradient(145deg, #f6c8ff, #b58bd4); color: #3d2756; }
.level-7 { background: linear-gradient(145deg, #b9f4e5, #50cdb5); color: #164e4d; }
.level-8 { background: linear-gradient(145deg, #fff0ad, #f6bc3a); }
.level-9 { background: linear-gradient(145deg, #ccf8ff, #4dc1d4); color: #164855; }
.level-10 { background: linear-gradient(145deg, #ffe1a7, #ef743b); }
.level-11 { background: linear-gradient(145deg, #655baf, #274c78); color: #ffefb8; }
.game-tile-enter-active { animation: tile-spawn var(--dur-fast) var(--ease-out); }
.game-tile-enter-active.merged { z-index: 1; animation: tile-pop var(--dur-base) var(--ease-out); }
.game-tile-leave-active { display: none; }
@keyframes tile-spawn { from { opacity: .35; transform: scale(.56); } }
@keyframes tile-pop { 0% { transform: scale(.94); } 42% { transform: scale(1.09); filter: brightness(1.22); } }
.game-overlay { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 12px; background: #09213bd9; backdrop-filter: blur(5px); color: #fff5d9; }
.game-overlay h2 { font: 800 7cqw/1.2 var(--font); }
.game-target { color: #ffda79; font-size: 12px; font-weight: 700; }
.game-controls { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.game-controls button { padding: 0; color: #7cfae3; background: #ffffff10; border-radius: var(--radius-control); }
.game-controls .game-tool { grid-column: span 2; background: none; color: var(--ink-text); font-size: 13px; }
@container arcade ((width < 685px) and (orientation: portrait)) or (width < 445px) {
  .game-controls { grid-template-columns: repeat(6, 1fr); padding-inline: 6px; gap: 2px; }
  .game-controls .game-tool { grid-column: span 1; }
  .game-controls .game-tool span { display: none; }
}
@container field (width < 310px) {
  .game-tile small { display: none; }
  .game-tile svg { width: 13cqw; height: 8cqw; }
}
@media (prefers-reduced-motion: reduce) {
  .game-tile, .game-tile-enter-active, .game-tile-enter-active.merged { transition: none; animation: none; }
}
</style>
