<script setup lang="ts">
import { ref } from 'vue';
import { back } from '../nav/navigator';
import { isNative } from '../native';
import { connected, saveServer } from '../stores/event';
import { busy } from '../stores/feedback';
import { registrationCodeRequired, server, token } from '../stores/session';
import Banner from '../ui/Banner.vue';
import Card from '../ui/Card.vue';
import InfoRow from '../ui/InfoRow.vue';
import MiButton from '../ui/MiButton.vue';
import Scaffold from '../ui/Scaffold.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import TextField from '../ui/TextField.vue';

const draft = ref(server.value);
async function save() { if (await saveServer(draft.value)) back(); }
</script>

<template>
  <Scaffold title="服务器连接" backable :bottom-inset="false">
    <Banner tone="info">填写举办方提供的根地址，例如 <span class="mono">https://tournament.example.com</span>。局域网参赛时请填写服务所在电脑的局域网地址。不要附加 /api；切换服务器会退出当前账号。</Banner>
    <form @submit.prevent="save">
      <Card pad>
        <TextField v-model="draft" label="服务器地址" type="url" name="server" autocomplete="url" inputmode="url" :required="isNative"
          :help="isNative ? '手机 App 必须填写地址' : '浏览器留空表示使用当前网站的服务器'" mono />
      </Card>
      <div class="actions"><MiButton type="submit" variant="primary" wide :disabled="busy" :loading="busy">验证并保存</MiButton></div>
    </form>
    <SmallTitle text="当前状态" />
    <Card>
      <InfoRow label="当前地址" :value="server || '当前网站'" mono />
      <InfoRow label="连接" :value="token ? (connected ? '已连接' : '未连接') : '未登录'" :tone="token && connected ? 'success' : token ? 'warning' : 'default'" />
      <InfoRow label="注册口令" :value="registrationCodeRequired ? '注册时需要' : '不需要'" />
    </Card>
  </Scaffold>
</template>

<style scoped>
.actions { margin: 0 var(--page-margin) var(--card-gap); }
.mono { font-family: var(--mono); }
</style>
