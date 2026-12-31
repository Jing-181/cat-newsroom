<script setup>
import { computed } from 'vue';
import { catCoat } from '../lib/cat-coats.js';

// 保留手绘头像的白脸与额纹，直接使用岛上小猫的毛色。
const props = defineProps({ coat: String });
const colors = computed(() => catCoat(props.coat));
</script>

<template>
  <svg class="cat-portrait" viewBox="0 0 52 52" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">
    <path :fill="colors.left" d="M5 28Q4 18 7 6Q9 1 20 13L26 12V27Z" />
    <path :fill="colors.right" d="M47 28Q48 18 45 6Q43 1 32 13L26 12V27Z" />
    <path :fill="colors.ear" d="M9 21Q8 16 10 10Q13 11 17 16ZM43 21Q44 16 42 10Q39 11 35 16Z" />
    <ellipse cx="26" cy="30" rx="22" ry="17" :fill="colors.light" stroke="#362838" stroke-opacity=".1" />
    <path :fill="colors.left" d="M4 28Q6 11 26 11V18Q16 26 4 28" />
    <path :fill="colors.right" d="M48 28Q46 11 26 11V18Q36 26 48 28" />
    <path v-if="colors.stripe !== colors.left" :stroke="colors.stripe" stroke-width="2.6" d="M21 13L19 17M26 12V16M31 13L33 17" />
    <path :stroke="colors.whisker" stroke-width="1.3" d="M7 33L1 32M7 36L2 37M45 33L51 32M45 36L50 37" />
    <path stroke="#ff9a89" stroke-width="3.1" d="M11 35H14M38 35H41" />
    <path stroke="#362838" stroke-width="3.6" d="M17 29V31M35 29V31" />
    <path stroke="#362838" stroke-width="1.9" fill="none" d="M22 36Q24 39 26 35Q28 39 30 36M25 34H27" />
  </svg>
</template>
