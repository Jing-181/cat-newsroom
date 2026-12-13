<script setup>
import { ref, watchEffect, onMounted, onBeforeUnmount } from 'vue';
import { BookOpen, Dumbbell, Sprout, PencilLine } from 'lucide-vue-next';

const props = defineProps({ page: String, night: Boolean, motion: Boolean, flowers: Number, focus: Boolean });
const emit = defineEmits(['navigate']);
const landmarks = [['read', BookOpen, '阅读屋'], ['sport', Dumbbell, '训练场'], ['checkin', Sprout, '习惯花园'], ['note', PencilLine, '随记']];
const canvas = ref(null), party = ref(false), hearts = ref(0);
const options = {};
let scene, timeout;
watchEffect(() => Object.assign(options, { ...props, page: props.page === 'exerciseAtlas' ? 'atlas' : props.page }));
function rotate(step) { if (step) scene?.rotate(step); else scene?.reset(); }
function pet() {
  scene?.pet();
  party.value = true;
  hearts.value++;
  clearTimeout(timeout);
  timeout = setTimeout(() => { party.value = false; }, 1250);
}
onMounted(async () => {
  try {
    const { mountScene } = await import('../isle/island.js');
    if (canvas.value) scene = mountScene(canvas.value, options);
  } catch {
    canvas.value?.parentElement.classList.add('still');
  }
});
onBeforeUnmount(() => { clearTimeout(timeout); scene?.destroy(); });
defineExpose({ rotate });
</script>

<template>
  <div class="ocean" aria-hidden="true">
    <div class="stars"></div>
    <div v-for="cloud in 6" :key="cloud" :class="'cloud c'+cloud"></div>
    <svg class="horizon" viewBox="0 0 1440 110" preserveAspectRatio="none"><path fill="currentColor" opacity=".17" d="M0 68Q47 12 80 35T174 84L266 102H0ZM660 99Q757 84 809 44T900 45Q940 15 1008 53T1125 67L1296 103ZM1200 99Q1276 38 1349 57T1440 22V100Z"/><path fill="currentColor" opacity=".25" d="M0 83Q48 44 85 73L164 100H0ZM722 100Q828 57 880 78L939 61L1101 104H722ZM1264 104Q1336 96 1440 63V108Z"/></svg>
    <svg class="gulls" viewBox="0 0 156 75" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="3.8"><path d="M6 37Q18 34 23 45Q28 35 41 38M59 15Q68 13 73 21Q80 12 90 15M92 54Q99 51 105 58Q111 52 117 53"/></svg>
    <i v-for="num in 90" :key="num" :style="{left:(num*37.12%100)+'%',top:(33+num*53.23%67)+'%',width:(6+num*9.81%26)+'px',animationDelay:-num*.24+'s'}"></i>
  </div>
  <div class="isle-scene">
    <div class="isle-stage">
      <div class="reef"></div>
      <canvas ref="canvas" tabindex="0" aria-label="猫屿。左右拖动或按方向键转动，按空格让小猫跳起来" @keydown.left.prevent="rotate(-.28)" @keydown.right.prevent="rotate(.28)" @keydown.space.prevent="pet"></canvas>
      <button data-pin="pet" @click="pet()" aria-label="摸摸小猫"><span v-if="party" :key="hearts" class="happy"><b v-for="count in 3">♥</b></span></button>
      <button v-for="pin in landmarks" :key="pin[0]" :data-pin="pin[0]" class="map-pin" @click="emit('navigate', pin[0])"><component :is="pin[1]" :size="16"/>{{pin[2]}}</button>
    </div>
  </div>
</template>
