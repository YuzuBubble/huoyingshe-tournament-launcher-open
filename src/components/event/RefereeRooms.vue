<script setup lang="ts">
import { computed, ref } from 'vue';
import type { RefereeRoom } from '../../types';
import { controllerRunning } from '../../stores/device';
import { connected, eventId, openEvent, primaryEventId, refereeRoom } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { cup, inPrimaryRoom, myDesk, soloEvent } from '../../stores/round';
import { user } from '../../stores/session';
import { fixtureTime } from '../cup/schedule-fixture';
import Dialog from '../../ui/Dialog.vue';
import MiButton from '../../ui/MiButton.vue';
import Tag from '../../ui/Tag.vue';

const props = defineProps<{ rooms: RefereeRoom[] }>();
const expanded = ref(false);
const previewLimit = 4;
const primary = computed(() => primaryEventId(eventId.value));
const times = computed(() => new Map(cup.value?.teamMatches.filter(m => m.scheduledAt)
  .map(m => [m.id, fixtureTime.format(m.scheduledAt)] as const)));
const ownFixture = computed(() => {
  const team = cup.value?.teams.find(team => team.playerIds.includes(user.value?.id ?? ''));
  return team && cup.value?.teamMatches.find(item => item.teams.includes(team.id)
    && props.rooms.some(room => room.teamMatchId === item.id))?.id;
});
const unclaimed = computed(() => props.rooms.filter(room => !room.claimId).length);
const isPersonal = (room: RefereeRoom) => room.mine || room.teamMatchId === ownFixture.value;
const enterLabel = (room: RefereeRoom) => isPersonal(room) ? '进入' : '查看';
const canReturn = computed(() => !inPrimaryRoom.value && !props.rooms.some(room => room.eventId === primary.value));
const visibleRooms = computed(() => {
  if (expanded.value || props.rooms.length <= previewLimit) return props.rooms;
  // Always show the selected room, the user's assignment and their team's match.
  const pinned = props.rooms.filter(room => isPersonal(room) || room.eventId === eventId.value || room.eventId === primary.value);
  return [...new Set([...pinned, ...props.rooms.filter(room => room.canClaim), ...props.rooms])].slice(0, previewLimit);
});
const confirming = ref(false);
const target = ref<RefereeRoom>();
const disabled = computed(() => busy.value || !connected.value);
const blocked = (room: RefereeRoom) => disabled.value || (room.eventId !== eventId.value && controllerRunning());
function enter(room: RefereeRoom, operation: 'claim' | 'enter') {
  if (!blocked(room)) void refereeRoom(room, operation);
}
function backToPrimary() {
  if (!disabled.value && !controllerRunning()) void openEvent(primary.value);
}
function review(room: RefereeRoom) {
  target.value = room;
  confirming.value = true;
}
function release() {
  if (!target.value || disabled.value) return;
  confirming.value = false;
  void refereeRoom(target.value, 'release');
}
</script>

<template>
  <section class="rooms" aria-label="裁判认领场次">
    <header v-if="rooms.length">
      <strong>执裁场次 · {{ rooms.length }} 场</strong>
      <span>{{ unclaimed ? unclaimed + ' 场待认领' : '均已认领' }}</span>
      <span v-if="myDesk">我执裁 {{ myDesk.room }} 场 {{ myDesk.code }}</span>
    </header>
    <article v-for="room in visibleRooms" :key="room.teamMatchId" :class="{ current: room.eventId === eventId }">
      <div class="details">
        <div class="title">
          <strong>{{ room.room }} 场 · {{ room.code }}</strong>
          <span v-if="times.has(room.teamMatchId)">{{ times.get(room.teamMatchId) }}</span>
          <Tag v-if="room.eventId === eventId" tone="primary">当前</Tag>
          <Tag v-if="room.teamMatchId === ownFixture" tone="warning">{{ soloEvent ? '我的对局' : '本队比赛' }}</Tag>
          <span :class="{ yours: room.mine }">{{ room.mine ? '我执裁' : room.claimId ? room.refereeName + ' 执裁' : '待认领' }}</span>
        </div>
        <p>{{ room.teams.join(' 对 ') }}</p>
      </div>
      <div class="buttons">
        <MiButton v-if="room.canClaim && !room.claimId" small variant="primary" :disabled="blocked(room)"
          :aria-label="`认领并进入 ${room.room} 场 ${room.code}`" @click="enter(room, 'claim')">认领并进入</MiButton>
        <MiButton v-if="room.eventId !== eventId" small :variant="isPersonal(room) ? 'tint' : 'text'" :disabled="blocked(room)"
          :aria-label="`${enterLabel(room)} ${room.room} 场 ${room.code}`" @click="enter(room, 'enter')">{{ enterLabel(room) }}</MiButton>
        <MiButton v-if="room.canRelease && room.claimId" small variant="text" :disabled="disabled"
          :aria-label="`释放 ${room.room} 场 ${room.code}`" @click="review(room)">{{ room.mine ? '释放' : '收回' }}</MiButton>
      </div>
    </article>
    <MiButton v-if="rooms.length > previewLimit" small variant="text" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? '收起场次' : `展开全部 ${rooms.length} 场` }}
    </MiButton>
    <MiButton v-if="canReturn" small
      :disabled="disabled || controllerRunning()" @click="backToPrimary">回到 A 场管理其他对阵</MiButton>
    <p v-if="controllerRunning() && (canReturn || rooms.some(room => room.eventId !== eventId))">本机正在控制房间，请先停止房主控制再切换。</p>
  </section>
  <Dialog v-model:open="confirming" :title="`释放 ${target?.room} 场 ${target?.code} 的执裁权？`"
    :summary="`${target?.mine ? '你' : target?.refereeName}将不再负责这场对阵。比赛进度保留，其他裁判可立即认领。`">
    <template #actions>
      <MiButton @click="confirming = false">取消</MiButton>
      <MiButton variant="danger" :disabled="disabled" @click="release">确认释放</MiButton>
    </template>
  </Dialog>
</template>

<style scoped>
.rooms { display: grid; gap: 6px; margin: 0 var(--page-margin) var(--card-gap); overflow-wrap: anywhere; }
header { padding: 4px 4px 6px; font-size: var(--t-body2); }
header span { margin-left: 8px; color: var(--summary); font-size: var(--t-footnote1); }
article { display: flex; align-items: center; gap: 6px; padding: 10px 12px; background: var(--card); border-radius: var(--r-card); }
.current { box-shadow: inset 0 0 0 1.5px var(--primary); }
.details { min-width: 0; flex: 1; }
.title, .buttons { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; }
.title { font-size: var(--t-footnote1); color: var(--summary); }
.title strong { color: var(--on-surface); font-size: var(--t-body2); }
.title .yours { color: var(--primary-text); }
p { margin-top: 4px; color: var(--secondary-text); font-size: var(--t-footnote1); line-height: 1.45; }
.buttons { max-width: 46%; justify-content: end; }
.buttons :deep(button) { padding-inline: 9px; font-size: var(--t-footnote1); min-height: 38px; }
@container scaffold (min-width: 760px) {
  .rooms { grid-template-columns: repeat(auto-fit, minmax(min(100%, 312px), 1fr)); gap: 10px; }
  .rooms > :not(article), article:only-of-type { grid-column: 1 / -1; }
}
</style>
