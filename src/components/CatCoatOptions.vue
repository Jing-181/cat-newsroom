<script setup>
import { CAT_COATS } from '../lib/cat-coats.js';
import CatPortrait from './CatPortrait.vue';

// 预览不写偏好，只有明确选中才切换。
defineProps({ coat: String });
defineEmits(['choose', 'preview']);
</script>

<template>
  <div class="coat-options" role="group" aria-label="小猫毛色" @pointerleave="$emit('preview', '')">
    <button v-for="item in CAT_COATS" :key="item.id" type="button" class="coat-option" :aria-pressed="coat === item.id"
      @pointerenter="$event.pointerType === 'mouse' && $emit('preview', item.id)" @click="$emit('choose', item.id)">
      <CatPortrait :coat="item.id" />{{ item.name }}
    </button>
  </div>
</template>
