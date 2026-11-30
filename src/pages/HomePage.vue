<script setup lang="ts">
import { ref } from 'vue';
import WebAppGuide from '../components/WebAppGuide.vue';
import AppSection from '../components/settings/AppSection.vue';
import GameSection from '../components/settings/GameSection.vue';
import { eventStatusName, formatName, roleName } from '../lib/format';
import TabbedPage from '../nav/TabbedPage.vue';
import { push } from '../nav/navigator';
import { connected, events, eventsLoaded, joinEvent, openEvent } from '../stores/event';
import { busy } from '../stores/feedback';
import { user } from '../stores/session';
import Banner from '../ui/Banner.vue';
import Card from '../ui/Card.vue';
import Cell from '../ui/Cell.vue';
import DeskSide from '../ui/DeskSide.vue';
import EmptyState from '../ui/EmptyState.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import Tag from '../ui/Tag.vue';
import TextField from '../ui/TextField.vue';

const tab = ref('events');
const code = ref('');
async function join() { if (await joinEvent(code.value)) code.value = ''; }
const tabs = [{ key: 'events', label: '赛事', icon: 'trophy' as const }, { key: 'settings', label: '设置', icon: 'settings' as const }];
</script>

<template>
  <TabbedPage v-model="tab" :tabs="tabs" label="主页" heading="火影社赛事" :caption="user?.displayName">
    <template #events>
      <Scaffold title="我的赛事">
        <template #subtitle><span>{{ user?.displayName ?? '正在载入账号…' }}</span><Tag :tone="connected ? 'success' : 'warning'">{{ connected ? '服务器已连接' : '未连接' }}</Tag></template>
        <Banner v-if="!connected && eventsLoaded" tone="warning" role="status">暂时无法连接服务器。恢复连接后会自动同步赛事列表。</Banner>
        <WebAppGuide />
        <DeskSide>
        <section class="join squircle">
          <div class="join-art" aria-hidden="true"></div>
          <div class="join-shade" aria-hidden="true" />
          <form class="join-form" @submit.prevent="join">
            <h2>加入赛事</h2>
            <p>选手与裁判使用举办方分享的加入码进入同一个赛事房间。</p>
            <TextField v-model="code" label="赛事加入码" required maxlength="40" autocomplete="off" autocapitalize="characters" mono />
            <MiButton type="submit" variant="primary" wide :disabled="busy || !connected">加入赛事</MiButton>
          </form>
        </section>
        <Card>
          <Cell icon="plus" title="创建赛事" summary="个人、团队、淘汰、循环或自定义赛程" arrow @click="push('create-event')" />
        </Card>
        </DeskSide>
        <SmallTitle text="全部赛事"><template #end>{{ events.length }} 场</template></SmallTitle>
        <Card v-if="events.length">
          <Cell v-for="item in events" :key="item.id" :title="item.name" :summary="`${formatName(item.format, item.tournament)} · ${item.playerCount} 位选手`" arrow multiline @click="openEvent(item.id)">
            <template #end>
              <span class="event-tags"><Tag tone="primary">{{ roleName(item.role) }}</Tag><Tag :tone="item.status === 'active' ? 'success' : 'default'">{{ eventStatusName(item.status) }}</Tag></span>
            </template>
          </Cell>
        </Card>
        <Card v-else>
          <EmptyState icon="bracket" title="还没有加入赛事" :text="eventsLoaded ? '输入举办方分享的加入码，或创建赛事。' : '正在读取赛事列表…'" />
        </Card>
      </Scaffold>
    </template>
    <template #settings>
      <Scaffold title="设置">
        <WebAppGuide persistent />
        <AppSection />
        <DeskSide><GameSection /></DeskSide>
      </Scaffold>
    </template>
  </TabbedPage>
</template>

<style scoped>
.join { position: relative; margin: 4px var(--page-margin) var(--card-gap); border-radius: var(--r-card); overflow: hidden; background: var(--card); }
.join-art { position: absolute; inset: 0; width: 100%; height: 150px; background: radial-gradient(45% 110% at 72% 0, var(--tint), transparent), repeating-linear-gradient(120deg, var(--field) 0 28px, var(--card) 28px 30px, var(--field) 30px 52px); }
.join-shade { position: absolute; inset: 0; height: 150px; background: linear-gradient(to bottom, rgba(0, 0, 0, .1), var(--card)); }
[data-art="false"] .join-art, [data-art="false"] .join-shade { display: none; }
.join-form { position: relative; display: grid; gap: 12px; padding: 96px 16px 16px; }
[data-art="false"] .join-form { padding-top: 18px; }
.join-form h2 { font-size: var(--t-title3); font-weight: var(--w-bold); }
.join-form p { font-size: var(--t-body2); color: var(--summary); line-height: 1.5; margin-top: -6px; }
.event-tags { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
</style>
