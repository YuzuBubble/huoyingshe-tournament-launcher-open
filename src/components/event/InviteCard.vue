<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { isNative } from '../../native';
import { copyText, copyWebInvitation, enterGame, resetWebInvitation, webInviteCopied, webInviteHint, webInviteState } from '../../stores/device';
import { busy } from '../../stores/feedback';
import { bpReady, currentPlayer, inviteUsable, remaining, round, staff } from '../../stores/round';
import Icon from '../../ui/Icon.vue';
import MiButton from '../../ui/MiButton.vue';
import Tag from '../../ui/Tag.vue';

// The friendly-match invitation, passed through untouched. Entry needs at least 10 s left and always re-syncs first;
// an expired code is never revived by the local timer. Starting the match does not depend on the code staying valid.
const invite = computed(() => round.value?.invite ?? null);
onMounted(() => document.addEventListener('visibilitychange', resetWebInvitation));
onBeforeUnmount(() => { document.removeEventListener('visibilitychange', resetWebInvitation); resetWebInvitation(); });
const ttl = 55;
const state = computed(() => {
  if (round.value?.startedAt) return { tone: 'default' as const, headline: '本局已开始', tag: '已开赛' };
  if (!bpReady.value) return { tone: 'default' as const, headline: '完成 BP 后获取房间码', tag: '等待 BP' };
  if (!invite.value) return { tone: 'default' as const, headline: '等待裁判取码', tag: '等待获取' };
  if (remaining.value <= 0) return { tone: 'error' as const, headline: '邀请码已过期', tag: '已过期' };
  if (remaining.value < 10) return { tone: 'warning' as const, headline: '邀请码即将过期', tag: `剩余 ${remaining.value} 秒` };
  return { tone: 'success' as const, headline: currentPlayer.value ? '邀请码已就绪' : '邀请码已发给选手', tag: `剩余 ${remaining.value} 秒` };
});
const ring = computed(() => Math.max(0, Math.min(1, remaining.value / ttl)));
const helper = computed(() => {
  if (round.value?.startedAt) return '已进入本局流程，邀请码过期不影响比赛结算。';
  if (!bpReady.value) return '双方先在 App 完成 BP，再由裁判请求房间码；不用提前进入游戏房间。';
  if (invite.value && remaining.value > 0 && remaining.value < 10) return '剩余时间不足，请联系裁判重新取码。';
  if (!invite.value) return '双方准备后，由裁判决定取码时机。邀请码到达时这里会提醒你。';
  return '入房后由裁判确认。比赛结束后，请自行退出游戏房间。';
});
</script>

<template>
  <section class="invite squircle" :class="state.tone">
    <header class="head">
      <div class="ring" :style="{ '--p': ring }" aria-hidden="true"><Icon :name="invite?.raw ? 'game' : 'clock'" :size="22" /></div>
      <div class="titles">
        <span class="kicker">好友切磋 · 本轮邀请码</span>
        <h2>{{ state.headline }}</h2>
      </div>
      <Tag :tone="state.tone === 'success' ? 'success' : state.tone === 'warning' ? 'warning' : state.tone === 'error' ? 'error' : 'default'">{{ state.tag }}</Tag>
    </header>
    <div v-if="invite?.raw" class="invite-text mono" tabindex="0">{{ invite.raw }}</div>
    <MiButton v-if="currentPlayer && isNative" variant="primary" wide icon="open" :disabled="!inviteUsable" @click="enterGame">复制邀请码并进入游戏</MiButton>
    <div v-else-if="currentPlayer" class="web-entry">
      <MiButton variant="primary" wide icon="copy" :disabled="!inviteUsable" @click="copyWebInvitation">{{ webInviteState === 'prepared' ? '确认复制邀请码' : webInviteCopied ? '重新复制邀请码' : '复制邀请码' }}</MiButton>
      <p v-if="webInviteCopied" data-testid="web-invite-copied" class="helper">邀请码已复制，请立即手动打开火影忍者手游。</p>
      <p v-if="webInviteHint" class="helper" role="status">{{ webInviteHint }}</p>
      <p class="helper">iPhone 请复制后手动切回游戏。提前完成游戏登录；如出现粘贴或入房确认，请按提示允许并确认。不要等到邀请码过期。</p>
    </div>
    <MiButton v-else-if="staff && invite?.raw" wide icon="copy" :disabled="busy" @click="copyText(invite.raw, '邀请码已复制')">复制邀请码原文</MiButton>
    <p class="helper">{{ helper }}</p>
  </section>
</template>

<style scoped>
.invite { margin: 0 var(--page-margin) var(--card-gap); padding: 18px 16px 16px; border-radius: var(--r-card); background: var(--card); display: grid; gap: 14px; }
.invite.success { background: var(--success-container); }
.invite.warning { background: var(--warning-container); }
.invite.error { background: var(--error-container); }
.head { display: flex; align-items: center; gap: 12px; }
.ring { --p: 0; position: relative; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; flex-shrink: 0; color: var(--on-surface);
  background: conic-gradient(var(--primary) calc(var(--p) * 360deg), color-mix(in srgb, var(--on-surface) 10%, transparent) 0); }
.ring::before { content: ""; position: absolute; inset: 4px; border-radius: 50%; background: var(--card); }
.success .ring { background: conic-gradient(var(--on-success-container) calc(var(--p) * 360deg), color-mix(in srgb, var(--on-surface) 10%, transparent) 0); }
.success .ring::before { background: var(--success-container); }
.warning .ring::before { background: var(--warning-container); }
.error .ring::before { background: var(--error-container); }
.ring > :deep(svg) { position: relative; }
.titles { flex: 1; min-width: 0; display: grid; gap: 2px; }
.kicker { font-size: var(--t-footnote1); color: var(--summary); }
h2 { font-size: var(--t-title3); font-weight: var(--w-bold); line-height: 1.3; }
.invite-text { font-size: var(--t-footnote1); line-height: 1.75; padding: 14px; border-radius: 12px; background: color-mix(in srgb, var(--card) 70%, transparent);
  border: 1px dashed color-mix(in srgb, var(--on-surface) 18%, transparent); user-select: all; -webkit-user-select: all; overflow-wrap: anywhere; }
.helper { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; }
.web-entry { display: grid; gap: 10px; }
.game-link { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: var(--button-pad); border-radius: var(--r-button); font-size: var(--t-main); background: var(--button); color: var(--on-button); text-align: center; text-decoration: none; }
</style>
