<script setup lang="ts">
defineProps<{ name: string }>();
</script>
<template>
  <span class="portrait" aria-hidden="true">
    <span>{{ name.slice(0, 2) }}</span>
  </span>
</template>
<style scoped>
.portrait { display: grid; place-items: center; width: 100%; aspect-ratio: 1; overflow: hidden; border-radius: 10px; background: linear-gradient(145deg, var(--tint), var(--field)); color: var(--on-tint); }
.portrait > span { font-size: clamp(18px, 3vw, 30px); font-weight: var(--w-bold); letter-spacing: .08em; }
</style>
