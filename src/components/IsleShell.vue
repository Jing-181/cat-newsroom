<script setup>
import { computed, ref, watch, provide, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { ArrowLeft, ChartSpline, Compass, EyeOff, History, LayoutGrid, MapPin, Maximize, Maximize2, Minimize, Minimize2, Moon, Palette, Pause, Play, Plus, Search, Sun, Timer } from 'lucide-vue-next';
import { useRoute } from 'vue-router';
import { CONFIG } from '../lib/config.js';
import { getData, subscribe } from '../lib/store.js';
import { sticker } from '../lib/isle-art.js';
import { arcadeKeys, desktopDock, mobileDock, spaceByKey, spaceSummary } from '../lib/isle.js';
import { catCoat } from '../lib/cat-coats.js';
import { localDateKey, pad2 } from '../lib/utils.js';
import { openEditor } from '../lib/editor.js';
import { ensurePomodoroController, pomo } from '../lib/pomodoro.js';
import IsleScene from './IsleScene.vue';
import IsleMenu from './IsleMenu.vue';
import CatPortrait from './CatPortrait.vue';
import CatCoatOptions from './CatCoatOptions.vue';

const props = defineProps({ page: String, avatar: String });
const emit = defineEmits(['navigate', 'avatar']);
const route = useRoute();
const scene = ref(null), menu = ref(null), sheet = ref(null);
const coatOpen = ref(false), coatButton = ref(null), coatPicker = ref(null), preview = ref('');
const wide = ref(false), expanded = ref(false), revision = ref(0), now = ref(new Date());
const weather = ref('');
provide('isle-weather', weather);
provide('isle-expanded', expanded);
const phone = matchMedia('(max-width: 900px)'), reduced = matchMedia('(prefers-reduced-motion: reduce)');
const compact = ref(phone.matches), prefersQuiet = ref(reduced.matches);
const screenChanged = () => {
  compact.value = phone.matches;
  prefersQuiet.value = reduced.matches;
  if (compact.value) expanded.value = false;
};
const preferenceKey = 'cat-newsroom-isle-v1';
function preferences() {
  try { return JSON.parse(localStorage.getItem(preferenceKey)) || {}; } catch { return {}; }
}
const saved = preferences();
const night = ref(!!saved.night), markers = ref(saved.markers !== false), animate = ref(saved.animate !== false);
const coat = ref(catCoat(saved.coat).id);
const nickname = ref(typeof saved.nickname === 'string' ? saved.nickname.slice(0, 12) : 'Jing');
const name = computed(() => nickname.value.trim() || 'Jing');
const motion = computed(() => animate.value && !prefersQuiet.value);
watch([night, markers, animate, nickname, coat], () => {
  document.documentElement.dataset.isle = night.value ? 'night' : 'day';
  try { localStorage.setItem(preferenceKey, JSON.stringify({ night: night.value, markers: markers.value, animate: animate.value, nickname: nickname.value, coat: coat.value })); } catch {}
}, { immediate: true });
// 试色只影响场景，收起浮层时恢复已确认的选择。
function dismissCoats(restoreFocus = false) {
  preview.value = '';
  coatOpen.value = false;
  if (restoreFocus) coatButton.value?.focus({ preventScroll: true });
}
async function toggleCoats() {
  if (coatOpen.value) return dismissCoats();
  coatOpen.value = true;
  await nextTick();
  coatPicker.value?.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}
function chooseCoat(id) {
  coat.value = catCoat(id).id;
  dismissCoats(coatOpen.value);
}
function closeCoatPicker(event) {
  if (coatOpen.value && !event.target.closest?.('.coat-picker, .coat-button')) dismissCoats();
}
const dock = computed(() => (compact.value ? mobileDock : desktopDock).map(key => spaceByKey[key]));
const active = computed(() => ({ exerciseAtlas: 'sport', insight: 'timeline' })[props.page] || props.page);
const space = computed(() => spaceByKey[props.page]);
const inArcade = computed(() => arcadeKeys.includes(props.page));
// 直达游戏时跳过 3D 资源，已访问过小岛则保留场景和视角。
const sceneRequested = ref(!inArcade.value);
watch(inArcade, playing => { if (!playing) sceneRequested.value = true; });
const date = computed(() => localDateKey(now.value));
const greeting = computed(() => {
  const hour = now.value.getHours();
  return night.value || hour >= 18 || hour < 5 ? '晚上好' : hour < 12 ? '早安' : hour < 14 ? '中午好' : '下午好';
});
const subtitle = computed(() => { revision.value; return spaceSummary(props.page, getData(), date.value); });
const flowers = computed(() => {
  revision.value;
  const habits = (getData().checkin || []).filter(item => !item.deleted_at);
  return habits.filter(item => item.log?.[date.value]).length / (habits.length || 1);
});
const clock = computed(() => `${pad2(Math.floor(pomo.remain / 60))}:${pad2(pomo.remain % 60)}`);
function focus() {
  const controller = ensurePomodoroController();
  if (controller.getState()) controller.show();
  else controller.start();
}
function go(key) {
  expanded.value = wide.value = false;
  if (props.page === key) {
    sheet.value.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  emit('navigate', key);
}
watch([() => props.page, () => route.params.exerciseId], () => {
  menu.value?.close();
  dismissCoats();
  wide.value = false;
  if (props.page === 'home') expanded.value = false;
  if (sheet.value) sheet.value.scrollTop = 0;
}, { flush: 'post' });
function shortcut(event) {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || document.querySelector('dialog[open],.overlay,.app-dialog-overlay,.pomodoro-active,.record-image-viewer')) return;
  if (event.target.closest('input,textarea,select,[contenteditable]')) return;
  if (event.key === 'Escape') {
    if (coatOpen.value) dismissCoats(true);
    else wide.value = expanded.value = false;
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); menu.value.open('find'); }
  if (!event.metaKey && !event.ctrlKey && event.key === 'n') menu.value.open('add');
}
let unsubscribe, timer;
onMounted(() => {
  unsubscribe = subscribe(() => revision.value++);
  timer = window.setInterval(() => { now.value = new Date(); }, 30000);
  window.addEventListener('keydown', shortcut);
  document.addEventListener('pointerdown', closeCoatPicker);
  document.addEventListener('focusin', closeCoatPicker);
  phone.addEventListener('change', screenChanged);
  reduced.addEventListener('change', screenChanged);
});
onBeforeUnmount(() => {
  unsubscribe?.();
  clearInterval(timer);
  window.removeEventListener('keydown', shortcut);
  document.removeEventListener('pointerdown', closeCoatPicker);
  document.removeEventListener('focusin', closeCoatPicker);
  phone.removeEventListener('change', screenChanged);
  reduced.removeEventListener('change', screenChanged);
  delete document.documentElement.dataset.isle;
});
</script>

<template>
  <div class="isle" :class="{ night, wide, expanded, quiet: !motion, 'isle-inner': page !== 'home', nopins: !markers }" :data-space="page">
    <div v-show="!inArcade" class="isle-ui">
      <IsleScene v-if="sceneRequested" ref="scene" :page="page" :motion="motion && !inArcade" :night="night" :flowers="flowers" :focus="pomo.running" :coat="preview || coat" @navigate="go" />
      <header class="headbar">
        <div class="lefthead">
          <button class="isle-logo" @click="go('home')" :aria-label="CONFIG.owner + '首页'">
            <svg viewBox="0 0 52 44" width="48" height="42" fill="currentColor" aria-hidden="true"><path d="M3 26C3 16 6 7 8 3Q10 0 17 6L20 9Q26 8 32 9L40 3Q44 0 45 7L49 24Q50 33 43 34Q38 34 34 31Q26 37 18 31Q11 35 6 33Q3 32 3 26"/><path d="M5 39Q11 43 18 38Q26 43 34 38Q41 43 48 39" stroke="currentColor" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M16 20V23M36 20V23M22 24Q24 27 26 24Q28 27 30 24" stroke="white" stroke-width="3" stroke-linecap="round" fill="none"/></svg>
            <b>{{ CONFIG.owner }}</b><em>{{ CONFIG.slogan }}</em>
          </button>
          <button class="menu-button" @click="menu.open('menu')" aria-label="所有空间"><LayoutGrid :size="19" /></button>
        </div>
        <div class="tools">
          <div class="glass timer" :class="{ counting: pomo.running }">
            <button @click="focus" aria-label="专注时光"><Timer :size="19"/><strong>{{ clock }}</strong></button>
            <button class="start" @click="ensurePomodoroController().toggle({ reveal: false })" :aria-label="pomo.running ? '暂停计时' : '开始计时'"><component :is="pomo.running ? Pause : Play" :size="13"/></button>
          </div>
          <button class="glass" @click="menu.open('find')" title="搜索小岛  ⌘ K" aria-label="搜索小岛"><Search :size="20" /></button>
          <button class="glass" @click="night = !night" :aria-label="night ? '切到白天' : '切到夜晚'"><component :is="night ? Sun : Moon" :size="20" /></button>
          <button class="profile" @click="go('settings')" aria-label="小岛设置"><img v-if="avatar" class="js-avatar" :src="avatar" alt="头像" /><CatPortrait v-else :coat="coat" /></button>
        </div>
      </header>
      <div class="hello" :key="page + wide">
        <template v-if="page === 'home' || wide">
          <h1><span class="resident-greeting">{{ greeting }}，{{ name }}</span><span class="daylight" :class="{ moon: night }"></span></h1>
          <p class="isle-date">{{ now.getMonth() + 1 }}月{{ now.getDate() }}日　星期{{ '日一二三四五六'[now.getDay()] }}<template v-if="weather"><i></i><span>{{ weather }}</span></template></p>
        </template>
        <template v-else>
          <button class="back" @click="go('home')"><ArrowLeft :size="17" />返回小岛</button>
          <h1>{{ page === 'sport' ? `动起来，${name}` : space?.greeting || '迷路了' }}</h1><p>{{ subtitle }}</p>
        </template>
      </div>
      <div class="map-control glass">
        <button @click="scene.rotate(0)" title="恢复视角" aria-label="恢复视角"><Compass :size="20" /></button>
        <button v-if="page === 'home' || wide" @click="markers = !markers" :aria-label="markers ? '隐藏地标' : '显示地标'"><component :is="markers ? MapPin : EyeOff" :size="19" /></button>
        <button v-if="page === 'home' || wide" ref="coatButton" class="coat-button" :aria-expanded="coatOpen" aria-haspopup="dialog" aria-label="切换小猫毛色" :title="`切换小猫毛色 · ${catCoat(coat).name}`" @click="toggleCoats"><Palette :size="19" /></button>
        <div v-if="coatOpen" ref="coatPicker" class="coat-picker" role="dialog" aria-label="选择小猫毛色">
          <div class="coat-picker-head"><strong>小猫毛色</strong><small>仅保存在本机</small></div>
          <CatCoatOptions :coat="coat" @choose="chooseCoat" @preview="preview = $event" />
        </div>
        <button @click="wide = !wide" :aria-label="wide ? '返回面板' : '纯净看岛'"><component :is="wide ? Minimize : Maximize" :size="18" /></button>
      </div>
      <nav class="dock" aria-label="空间导航" v-show="!wide">
        <button v-for="item in dock" :key="item.key" :data-nav="item.key" :aria-current="active === item.key ? 'page' : undefined" :class="{ active: active === item.key }" @click="go(item.key)"><span v-html="sticker(item.key, 'dock')"></span>{{ item.label }}</button>
        <button class="more" @click="menu.open('menu')"><LayoutGrid :size="26" />全部</button>
        <button class="add" @click="menu.open('add')" title="快速记录　N" aria-label="快速记录"><Plus :size="27" :stroke-width="2.6" /></button>
      </nav>
      <IsleMenu ref="menu" :revision="revision" @navigate="go" />
    </div>
    <!-- 游乐场用顶层对话框，暂停背后的岛景并收起空面板。 -->
    <main ref="sheet" class="isle-sheet" v-show="!wide && !inArcade" :class="{ 'home-sheet': page === 'home' }">
      <div class="isle-content">
        <div v-if="space && !['home','sport'].includes(page)" class="isle-ui">
          <div class="titlebar">
            <button class="mobile-back mini" @click="go(page === 'exerciseAtlas' ? 'sport' : 'home')" aria-label="返回"><ArrowLeft :size="19" /></button>
            <h2>{{ space.title }}</h2>
            <button v-if="['todo','note','read','checkin','money','hot'].includes(page)" class="primary small" @click="openEditor(page)"><Plus :size="17" />{{ page === 'money' ? '记一笔' : page === 'note' ? '写随记' : `新增${space.label}` }}</button>
            <button v-if="page === 'exerciseAtlas'" class="soft" @click="go('sport')">回训练场</button>
            <button v-if="page === 'timeline'" class="soft" @click="go('insight')"><ChartSpline :size="17" />看洞察</button>
            <button v-if="page === 'insight'" class="soft" @click="go('timeline')"><History :size="17" />时间线</button>
            <button class="mini expand" @click="expanded = !expanded" :aria-label="expanded ? '缩小面板' : '放大面板'"><component :is="expanded ? Minimize2 : Maximize2" :size="18" /></button>
          </div>
          <section v-if="page === 'settings'" class="records island-settings">
            <div class="line"><button class="avatar" aria-label="点击更换头像" @click="emit('avatar')"><img v-if="avatar" :src="avatar" alt="头像"><CatPortrait v-else :coat="coat" /></button>
              <label>小岛居民<input v-model="nickname" placeholder="Jing" maxlength="12" aria-label="昵称" /></label>
              <button class="soft" @click="emit('avatar')">换头像</button>
            </div>
            <div class="line coat-setting">
              <span>小猫毛色</span>
              <CatCoatOptions :coat="coat" @choose="chooseCoat" @preview="preview = $event" />
              <small class="static-coat-note">当前是静态岛景，毛色仅在默认头像上显示。</small>
            </div>
            <button v-for="setting in [{ label: '夜晚模式', on: night, flip: () => night = !night }, { label: '岛上地标', on: markers, flip: () => markers = !markers }, { label: '小岛动画', on: animate, flip: () => animate = !animate }]" :key="setting.label" class="line" role="switch" :aria-checked="setting.on" @click="setting.flip()"><span>{{ setting.label }}</span><i class="switch"></i></button>
            <small>外观偏好保存在此设备上。{{ prefersQuiet ? '系统已开启减少动态效果。' : '' }}</small>
          </section>
        </div>
        <slot></slot>
      </div>
    </main>
  </div>
</template>
