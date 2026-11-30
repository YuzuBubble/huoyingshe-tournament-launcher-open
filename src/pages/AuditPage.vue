<script setup lang="ts">
import { timeLabel } from '../lib/format';
import { snapshot } from '../stores/event';
import Card from '../ui/Card.vue';
import EmptyState from '../ui/EmptyState.vue';
import Scaffold from '../ui/Scaffold.vue';

// The latest 30 operations the server keeps in the snapshot for staff; the full history stays in SQLite and is
// exported by the referee. Codes, passwords and tokens are never written here.
</script>

<template>
  <Scaffold title="赛事时间线" backable :bottom-inset="false">
    <template #subtitle><span>最近 {{ snapshot?.audit.length ?? 0 }} 条 · 完整记录保存在服务器</span></template>
    <Card>
      <ol v-if="snapshot?.audit.length" class="timeline">
        <li v-for="item in snapshot.audit" :key="item.id" class="timeline-row">
          <i aria-hidden="true" />
          <div><strong>{{ item.message }}</strong><small>{{ item.actorName }} · {{ timeLabel(item.at) }}</small></div>
        </li>
      </ol>
      <EmptyState v-else icon="list" title="暂无记录" />
    </Card>
  </Scaffold>
</template>

<style scoped>
.timeline { list-style: none; padding: 16px 16px 4px; }
.timeline-row { display: flex; gap: 14px; padding-bottom: 18px; position: relative; }
.timeline-row > i { width: 10px; height: 10px; border-radius: 50%; margin-top: 5px; background: var(--card); box-shadow: inset 0 0 0 2px var(--primary); flex-shrink: 0; z-index: 1; }
.timeline-row:not(:last-child)::before { content: ""; position: absolute; left: 4.5px; top: 14px; bottom: 0; width: 1px; background: var(--divider); }
.timeline-row strong { display: block; font-size: var(--t-body2); font-weight: var(--w-medium); line-height: 1.55; overflow-wrap: anywhere; }
.timeline-row small { display: block; font-size: var(--t-footnote1); color: var(--summary); margin-top: 2px; }
</style>
