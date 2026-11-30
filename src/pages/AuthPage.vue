<script setup lang="ts">
import { reactive, ref } from 'vue';
import WebAppGuide from '../components/WebAppGuide.vue';
import { push } from '../nav/navigator';
import { isNative } from '../native';
import { authenticate } from '../stores/event';
import { busy } from '../stores/feedback';
import { registrationCodeRequired, server } from '../stores/session';
import Banner from '../ui/Banner.vue';
import Card from '../ui/Card.vue';
import Cell from '../ui/Cell.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import TabRow from '../ui/TabRow.vue';
import TextField from '../ui/TextField.vue';

const mode = ref<'login' | 'register'>('login');
const form = reactive({ username: '', password: '', displayName: '', registrationCode: '' });
async function submit() {
  const ok = await authenticate(mode.value === 'register', { ...form });
  form.password = '';
  if (ok) mode.value = 'login';
}
</script>

<template>
  <Scaffold title="火影社赛事" subtitle="选手、裁判与举办方的统一工作台" wide>
    <div class="auth">
    <section class="hero squircle" aria-hidden="true">
      <div class="hero-art"></div>
      <div class="hero-shade" />
      <div class="hero-text">
        <span class="mark">火</span>
        <div><strong>火影忍者赛事</strong><small>个人赛、团队擂台与线下赛程</small></div>
      </div>
    </section>

    <div class="panel">
    <WebAppGuide />
    <Banner v-if="isNative && !server" tone="warning" title="先连接赛事服务器">首次使用，请在下方「服务器连接」填写举办方提供的地址。</Banner>

    <div class="mode"><TabRow v-model="mode" label="登录或注册" :options="[{ value: 'login', label: '登录' }, { value: 'register', label: '注册' }]" /></div>

    <form class="form" @submit.prevent="submit">
      <Card pad class="fields">
        <TextField v-model="form.username" label="账号" name="username" autocomplete="username" required minlength="3" maxlength="40"
          help="字母、数字或下划线，至少 3 位" />
        <TextField v-if="mode === 'register'" v-model="form.displayName" label="显示名称" name="displayName" autocomplete="nickname" required maxlength="24"
          help="裁判核对身份时看到的名字" />
        <TextField v-if="mode === 'register' && registrationCodeRequired" v-model="form.registrationCode" label="测试注册口令" name="registrationCode"
          autocomplete="off" required help="由举办方提供，仅注册时需要" />
        <TextField v-model="form.password" label="密码" name="password" type="password" :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
          required minlength="8" maxlength="128" help="至少 8 位" />
      </Card>
      <div class="actions">
        <MiButton type="submit" variant="primary" wide :disabled="busy" :loading="busy">{{ busy ? '正在连接…' : mode === 'register' ? '创建账号并进入' : '登录' }}</MiButton>
      </div>
    </form>

    <SmallTitle text="连接与外观" />
    <Card>
      <Cell icon="server" title="服务器连接" :value="server || (isNative ? '未设置' : '当前网站')" arrow @click="push('connection')" />
      <Cell icon="palette" title="外观" summary="界面风格、颜色与界面效果" arrow @click="push('appearance')" />
    </Card>
    <p class="footnote">同一个账号可作为选手参赛，也可创建和管理赛事。入席、结果与清场由裁判确认。</p>
    </div>
    </div>
  </Scaffold>
</template>

<style scoped>
.hero { position: relative; margin: 4px var(--page-margin) var(--card-gap); height: 168px; border-radius: var(--r-card); overflow: hidden; background: var(--tint); }
[data-art="false"] .hero { height: 96px; }
[data-art="false"] .hero-art { display: none; }
.hero-art { position: absolute; inset: 0; background: radial-gradient(circle at 76% 18%, #4a6ca7 0, transparent 42%), repeating-linear-gradient(125deg, #14283e 0 28px, #1d3854 28px 30px, #14283e 30px 48px); }
.hero-shade { position: absolute; inset: 0; background: linear-gradient(to top, rgba(0, 0, 0, .55), rgba(0, 0, 0, 0) 70%); }
[data-art="false"] .hero-shade { display: none; }
.hero-text { position: absolute; left: 18px; right: 18px; bottom: 16px; display: flex; align-items: center; gap: 12px; color: #fff; }
[data-art="false"] .hero-text { color: var(--on-tint); }
.hero-text strong, .hero-text small { display: block; }
.hero-text strong { font-size: var(--t-main); font-weight: var(--w-bold); }
.hero-text small { font-size: var(--t-footnote1); opacity: .85; margin-top: 2px; }
.mark { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 13px; background: #F5BD63; color: #1B2436; font-weight: 900; font-size: 22px; flex-shrink: 0; }
.mode { margin: 0 var(--page-margin) var(--card-gap); }
.form { display: block; }
.fields { display: grid; gap: 12px; }
.actions { margin: 0 var(--page-margin) 12px; }
.footnote { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 8px 28px 0; }
/* Desktop: the decorative panel sits beside sign-in. */
@container scaffold (min-width: 900px) {
  [data-layout="desktop"][data-art="true"] .auth { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(360px, 1fr); align-items: start; }
  [data-layout="desktop"][data-art="true"] .hero { height: min(560px, calc(100vh - 220px)); min-height: 320px; position: sticky; top: calc(var(--safe-top) + var(--appbar-h) + 8px); margin-top: 4px; }
  [data-layout="desktop"][data-art="true"] .hero-text { left: 28px; bottom: 26px; }
  [data-layout="desktop"][data-art="true"] .hero-text strong { font-size: var(--t-title3); }
  [data-layout="desktop"][data-art="true"] .panel { padding-top: 4px; }
}
</style>
