<script setup>
import { inject, watch, ref, computed, onMounted, onUpdated, onBeforeUnmount } from "vue";
import { useRouter } from 'vue-router';
import { CONFIG } from "../../lib/config.js";
import { icon, esc } from "../../lib/icons.js";
import { weekDates, pad2, today } from "../../lib/utils.js";
import { getData, save, subscribe, bump } from "../../lib/store.js";
import { openEditor } from "../../lib/editor.js";
import { pomo, ensurePomodoroController, pomoUpdate } from "../../lib/pomodoro.js";
import { trainingReviewSlotHTML, initTrainingReview } from "../../lib/training-review.js";
import { dailyCopySlotHTML, initDailyCopy } from "../../lib/daily-copy.js";
import { DEFAULT_HOME_ORDER, visibleHomeOrder } from "../../lib/home-layout.js";
import { readTrend, writeTrendDay } from "../../lib/week-state.js";
import { dailyTasks, taskDate } from "../../lib/life-feed.js";
import Workout from "../../lib/workout.js";
import WorkoutPlan from "../../lib/workout-plan.js";
import WorkoutUI from "../../lib/workout-ui.js";
import QuickCapture from "../../components/QuickCapture.vue";
import WeatherMasthead from "../../components/WeatherMasthead.vue";
import IsleCalendar from '../../components/IsleCalendar.vue';
import { face, sticker } from '../../lib/isle-art.js';
import { trainingNames, weekNames } from '../../lib/isle.js';
import { Activity, ArrowRight, BookOpen, CalendarDays, Cat, ChartNoAxesColumn, Check, ChevronRight, Droplets, Plus } from 'lucide-vue-next';
import Toast from "../../lib/toast.js";

const emit = defineEmits(["navigate"]);
const router = useRouter();
const root = ref(null), revision = ref(0), currentDay = ref(today());

const calendar = ref(null), selected = ref(today()), weather = inject('isle-weather');
const moods = ['低落', '疲惫', '平静', '开心', '超棒'];
const habitIcons = [Droplets, Activity, Cat, BookOpen];
const order = computed(() => { revision.value; return visibleHomeOrder(getData().__homeOrder, DEFAULT_HOME_ORDER); });
const week = computed(() => weekDates(new Date(selected.value + 'T12:00:00')));
const selectedToday = computed(() => selected.value === currentDay.value);
const dayLabel = computed(() => selectedToday.value ? '今日' : Number(selected.value.slice(5, 7)) + ' 月 ' + Number(selected.value.slice(8)) + ' 日');
const tasks = computed(() => { revision.value; return dailyTasks(getData().todo, selected.value, currentDay.value); });
const marked = computed(() => {
  revision.value;
  return new Set((getData().todo || []).filter(item => !item.deleted_at).map(item => taskDate(item, currentDay.value)));
});
const habits = computed(() => { revision.value; return (getData().checkin || []).filter(item => !item.deleted_at); });
const moodIndex = computed(() => weekDates(new Date(currentDay.value + 'T12:00:00')).indexOf(selected.value));
const mood = computed(() => { revision.value; return readTrend()[moodIndex.value]; });
const training = computed(() => {
  revision.value;
  const { day, draft } = WorkoutUI.trainingSelection();
  const records = data().sport || [];
  const completed = Workout.sessionsOnDate(records, selected.value).filter(item => item.status === 'completed');
  const ongoing = selectedToday.value && draft;
  const session = ongoing || completed[0];
  const last = session || Workout.lastSessionForDay(records, day);
  const summary = last && Workout.summary(last);
  const heading = ongoing ? '继续训练' : completed.length ? (selectedToday.value ? '今天练过了' : dayLabel.value + '训练') : '今日训练';
  const title = session?.title || trainingNames[day];
  const facts = summary ? [summary.exerciseCount + ' 个动作', summary.duration ? summary.duration + ' 分钟' : summary.setCount + ' 组'].join(' · ') : '选择动作，开始第一练';
  return { visible: selectedToday.value || !!session, record: !selectedToday.value && session?.id, heading, title, facts: (!session && last ? '上次 ' : '') + facts };
});
function openTraining() {
  if (training.value.record) return router.push({ name: 'sport', query: { record: training.value.record } });
  go('sport');
}
watch(currentDay, (date, previous) => { if (selected.value === previous) selected.value = date; });
function addTask() { openEditor('todo', null, { date: selected.value }); }
function toggleHabit(item) {
  const log = { ...item.log };
  if (log[selected.value]) delete log[selected.value];
  else log[selected.value] = true;
  changeRecord('checkin', item, { log });
}
function toggleTask(item) { changeRecord('todo', item, { done: !item.done }); }
function go(key) { emit('navigate', key); }
function data() { return getData(); }
function changeRecord(moduleKey, item, changes) {
  const before = { ...item };
  Object.assign(item, changes); item.updated_at = new Date().toISOString(); delete item.__seed;
  try { save(); } catch { Object.keys(item).forEach(key => delete item[key]); Object.assign(item, before); Toast.show('未能保存，请重试'); return; }
  try { window.syncRecord?.({ moduleKey, record: item }); } catch { Toast.show('本机已保存，同步暂未发出'); }
  bump();
}
function setMood(value) {
  try { writeTrendDay(moodIndex.value, value === mood.value ? null : value); revision.value++; }
  catch { Toast.show('状态未能保存，请重试'); }
}
function goalsTileHTML() {
  const wk = weekDates(); const inWeek = new Set(wk);
  const colors = ["var(--module-3)", "var(--module-1)", "var(--module-2)", "var(--module-4)", "var(--module-5)"];
  const sessions = (data().sport || []).filter(x => Workout.isSession(x) && x.status === "completed" && !x.deleted_at && inWeek.has(x.date));
  sessions.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const setCount = sessions.reduce((s, x) => s + (Workout.summary(x).setCount || 0), 0);
  const hasStrength = sessions.some(x => Workout.summary(x).hasStrength);
  const volume = Math.round(sessions.reduce((s, x) => s + (Workout.summary(x).volume || 0), 0));
  // 训练计划进度：生成过计划且有完成记录才显示进度条
  let planRow = "";
  try {
    const plan = WorkoutPlan.load();
    const progress = WorkoutPlan.loadProgress();
    if (plan && progress && WorkoutPlan.isProgressValid(progress, plan.generated_at) && plan.days.length) {
      const done = Object.keys(progress.days || {}).length;
      const pct = Math.min(100, Math.round(done / plan.days.length * 100));
      planRow = `<div class="goals-plan"><span>训练计划</span><div class="bbar"><i style="width:${pct}%"></i></div><b>${done}/${plan.days.length} 天</b></div>`;
    }
  } catch (_) { /* 计划读取失败不影响本周统计 */ }
  const rows = sessions.slice(0, 3).map((x, i) => { const info = Workout.summary(x), col = colors[i % colors.length];
    return `<div class="book-row"><span class="spine" style="background:${col}">${icon("activity", 16)}</span><div class="bmid"><div class="btt">${esc(x.title)}</div><div class="bsub">${info.exerciseCount} 个动作 · ${info.setCount} 组${info.hasStrength ? ` · 力量容量 ${Math.round(info.volume)} kg` : ''}</div></div><span class="bpct" style="color:${col}">${esc(String(x.date || "").slice(5))}</span></div>`; }).join("");
  const body = sessions.length
    ? `<div class="goals-stats"><div class="goals-stat"><b>${sessions.length}</b><span>本周训练</span></div><div class="goals-stat"><b>${setCount}</b><span>总组数</span></div>${hasStrength ? `<div class="goals-stat"><b>${volume}</b><span>力量容量 kg</span></div>` : ''}</div>${planRow}<div class="book-list">${rows}</div>`
    : `<div class="focus-empty">本周还没训练，点「运动健身」开始第一练吧。</div>`;
  return `<div class="tile b4"><div class="tile-h"><span class="tic">${icon("activity", 16)}</span><div class="tt"><span class="en">WEEKLY TRAINING</span><span class="zh">本周训练</span></div><span class="r js-open" data-open="sport">${sessions.length} 次</span></div>${body}</div>`;
}

// 旧 HTML 控制器仅管理自己的容器，Vue 负责表单和列表生命周期。
let reportHost, copyHost, unsubscribe, timer, mounted = false;
function initWidgets() {
  const report = root.value?.querySelector('#training-review-slot');
  if (report && report !== reportHost) { reportHost = report; initTrainingReview(root.value, { compact: true, onMore: () => go('insight') }); }
  const copy = root.value?.querySelector('#daily-copy-slot');
  if (copy && copy !== copyHost) { copyHost = copy; initDailyCopy(root.value); }
  pomoUpdate();
}
const trainingHTML = computed(() => { revision.value; currentDay.value; return goalsTileHTML(); });
const reportHTML = trainingReviewSlotHTML({ compact: true });
const copyHTML = dailyCopySlotHTML();
const refresh = () => { revision.value++; };
async function loadHomeOrder() {
  const owner = window.getCurrentUser?.()?.id, snapshot = JSON.stringify(getData().__homeOrder || []);
  try {
    const settings = await window.fetchUserSettings?.();
    const remote = settings?.home_order;
    if (!mounted || owner !== window.getCurrentUser?.()?.id || snapshot !== JSON.stringify(getData().__homeOrder || [])) return;
    if (Array.isArray(remote) && remote.length && remote.every(key => typeof key === 'string')) {
      const previous = getData().__homeOrder;
      getData().__homeOrder = remote;
      try { save(); } catch { getData().__homeOrder = previous; return; }
      refresh();
    }
  } catch { /* 离线仍使用本地排序。 */ }
}
onMounted(() => {
  mounted = true; ensurePomodoroController(); initWidgets();
  unsubscribe = subscribe(refresh);
  window.addEventListener('home-order-changed', refresh);
  timer = setInterval(() => { currentDay.value = today(); pomoUpdate(); }, 15000);
  loadHomeOrder();
});
onUpdated(initWidgets);
onBeforeUnmount(() => { mounted = false; unsubscribe?.(); clearInterval(timer); window.removeEventListener('home-order-changed', refresh); });
</script>

<template>
  <div ref="root" class="isle-day">
    <div class="isle-ui">
      <div class="titlebar">
        <h2>我的一天</h2>
        <button class="soft" @click="go('insight')"><ChartNoAxesColumn :size="17" />周报</button>
        <button class="mini" @click="calendar.open()" aria-label="日历"><CalendarDays :size="21" /></button>
      </div>
      <IsleCalendar ref="calendar" :current-day="currentDay" :selected="selected" :marked="marked" @select="selected = $event" />
    </div>
    <template v-for="key in order" :key="key">
      <div v-if="key === 'clock'" class="isle-ui">
        <div class="dates">
          <button v-for="(date,index) in week" :key="date" :aria-label="date" :aria-pressed="date === selected" :class="{ chosen: date === selected }" @click="selected = date">
            <small>{{ weekNames[index] }}</small><strong>{{ Number(date.slice(-2)) }}</strong><i v-if="marked.has(date)"></i>
          </button>
        </div>
      </div>
      <div v-else-if="key === 'todo'" class="isle-ui">
        <section class="agenda">
          <div class="rowhead">
            <button @click="go('todo')"><h3>{{ dayLabel }}事项</h3><span class="count">{{ tasks.filter(item => item.done).length }} / {{ tasks.length }}</span></button>
            <button class="mini" aria-label="新增事项" @click="addTask"><Plus :size="20" /></button>
          </div>
          <div class="checkrow" v-for="task in tasks.slice(0,4)" :key="task.id" :class="{ checked: task.done }">
            <button class="tick" :aria-label="(task.done ? '恢复' : '完成') + task.title" :aria-pressed="task.done" @click="toggleTask(task)"><Check :size="14" :stroke-width="3" /></button>
            <button class="rowbody" @click="openEditor('todo', task)"><span>{{ task.title }}</span><time>{{ task.time || (task.pinned ? '置顶' : '') }}</time></button>
          </div>
          <button class="soft full" v-if="tasks.length > 4" @click="go('todo')">全部 {{ tasks.length }} 件事项 <ArrowRight :size="16" /></button>
          <button v-if="!tasks.length" class="empty" @click="addTask">这天还没安排，添加一件事</button>
        </section>
        <section v-if="selected <= currentDay && habits.length" class="today-checks">
          <div class="rowhead">
            <button @click="go('checkin')"><h3>习惯打卡</h3><span class="count">{{ habits.filter(item => item.log?.[selected]).length }} / {{ habits.length }}</span></button>
            <button class="mini" @click="go('checkin')" aria-label="全部习惯"><ChevronRight :size="19" /></button>
          </div>
          <div class="habit-row">
            <button v-for="(habit,index) in habits.slice(0,4)" :key="habit.id" :aria-pressed="!!habit.log?.[selected]" :class="{ hit: habit.log?.[selected] }" :data-color="index" :title="habit.title" @click="toggleHabit(habit)">
              <span><component :is="habitIcons[index]" :size="23" /><i><Check :size="10" :stroke-width="4" /></i></span><small>{{ habit.title }}</small>
            </button>
          </div>
        </section>
        <button v-if="!selectedToday" class="soft full" @click="selected = currentDay">回到今天</button>
      </div>
      <div v-else-if="key === 'goals' && training.visible" class="isle-ui">
        <button class="workout hero" @click="openTraining">
          <span><small>{{ training.heading }}</small><strong>{{ training.title }}</strong><small>{{ training.facts }}</small></span>
          <em v-html="sticker('sport')"></em><i class="dark-arrow"><ArrowRight :size="20" /></i>
        </button>
      </div>
      <div v-else-if="key === 'trend' && moodIndex >= 0 && selected <= currentDay" class="isle-ui">
        <div class="moodbar">
          <button @click="go('insight')"><h3>{{ selectedToday ? '此刻心情' : '当天心情' }}</h3></button>
          <button v-for="level in 5" :key="level" :class="{ on: mood === level }" :aria-pressed="mood === level" :title="moods[level-1]" :aria-label="moods[level-1]" @click="setMood(level)" v-html="face(level)"></button>
        </div>
      </div>
      <QuickCapture v-else-if="key === 'quick'" @navigate="go" />
      <section v-else-if="key === 'pomo'" class="home-pomo life-panel">
          <header class="life-heading"><h3>专注一会儿</h3><span id="pomo-status">已暂停</span></header><div class="home-pomo-row"><strong id="pomo-time">{{ pad2(Math.floor(pomo.remain / 60)) }}:{{ pad2(pomo.remain % 60) }}</strong><button class="pomo-primary" id="pomo-toggle" @click="ensurePomodoroController()?.toggle()">开始</button><button class="pomo-reset" @click="ensurePomodoroController()?.stop()">重置</button></div>
        </section>
      <div v-else-if="key === 'daily'" id="daily-copy-slot" class="tile daily-card home-daily" v-html="copyHTML"></div>
      <div v-else-if="key === 'report'" class="home-report" v-html="reportHTML"></div>
    </template>
    <details class="home-training" v-if="order.includes('goals')"><summary>训练明细与计划进度</summary><div v-html="trainingHTML" @click="event => event.target.closest('[data-open]') && go('sport')"></div></details>
    <details class="weather-details"><summary>天气与插画</summary><WeatherMasthead @weather="weather = $event" /></details>
    <div v-if="getData().__homeVersionVisible !== false" class="home-ver">{{ CONFIG.siteTitle }} · v{{ CONFIG.APP_VERSION }}</div>
  </div>
</template>
