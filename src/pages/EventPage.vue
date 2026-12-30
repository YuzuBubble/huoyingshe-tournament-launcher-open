<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import MatchTab from './event/MatchTab.vue';
import MeTab from './event/MeTab.vue';
import RefereeTab from './event/RefereeTab.vue';
import ScheduleTab from './event/ScheduleTab.vue';
import TeamsTab from './event/TeamsTab.vue';
import TabbedPage from '../nav/TabbedPage.vue';
import { back, guardPage, type PageEntry } from '../nav/navigator';
import { controllerRunning } from '../stores/device';
import { primaryEventId, snapshot } from '../stores/event';
import { currentPlayer, isCup, lobby, manualEvent, owner, roundLabel, soloEvent, staff } from '../stores/round';
import { useInviteAlert } from '../components/invite-alert';
import type { Destination } from '../ui/FloatingDock.vue';
import MiButton from '../ui/MiButton.vue';

const props = defineProps<{ entry: PageEntry }>();
// Leaving the event while this phone is the host controller would orphan the controller, so back stays with Android.
const release = guardPage(props.entry.id, () => controllerRunning() ? '请先在「我的」停止房主控制，再切换赛事' : null);
onBeforeUnmount(release);

const tab = ref('match');
const tabs = computed<Destination[]>(() => {
  const list: Destination[] = [{ key: 'match', label: currentPlayer.value ? '我的对局' : '对局', icon: 'match' }];
  if (staff.value && !lobby.value) list.push({ key: 'referee', label: '裁判', icon: 'referee' });
  if (isCup.value) list.push({ key: 'teams', label: soloEvent.value ? '报名' : '队伍', icon: 'team' });
  list.push({ key: 'schedule', label: '赛程', icon: 'bracket' });
  list.push({ key: 'me', label: owner.value && !manualEvent.value ? '房主' : '我的', icon: owner.value && !manualEvent.value ? 'phone' : 'person' });
  return list;
});
// A fresh event opens on its first tab; only identity changes reset it, never a poll.
watch(() => snapshot.value?.event.id, (id, previous) => {
  if (!id || !previous || id === previous) return;
  if (staff.value && primaryEventId(id) === primaryEventId(previous)) return;
  tab.value = 'match';
});
function go(key: string) { if (tabs.value.some(item => item.key === key)) tab.value = key; }
useInviteAlert();
</script>

<template>
  <TabbedPage v-model="tab" :tabs="tabs" label="赛事工作台" :heading="snapshot?.event.name ?? '赛事'" :caption="snapshot ? roundLabel : '正在载入…'">
    <template #match><MatchTab @navigate="go" /></template>
    <template #referee><RefereeTab @navigate="go" /></template>
    <template #teams><TeamsTab @navigate="go" /></template>
    <template #schedule><ScheduleTab /></template>
    <template #me><MeTab /></template>
    <template #footer><MiButton wide icon="swap" title="切换赛事" @click="back()">切换赛事</MiButton></template>
  </TabbedPage>
</template>
