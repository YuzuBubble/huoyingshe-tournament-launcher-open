<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { bpIcon } from './bp-icons';
const props = defineProps<{ name: string; assetId?: string; avatar?: string }>();
const image = computed(() => bpIcon(props.assetId) ?? props.avatar);
const failed = ref(false);
watch(image, () => { failed.value = false; });
</script>
<template>
  <span class="portrait" aria-hidden="true">
    <img v-if="image && !failed" :src="image" :data-bp-id="assetId" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="failed = true" />
    <span v-else>{{ name.slice(0, 2) }}</span>
  </span>
</template>
<style scoped>
.portrait { display: grid; place-items: center; width: 100%; aspect-ratio: 1; overflow: hidden; border-radius: 10px; background: linear-gradient(145deg, var(--tint), var(--field)); color: var(--on-tint); }
.portrait img { width: 100%; height: 100%; object-fit: cover; }
.portrait > span { font-size: clamp(18px, 3vw, 30px); font-weight: var(--w-bold); letter-spacing: .08em; }
/* Three summons are full-body illustrations rather than square portraits. */
img[data-bp-id="summon-e13c2bd0a4d8"] { transform: scale(2.25) translate(1%,16%); }
img[data-bp-id="summon-bef9e88eed48"] { transform: scale(1.65) translate(9%,14%); }
img[data-bp-id="summon-f5f691fd0483"] { transform: scale(1.7) translate(3%,17%); }
</style>
