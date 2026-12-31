<script setup>
// 小屏隐藏格名后，仍能靠轮廓区分猫咪、收藏品和小岛。
defineProps({ value: { type: Number, required: true } });
</script>

<template>
  <svg viewBox="0 0 42 26" aria-hidden="true" fill="none" stroke="#513746" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">
    <g v-if="value === 64">
      <path d="M4 13Q12 -2 29 11L37 5V21L29 15Q12 28 4 13Z" fill="#90e0f3" />
      <path d="M15 6Q21 13 15 20M23 10L21 15" /><circle cx="11" cy="12" r="1.4" fill="#513746" />
    </g>
    <g v-else-if="value === 128">
      <circle cx="21" cy="4" r="3" fill="#ff9473" /><circle cx="21" cy="21" r="4" fill="#ffa049" />
      <path d="M8 20Q12 16 12 12A9 8 0 0 1 30 12Q30 16 34 20Z" fill="#ffdb66" />
      <path d="M17 12Q17 8 21 8" stroke="#fff7bf" />
    </g>
    <g v-else-if="value === 256">
      <path d="M17 25 20 11H23L26 25Z" fill="#fff6dd" />
      <path d="M21 11 14 1 10 6ZM21 11 27 1 32 5ZM21 11 32 16 28 21ZM21 11 14 21 10 16Z" fill="#ff8759" />
      <circle cx="21" cy="11" r="3" fill="#ffe878" />
    </g>
    <g v-else-if="value === 512 || value === 1024">
      <path d="M3 21Q7 12 21 13Q35 12 39 21Q21 28 3 21Z" fill="#91cd72" />
      <path d="M11 15V2M11 3Q6 2 5 8M11 3Q15 1 17 7" stroke-width="3" stroke="#26735f" />
      <path v-if="value === 1024" d="M18 16V9L25 3 32 9V16Z" fill="#fff7d7" />
      <path v-if="value === 1024" d="M15 10 25 2 35 10" stroke="#e55944" stroke-width="3.5" />
    </g>
    <g v-else>
      <path d="M6 14 7 3Q7 0 10 2L17 6Q21 5 25 6L32 2Q35 0 35 3L36 14Q38 25 21 25Q4 25 6 14Z" fill="currentColor" />
      <path v-if="value === 8 || value === 32" d="M7 14 8 2 18 7Q18 13 7 14Z" fill="#584953" stroke="none" />
      <path v-if="value === 4" d="M18 7 19 9M24 7 23 9" stroke="#d4683c" />
      <path d="M8 15Q21 11 34 15Q34 24 21 24Q8 24 8 15Z" fill="#fff8e7" stroke="none" />
      <path v-if="value === 4 || value === 16" d="M12 12Q15 9 17 12M25 12Q28 9 30 12" />
      <path v-else d="M15 11V13M27 11V13" />
      <path d="M17 17Q19 20 21 17Q23 20 25 17M2 15L8 16M40 15L34 16M3 20L8 19M39 20L34 19" />
      <path v-if="value >= 2048" d="M15 8 13 2 18 4 21 1 24 4 29 2 27 8Z" fill="#ffec70" />
    </g>
  </svg>
</template>
