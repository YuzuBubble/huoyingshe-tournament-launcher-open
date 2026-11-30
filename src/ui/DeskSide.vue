<script setup lang="ts">
import { inject, onBeforeUnmount } from 'vue';
import { desktop } from '../stores/appearance';
import { asideKey } from './desk';

// Content a desktop window shows in the page's side column, ordered by `order`. On phones it stays where it is
// written, so the phone layout keeps its reading order.
withDefaults(defineProps<{ order?: number }>(), { order: 0 });
const host = inject(asideKey, null);
const release = host?.register();
onBeforeUnmount(() => release?.());
</script>

<template>
  <Teleport v-if="host" :to="host.target.value" :disabled="!desktop || !host.target.value">
    <div class="desk-side" :style="{ order }"><slot /></div>
  </Teleport>
  <div v-else class="desk-side"><slot /></div>
</template>
