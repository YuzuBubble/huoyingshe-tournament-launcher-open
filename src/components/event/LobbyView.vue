<script setup lang="ts">
import { action, snapshot } from '../../stores/event';
import { copyText } from '../../stores/device';
import { active, isCup, manualEvent, owner, soloEvent, staff, tournament } from '../../stores/round';
import { user } from '../../stores/session';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import EmptyState from '../../ui/EmptyState.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import StatusCard from '../../ui/StatusCard.vue';
import Tag from '../../ui/Tag.vue';

const emit = defineEmits<{ navigate: [tab: string] }>();
</script>

<template>
  <template v-if="snapshot">
    <StatusCard tone="tint" icon="team" headline="等待大家加入房间"
      :summary="manualEvent ? '选手可用加入码报名，裁判也可以登记线下选手。封盘后从赛程录入现场比分。' : soloEvent ? '选手用加入码报名。裁判核对名单和赛制后封盘。' : isCup ? '选手加入后，由裁判在「队伍」录入赛前组好的队伍并封盘。' : '赛事开始后，你的对阵会自动出现在这里。'">
      <template #tags><Tag tone="primary">选手集结</Tag><Tag>{{ snapshot.players.length }} 位选手</Tag></template>
      <MiButton v-if="isCup" variant="primary" trailing-icon="forward" @click="emit('navigate', 'teams')">{{ soloEvent ? '进入报名与规则' : '进入队伍与规则' }}</MiButton>
    </StatusCard>

    <template v-if="staff">
      <SmallTitle text="邀请加入" />
      <Card>
        <Cell title="选手加入码" summary="分享给参赛选手" class="join-code">
          <template #end><strong class="code mono">{{ snapshot.event.joinCode }}</strong><MiButton small @click="copyText(snapshot.event.joinCode)">复制</MiButton></template>
        </Cell>
        <Cell v-if="owner && snapshot.event.refereeCode" title="裁判加入码" summary="仅分享给裁判" class="join-code">
          <template #end><strong class="code mono">{{ snapshot.event.refereeCode }}</strong><MiButton small @click="copyText(snapshot.event.refereeCode!)">复制</MiButton></template>
        </Cell>
      </Card>
      <p v-if="!manualEvent" class="note">{{ tournament ? '使用火影房主自动化时，请提前建好游戏房间。' : '游戏房间由假人房主提前建立，OB 与房主保持在观战席。' }}</p>
    </template>

    <SmallTitle text="参赛名单"><template #end>{{ snapshot.players.length }} 人</template></SmallTitle>
    <Card>
      <ul v-if="snapshot.players.length" class="roster" aria-label="参赛名单">
        <li v-for="player in snapshot.players" :key="player.id" class="roster-row">
          <span class="seed tabular">{{ player.seed }}</span>
          <span class="name">{{ player.name }}</span>
          <Tag v-if="player.id === user?.id" tone="primary">我</Tag>
        </li>
      </ul>
      <EmptyState v-else icon="team" title="还没有选手加入" text="分享选手加入码，等待选手报名。" />
    </Card>
    <div v-if="staff && !isCup" class="actions">
      <MiButton variant="primary" wide :disabled="!active || snapshot.players.length < 2" @click="action('start-event')">锁定名单并生成赛程</MiButton>
    </div>
  </template>
</template>

<style scoped>
.code { font-size: var(--t-title4); letter-spacing: .12em; color: var(--on-surface); }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 0 28px 12px; }
.roster { list-style: none; padding: 4px 0; }
.roster-row { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px 16px; }
.seed { display: grid; place-items: center; min-width: 28px; height: 28px; border-radius: 8px; background: var(--field); font-size: var(--t-footnote1); font-weight: var(--w-bold); color: var(--field-label); }
.name { flex: 1; min-width: 0; font-size: var(--t-body1); overflow-wrap: anywhere; }
.actions { margin: 0 var(--page-margin) var(--card-gap); }
</style>
