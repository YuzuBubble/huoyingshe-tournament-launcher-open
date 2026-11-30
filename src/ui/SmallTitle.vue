<script setup lang="ts">
// compose-miuix SmallTitle: 14sp bold in onBackgroundVariant (primary under Monet), 28dp × 8dp padding. Trailing
// content (a count, a tag) sits beside the heading rather than inside it, so the heading's name stays the title.
defineProps<{ text?: string }>();
</script>

<template>
  <div class="small-title">
    <h2><slot>{{ text }}</slot></h2>
    <span v-if="$slots.end" class="end"><slot name="end" /></span>
  </div>
</template>

<style scoped>
.small-title { display: flex; align-items: center; gap: 8px; padding: 8px 28px; }
.small-title:first-child { padding-top: 12px; }
h2 { font-size: var(--t-body2); font-weight: var(--w-bold); color: var(--section); line-height: 1.4; }
.end { margin-left: auto; font-size: var(--t-body2); color: var(--summary); }
[data-ui="material"] .small-title { padding: 16px 32px 8px; }
[data-ui="material"] h2 { font-weight: 600; }
</style>
