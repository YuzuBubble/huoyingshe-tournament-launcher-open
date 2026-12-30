<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { ninjaQuery, recentReleases, searchablePool } from './ninja-catalog';
import loadoutCatalog from '../../../shared/loadout-catalog.json';
import { serverNow } from '../../stores/clock';
import { action, connected, snapshot } from '../../stores/event';
import { busy } from '../../stores/feedback';
import { paused, round } from '../../stores/round';
import type { BpSide } from '../../types';
import Banner from '../../ui/Banner.vue';
import MiButton from '../../ui/MiButton.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
import TabRow from '../../ui/TabRow.vue';
import Tag from '../../ui/Tag.vue';
import TextField from '../../ui/TextField.vue';
import LegacyRoundPrepCard from './LegacyRoundPrepCard.vue';
import LoadoutPicker from './LoadoutPicker.vue';
import { bpIcon } from './bp-icons';
import NinjaPortrait from './NinjaPortrait.vue';
import { QUALITIES, isQuality } from './quality';

/** Every BP step shares one 60-second turn (BAN_TURN_MS in shared/bp-rules.mjs); only used to draw the time bar. */
const TURN_MS = 60_000;
/** Cards render in batches; a narrowed list (a search or one grade) loads the next one as its end comes near. */
const BATCH = 60;
const SIDE = ['蓝方', '红方'];
const SHORT_REASON: Record<string, string> = { 公共禁用: '公禁', 技术禁用: '技禁', 本场已禁用: '已禁', 本场此前小局已使用: '已用', 本小局已被选择: '已选' };
const uid = useId();
const bp = computed(() => snapshot.value?.bp);
const config = computed(() => snapshot.value?.bpConfig);
const pool = computed(() => searchablePool(config.value?.pool ?? []));
type Ninja = (typeof pool.value)[number];
const byId = computed(() => new Map(pool.value.map(ninja => [ninja.id, ninja])));
const ninjaName = (id: string) => byId.value.get(id)?.name || id;
const scrollNames = new Map(loadoutCatalog.scrolls.map(entry => [entry.id, entry.name]));
/** A locked scroll by its play-order slot; an id this build's catalogue lacks falls back to the server's own text. */
function scrollName(side: BpSide, index: number) {
  const id = side.scrollIds?.[index];
  return id ? scrollNames.get(id) ?? side.scroll?.split(' → ')[index] ?? '' : '';
}
const selectedId = ref('');
const search = ref('');
const quality = ref('');
const availableOnly = ref(false);
const recentOnly = ref(false);
const recent = computed(() => recentReleases(snapshot.value?.serverTime ?? serverNow.value));
const visibleCount = ref(BATCH);
const scrollIds = ref<string[]>(['', '', '']);
const summonIds = ref<string[]>(['', '', '']);
const loadoutTarget = ref('');
const loadoutReady = computed(() => [scrollIds.value, summonIds.value].every(ids => ids.length === 3 && ids.every(Boolean) && new Set(ids).size === 3));
const disabled = computed(() => busy.value || !connected.value || paused.value);
const drafting = computed(() => ['banning', 'picking'].includes(bp.value?.status || ''));
const remainingMs = computed(() => {
  const state = bp.value;
  if (!state?.deadlineAt) return null;
  return Math.max(0, paused.value && state.pausedRemainingMs != null ? state.pausedRemainingMs : state.deadlineAt - serverNow.value);
});
const seconds = computed(() => remainingMs.value === null ? null : Math.ceil(remainingMs.value / 1000));
const urgent = computed(() => !paused.value && seconds.value !== null && seconds.value <= 10);
const timeFraction = computed(() => Math.min(1, (remainingMs.value ?? 0) / TURN_MS));
const canChoose = computed(() => !!bp.value?.canAct && !disabled.value && !(bp.value.action === 'BAN' && seconds.value === 0));
/** Whose turn it is. Unlike `canAct`, which the server clears during a pause, this stays true, so the bar keeps the turn. */
const myTurn = computed(() => drafting.value && bp.value?.mySide != null && bp.value.mySide === bp.value.side);
const selected = computed(() => byId.value.get(selectedId.value));
const blocked = (id: string) => bp.value?.unavailable[id] || '';
const mySide = computed(() => bp.value?.mySide == null ? null : bp.value.sides[bp.value.mySide]);
const needLoadout = computed(() => bp.value?.status === 'loadout' && !!mySide.value && !mySide.value.loadoutSubmitted);
const bothLoadoutsLocked = computed(() => bp.value?.sides.length === 2 && bp.value.sides.every(side => side.loadoutSubmitted));
function canViewLoadout(side: BpSide, index: number) {
  return side.loadoutSubmitted && (bothLoadoutsLocked.value || bp.value?.mySide === index);
}
const actionWord = computed(() => bp.value?.action === 'BAN' ? '禁用' : '选择');
const qualityOptions = computed(() => [{ value: '', label: '全部' },
  ...QUALITIES.filter(grade => pool.value.some(ninja => ninja.quality === grade)).map(grade => ({ value: grade, label: `${grade} 级` }))]);
const gradeOf = (ninja: Ninja) => isQuality(ninja.quality) ? ninja.quality : '';
const gradeLabel = (grade: string) => grade ? `${grade} 级忍者` : '未标注评级';
const filtered = computed(() => {
  const matches = ninjaQuery(search.value);
  return pool.value.filter(ninja => (!quality.value || ninja.quality === quality.value)
    && (!availableOnly.value || !blocked(ninja.id))
    && (!recentOnly.value || recent.value(ninja))
    && matches(ninja));
});
const availableTotal = computed(() => pool.value.filter(ninja => !blocked(ninja.id)).length);
/** The sorted list cut into its runs of one grade, limited to the cards rendered so far; totals count every match. */
const groups = computed(() => {
  const totals = new Map<string, number>();
  for (const ninja of filtered.value) totals.set(gradeOf(ninja), (totals.get(gradeOf(ninja)) ?? 0) + 1);
  const result: { grade: string; total: number; ninjas: Ninja[] }[] = [];
  for (const ninja of filtered.value.slice(0, visibleCount.value)) {
    const grade = gradeOf(ninja);
    let last = result[result.length - 1];
    if (last?.grade !== grade) { last = { grade, total: totals.get(grade) ?? 0, ninjas: [] }; result.push(last); }
    last.ninjas.push(ninja);
  }
  return result;
});
/** What a card that cannot be chosen says on its strip: which side took it this game when known, else the reason in short. */
const cardStates = computed(() => {
  const states = new Map<string, { text: string; tone: string; reason: string }>();
  const sides = bp.value?.sides ?? [];
  for (const [id, reason] of Object.entries(bp.value?.unavailable ?? {})) {
    const picker = sides.findIndex(side => side.picks.includes(id));
    const banner = sides.findIndex(side => side.bans.includes(id));
    const text = picker >= 0 ? `${SIDE[picker]![0]}选` : banner >= 0 ? `${SIDE[banner]![0]}禁` : SHORT_REASON[reason] ?? reason;
    states.set(id, { text, reason, tone: picker >= 0 ? (picker ? 'red' : 'blue') : text === '已用' ? 'used' : 'ban' });
  }
  return states;
});
const phaseLabel = computed(() => {
  if (paused.value) return '赛事已暂停';
  if (!connected.value) return '连接中断，正在重新同步';
  if (bp.value?.status === 'waiting_ready') return '双方准备后开始 BP';
  if (bp.value?.status === 'complete') return '双方 BP 已完成';
  if (bp.value?.status === 'loadout') return '提交秘卷和通灵';
  return `${bp.value?.side === 0 ? '蓝方' : '红方'}${actionWord.value} · 还需 ${bp.value?.remainingInStep ?? 0} 名`;
});
const turnLabel = computed(() => {
  if (!bp.value || !drafting.value) return '';
  if (bp.value.mySide === bp.value.side) return '轮到你了';
  return `等待 ${bp.value.sides[bp.value.side ?? 0]?.name ?? '选手'} 操作`;
});
// The bar under the thumb carries the turn, the clock and the confirm button, so nobody scrolls back up to act.
const barEyebrow = computed(() => {
  const state = bp.value;
  if (!state) return '';
  if (needLoadout.value) return loadoutTarget.value ? `正在选：${loadoutTarget.value}` : '选满后锁定，锁定后不可修改';
  const remaining = `还需 ${state.remainingInStep} 名`;
  if (paused.value) return `赛事已暂停，计时冻结 · ${remaining}`;
  if (myTurn.value) return `轮到你${actionWord.value} · ${remaining}`;
  return `${SIDE[state.side ?? 0]} ${state.sides[state.side ?? 0]?.name ?? '选手'} ${actionWord.value}中 · ${remaining}`;
});
/** Empty for anyone just watching: their bar keeps to one line of turn and clock. */
const barTitle = computed(() => {
  if (needLoadout.value) return `秘卷 ${scrollIds.value.filter(Boolean).length}/3 · 通灵 ${summonIds.value.filter(Boolean).length}/3`;
  if (myTurn.value) return selected.value?.name ?? (paused.value ? '轮到你，恢复后继续' : `点选一名要${actionWord.value}的忍者`);
  return '';
});
watch(() => bp.value?.phaseKey, () => { selectedId.value = ''; });
watch(() => round.value?.id, () => { selectedId.value = ''; search.value = ''; scrollIds.value = ['', '', '']; summonIds.value = ['', '', '']; });
watch([search, quality, availableOnly, recentOnly], () => { visibleCount.value = BATCH; });
watch(() => !!selectedId.value && !!blocked(selectedId.value), taken => { if (taken) selectedId.value = ''; });

const more = ref<HTMLElement | null>(null);
function showMore() { visibleCount.value += BATCH; }
// Only a narrowed list (a search or one grade) keeps loading by itself. The whole pool stops at 显示更多, as before,
// so whatever sits below this card, such as the referee's 异常处理与判罚 on a phone, stays a short scroll away.
const autoLoad = computed(() => !!search.value.trim() || !!quality.value);
watch([more, autoLoad], ([element, enabled], _previous, onCleanup) => {
  if (!element || !enabled || typeof IntersectionObserver !== 'function') return;
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    showMore();
    // Observing again reports the new position at once, so loading continues while the end of the list stays near.
    void nextTick(() => { if (more.value === element) { observer.unobserve(element); observer.observe(element); } });
  }, { root: element.closest('.scroll'), rootMargin: '0px 0px 480px 0px' });
  observer.observe(element);
  onCleanup(() => observer.disconnect());
});

const confirmButton = ref<InstanceType<typeof MiButton> | null>(null);
/** A card chosen from the keyboard hands focus to 确认禁用/确认选择 instead of leaving every later card in the way. */
async function toggle(id: string, event: MouseEvent) {
  selectedId.value = selectedId.value === id ? '' : id;
  if (!selectedId.value || event.detail !== 0) return;
  await nextTick();
  (confirmButton.value?.$el as HTMLElement | undefined)?.focus();
}
const lockButton = ref<InstanceType<typeof MiButton> | null>(null);
async function focusLock() { await nextTick(); (lockButton.value?.$el as HTMLElement | undefined)?.focus(); }
async function submitSelection() {
  if (!selected.value || !canChoose.value || blocked(selectedId.value)) return;
  if (await action('bp-select', { ninjaId: selectedId.value })) selectedId.value = '';
}
async function submitLoadout() {
  if (!loadoutReady.value) return;
  if (await action('bp-submit-loadout', { scrollIds: scrollIds.value, summonIds: summonIds.value })) { scrollIds.value = ['', '', '']; summonIds.value = ['', '', '']; }
}
</script>

<template>
  <LegacyRoundPrepCard v-if="!config" />
  <template v-else-if="bp">
    <SmallTitle text="选手 BP"><template #end><Tag :tone="bp.status === 'complete' ? 'success' : 'primary'">{{ bp.replayed ? '重赛沿用阵容' : '轮流禁选' }}</Tag></template></SmallTitle>
    <section class="arena squircle" aria-label="选手 BP 工作台">
      <header class="phase" :class="{ mine: bp.canAct && !disabled }">
        <div class="phase-copy"><span class="eyebrow">{{ drafting ? turnLabel : '本场个人对决' }}</span><h2>{{ phaseLabel }}</h2></div>
        <div v-if="drafting && seconds !== null" class="timer tabular" :class="{ urgent }" aria-label="本回合剩余时间"><strong>{{ paused ? '暂停' : seconds }}</strong><span v-if="!paused">秒</span></div>
      </header>
      <p v-if="drafting" class="phase-help">{{ bp.action === 'BAN' ? '本回合共用 60 秒；完成即推进，超时放弃剩余禁位。' : '双方不可选同一忍者；确认顺序就是本小局出场顺序。' }}</p>
      <p v-if="bp.status === 'loadout'" class="phase-help">双方确认后，同时公开秘卷与通灵。</p>
      <Banner v-if="drafting && seconds === 0 && !paused" :tone="bp.action === 'BAN' ? 'info' : 'warning'">{{ bp.action === 'BAN' ? '本回合计时结束，等待服务器推进。' : '选人已超时，请尽快完成；系统不会代选或跳过，请裁判核实。' }}</Banner>
      <ol v-if="drafting" class="sequence" aria-label="BP 顺序" data-no-swipe-back>
        <li v-for="(step, index) in bp.sequence" :key="index" :class="{ current: index === bp.stepIndex, done: index < bp.stepIndex }" :aria-current="index === bp.stepIndex ? 'step' : undefined">{{ step.side === 0 ? '蓝' : '红' }}{{ step.action === 'BAN' ? '禁' : '选' }}{{ step.count }}</li>
      </ol>
      <div class="players">
        <article v-for="(side, index) in bp.sides" :key="side.playerId" class="player-panel" :class="{ red: index === 1, acting: drafting && bp.side === index }" :aria-label="`${index === 0 ? '蓝方' : '红方'}阵容`">
          <header><span class="side-label">{{ index === 0 ? '蓝方' : '红方' }}</span><h3>{{ side.name }}</h3><Tag v-if="bp.mySide === index">我</Tag></header>
          <div class="banned-row"><span class="row-label">禁用</span>
            <ul v-if="side.bans.length" class="ban-list"><li v-for="id in side.bans" :key="id"><span class="mini"><NinjaPortrait :asset-id="id" :name="ninjaName(id)" /></span>{{ ninjaName(id) }}</li></ul>
            <span v-else>暂无</span>
          </div>
          <ol class="picks" aria-label="忍者出场顺序">
            <li v-for="slot in 3" :key="slot" :class="{ filled: side.picks[slot - 1] }"><span class="slot-index">{{ slot }}</span>
              <NinjaPortrait v-if="side.picks[slot - 1]" :asset-id="side.picks[slot - 1]" :name="ninjaName(side.picks[slot - 1]!)" />
              <span v-else class="empty-slot">待选</span><strong>{{ side.picks[slot - 1] ? ninjaName(side.picks[slot - 1]!) : '—' }}</strong>
              <small v-if="canViewLoadout(side, index) && scrollName(side, slot - 1)" class="pick-scroll">
                <img v-if="bpIcon(side.scrollIds?.[slot - 1])" class="equipment-icon" :src="bpIcon(side.scrollIds?.[slot - 1])" alt="" />{{ scrollName(side, slot - 1) }}
              </small>
            </li>
          </ol>
          <p v-if="bp.status === 'loadout'" class="muted loadout-wait">{{ side.loadoutSubmitted ? '秘卷与通灵已确认' : '秘卷与通灵待确认' }}</p>
          <dl v-if="canViewLoadout(side, index)" class="loadout"><div v-if="!side.scrollIds?.length"><dt>秘卷</dt><dd>{{ side.scroll }}</dd></div><div><dt>通灵</dt><dd>
              <span v-if="side.summonIds?.some(id => bpIcon(id))" class="summon-icons" aria-hidden="true">
                <template v-for="id in side.summonIds" :key="id"><img v-if="bpIcon(id)" class="equipment-icon" :src="bpIcon(id)" alt="" /></template>
              </span>{{ side.summon }}</dd></div></dl>
        </article>
      </div>
      <template v-if="drafting">
        <div class="pool-tools">
          <TextField v-model="search" label="搜索忍者" type="search" maxlength="80" help="支持名称、形态和别名，可输入「永夜 扉间」" />
          <TabRow v-if="qualityOptions.length > 2" v-model="quality" :options="qualityOptions" label="按游戏评级筛选忍者" />
          <div class="filters">
            <label class="available-filter"><input v-model="availableOnly" type="checkbox" class="check" />只看可选</label>
            <label v-if="recentOnly || pool.some(recent)" class="available-filter"><input v-model="recentOnly" type="checkbox" class="check" />近 60 天上架</label>
            <span class="pool-count tabular">{{ availableOnly || search || quality || recentOnly ? `${filtered.length} 名` : `可选 ${availableTotal} · 共 ${pool.length} 名` }}</span>
          </div>
        </div>
        <div class="pool" role="group" aria-label="忍者池">
          <section v-for="group in groups" :key="group.grade" class="grade" :aria-labelledby="quality ? undefined : `${uid}-grade-${group.grade}`" :aria-label="quality ? gradeLabel(group.grade) : undefined">
            <h4 v-if="!quality" :id="`${uid}-grade-${group.grade}`" class="grade-head"><span class="grade-mark" :class="`q-${group.grade || 'none'}`" aria-hidden="true">{{ group.grade || '?' }}</span>{{ gradeLabel(group.grade) }}<span class="grade-count tabular">{{ group.total }} 名</span></h4>
            <div class="ninja-grid">
              <button v-for="ninja in group.ninjas" :key="ninja.id" type="button" class="ninja-card pressable" :class="{ selected: selectedId === ninja.id, blocked: cardStates.has(ninja.id), ban: bp.action === 'BAN' }"
                :disabled="!canChoose || cardStates.has(ninja.id)" :aria-pressed="selectedId === ninja.id" :aria-label="`选择 ${ninja.name}`"
                :title="cardStates.get(ninja.id) ? `${ninja.name}：${cardStates.get(ninja.id)!.reason}` : ninja.name" @click="toggle(ninja.id, $event)">
                <span class="ninja-picture"><NinjaPortrait :asset-id="ninja.id" :name="ninja.name" />
                  <span v-if="ninja.quality" class="quality-tag" :class="`q-${ninja.quality}`">{{ ninja.quality }}</span>
                  <span v-if="cardStates.get(ninja.id)" class="state-strip" :class="cardStates.get(ninja.id)!.tone">{{ cardStates.get(ninja.id)!.text }}</span>
                  <span v-else-if="selectedId === ninja.id" class="state-strip pending">{{ bp.action === 'BAN' ? '待禁用' : '待选择' }}</span>
                </span>
                <strong class="ninja-name">{{ ninja.name }}</strong>
              </button>
            </div>
          </section>
        </div>
        <div v-if="!filtered.length" class="empty">没有匹配的忍者。<MiButton small @click="search = ''; quality = ''; recentOnly = false; availableOnly = false">清空筛选</MiButton></div>
        <div v-if="filtered.length > visibleCount" ref="more" class="more"><MiButton small @click="showMore">显示更多（还剩 {{ filtered.length - visibleCount }} 名）</MiButton></div>
      </template>
      <section v-if="needLoadout && mySide" class="loadout-form" :aria-labelledby="`${uid}-loadout`">
        <h3 :id="`${uid}-loadout`">选择你的秘卷与通灵</h3><p class="muted">点槽位选位置，再点下方图标填入，选好自动跳到下一个空位；再点已选图标可取消。本方秘卷、通灵各 3 项不重复，双方可以相同，锁定后不可修改。</p>
        <LoadoutPicker v-model:scroll-ids="scrollIds" v-model:summon-ids="summonIds" :scrolls="loadoutCatalog.scrolls" :summons="loadoutCatalog.summons" :ninja-names="mySide.picks.map(ninjaName)" :disabled="disabled" @target="loadoutTarget = $event" @filled="focusLock" />
      </section>
      <!-- Before the rules and records in reading order, so Tab reaches it right after the choices; it still sticks while they scroll. -->
      <div v-if="drafting || needLoadout" class="action-bar" :class="{ mine: needLoadout || myTurn, ban: drafting && bp.action === 'BAN', urgent: drafting && urgent }">
        <span v-if="drafting && remainingMs !== null" class="time-track" aria-hidden="true"><span :style="{ transform: `scaleX(${timeFraction})` }" /></span>
        <span v-if="myTurn && selected" class="bar-portrait"><NinjaPortrait :asset-id="selected.id" :name="selected.name" /></span>
        <div class="bar-copy" :class="{ solo: !barTitle }" aria-live="polite"><span class="bar-eyebrow">{{ barEyebrow }}</span><strong v-if="barTitle">{{ barTitle }}</strong></div>
        <span v-if="drafting && seconds !== null" class="bar-timer tabular" :class="{ urgent }" aria-hidden="true">{{ paused ? '暂停' : `${seconds}s` }}</span>
        <MiButton v-if="myTurn" ref="confirmButton" :variant="bp.action === 'BAN' ? 'danger' : 'primary'" :disabled="!canChoose || !selected || !!blocked(selectedId)" @click="submitSelection">{{ bp.action === 'BAN' ? '确认禁用' : '确认选择' }}</MiButton>
        <MiButton v-else-if="needLoadout" ref="lockButton" variant="primary" :disabled="disabled || !loadoutReady" @click="submitLoadout">锁定秘卷与通灵</MiButton>
      </div>
      <Banner v-if="bp.status === 'loadout' && mySide?.loadoutSubmitted" tone="info">你的秘卷与通灵已确认，等待对方确认。</Banner>
      <Banner v-if="bp.status === 'complete'" tone="success">双方 BP 已完成，接下来由裁判请求房间码。入房后仍需核对游戏阵容。</Banner>
      <div class="rules-note"><strong>公共禁用</strong><p>{{ config.publicBans.join('、') || '当前赛事未指定公共禁用。' }}</p><p>首局禁用在本场个人对决内持续生效；双方用过的忍者后续小局不可再选。KOF 更换对手后重置。</p></div>
      <details class="detail"><summary>秘卷与通灵名单</summary><p>收录 {{ loadoutCatalog.scrolls.length }} 项秘卷与 {{ loadoutCatalog.summons.length }} 项通灵。赛前请核对游戏里的可用名单。</p></details>
      <details v-if="bp.usedNinjaIds.length" class="detail"><summary>本场已用忍者 · {{ bp.usedNinjaIds.length }} 名</summary><p>{{ bp.usedNinjaIds.map(ninjaName).join('、') }}</p></details>
      <details v-if="bp.persistentBans.length" class="detail"><summary>本场持续禁用 · {{ bp.persistentBans.length }} 名</summary><p>{{ bp.persistentBans.map(ninjaName).join('、') }}</p></details>
      <details v-if="bp.history.length" class="detail"><summary>本局 BP 记录 · {{ bp.history.length }} 条</summary><ol class="history"><li v-for="(entry, index) in bp.history" :key="index"><span>{{ entry.side === 0 ? '蓝方' : '红方' }}</span>{{ entry.skipped ? `超时，放弃 ${entry.skipped} 个禁位` : `${entry.action === 'BAN' ? '禁用' : '选择'} ${ninjaName(entry.ninjaId || '')}` }}</li></ol></details>
    </section>
  </template>
</template>

<style scoped>
/* `clip` rather than `hidden` keeps the rounded corners without making the card a scroll box, so the action bar can stick. */
.arena { margin: 0 var(--page-margin) var(--card-gap); border-radius: var(--r-card); background: var(--card); overflow: hidden; overflow: clip; min-width: 0; }
.phase { display: flex; align-items: center; gap: 12px; padding: 18px 16px 12px; background: var(--field); }.phase.mine { background: var(--tint); }.phase-copy { min-width: 0; flex: 1; }
.eyebrow { display: block; color: var(--summary); font-size: var(--t-footnote1); line-height: 1.5; }.phase .eyebrow { color: var(--field-label); }.phase.mine .eyebrow { color: var(--primary-text); font-weight: var(--w-bold); }.phase h2 { font-size: var(--t-title3); font-weight: var(--w-bold); line-height: 1.4; overflow-wrap: anywhere; }
.timer { display: flex; align-items: baseline; gap: 3px; flex-shrink: 0; color: var(--primary-text); }.timer strong { font-size: 30px; font-weight: var(--w-bold); }.timer span { font-size: var(--t-footnote1); }.timer.urgent { color: var(--error-text); }
.phase-help { padding: 9px 16px 0; color: var(--summary); font-size: var(--t-footnote1); line-height: 1.6; }
.sequence { list-style: none; display: flex; gap: 6px; overflow-x: auto; padding: 12px 16px; scrollbar-width: none; }.sequence li { flex: 0 0 auto; border-radius: 8px; padding: 5px 8px; font-size: 11px; background: var(--field); color: var(--field-label); }.sequence .current { background: var(--tint); color: var(--on-tint); box-shadow: inset 0 0 0 1.5px var(--primary); font-weight: var(--w-bold); }.sequence .done { opacity: .65; }
.players { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 14px 12px; }.player-panel { --side-accent: #3287d7; --side-text: #2A71B5; border: 1px solid var(--field); border-top: 3px solid var(--side-accent); border-radius: 12px; min-width: 0; padding: 10px; }.player-panel.red { --side-accent: #cd5c66; --side-text: #B25059; }.player-panel.acting { background: color-mix(in srgb, var(--side-accent) 7%, var(--card)); }
.player-panel header { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }.side-label { color: var(--side-text); font-size: 11px; font-weight: var(--w-bold); }.player-panel h3 { font-size: var(--t-body2); overflow-wrap: anywhere; flex: 1; min-width: 40px; }.player-panel :deep(.tag) { padding: 2px 5px; font-size: 10px; }
.banned-row { display: flex; align-items: flex-start; gap: 6px; font-size: 11px; color: var(--summary); margin: 9px 0; line-height: 1.5; min-width: 0; }.row-label { flex-shrink: 0; padding: 1px 0; }
.ban-list { list-style: none; display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }.ban-list li { display: flex; align-items: center; gap: 4px; min-width: 0; padding: 1px 6px 1px 1px; border-radius: 6px; background: var(--error-container); color: var(--on-error-container); overflow-wrap: anywhere; }
.mini { width: 18px; flex: 0 0 18px; }.mini :deep(.portrait) { border-radius: 5px; filter: grayscale(1); }.mini :deep(.portrait > span) { font-size: 8px; letter-spacing: 0; }
.picks { list-style: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }.picks li { position: relative; min-width: 0; }.slot-index { position: absolute; top: 2px; left: 2px; z-index: 1; font-size: 9px; color: var(--on-primary); background: var(--side-accent); min-width: 14px; border-radius: 4px; text-align: center; padding: 1px; }
.empty-slot { display: grid; place-items: center; width: 100%; aspect-ratio: 1; border-radius: 8px; border: 1px dashed var(--divider); background: var(--field); color: var(--field-label); font-size: 10px; }.picks strong { display: block; font-size: 11px; font-weight: var(--w-medium); overflow-wrap: anywhere; line-height: 1.4; margin-top: 4px; }.picks :deep(.portrait > span) { font-size: 12px; }
.equipment-icon { display: inline-block; width: 22px; height: 22px; object-fit: contain; border-radius: 5px; vertical-align: middle; }
.pick-scroll .equipment-icon { display: block; margin: 4px auto 2px; }
.summon-icons { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 3px; }
.pick-scroll { display: block; margin-top: 2px; font-size: 10px; line-height: 1.35; color: var(--summary); overflow-wrap: anywhere; }
.loadout { margin-top: 10px; display: grid; gap: 5px; font-size: 11px; line-height: 1.5; }.loadout div { display: grid; grid-template-columns: auto 1fr; gap: 6px; }.loadout dt { color: var(--summary); }.loadout dd { margin: 0; overflow-wrap: anywhere; }.loadout-wait { font-size: 11px; margin-top: 8px; }
.pool-tools { padding: 4px 16px 6px; display: grid; gap: 10px; }
.filters { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: var(--t-footnote1); color: var(--summary); }.available-filter { display: flex; align-items: center; gap: 8px; min-height: 40px; color: var(--on-surface); font-size: var(--t-body2); cursor: pointer; }.pool-count { margin-left: auto; text-align: right; }
.pool { padding: 0 10px 8px; min-width: 0; }
.grade-head { display: flex; align-items: center; gap: 8px; padding: 12px 4px 8px; font-size: var(--t-body2); font-weight: var(--w-bold); }.grade-mark { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; font-size: 12px; }.grade-count { margin-left: auto; font-size: var(--t-footnote1); font-weight: 400; color: var(--summary); }
/* Compact cards: six a row on a 390–412 px phone, five on a 360 px one. */
.ninja-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 6px 4px; }
/* Keyboard focus scrolls a card clear of the sticky action bar and the bottom navigation. */
.ninja-card { min-width: 0; display: grid; align-content: start; gap: 3px; padding: 3px 3px 5px; border-radius: 10px; background: var(--field); color: var(--on-surface); text-align: center;
  scroll-margin-bottom: calc(var(--dock-space) + var(--safe-bottom) + 96px); }
.ninja-card.selected { background: var(--tint); box-shadow: inset 0 0 0 2px var(--primary); }.ninja-card.selected.ban { background: color-mix(in srgb, var(--error) 12%, var(--card)); box-shadow: inset 0 0 0 2px var(--error); }
.ninja-card:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }.ninja-card.blocked :deep(.portrait) { filter: grayscale(1); opacity: .5; }.ninja-card.blocked .ninja-name { color: var(--field-label); }
.ninja-picture { position: relative; display: block; min-width: 0; border-radius: 7px; overflow: hidden; }.ninja-picture :deep(.portrait) { border-radius: 7px; }.ninja-picture :deep(.portrait > span) { font-size: 13px; letter-spacing: 0; }
.quality-tag { position: absolute; top: 2px; left: 2px; min-width: 14px; padding: 0 3px; border-radius: 4px; font-size: 9px; line-height: 1.5; font-weight: var(--w-bold); box-shadow: 0 0 0 1px rgba(255, 255, 255, .7); }
.state-strip { position: absolute; left: 0; right: 0; bottom: 0; padding: 1px 0; font-size: 10px; line-height: 1.35; font-weight: var(--w-bold); letter-spacing: 0; color: #fff; background: rgba(0, 0, 0, .64); }
.state-strip.ban { background: #C62828; }.state-strip.blue { background: #2A71B5; }.state-strip.red { background: #B25059; }.state-strip.pending { background: var(--primary-fill); color: var(--on-primary); }.ninja-card.ban .state-strip.pending { background: #C62828; color: #fff; }
.ninja-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; font-size: 10px; line-height: 1.3; font-weight: var(--w-medium); }
/* In-game grade colours; every pair keeps 4.5:1 text contrast in both themes. */
.q-S { background: #FFC93C; color: #4A3000; }.q-A { background: #7B3FE4; color: #fff; }.q-B { background: #1F6FD1; color: #fff; }.q-C { background: #2E8540; color: #fff; }.q-none { background: var(--field); color: var(--field-label); }
.loadout-form { padding: 4px 16px 16px; display: grid; gap: 12px; }.loadout-form h3 { font-size: var(--t-main); }.muted { color: var(--summary); line-height: 1.6; }.loadout-form .muted { font-size: var(--t-footnote1); }
.rules-note { padding: 14px 16px; font-size: var(--t-footnote1); line-height: 1.65; color: var(--summary); background: color-mix(in srgb, var(--field) 60%, transparent); }.rules-note strong { color: var(--on-surface); }.rules-note p + p { margin-top: 6px; }
.detail { padding: 12px 16px; font-size: var(--t-footnote1); border-top: 1px solid var(--field); color: var(--summary); }.detail summary { cursor: pointer; color: var(--on-surface); min-height: 24px; }.detail p { padding-top: 8px; overflow-wrap: anywhere; line-height: 1.6; }.history { list-style: none; padding-top: 8px; display: grid; gap: 7px; }.history li { display: flex; gap: 10px; line-height: 1.5; overflow-wrap: anywhere; }.history span { flex: 0 0 auto; }
.empty { padding: 24px 16px; color: var(--summary); text-align: center; font-size: var(--t-body2); }.more { padding: 4px 16px 14px; text-align: center; }.arena > :deep(.banner) { margin: 10px 16px; }
/* Floats just above the bottom navigation (the dock leaves --dock-space), and stays there while the pool scrolls by.
   Sticky only where `overflow: clip` exists: under the `hidden` fallback the card would become its scroll box and
   the inset would lift the bar over the content above it, so older engines keep it in place at the end instead. */
.action-bar { position: relative; z-index: 4; display: flex; align-items: center; gap: 10px; margin: 6px 10px 10px; padding: 11px 10px 10px 14px; overflow: hidden;
  border-radius: 18px; background: color-mix(in srgb, var(--dialog) 93%, transparent); box-shadow: 0 8px 26px rgba(0, 0, 0, .14), 0 0 0 .5px color-mix(in srgb, var(--on-surface) 10%, transparent);
  backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4); }
@supports (overflow: clip) { .action-bar { position: sticky; bottom: calc(var(--dock-space) + var(--safe-bottom) + 6px); } }
.time-track { position: absolute; top: 0; left: 0; right: 0; height: 3px; background: color-mix(in srgb, var(--on-surface) 8%, transparent); }.time-track > span { display: block; height: 100%; background: var(--primary); transform-origin: left; transition: transform 1s linear; }.action-bar.urgent .time-track > span { background: var(--error); }
.bar-portrait { width: 40px; flex: 0 0 40px; }.bar-portrait :deep(.portrait) { border-radius: 8px; }.bar-portrait :deep(.portrait > span) { font-size: 12px; letter-spacing: 0; }
.bar-copy { flex: 1; min-width: 0; display: grid; gap: 1px; }.bar-eyebrow { font-size: var(--t-footnote2); line-height: 1.4; color: var(--summary); overflow-wrap: anywhere; }.action-bar.mine .bar-eyebrow { color: var(--primary-text); font-weight: var(--w-bold); }.action-bar.mine.ban .bar-eyebrow { color: var(--error-text); }
.bar-copy strong { font-size: var(--t-body2); line-height: 1.4; font-weight: var(--w-bold); overflow-wrap: anywhere; }.bar-copy.solo .bar-eyebrow { font-size: var(--t-footnote1); color: var(--on-surface); }
.bar-timer { flex: 0 0 auto; min-width: 44px; padding: 6px 8px; border-radius: 10px; text-align: center; font-size: var(--t-body2); font-weight: var(--w-bold); color: var(--on-tint); background: var(--tint); }.bar-timer.urgent { color: var(--on-error-container); background: var(--error-container); }
.action-bar :deep(.button) { flex: 0 0 auto; min-height: 44px; padding: 10px 14px; font-size: var(--t-body2); }
@media (max-width: 359px) { .bar-portrait { display: none; } }
@media (min-width: 600px) { .ninja-grid { grid-template-columns: repeat(auto-fill, minmax(70px, 1fr)); gap: 8px 6px; }.ninja-name { font-size: var(--t-footnote2); }.player-panel { padding: 14px; }.picks { gap: 9px; }.picks strong { font-size: 12px; }.player-panel h3 { font-size: var(--t-main); }.picks :deep(.portrait) { max-height: 110px; } }
/* Side labels use the accent hue shaded for 4.5:1 text contrast; the stripe keeps the brighter accent. */
[data-theme="dark"] .player-panel { --side-text: #4D97DC; }
[data-theme="dark"] .player-panel.red { --side-text: #D4717A; }
</style>
