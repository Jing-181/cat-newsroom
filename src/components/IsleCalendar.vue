<script setup>
import { ref, computed } from 'vue';
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next';
import { localDateKey } from '../lib/utils.js';
import { weekNames } from '../lib/isle.js';

const props = defineProps({ selected: String, currentDay: String, marked: Set });
const emit = defineEmits(['select']);
const dialog = ref(null), month = ref(new Date());
const days = computed(() => {
  const year = month.value.getFullYear(), index = month.value.getMonth();
  const count = new Date(year, index + 1, 0).getDate();
  return Array.from({ length: count }, (_, offset) => localDateKey(new Date(year, index, offset + 1)));
});
function move(step) { month.value = new Date(month.value.getFullYear(), month.value.getMonth() + step, 1); }
function select(date) { emit('select', date); dialog.value.close(); }
function open() {
  month.value = new Date(`${props.selected}T12:00:00`);
  move(0);
  dialog.value.showModal();
}
defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" @click.self="dialog.close()" aria-label="日历">
    <div class="isle-inside">
      <div class="titlebar">
        <h2>{{ month.getFullYear() }} 年 {{ month.getMonth() + 1 }} 月</h2>
        <button class="mini" aria-label="上个月" @click="move(-1)"><ChevronLeft :size="18"/></button>
        <button class="mini" aria-label="下个月" @click="move(1)"><ChevronRight :size="18"/></button>
        <button class="mini" aria-label="关闭" @click="dialog.close()"><X :size="18"/></button>
      </div>
      <div class="month">
        <small v-for="label in weekNames" :key="label">{{ label }}</small>
        <span v-for="blank in (month.getDay() + 6) % 7" :key="blank"></span>
        <button v-for="date in days" :key="date" :aria-label="date" :class="{ chosen: selected === date, marked: marked.has(date) }" @click="select(date)">{{ Number(date.slice(-2)) }}</button>
      </div>
      <button class="soft full" @click="select(currentDay)">回到今天</button>
    </div>
  </dialog>
</template>
