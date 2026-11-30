<script setup lang="ts">
import { computed, ref } from 'vue';
import { push } from '../../nav/navigator';
import { isNative } from '../../native';
import { appearance } from '../../stores/appearance';
import { connected, logout } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { server, user } from '../../stores/session';
import { initial } from '../../lib/format';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import Dialog from '../../ui/Dialog.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';

const props = withDefaults(defineProps<{ profile?: boolean; roleLabel?: string }>(), { profile: true });
const confirming = ref(false);
const styleLabel = computed(() => `${appearance.style === 'miuix' ? 'Miuix' : 'Material'} · ${appearance.themeMode === 'system' ? '跟随系统' : appearance.themeMode === 'dark' ? '深色' : '浅色'}`);
async function signOut() { confirming.value = false; await logout(); }
</script>

<template>
  <section v-if="props.profile && user" class="profile squircle">
    <span class="avatar">{{ initial(user.displayName) }}</span>
    <div class="who">
      <strong>{{ user.displayName }}</strong>
      <span>@{{ user.username }}</span>
    </div>
    <Tag v-if="roleLabel" tone="primary">{{ roleLabel }}</Tag>
  </section>
  <slot />
  <SmallTitle text="应用" />
  <Card>
    <Cell icon="palette" title="外观" :summary="styleLabel" arrow @click="push('appearance')" />
    <Cell icon="server" title="服务器连接" :summary="server || (isNative ? '未设置' : '当前网站')" arrow @click="push('connection')">
      <template #end><Tag :tone="connected ? 'success' : 'warning'">{{ connected ? '已连接' : '未连接' }}</Tag></template>
    </Cell>
  </Card>
  <SmallTitle text="账号" />
  <Card>
    <Cell icon="logout" title="退出登录" danger :disabled="busy" @click="confirming = true" />
  </Card>
  <Dialog v-model:open="confirming" title="退出登录？" summary="退出后需要重新输入账号和密码。若这台手机正担任房主控制端，控制也会停止。">
    <template #actions>
      <MiButton @click="confirming = false">取消</MiButton>
      <MiButton variant="primary" @click="signOut">退出</MiButton>
    </template>
  </Dialog>
</template>

<style scoped>
.profile { display: flex; align-items: center; gap: 14px; margin: 4px var(--page-margin) var(--card-gap); padding: 16px; border-radius: var(--r-card); background: var(--card); }
.avatar { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; background: var(--tint); color: var(--on-tint); font-size: 22px; font-weight: var(--w-bold); flex-shrink: 0; }
.who { flex: 1; min-width: 0; display: grid; gap: 2px; }
.who strong { font-size: var(--t-title4); font-weight: var(--w-medium); overflow-wrap: anywhere; }
.who span { font-size: var(--t-body2); color: var(--summary); overflow-wrap: anywhere; }
</style>
