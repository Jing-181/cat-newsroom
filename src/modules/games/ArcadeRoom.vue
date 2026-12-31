<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Heart, Pause, Trophy, X } from 'lucide-vue-next';
import { lockPageScroll } from '../../lib/mobile-viewport.js';
import { sticker } from '../../lib/isle-art.js';
import { searchOnlyKeys, spaceByKey } from '../../lib/isle.js';

// 三款游戏共用弹层、计分、退出路径和安全区，只由场地比例决定画面尺寸。
const props = defineProps({
  mode: String, ratio: Number, status: String, score: Number, best: Number, combo: Number,
  lives: Number, stageText: String, progress: Number, hint: String,
});
const emit = defineEmits(['pause', 'navigate']);
const room = ref(null);
const router = useRouter();
const title = props.mode === 'games' ? '猫窝 2048' : spaceByKey[props.mode].title;
const exitLabel = `退出${props.mode === 'games' ? '游乐场' : title.slice(2)}`;
let unlock;

function exitGame() {
  if (props.status === 'playing') return emit('pause');
  if (router.options.history.state.back) router.back();
  else router.replace({ name: 'home' });
}

onMounted(() => {
  room.value.showModal();
  unlock = lockPageScroll();
});
onBeforeUnmount(() => {
  room.value?.close();
  unlock?.();
});
</script>

<template>
  <Teleport to="body">
    <dialog ref="room" class="arcade-room" :aria-label="title" :data-game="mode" @cancel.prevent="exitGame">
      <div class="arcade-bounds" @click.self="emit('pause')">
        <section class="arcade-console" :style="{ '--field-ratio': ratio }" :data-status="status">
          <div class="arcade-field"><slot /></div>
          <aside class="arcade-sidebar" aria-label="游戏仪表">
            <header class="arcade-header">
              <strong><span v-html="sticker(mode, 'arcade')"></span>{{ title }}</strong>
              <button v-if="status === 'playing'" class="arcade-action" type="button" aria-label="暂停" title="暂停" @click="emit('pause')"><Pause :size="18" fill="currentColor" /></button>
              <button v-else class="arcade-action" type="button" :aria-label="exitLabel" :title="exitLabel" @click="exitGame"><X :size="21" /></button>
            </header>
            <section class="arcade-hud">
              <div class="arcade-score"><span>本局分数</span><b>{{ score.toLocaleString() }}</b><em v-if="combo > 1">{{ combo }} 连击</em></div>
              <div class="arcade-best"><Trophy :size="14" />最高分 {{ best.toLocaleString() }}</div>
            </section>
            <div class="arcade-stage">
              <strong>{{ stageText }}</strong><slot name="stage" />
              <span v-if="lives != null" class="arcade-lives" :aria-label="`生命 ${lives}`"><Heart v-for="life in 3" :key="life" :size="16" :class="{ lost: life > lives }" fill="currentColor" /></span>
              <div class="arcade-progress" aria-hidden="true"><i :style="{ width: `${progress}%` }"></i></div>
            </div>
            <div class="arcade-controls"><slot name="controls" /></div>
            <p class="arcade-hint">{{ hint }}</p>
            <nav v-if="mode === 'games'" class="arcade-links" aria-label="其他游戏">
              <button v-for="key in searchOnlyKeys" :key="key" type="button" class="games-switch" @click="emit('navigate', key)">
                <span v-html="sticker(key, 'switch')"></span>{{ spaceByKey[key].title }}
              </button>
            </nav>
          </aside>
        </section>
      </div>
    </dialog>
  </Teleport>
</template>

<style>
/* 游戏按钮和浮层只在游乐场路由内生效。 */
.arcade-room {
  position: fixed; inset: var(--mobile-viewport-top, 0px) 0 auto; margin: 0; box-sizing: border-box;
  width: 100%; height: var(--mobile-viewport-height, 100dvh); max-width: none; max-height: none;
  padding: max(10px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
  overflow: hidden; overscroll-behavior: contain; border: none; background: transparent;
  color: var(--ink-text); font: 14px/1.5 var(--font-sans); font-variant-numeric: tabular-nums; user-select: none;
}
/* 静态夜空不需要逐帧模糊背后整座小岛。 */
.arcade-room::backdrop {
  background: radial-gradient(circle, #ffe4a55c 1px, transparent 1.6px) 0 0 / 139px 131px,
    radial-gradient(circle, #adf7ff40 1px, transparent 1.5px) 24px 8px / 89px 97px,
    radial-gradient(ellipse at 50% 100%, #206974, #163555 58%, #0b203b);
}
.arcade-room :is(p, h1, h2) { margin: 0; }
.arcade-room button {
  display: inline-flex; justify-content: center; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px;
  cursor: pointer; touch-action: manipulation; color: inherit; font: 700 14px/1 var(--font-sans); border: none; border-radius: var(--radius-pill);
  background: transparent; transition: background var(--dur-fast) var(--ease-out);
}
.arcade-room button:disabled { opacity: .45; cursor: default; }
.arcade-room button:focus-visible { outline: 2px solid #a1fafa; outline-offset: 2px; }
.arcade-room button:active:not(:disabled) { transform: scale(.97); }
.arcade-room button:hover:not(:disabled) { background: #ffffff20; }
.arcade-room .arcade-primary {
  min-height: clamp(44px, 14cqw, 52px); min-width: min(72cqw, 174px); padding-inline: 14px;
  color: #193755; background: #ffda79; font-size: clamp(13px, 5cqw, 17px);
}
.arcade-room .arcade-primary:hover:not(:disabled) { background: #ffe8a6; }
.arcade-bounds { container: arcade / size; display: grid; place-items: center; width: 100%; height: 100%; }
.arcade-console {
  display: flex; min-height: min(100cqh, 330px); border-radius: var(--radius-sheet); overflow: hidden; background: var(--ink-bg-to);
  box-shadow: var(--shadow-overlay); outline: 1px solid #b6f9ff42;
}
.arcade-field {
  position: relative; flex: none; align-self: center; width: min(490px, calc(100cqw - 248px), calc(100cqh * var(--field-ratio)));
  aspect-ratio: var(--field-ratio); container: field / inline-size; overflow: hidden; background: #102a46;
}
.arcade-sidebar {
  display: flex; contain: size; box-sizing: border-box; width: 248px; flex-direction: column; justify-content: space-between;
  padding: clamp(14px, 3cqh, 24px) 20px; gap: 12px; background: linear-gradient(155deg, var(--ink-bg-mid), #102439);
}
.arcade-header, .arcade-header strong, .arcade-score, .arcade-best, .arcade-lives { display: flex; align-items: center; }
.arcade-header { justify-content: space-between; }
.arcade-header strong { gap: 7px; font-size: 18px; }
.arcade-header strong span { width: 33px; line-height: 0; }
.arcade-header .arcade-action { width: 44px; padding: 0; background: #ffffff12; }
.arcade-hud { color: var(--ink-text-mute); font-size: 12px; }
.arcade-score { flex-wrap: wrap; column-gap: 8px; }
.arcade-score span { width: 100%; }
.arcade-score b { color: #fff6d9; font: 800 clamp(28px, 5.6cqh, 40px)/1.25 var(--font-sans); letter-spacing: -.03em; }
.arcade-score em { color: #71e6d8; font-style: normal; white-space: nowrap; font-weight: 700; }
.arcade-best { gap: 5px; margin-top: 6px; }
.arcade-best svg { color: #ffda76; }
.arcade-stage { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 11px; }
.arcade-lives { gap: 3px; color: #ff8a97; }
.arcade-lives .lost { color: #ffffff26; }
.arcade-progress { width: 100%; overflow: hidden; height: 5px; background: #ffffff1a; border-radius: var(--radius-pill); }
.arcade-progress i { display: block; height: 100%; background: linear-gradient(90deg, #51cdc6, #9ef1cb); transition: width var(--dur-base) var(--ease-out); }
.arcade-hint { color: var(--ink-text-mute); font-size: 12px; line-height: 1.75; }
.arcade-links { display: flex; gap: 6px; }
.arcade-links .games-switch { flex: 1; padding: 0 4px; border-radius: var(--radius-control); background: #ffffff0e; font-size: 12px; white-space: nowrap; }
.arcade-links span { width: 25px; line-height: 0; }
.arcade-room[data-game="games"] .arcade-hud { display: flex; align-items: baseline; justify-content: space-between; gap: 5px; flex-wrap: wrap; }
.arcade-room[data-game="games"] .arcade-score span { display: none; }
.arcade-room[data-game="games"] .arcade-score b { font-size: 26px; }
.arcade-room[data-game="games"] .arcade-best { margin-top: 0; }
.arcade-mobile { display: none; }
@media (max-height: 490px), (max-width: 600px) {
  .arcade-room { padding: max(6px, env(safe-area-inset-top)) max(6px, env(safe-area-inset-right)) max(6px, env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left)); }
  .arcade-console { border-radius: var(--radius-card); }
}
@container arcade (height < 560px) or (width < 705px) {
  .arcade-sidebar { padding: 10px 16px; gap: 6px; }
  .arcade-hint { display: none; }
}
@container arcade (width < 655px) or (height < 410px) {
  .arcade-room[data-game="games"] .arcade-hint { display: none; }
}
@container arcade (height < 355px) or (width < 530px) {
  .arcade-best { margin-top: 0; }
  .arcade-score span, .arcade-progress { display: none; }
  .arcade-score b { font-size: 24px; }
  .arcade-stage { font-size: 12px; }
}
@container arcade (height < 285px) or (width < 485px) {
  .arcade-best { display: none; }
}
/* 超短横屏仍需放下两排触控键和游戏入口。 */
@container arcade (height < 282px) {
  .arcade-room[data-game="games"] .arcade-sidebar { padding-block: 4px; gap: 2px; }
  .arcade-room[data-game="games"] .arcade-score b { font-size: 20px; }
}
/* 窄竖屏把计分和操作移到上下方，场地扣掉两栏后再等比缩放。 */
@container arcade ((width < 685px) and (orientation: portrait)) or (width < 445px) {
  .arcade-console {
    display: grid; grid-template-rows: 52px auto 48px; grid-template-columns: minmax(0, 1fr) auto 52px;
    width: min(100cqw, 490px, max(270px, calc((100cqh - 100px) * var(--field-ratio))));
  }
  .arcade-field { grid-area: 2 / 1 / 3 / -1; justify-self: center; width: min(100%, calc((100cqh - 100px) * var(--field-ratio))); }
  .arcade-sidebar { display: contents; }
  .arcade-header { grid-area: 1 / 3; justify-content: center; }
  .arcade-header strong, .arcade-hint, .arcade-score span, .arcade-best, .arcade-progress { display: none; }
  .arcade-hud { grid-area: 1 / 1; align-self: center; padding-left: 14px; }
  .arcade-score { gap: 0 6px; flex-direction: column; align-items: start; }
  .arcade-score b { font-size: clamp(18px, 5.5cqw, 24px); line-height: 1.24; }
  .arcade-score em { font-size: 10px; }
  .arcade-stage { grid-area: 1 / 2; flex-direction: column; justify-content: center; gap: 1px; font-size: 12px; padding-right: 6px; }
  .arcade-lives { gap: 2px; }
  .arcade-lives svg { width: 13px; }
  .arcade-controls { grid-area: 3 / 1 / 4 / -1; align-self: center; }
  .arcade-mobile { display: flex; align-items: center; gap: 4px; color: var(--ink-text); font-size: 11px; }
  .arcade-room[data-game="games"] .arcade-console {
    grid-template-rows: 52px auto 52px 52px;
    width: min(100cqw, 490px, max(282px, calc(100cqh - 156px)));
  }
  .arcade-room[data-game="games"] .arcade-field { width: min(100%, calc(100cqh - 156px)); }
  .arcade-room[data-game="games"] .arcade-hud { flex-direction: column; align-items: start; gap: 0; padding-left: 10px; }
  .arcade-room[data-game="games"] .arcade-score b { font-size: 19px; }
  .arcade-room[data-game="games"] .arcade-best { display: flex; font-size: 10px; }
  .arcade-links { grid-area: 4 / 1 / 5 / -1; padding: 0 8px 8px; }
}
@container field (width < 200px) {
  .arcade-room .arcade-primary { padding: 0 9px; min-width: 0; font-size: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .arcade-room button, .arcade-progress i { transition: none; }
}
</style>
