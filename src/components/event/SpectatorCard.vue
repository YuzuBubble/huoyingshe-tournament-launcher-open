<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { canWriteDeferredClipboard, isNative, writeClipboard, writeFreshClipboard } from '../../native';
import { act, action, connected, eventId, refresh, snapshot } from '../../stores/event';
import { serverNow } from '../../stores/clock';
import { controllerReady } from '../../stores/controller';
import { busy, run, toast } from '../../stores/feedback';
import { active, canOfficiate, currentPlayer, paused, round } from '../../stores/round';
import { server, token } from '../../stores/session';
import Card from '../../ui/Card.vue';
import MiButton from '../../ui/MiButton.vue';
import TextField from '../../ui/TextField.vue';

const invite = computed(() => round.value?.spectatorInvite);
const left = computed(() => Math.max(0, Math.floor(((invite.value?.expiresAt || 0) - serverNow.value) / 1000)));
const permitted = computed(() => !!snapshot.value?.capabilities.canSpectate && connected.value && !paused.value);
const eligible = computed(() => permitted.value && left.value >= 10 && !!invite.value?.raw);
const pending = computed(() => ['pending', 'executing'].includes(round.value?.spectatorInviteRequest?.status || ''));
const cooldown = computed(() => Math.max(0, Math.ceil((Math.max(round.value?.invite?.renewAfter || 0, invite.value?.renewAfter || 0) - serverNow.value) / 1000)));
const identity = computed(() => JSON.stringify([server.value, token.value, eventId.value, round.value?.id, invite.value?.raw, invite.value?.expiresAt]));
const copied = ref(false);
const preparedUntil = ref(0);
const manual = ref(false);
const raw = ref('');
const age = ref('');
watch([() => round.value?.id, canOfficiate], () => { manual.value = false; raw.value = ''; age.value = ''; });
function reset() { copied.value = false; preparedUntil.value = 0; }
watch([identity, eligible], reset, { flush: 'sync' });
onMounted(() => document.addEventListener('visibilitychange', reset));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', reset));
function copy() {
  return run(async () => {
    const key = identity.value;
    const checked = () => {
      if (!eligible.value || key !== identity.value || document.hidden) throw new Error('观战码或入席状态已变化，请等待裁判重新开放');
      return invite.value!.raw!;
    };
    const fresh = async () => { await refresh(true); return checked(); };
    if (isNative) { await fresh(); await writeClipboard(checked()); }
    else if (preparedUntil.value > Date.now()) await writeClipboard(checked());
    else if (canWriteDeferredClipboard()) await writeFreshClipboard(fresh);
    else { await fresh(); preparedUntil.value = Date.now() + 5000; toast('已核对，请再次点击确认复制；也可长按原文复制'); return; }
    checked(); copied.value = true; preparedUntil.value = 0;
    toast('观战码已复制，请手动打开游戏', 'success');
  });
}
async function submit() {
  if (await run(async () => {
    if (!/^\d+$/.test(age.value)) throw new Error('请填写距首次复制的秒数');
    await act('submit-spectator-invite', { text: raw.value, ageSeconds: Number(age.value) });
  })) { manual.value = false; raw.value = ''; age.value = ''; }
}
</script>

<template>
  <Card v-if="round?.seatedConfirmed && !round.endedAt && !currentPlayer && (permitted || canOfficiate)" pad class="spectator-card">
    <h2>房间观战</h2>
    <p>裁判已确认两名选手入席。其他参赛者复制邀请码后手动打开游戏，由游戏安排观战席；观战席满时需等待空位。</p>
    <template v-if="eligible">
      <div class="raw mono">{{ invite?.raw }}</div>
      <p>剩余 {{ left }} 秒。若选手离席，请停止加入并告知裁判。</p>
      <MiButton variant="primary" wide :disabled="busy" @click="copy">{{ preparedUntil ? '确认复制观战码' : '复制观战邀请码' }}</MiButton>
      <p v-if="copied" role="status">已复制，请立即手动打开游戏观战。</p>
    </template>
    <p v-else>观战码尚未就绪或即将过期，请等待裁判提供新码。</p>
    <template v-if="canOfficiate">
      <MiButton v-if="!round.startedAt" :disabled="!active || !controllerReady || pending || cooldown > 0 || round.status !== 'seated'" @click="action('request-spectator-invite')">{{ pending ? '房主正在获取观战码' : cooldown ? `${cooldown} 秒后可重新取码` : '请求房主获取观战码' }}</MiButton>
      <p v-else>切磋开始后不自动点击取码。若需新码，可手动取得后提交；否则等待下一局。</p>
      <MiButton :disabled="!active" @click="manual = !manual">手动提交观战码</MiButton>
      <form v-if="manual" class="manual" @submit.prevent="submit">
        <TextField v-model="raw" label="完整观战邀请码" multiline required maxlength="4096" />
        <TextField v-model="age" label="观战码距首次复制（秒）" type="number" min="0" max="54" required />
        <MiButton type="submit" :disabled="!active">发布给房间成员</MiButton>
      </form>
    </template>
  </Card>
</template>

<style scoped>
.spectator-card, .manual { display: grid; gap: 12px; }
h2 { font-size: var(--t-title3); font-weight: var(--w-bold); }
p { font-size: var(--t-body2); color: var(--summary); line-height: 1.6; }
.raw { overflow-wrap: anywhere; user-select: all; -webkit-user-select: all; padding: 12px; border-radius: 12px; background: var(--field); font-size: var(--t-footnote1); }
</style>
