<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { deadlineLabel } from '../../lib/format';
import { serverNow } from '../../stores/clock';
import { action, connected, snapshot } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { lobby, paused, round, staff } from '../../stores/round';
import { user } from '../../stores/session';
import Banner from '../../ui/Banner.vue';
import BottomSheet from '../../ui/BottomSheet.vue';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import CheckCell from '../../ui/CheckCell.vue';
import Dropdown from '../../ui/Dropdown.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import Tag from '../../ui/Tag.vue';
import TextField from '../../ui/TextField.vue';

// The tournament-wide four public bans: players nominate and vote in the app, or the referee records a result held
// offline; either way the referee reviews and locks them before the event can start, and they never change after.
// Technical bans are a separate, referee-kept list that can change between rounds.
const rules = computed(() => snapshot.value?.cupRules ?? null);
const prep = computed(() => snapshot.value?.roundPreparation ?? null);
const participant = computed(() => !!snapshot.value?.players.some(player => player.id === user.value?.id));
const disabled = computed(() => busy.value || !connected.value || paused.value);
const nominationOpen = computed(() => rules.value?.phase === 'nominating' && serverNow.value < (rules.value.nominationDeadline ?? 0));
const votingOpen = computed(() => rules.value?.phase === 'voting' && serverNow.value < (rules.value.votingDeadline ?? 0));
const reviewing = computed(() => rules.value?.phase === 'review' || (rules.value?.phase === 'voting' && !votingOpen.value));
const phaseName = computed(() => ({
  draft: '待开启提名', nominating: nominationOpen.value ? '提名中' : '提名已截止', voting: votingOpen.value ? '投票中' : '投票已截止', review: '待裁判复核', locked: '全赛四禁已锁定',
} as Record<string, string>)[rules.value?.phase || ''] || '待配置');
const candidates = computed(() => [...(rules.value?.candidates || [])].sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0) || a.name.localeCompare(b.name, 'zh-CN')));

const nomination = ref('');
const minutes = ref(10);
const ballot = ref<string[]>([]);
const lockIds = ref<string[]>([]);
const lockReason = ref('');
const manualBans = reactive(['', '', '', '']);
const manualReason = ref('');
const candidate = reactive({ id: '', name: '', reason: '' });
const technical = ref('');
const technicalReason = ref('');
const sheet = ref<'' | 'manual' | 'candidate' | 'technical'>('');
const manualOpen = computed({ get: () => sheet.value === 'manual', set: value => { sheet.value = value ? 'manual' : ''; } });
const candidateOpen = computed({ get: () => sheet.value === 'candidate', set: value => { sheet.value = value ? 'candidate' : ''; } });
const technicalOpen = computed({ get: () => sheet.value === 'technical', set: value => { sheet.value = value ? 'technical' : ''; } });

watch(() => `${snapshot.value?.event.id}:${rules.value?.phase}`, () => { ballot.value = [...(rules.value?.myVote || [])]; lockIds.value = []; });
watch(() => rules.value?.myVote?.join('|'), () => { ballot.value = [...(rules.value?.myVote || [])]; }, { immediate: true });
watch(() => rules.value?.technicalBans?.join('\n'), value => { technical.value = value || ''; }, { immediate: true });
watch(() => candidate.id, value => { candidate.name = rules.value?.candidates.find(item => item.id === value)?.name || ''; });

const candidateOptions = computed(() => [{ value: '', label: '补录候选' }, ...candidates.value.map(item => ({ value: item.id, label: item.name }))]);
const technicalEditable = computed(() => staff.value && (lobby.value || !!prep.value?.canReferee) && !round.value?.startedAt
  && !prep.value?.sides.some(side => side.lineupSubmitted) && snapshot.value?.event.status !== 'finished');

async function nominate() { if (await action('rules-nominate', { name: nomination.value })) nomination.value = ''; }
async function lockManual() { if (await action('rules-lock-manual', { names: [...manualBans], reason: manualReason.value })) sheet.value = ''; }
async function saveCandidate(remove = false) {
  const ok = await action('rules-edit-candidate', remove ? { candidateId: candidate.id, remove: true, reason: candidate.reason }
    : { candidateId: candidate.id || undefined, name: candidate.name, reason: candidate.reason });
  if (ok) { sheet.value = ''; Object.assign(candidate, { id: '', name: '', reason: '' }); }
}
async function saveTechnical() {
  const ok = await action('rules-technical-bans', { names: technical.value.split('\n').map(name => name.trim()).filter(Boolean), reason: technicalReason.value });
  if (ok) { sheet.value = ''; technicalReason.value = ''; }
}
</script>

<template>
  <template v-if="rules">
    <SmallTitle text="木叶杯禁选"><template #end><Tag :tone="rules.phase === 'locked' ? 'success' : 'primary'">{{ phaseName }}</Tag></template></SmallTitle>
    <Card class="bans">
      <div class="block">
        <h3>公共四禁</h3>
        <ul v-if="rules.publicBans.length" class="ban-tags"><li v-for="name in rules.publicBans" :key="name">{{ name }}</li></ul>
        <p v-else class="muted">公共四禁尚未锁定，完成后才能开始赛事。</p>
        <p v-if="rules.lockRecord" class="muted">{{ rules.lockRecord.source === 'offline_record' ? '线下结果录入' : 'App 投票复核' }}：{{ rules.lockRecord.reason }}</p>
      </div>
      <div class="block">
        <h3>技术禁用</h3>
        <p class="muted">{{ rules.technicalBans.join('、') || '无' }}<template v-if="rules.technicalRecord"> · 依据：{{ rules.technicalRecord.reason }}</template></p>
      </div>
      <p class="note">按游戏内完整名称和形态填写，由裁判核对。App 记录禁选，游戏内仍由选手按裁判确认的名单操作。</p>
    </Card>

    <template v-if="lobby && rules.phase !== 'locked'">
      <Banner v-if="rules.phase === 'nominating'" tone="info" icon="clock">提名截止：{{ deadlineLabel(rules.nominationDeadline) }}</Banner>
      <Banner v-if="rules.phase === 'voting'" tone="info" icon="clock">投票截止：{{ deadlineLabel(rules.votingDeadline) }}。未投票视为放弃；提交新选票会覆盖原选票。</Banner>
      <form v-if="participant && nominationOpen" class="inline card squircle" @submit.prevent="nominate">
        <TextField v-model="nomination" label="提名完整忍者名称及形态" maxlength="80" required />
        <MiButton type="submit" :disabled="disabled">提交提名</MiButton>
      </form>
      <template v-if="candidates.length">
        <SmallTitle :text="participant && votingOpen ? `候选（已选 ${ballot.length} / 4）` : staff && reviewing ? `复核（已选 ${lockIds.length} / 4）` : '候选'" />
        <Card>
          <template v-for="item in candidates" :key="item.id">
            <CheckCell v-if="participant && votingOpen" v-model="ballot" :value="item.id" :title="item.name" :disabled="disabled || (!ballot.includes(item.id) && ballot.length >= 4)">
              <template v-if="item.votes !== undefined" #end><span class="votes">{{ item.votes }} 票</span></template>
            </CheckCell>
            <CheckCell v-else-if="staff && reviewing" v-model="lockIds" :value="item.id" :title="item.name" :disabled="disabled || (!lockIds.includes(item.id) && lockIds.length >= 4)">
              <template v-if="item.votes !== undefined" #end><span class="votes">{{ item.votes }} 票</span></template>
            </CheckCell>
            <Cell v-else :title="item.name" :value="item.votes !== undefined ? `${item.votes} 票` : undefined" />
          </template>
        </Card>
      </template>
      <div v-if="participant && votingOpen" class="actions">
        <MiButton variant="primary" wide :disabled="disabled" @click="action('rules-vote', { candidateIds: ballot })">提交选票</MiButton>
        <p class="note">投票截止前可以改票，也可以清空后提交弃权票。</p>
      </div>

      <template v-if="staff">
        <SmallTitle text="裁判操作" />
        <Card>
          <form v-if="['draft', 'nominating'].includes(rules.phase)" class="pad grid" @submit.prevent="action(rules.phase === 'draft' ? 'rules-open-nominations' : 'rules-open-vote', { minutes })">
            <TextField v-model.number="minutes" label="下一环节时限（分钟）" type="number" min="1" max="1440" required inputmode="numeric" />
            <MiButton type="submit" variant="primary" :disabled="disabled || (rules.phase === 'nominating' && candidates.length < 4)">{{ rules.phase === 'draft' ? '开启选手提名' : '截止提名，开启投票' }}</MiButton>
          </form>
          <div v-if="rules.phase === 'voting'" class="pad"><MiButton wide :disabled="disabled" @click="action('rules-close-vote')">截止投票，复核四禁</MiButton></div>
          <form v-if="reviewing" class="pad grid" @submit.prevent="action('rules-lock-public', { candidateIds: lockIds, reason: lockReason })">
            <p class="note flush">按票数选择前四项。第四名并列时须写明补充投票或公开抽签等处理依据，不可跳过票数更高者。</p>
            <TextField v-model="lockReason" label="复核或并列处理依据" multiline :rows="2" maxlength="240" help="有并列时必填，并保留对应记录" />
            <MiButton type="submit" variant="primary" :disabled="disabled || lockIds.length !== 4">锁定四禁（本届不可修改）</MiButton>
          </form>
          <Cell v-if="['draft', 'nominating'].includes(rules.phase)" icon="edit" title="裁判核对及校正候选" arrow @click="sheet = 'candidate'" />
          <Cell icon="lock" title="录入已在线下完成的四禁投票结果" arrow @click="sheet = 'manual'" />
        </Card>
      </template>
    </template>
    <Card v-if="technicalEditable">
      <Cell icon="ban" title="更新独立技术禁用名单" summary="下一小局选人前调整" arrow @click="sheet = 'technical'" />
    </Card>

    <BottomSheet v-model:open="manualOpen" title="录入线下四禁结果">
      <form id="manual-bans" class="sheet-form" @submit.prevent="lockManual">
        <TextField v-for="(_name, i) in manualBans" :key="i" v-model="manualBans[i]" :label="`公共禁用 ${i + 1}`" maxlength="80" required />
        <TextField v-model="manualReason" label="投票结果及复核记录" multiline :rows="3" minlength="5" maxlength="500" required help="票数、并列处理依据、结果记录位置；测试时请注明为测试名单" />
      </form>
      <template #actions>
        <MiButton @click="sheet = ''">取消</MiButton>
        <MiButton type="submit" form="manual-bans" variant="primary" :disabled="disabled">公示并锁定线下四禁</MiButton>
      </template>
    </BottomSheet>
    <BottomSheet v-model:open="candidateOpen" title="核对及校正候选">
      <form id="candidate-form" class="sheet-form" @submit.prevent="saveCandidate()">
        <Card class="flat"><Dropdown v-model="candidate.id" title="候选" :options="candidateOptions" /></Card>
        <TextField v-model="candidate.name" label="完整名称及形态" maxlength="80" required />
        <TextField v-model="candidate.reason" label="校正说明" minlength="2" maxlength="240" required />
      </form>
      <template #actions>
        <MiButton v-if="candidate.id" variant="danger" :disabled="disabled || candidate.reason.trim().length < 2" @click="saveCandidate(true)">移除无效候选</MiButton>
        <MiButton type="submit" form="candidate-form" variant="primary" :disabled="disabled">保存候选</MiButton>
      </template>
    </BottomSheet>
    <BottomSheet v-model:open="technicalOpen" title="更新技术禁用">
      <form id="technical-form" class="sheet-form" @submit.prevent="saveTechnical">
        <TextField v-model="technical" label="每行一个完整名称，留空表示无" multiline :rows="4" maxlength="3240" />
        <TextField v-model="technicalReason" label="变更说明及公告依据" minlength="2" maxlength="500" required />
      </form>
      <template #actions>
        <MiButton @click="sheet = ''">取消</MiButton>
        <MiButton type="submit" form="technical-form" variant="primary" :disabled="disabled">保存技术禁用</MiButton>
      </template>
    </BottomSheet>
  </template>
</template>

<style scoped>
.bans { padding: 4px 0 4px; }
.block { padding: 12px 16px 4px; display: grid; gap: 8px; }
.block h3 { font-size: var(--t-body1); font-weight: var(--w-bold); }
.ban-tags { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; }
.ban-tags li { padding: 7px 12px; border-radius: 10px; background: var(--error-container); color: var(--on-error-container); font-size: var(--t-body2); font-weight: var(--w-medium); overflow-wrap: anywhere; }
.muted { font-size: var(--t-body2); color: var(--summary); line-height: 1.55; overflow-wrap: anywhere; }
.note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.6; padding: 8px 16px 12px; }
.note.flush { padding: 0; }
.card { margin: 0 var(--page-margin) var(--card-gap); border-radius: var(--r-card); background: var(--card); }
.inline { display: grid; gap: 12px; padding: 16px; }
.votes { font-size: var(--t-body2); color: var(--summary); white-space: nowrap; }
.actions { margin: 0 var(--page-margin) var(--card-gap); }
.actions .note { padding: 8px 4px 0; }
.pad { padding: 16px; }
.grid { display: grid; gap: 12px; }
.sheet-form { display: grid; gap: 12px; }
.flat { margin: 0; background: var(--field); }
</style>
