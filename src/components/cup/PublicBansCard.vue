<script setup lang="ts">
import { computed, ref } from 'vue';
import builtinPool from '../../../shared/bp-default-pool.json';
import { action, connected, snapshot } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { cupSeriesLabel, lobby, paused, staff, tournament } from '../../stores/round';
import Banner from '../../ui/Banner.vue';
import BottomSheet from '../../ui/BottomSheet.vue';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import CheckCell from '../../ui/CheckCell.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';
import TextField from '../../ui/TextField.vue';
import LegacyPublicBansCard from './LegacyPublicBansCard.vue';
import { byQuality } from './quality';

const config = computed(() => snapshot.value?.bpConfig);
const disabled = computed(() => busy.value || !connected.value || paused.value);
const editOpen = ref(false);
const namesText = ref('');
const bansOpen = ref(false);
const bansText = ref('');
const reviewed = ref(false);
const previewOpen = ref(false);
const previewSearch = ref('');
const names = computed(() => namesText.value.split(/\r?\n/).map(name => name.trim()).filter(Boolean));
const bans = computed(() => bansText.value.split(/\r?\n/).map(name => name.trim()).filter(Boolean));
const normalized = (name: string) => name.normalize('NFKC').replace(/\s+/g, '');
const duplicateCount = computed(() => names.value.length - new Set(names.value.map(normalized)).size);
// Listed like the players' BP pool: highest in-game grade first, the stored order kept within each grade.
const preview = computed(() => byQuality(config.value?.pool ?? []).filter(ninja => normalized(ninja.name).includes(normalized(previewSearch.value))));
function edit() { namesText.value = (config.value?.pool ?? []).map(ninja => ninja.name).join('\n'); editOpen.value = true; }
async function save() { if (await action('bp-configure-pool', { names: names.value })) { reviewed.value = false; editOpen.value = false; } }
function editBans() { bansText.value = (config.value?.publicBans ?? []).join('\n'); bansOpen.value = true; }
async function saveBans() { if (await action('bp-configure-public-bans', { names: bans.value })) { reviewed.value = false; bansOpen.value = false; } }
async function upgrade() { await action('bp-configure-pool', { names: builtinPool.map(ninja => ninja.name) }); }
</script>

<template>
  <template v-if="!config">
    <LegacyPublicBansCard />
    <Card v-if="lobby && staff" pad>
      <p class="note">这场赛事仍使用原禁选流程。切换后将采用固定公 ban、选手轮流 BP 和跨小局锁定，需重新核对忍者池。</p>
      <MiButton wide :disabled="disabled" @click="upgrade">改用新版选手 BP</MiButton>
    </Card>
  </template>
  <template v-else>
    <SmallTitle text="本届 BP 规则"><template #end><Tag tone="primary">轮流禁选</Tag></template></SmallTitle>
    <Card class="rule-card">
      <h3>{{ tournament ? '公共禁用' : '固定公 ban' }}</h3>
      <ul v-if="config.publicBans.length" class="ban-tags"><li v-for="name in config.publicBans" :key="name">{{ name }}</li></ul>
      <p v-else class="note">本届未指定公共禁用。</p>
      <MiButton v-if="tournament && config.canConfigure" icon="edit" :disabled="disabled" @click="editBans">编辑公共禁用</MiButton>
      <dl class="rules">
        <div><dt>首局禁用</dt><dd>蓝方 1 → 红方 2 → 蓝方 1</dd></div>
        <div>
          <dt>{{ config.alternatingPicks ? '新小局选人' : '每局选人' }}</dt>
          <dd v-if="config.alternatingPicks">奇数局红 1 → 蓝 2 → 红 2 → 蓝 1<br>偶数局蓝 1 → 红 2 → 蓝 2 → 红 1</dd>
          <dd v-else>红方 1 → 蓝方 2 → 红方 2 → 蓝方 1</dd>
        </div>
        <div><dt>每回合计时</dt><dd>60 秒，禁用超时放弃剩余禁位，选人超时由裁判处理。</dd></div>
        <div><dt>本场锁定</dt><dd>同一对决内，禁用及用过的忍者跨小局锁定。更换对手后重置。</dd></div>
      </dl>
    </Card>
    <SmallTitle text="赛事忍者池"><template #end><Tag :tone="config.confirmedAt ? 'success' : 'warning'">{{ config.confirmedAt ? '已核对锁定' : '待裁判核对' }}</Tag></template></SmallTitle>
    <Card>
      <Cell title="本届可用名单" :summary="config.source === 'builtin' ? '随项目附带的文字名单，比赛前请核对形态及上线情况' : '裁判导入的本届名单'" :value="`${config.pool.length} 名`" />
      <Cell title="扣除禁用后的可用忍者" :value="`${config.availableCount} 名`" :summary="`${cupSeriesLabel}，至少需要 ${config.minimumPoolSize} 名可用忍者`" />
      <Cell icon="list" title="查看完整忍者池" summary="可搜索核对名称与形态" arrow @click="previewOpen = true" />
      <template v-if="config.canConfigure">
        <Cell icon="edit" title="导入或编辑忍者名单" summary="每行一个完整名称及形态，保存后需重新确认" arrow :disabled="disabled" @click="edit" />
        <CheckCell v-model="reviewed" title="我已核对忍者名单和本届 BP 规则" :disabled="disabled || !!config.confirmedAt" />
        <div class="pad"><MiButton variant="primary" wide :disabled="disabled || !reviewed || !!config.confirmedAt || config.availableCount < config.minimumPoolSize" @click="action('bp-confirm-pool')">{{ config.confirmedAt ? '忍者池已锁定' : '确认忍者池并锁定' }}</MiButton></div>
      </template>
    </Card>
    <Banner v-if="config.availableCount < config.minimumPoolSize" tone="warning">请裁判补齐可用忍者后再封盘。</Banner>
    <p v-if="!config.confirmedAt && !config.canConfigure" class="outside-note">等待裁判核对忍者池，选手无需填写名单。</p>

    <BottomSheet v-model:open="editOpen" title="编辑本届忍者池">
      <form id="bp-pool" class="sheet-form" @submit.prevent="save">
        <TextField v-model="namesText" label="忍者名单（每行一个完整名称及形态）" multiline :rows="8" maxlength="80000" required help="请保留形态；不同形态分别列出。保存将替换整份赛事名单，并清除之前的核对状态。" />
        <p class="note">共 {{ names.length }} 项<span v-if="duplicateCount">，其中 {{ duplicateCount }} 项重复，请先修正</span>。公 ban 即使在名单中，也不会开放选择。</p>
      </form>
      <template #actions><MiButton @click="editOpen = false">取消</MiButton><MiButton type="submit" form="bp-pool" variant="primary" :disabled="disabled || !names.length || duplicateCount > 0">保存忍者池</MiButton></template>
    </BottomSheet>
    <BottomSheet v-model:open="bansOpen" title="编辑公共禁用">
      <form id="bp-public-bans" class="sheet-form" @submit.prevent="saveBans">
        <TextField v-model="bansText" label="公共禁用名单" multiline :rows="6" maxlength="2700" help="每行填一个当前忍者池中的完整名称，留空可清除。保存后需重新核对。" />
        <p class="note">{{ bans.length }} / 32 项</p>
      </form>
      <template #actions><MiButton @click="bansOpen = false">取消</MiButton><MiButton type="submit" form="bp-public-bans" variant="primary" :disabled="disabled || bans.length > 32">保存公共禁用</MiButton></template>
    </BottomSheet>
    <BottomSheet v-model:open="previewOpen" title="本届完整忍者池">
      <div class="sheet-form"><TextField v-model="previewSearch" label="搜索名单中的忍者" type="search" maxlength="80" /><p class="note">{{ preview.length }} / {{ config.pool.length }} 名 · {{ config.source === 'builtin' ? '随项目附带' : '裁判导入' }}</p><ul class="pool-list"><li v-for="ninja in preview" :key="ninja.id"><span>{{ ninja.name }}</span><Tag v-if="ninja.quality">{{ ninja.quality }}</Tag></li></ul></div>
      <template #actions><MiButton variant="primary" @click="previewOpen = false">完成核对</MiButton></template>
    </BottomSheet>
  </template>
</template>

<style scoped>
.rule-card { padding: 16px; display: grid; gap: 12px; }.rule-card h3 { font-size: var(--t-main); font-weight: var(--w-bold); }.ban-tags { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; }.ban-tags li { padding: 7px 11px; border-radius: 10px; background: var(--error-container); color: var(--on-error-container); font-size: var(--t-body2); line-height: 1.5; overflow-wrap: anywhere; }
.note, .outside-note { color: var(--summary); font-size: var(--t-footnote1); line-height: 1.6; overflow-wrap: anywhere; }.outside-note { padding: 0 28px 12px; }.rules { display: grid; gap: 10px; }.rules div { display: grid; grid-template-columns: 5.5em 1fr; gap: 10px; font-size: var(--t-body2); line-height: 1.5; }.rules dt { color: var(--summary); }.rules dd { margin: 0; overflow-wrap: anywhere; }.pad { padding: 4px 16px 16px; }.sheet-form { display: grid; gap: 12px; }.pool-list { list-style: none; display: grid; gap: 4px; }.pool-list li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 4px; border-bottom: 1px solid var(--field); font-size: var(--t-body2); }.pool-list li > span { overflow-wrap: anywhere; }
</style>
