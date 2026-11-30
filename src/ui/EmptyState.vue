<script setup lang="ts">
import Icon from './Icon.vue';
import type { IconName } from './icons';

withDefaults(defineProps<{ title: string; text?: string; icon?: IconName; art?: string }>(), { icon: 'info' });
</script>

<template>
  <div class="empty">
    <img v-if="art" class="art" :src="art" alt="" aria-hidden="true" decoding="async" loading="lazy" />
    <span v-else class="glyph"><Icon :name="icon" :size="30" /></span>
    <p class="title">{{ title }}</p>
    <p v-if="text">{{ text }}</p>
    <div v-if="$slots.default" class="actions"><slot /></div>
  </div>
</template>

<style scoped>
.empty { display: grid; justify-items: center; gap: 8px; text-align: center; padding: 28px 24px 32px; }
.glyph { display: grid; place-items: center; width: 64px; height: 64px; border-radius: 50%; background: var(--field); color: var(--summary); margin-bottom: 6px; }
.art { height: 150px; width: auto; margin-bottom: 4px; -webkit-mask: linear-gradient(#000 70%, transparent); mask: linear-gradient(#000 70%, transparent); }
[data-art="false"] .art { display: none; }
.title { font-size: var(--t-main); font-weight: var(--w-medium); }
p:not(.title) { font-size: var(--t-body2); color: var(--summary); line-height: 1.55; max-width: 34ch; }
.actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin-top: 10px; }
</style>
