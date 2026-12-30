import loadoutCatalog from '../shared/loadout-catalog.json' with { type: 'json' };
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const password = 'Browser-test-2026';
const screenshots = resolve('artifacts/screenshots');
const invitation = (index: number) => `888:/火影忍者#【浏览器合成测试口令-${index}】,复制链接打开游戏,和我切磋吧`;

/** Tab panes and pages under the top one stay mounted but hidden, so every locator here asks for the visible one. */
const visible = (page: Page, selector: string) => page.locator(selector).filter({ visible: true });

async function register(page: Page, username: string, name: string) {
  await hostRetry(() => page.goto('/'));
  await page.getByRole('radio', { name: '注册', exact: true }).click();
  await page.getByLabel('账号', { exact: true }).fill(username);
  await page.getByLabel('显示名称', { exact: true }).fill(name);
  await page.getByLabel('注册邀请码', { exact: true }).fill('Browser-only-register');
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '创建账号并进入', exact: true }).click();
  await expect(page.getByRole('heading', { name: '我的赛事', exact: true })).toBeVisible();
}

async function assertNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1
    && [...document.querySelectorAll<HTMLElement>('.scroll')].every(scroller => scroller.scrollWidth <= scroller.clientWidth + 1))).toBe(true);
}

async function scrollToTop(page: Page) {
  await page.evaluate(() => document.querySelectorAll('.scroll').forEach(scroller => { scroller.scrollTop = 0; }));
}

async function tab(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
}

async function clickSuccess(page: Page, name: string | RegExp) {
  const response = page.waitForResponse((res) => /\/api\/events\/[^/]+\/actions$/.test(new URL(res.url()).pathname) && res.request().method() === 'POST');
  await page.getByRole('button', { name, exact: typeof name === 'string' }).click();
  const result = await response;
  expect(result.status(), await result.text()).toBe(200);
  return result.json();
}

/** Picks an option from a Miuix dropdown row. */
async function choose(scope: Page | ReturnType<Page['locator']>, page: Page, title: RegExp, option: string) {
  await scope.getByRole('button', { name: title }).click();
  await page.getByRole('listbox').getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Windows sometimes refuses a loopback connect with EACCES from an excluded port range; that is the host, not the app. */
const hostRefusal = /EACCES|ECONNRESET|ERR_NETWORK_ACCESS_DENIED/;
async function hostRetry<T>(run: () => Promise<T>) {
  for (let attempt = 1; ; attempt += 1) {
    try { return await run(); }
    catch (error) { if (attempt >= 12 || !hostRefusal.test(String(error))) throw error; await new Promise(r => setTimeout(r, 250 * attempt)); }
  }
}
async function fetchWithRetry(page: Page, url: string, options: Parameters<Page['request']['fetch']>[1]) {
  return hostRetry(() => page.request.fetch(url, options));
}

async function api(page: Page, path: string, body?: Record<string, unknown>, token?: string) {
  const session = token ?? await page.evaluate(() => localStorage.getItem('hys-token') || '');
  const response = await fetchWithRetry(page, `/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: session ? { Authorization: `Bearer ${session}` } : {},
    ...(body ? { data: body } : {}),
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function apiAction(page: Page, eventId: string, type: string, payload: Record<string, unknown> = {}, token?: string) {
  const state = await api(page, `/events/${eventId}`, undefined, token);
  return api(page, `/events/${eventId}/actions`, { type, version: state.version, roundId: state.round?.id, ...payload }, token);
}

/** The BP action bar sticks to the bottom of the screen, clear of the floating or docked navigation. */
async function expectAboveNavigation(page: Page, target: ReturnType<Page['locator']>) {
  await expect(target).toBeInViewport();
  const box = await target.boundingBox();
  const navigation = visible(page, 'nav.dock-wrap .dock, nav.navbar').first();
  const bar = await navigation.count() ? await navigation.boundingBox() : null;
  expect(box).not.toBeNull();
  if (bar) expect(box!.y + box!.height).toBeLessThanOrEqual(bar.y + 1);
}

async function prepareArenaGameInUi(judge: Page, pages: Page[], eventId: string) {
  let state = await api(judge, `/events/${eventId}`);
  let actions = 0;
  while (['banning', 'picking'].includes(state.bp.status)) {
    expect(actions++).toBeLessThan(11);
    const page = pages[state.bp.side]!;
    if (actions === 1) {
      // The pool opens on the highest in-game grade, keeping the official order within it.
      const first = state.bpConfig.pool.find((entry: { quality?: string }) => entry.quality === 'S');
      await expect(visible(page, '.ninja-card').first()).toHaveAttribute('aria-label', `选择 ${first.name}`);
    }
    const target = actions === 1 ? 'qq-ninja-90556' : actions === 5 ? 'qq-ninja-90553' : '';
    const ninja = state.bpConfig.pool.find((entry: { id: string }) => !state.bp.unavailable[entry.id]
      && (target ? entry.id === target : entry.id !== 'qq-ninja-90553'));
    const query = actions === 1 ? '尾兽 金角' : actions === 5 ? '永夜 扉间' : ninja.name;
    await page.getByLabel('搜索忍者', { exact: true }).fill(query);
    const card = page.getByRole('button', { name: `选择 ${ninja.name}`, exact: true });
    await expect(card).toBeEnabled();
    await card.click();
    const confirm = state.bp.action === 'BAN' ? '确认禁用' : '确认选择';
    if (actions === 1) await expectAboveNavigation(page, page.getByRole('button', { name: confirm, exact: true }));
    state = await clickSuccess(page, confirm);
    if (actions === 1) {
      const phaseKey = state.bp.phaseKey;
      const deadlineAt = state.bp.deadlineAt;
      await hostRetry(() => page.reload());
      const restored = await api(page, `/events/${eventId}`);
      expect(restored.bp.phaseKey).toBe(phaseKey);
      expect(restored.bp.deadlineAt).toBe(deadlineAt);
      await assertNoOverflow(page);
      await page.screenshot({ path: resolve(screenshots, 'mobile-player-bp.png') });
    }
  }
  expect(actions).toBe(10);
  expect(new Set(state.bp.sides.flatMap((side: { picks: string[] }) => side.picks)).size).toBe(6);
  await expect(judge.getByRole('button', { name: '请求房主取码并发送给选手', exact: true })).toBeDisabled();
  const { scrolls, summons } = loadoutCatalog;
  const item = (kind: '秘卷' | '通灵', name: string) => ({ name: `${kind} ${name}`, exact: true });
  const firstPanel = (page: Page) => page.getByRole('article', { name: '蓝方阵容' });
  for (const [index, page] of pages.entries()) {
    // The previous player's submission increments the event version; sync the next tab before submitting.
    await hostRetry(() => page.reload());
    if (index === 0) {
      // Each tap fills the active slot and moves on to the next empty one: 秘卷 1–3, then 通灵 1–3.
      for (const entry of scrolls.slice(0, 3)) await page.getByRole('button', item('秘卷', entry.name)).click();
      for (const entry of summons.slice(0, 3)) await page.getByRole('button', item('通灵', entry.name)).click();
    } else {
      await expect(firstPanel(page).getByText('秘卷与通灵已确认', { exact: true })).toBeVisible();
      await expect(firstPanel(page).locator('.pick-scroll, .loadout')).toHaveCount(0);
      // Slots can be filled in any order; × empties one and makes it the slot the next tap fills.
      for (const slot of [3, 2, 1]) {
        await page.getByRole('button', { name: new RegExp(`^第 ${slot} 位秘卷`) }).click();
        await page.getByRole('button', item('秘卷', scrolls[slot - 1]!.name)).click();
      }
      await page.getByRole('button', { name: '清除第 2 位秘卷', exact: true }).click();
      await expect(page.getByRole('button', { name: /^第 2 位秘卷/ })).toHaveAccessibleName(/：未选择$/);
      await page.getByRole('button', item('秘卷', scrolls[1]!.name)).click();
      for (const slot of [1, 2, 3]) {
        await page.getByRole('button', { name: new RegExp(`^第 ${slot} 位通灵`) }).click();
        await page.getByRole('button', item('通灵', summons[slot - 1]!.name)).click();
      }
      // Tapping a chosen icon again takes it out; refilling the emptied slots puts the summons in a new order.
      for (const at of [0, 1]) await page.getByRole('button', item('通灵', summons[at]!.name)).click();
      await expect(page.getByRole('button', { name: /^第 1 位通灵/ })).toHaveAccessibleName('第 1 位通灵：未选择');
      await expect(page.getByRole('button', { name: '锁定秘卷与通灵', exact: true })).toBeDisabled();
      for (const at of [0, 1]) await page.getByRole('button', item('通灵', summons[at]!.name)).click();
      await expect(page.getByRole('button', { name: /^第 2 位通灵/ })).toHaveAccessibleName(`第 2 位通灵：${summons[0]!.name}`);
    }
    await expectAboveNavigation(page, page.getByRole('button', { name: '锁定秘卷与通灵', exact: true }));
    await assertNoOverflow(page);
    state = await clickSuccess(page, '锁定秘卷与通灵');
    const mine = state.bp.sides[state.bp.mySide];
    expect(mine.scrollIds).toEqual(scrolls.slice(0, 3).map(entry => entry.id));
    expect(mine.summonIds).toEqual((index === 0 ? [0, 1, 2] : [1, 0, 2]).map(at => summons[at]!.id));
    if (index === 0) {
      await expect(firstPanel(page).locator('.pick-scroll')).toHaveText(scrolls.slice(0, 3).map(entry => entry.name));
      await expect(firstPanel(page).locator('.loadout')).toContainText(summons[0]!.name);
      const refereeState = await api(judge, `/events/${eventId}`);
      expect(refereeState.bp.sides[0]).toMatchObject({ loadoutSubmitted: true, scroll: '', summon: '' });
      expect(refereeState.bp.sides[0]).not.toHaveProperty('scrollIds');
      expect(refereeState.bp.sides[0]).not.toHaveProperty('summonIds');
      await expect(firstPanel(judge).getByText('秘卷与通灵已确认', { exact: true })).toBeVisible();
      await expect(firstPanel(judge).locator('.pick-scroll, .loadout')).toHaveCount(0);
    }
  }
  expect(state.bp.status).toBe('complete');
  for (const page of [...pages, judge]) {
    await expect(visible(page, '.player-panel .pick-scroll')).toHaveCount(6);
    await expect(visible(page, '.player-panel .loadout')).toHaveCount(2);
  }
  return state;
}

test('两名裁判从同一线下签表并行录入不同场次比分', async ({ browser }) => {
  const contexts = await Promise.all([browser.newContext({ viewport: { width: 390, height: 844 } }),
    browser.newContext({ viewport: { width: 390, height: 844 } })]);
  const [owner, referee] = await Promise.all(contexts.map(context => context.newPage()));
  const suffix = Date.now().toString(36);
  const title = '并行录分浏览器测试赛';
  try {
    await Promise.all([register(owner, `side-a-${suffix}`, '甲组裁判'), register(referee, `side-b-${suffix}`, '乙组裁判')]);
    const room = await api(owner, '/events', { name: title, format: 'tournament', tournament: {
      entrantType: 'solo', schedule: 'single', matchMode: 'manual', thirdPlace: true,
    } });
    const eventId = room.event.id;
    for (const name of ['选手甲', '选手乙', '选手丙', '选手丁']) await apiAction(owner, eventId, 'tournament-add-participant', { name });
    await api(referee, '/events/join', { code: room.event.refereeCode });
    await apiAction(owner, eventId, 'start-event');
    await Promise.all([owner, referee].map(async page => {
      await hostRetry(() => page.reload());
      await page.getByRole('button', { name: new RegExp(title) }).click();
      await tab(page, '赛程');
    }));
    await owner.getByRole('button', { name: /录入 M1 比分/ }).click();
    await referee.getByRole('button', { name: /录入 M2 比分/ }).click();
    await owner.getByLabel('选手甲 比分', { exact: true }).fill('1');
    await owner.getByLabel('选手乙 比分', { exact: true }).fill('0');
    await referee.getByLabel('选手丙 比分', { exact: true }).fill('0');
    await referee.getByLabel('选手丁 比分', { exact: true }).fill('1');
    await Promise.all([clickSuccess(owner, '确认录入比分'), clickSuccess(referee, '确认录入比分')]);
    const finalState = await api(owner, `/events/${eventId}`);
    const [m1, m2, bronze, final] = finalState.cup.teamMatches;
    expect(finalState.round).toBeNull();
    expect(m1.reportedScores).toEqual([1, 0]);
    expect(m2.reportedScores).toEqual([0, 1]);
    expect(bronze.teams).toEqual([m1.teams[1], m2.teams[0]]);
    expect(final.teams).toEqual([m1.teams[0], m2.teams[1]]);
    await assertNoOverflow(owner);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('房主预热心跳跨端可见，未就绪不取码或开赛，停止后及时离线', async ({ browser }) => {
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    browser.newContext({ viewport: { width: 390, height: 844 } }),
  ]);
  const [judge, player] = await Promise.all(contexts.map(context => context.newPage()));
  const suffix = Date.now().toString(36);
  try {
    await register(judge, `heart_ref_${suffix}`, '心跳裁判');
    await register(player, `heart_player_${suffix}`, '心跳选手');
    const account = (name: string) => api(judge, '/auth/register', {
      username: `${name}_${suffix}`, displayName: name, password, registrationCode: 'Browser-only-register',
    });
    const owner = await account('heart_owner');
    const opponent = await account('heart_opponent');
    const event = await api(judge, '/events', { name: '房主连接回归', format: 'single_elimination', bestOf: 1, countdownSeconds: 0 }, owner.token);
    const eventId = event.event.id;
    await api(judge, '/events/join', { code: event.event.refereeCode });
    await api(player, '/events/join', { code: event.event.joinCode });
    await api(judge, '/events/join', { code: event.event.joinCode }, opponent.token);
    await apiAction(judge, eventId, 'start-event', {}, owner.token);
    await apiAction(player, eventId, 'ready');
    await apiAction(judge, eventId, 'ready', {}, opponent.token);
    for (const page of [judge, player]) {
      await page.evaluate(id => localStorage.setItem('hys-event', id), eventId);
      await hostRetry(() => page.reload());
    }
    await tab(judge, '裁判');
    const request = judge.getByRole('button', { name: '请求房主取码并发送给选手', exact: true });
    await expect(request).toBeDisabled();

    const deviceId = 'e2e-heartbeat-host';
    const heartbeat = (warmupRemainingSeconds: number) => api(judge, `/events/${eventId}/controller/heartbeat`, { deviceId, warmupRemainingSeconds }, owner.token);
    await heartbeat(65);
    for (const page of [judge, player]) await expect(page.getByText(/已连接 · 等待旧码 \d+ 秒/).filter({ visible: true })).toBeVisible();
    await expect(request).toBeDisabled();
    await assertNoOverflow(player);

    // Even when the display countdown reaches zero, ready:false remains authoritative.
    const eventReads = new RegExp(`/api/events/${eventId}(?:\\?since=\\d+)?$`);
    await judge.route(eventReads, async route => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: { ...body, controller: { ...body.controller, warmupUntil: 1, warmupRemainingSeconds: 0, ready: false } } });
    });
    await expect(judge.getByText('已连接 · 等待房主就绪', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(request).toBeDisabled();
    await judge.unroute(eventReads);

    await heartbeat(0);
    await expect(request).toBeEnabled();
    await clickSuccess(judge, '请求房主取码并发送给选手');
    const leased = await api(judge, `/events/${eventId}/controller/poll`, { deviceId }, owner.token);
    expect(leased.command?.type).toBe('capture_invite');
    await api(judge, `/events/${eventId}/controller/ack`, { deviceId, commandId: leased.command.id, success: true, inviteText: invitation(200), ageSeconds: 0 }, owner.token);
    await expect(judge.getByText(/^已发给本轮两名选手，剩余/).filter({ visible: true })).toBeVisible();
    await clickSuccess(judge, '确认双方身份正确且已入席');
    const start = judge.getByRole('button', { name: /^授权房主开赛/ });
    await heartbeat(65);
    await expect(start).toBeDisabled();
    await expect(judge.getByRole('button', { name: '我已在游戏中手动开始', exact: true })).toBeEnabled();
    await heartbeat(0);
    await expect(start).toBeEnabled();
    await api(judge, `/events/${eventId}/controller/release`, { deviceId }, owner.token);
    await expect(start).toBeDisabled();
    await expect(player.getByText('未连接，需先启用房主控制', { exact: true }).filter({ visible: true })).toBeVisible();
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('三个独立账号通过统一 App 完成 BO3、裁判确认与手机布局', async ({ browser }) => {
  mkdirSync(screenshots, { recursive: true });
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] }),
    browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] }),
    browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] }),
  ]);
  const [owner, playerA, playerB] = await Promise.all(contexts.map((context) => context.newPage()));
  const errors: string[] = [];
  for (const page of [owner, playerA, playerB]) page.on('pageerror', (error) => errors.push(error.message));
  const suffix = Date.now().toString(36);
  const ownerUsername = `owner_${suffix}`;
  try {
    await hostRetry(() => playerA.goto('/'));
    await assertNoOverflow(playerA);
    await playerA.screenshot({ path: resolve(screenshots, 'mobile-login.png') });

    await register(owner, ownerUsername, '测试裁判');
    await tab(owner, '设置');
    await owner.getByRole('button', { name: '退出登录' }).click();
    await owner.getByRole('dialog', { name: '退出登录？' }).getByRole('button', { name: '退出', exact: true }).click();
    await expect(owner.getByRole('heading', { name: '火影社赛事', exact: true })).toBeVisible();
    await expect(owner.getByRole('radio', { name: '登录', exact: true })).toHaveAttribute('aria-checked', 'true');
    await owner.getByLabel('账号', { exact: true }).fill(ownerUsername);
    await owner.getByLabel('密码', { exact: true }).fill(password);
    await owner.getByRole('button', { name: '登录', exact: true }).click();
    await expect(owner.getByRole('heading', { name: '我的赛事', exact: true })).toBeVisible();

    await register(playerA, `alpha_${suffix}`, '测试选手甲');
    await register(playerB, `bravo_${suffix}`, '测试选手乙');
    // Existing personal events remain readable after the introduction of general tournaments.
    const legacy = await api(owner, '/events', { name: '三端联动 · BO3 验收赛', format: 'single_elimination', bestOf: 3, countdownSeconds: 0 });
    await owner.evaluate((id) => localStorage.setItem('hys-event', id), legacy.event.id);
    await hostRetry(() => owner.reload());
    await expect(owner.getByRole('heading', { name: '等待大家加入房间' })).toBeVisible();
    const code = await visible(owner, '.join-code').filter({ hasText: '选手加入码' }).locator('strong').innerText();
    const ownerToken = await owner.evaluate(() => localStorage.getItem('hys-token'));
    for (const page of [playerA, playerB]) {
      await page.getByLabel('赛事加入码', { exact: true }).fill(code);
      await page.getByRole('button', { name: '加入赛事', exact: true }).click();
      await expect(page.getByRole('heading', { name: '等待大家加入房间' })).toBeVisible();
    }
    await expect(visible(owner, '.roster-row')).toHaveCount(2);
    await clickSuccess(owner, '锁定名单并生成赛程');
    await expect(playerA.getByRole('button', { name: '我已准备', exact: true })).toBeVisible();
    await expect(playerB.getByRole('button', { name: '我已准备', exact: true })).toBeVisible();

    for (let game = 1; game <= 2; game += 1) {
      await clickSuccess(playerA, '我已准备');
      await expect(visible(playerB, '.versus').getByText('已准备', { exact: true })).toHaveCount(1);
      await clickSuccess(playerB, '我已准备');
      await expect(owner.getByText('2 / 2', { exact: true }).filter({ visible: true }).first()).toBeVisible();
      await tab(owner, '裁判');
      await owner.getByRole('button', { name: /备用：裁判手动提交邀请码/ }).click();
      const sheet = owner.getByRole('dialog', { name: '手动提交本轮邀请码' });
      await sheet.getByLabel('完整邀请码', { exact: true }).fill(invitation(game));
      await sheet.getByLabel('距首次复制已过去（秒）', { exact: true }).fill('0');
      await clickSuccess(owner, '提交给本轮选手');
      await expect(owner.getByRole('dialog', { name: '手动提交本轮邀请码' })).toHaveCount(0);
      await expect(visible(playerA, '.invite-text')).toHaveText(invitation(game));
      await expect(visible(playerB, '.invite-text')).toHaveText(invitation(game));
      await assertNoOverflow(playerA);
      await scrollToTop(playerA);
      await expect(playerA.getByRole('button', { name: '复制邀请码', exact: true })).toBeInViewport();
      await playerA.getByRole('button', { name: '复制邀请码', exact: true }).click();
      await expect(playerA.getByTestId('web-invite-copied')).toBeVisible();
      expect(await playerA.evaluate(() => navigator.clipboard.readText())).toBe(invitation(game));
      if (game === 1) {
        await expect(playerA.locator('.toast')).toBeHidden();
        await playerA.screenshot({ path: resolve(screenshots, 'mobile-player.png') });
      }
      expect(await owner.evaluate(() => localStorage.getItem('hys-token'))).toBe(ownerToken);
      await clickSuccess(owner, '确认双方身份正确且已入席');
      await clickSuccess(owner, '我已在游戏中手动开始');
      if (game === 1) {
        await owner.screenshot({ path: resolve(screenshots, 'desktop-referee.png') });
        await owner.setViewportSize({ width: 390, height: 844 });
        await assertNoOverflow(owner);
        await owner.screenshot({ path: resolve(screenshots, 'mobile-referee.png') });
        await owner.setViewportSize({ width: 1440, height: 1000 });
      }
      await clickSuccess(owner, '确认本局比赛已结束');
      // The referee may confirm an empty room before entering the winner.
      if (game === 1) await clickSuccess(owner, '确认两位选手已退出，席位已清空');
      await choose(owner, owner, /^本小局胜者/, '测试选手甲');
      await clickSuccess(owner, '确认本局结果');
      if (game === 2) await clickSuccess(owner, '确认两位选手已退出，席位已清空');
      const state = await clickSuccess(owner, '完成本局，按赛制继续');
      if (game === 1) {
        expect(state.round.number).toBe(2);
        expect(state.currentMatch.scores).toEqual([1, 0]);
        await tab(owner, '对局');
        for (const page of [playerA, playerB]) await expect(page.getByRole('button', { name: '我已准备', exact: true })).toBeVisible();
      } else {
        expect(state.event.status).toBe('finished');
        expect(state.matches[0].scores).toEqual([2, 0]);
      }
    }
    await tab(owner, '赛程');
    await expect(visible(owner, '.schedule-row')).toContainText('胜者：测试选手甲');
    await expect(visible(owner, '.schedule-row .score')).toHaveText('2 : 0');
    await owner.screenshot({ path: resolve(screenshots, 'desktop-finished.png') });
    await expect(playerA.getByRole('heading', { name: '本次赛事已结束' })).toBeVisible();
    await expect(playerA.getByRole('navigation').getByRole('button', { name: '裁判', exact: true })).toHaveCount(0);
    await assertNoOverflow(playerA);
    expect(await owner.evaluate(() => localStorage.getItem('hys-token'))).toBe(ownerToken);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test('通用团队擂台：选手轮流BP、刷新恢复、裁判后置取码与BO1及KOF换人', async ({ browser }) => {
  test.setTimeout(300_000);
  mkdirSync(screenshots, { recursive: true });
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] }),
    browser.newContext({ viewport: { width: 390, height: 844 } }),
  ]);
  const [judge, captainA, captainB] = await Promise.all(contexts.map(context => context.newPage()));
  const errors: string[] = [];
  for (const page of [judge, captainA, captainB]) page.on('pageerror', error => errors.push(error.message));
  const suffix = Date.now().toString(36);
  try {
    await register(judge, `cupjudge_${suffix}`, '木叶杯裁判');
    await judge.getByRole('button', { name: /^创建赛事/ }).click();
    await judge.getByRole('button', { name: /^赛事模板/ }).click();
    const templates = judge.getByRole('listbox').getByRole('option');
    await expect(templates).toHaveCount(3);
    await expect(templates.filter({ hasText: '木叶杯' })).toHaveCount(0);
    await judge.getByRole('option', { name: /^团队双败/ }).click();
    await judge.getByLabel('赛事名称', { exact: true }).fill('木叶杯浏览器擂台验收');
    await judge.getByLabel('开赛倒计时（秒）', { exact: true }).fill('0');
    await judge.getByLabel('每队登记人数', { exact: true }).fill('2');
    await judge.getByLabel('每场出场人数', { exact: true }).fill('2');
    const createResponse = judge.waitForResponse(response => new URL(response.url()).pathname === '/api/events' && response.request().method() === 'POST');
    await judge.getByRole('button', { name: '创建赛事房间', exact: true }).click();
    const created = await (await createResponse).json();
    expect(created.event.format).toBe('tournament');
    expect(created.event.tournament).toMatchObject({ entrantType: 'team', schedule: 'double', rosterSize: 2, lineupSize: 2 });
    const eventId = created.event.id;
    const accounts = [];
    for (let index = 0; index < 4; index += 1) {
      const name = ['木叶甲一', '木叶甲二', '木叶乙一', '木叶乙二'][index]!;
      const account = await api(judge, '/auth/register', { username: `cup${index}_${suffix}`, displayName: name, password, registrationCode: 'Browser-only-register' }, '');
      accounts.push(account);
      await api(judge, '/events/join', { code: created.event.joinCode }, account.token);
    }
    await expect(visible(judge, '.roster-row')).toHaveCount(4);
    await tab(judge, '队伍');

    for (let side = 0; side < 2; side += 1) {
      await judge.getByRole('button', { name: '新增队伍', exact: true }).click();
      await expect(judge.getByRole('heading', { name: '新增队伍', exact: true })).toBeVisible();
      await judge.getByLabel('队伍名称', { exact: true }).fill(side ? '木叶乙队' : '木叶甲队');
      for (const account of accounts.slice(side * 2, side * 2 + 2)) await judge.getByRole('checkbox', { name: account.user.displayName, exact: true }).check();
      await choose(judge, judge, /^指定队长/, accounts[side * 2].user.displayName);
      await clickSuccess(judge, '保存新队伍');
      await expect(judge.getByRole('heading', { name: '队伍与规则', exact: true })).toBeVisible();
    }
    await expect(visible(judge, '.cup-team-row')).toHaveCount(2);
    await judge.setViewportSize({ width: 390, height: 844 });
    await assertNoOverflow(judge);
    await judge.screenshot({ path: resolve(screenshots, 'mobile-cup-teams.png') });
    await judge.getByRole('button', { name: /查看完整忍者池/ }).click();
    const search = judge.getByLabel('搜索名单中的忍者', { exact: true });
    await search.fill('永夜 扉间');
    await expect(judge.locator('.pool-list li')).toHaveCount(1);
    await expect(judge.locator('.pool-list li')).toContainText('千手扉间[永夜逐光]');
    await search.fill('侠柱');
    await expect(judge.locator('.pool-list li')).toContainText('千手柱间[侠隐江湖]');
    await assertNoOverflow(judge);
    await judge.getByRole('button', { name: '完成核对' }).click();
    await judge.setViewportSize({ width: 1440, height: 1000 });

    await expect(judge.getByText('本届未指定公共禁用。', { exact: true }).filter({ visible: true })).toBeVisible();
    await judge.getByRole('checkbox', { name: '我已核对忍者名单和本届 BP 规则', exact: true }).check();
    await clickSuccess(judge, '确认忍者池并锁定');
    await clickSuccess(judge, '锁定名单并生成赛程');
    await tab(judge, '对局');
    let state = await api(judge, `/events/${eventId}`);
    const [teamA, teamB] = state.cup.teams;
    for (const [page, account] of [[captainA, accounts[0]], [captainB, accounts[2]]] as const) {
      await hostRetry(() => page.goto('/'));
      await page.evaluate(({ token, id }) => { localStorage.setItem('hys-token', token); localStorage.setItem('hys-event', id); }, { token: account.token, id: eventId });
      await hostRetry(() => page.reload());
    }
    const aOrder = visible(captainA, 'section.order').filter({ has: captainA.getByRole('heading', { name: '木叶甲队出场顺序', exact: true }) });
    await choose(aOrder, captainA, /^第 1 位出场/, '木叶甲一');
    await choose(aOrder, captainA, /^第 2 位出场/, '木叶甲二');
    await clickSuccess(captainA, '锁定并提交木叶甲队出场顺序');
    const hiddenOrder = await api(judge, `/events/${eventId}`, undefined, accounts[2].token);
    expect(hiddenOrder.cup.teamMatches[0].orders[teamA.id]).toBeUndefined();
    await expect(visible(captainB, 'section.order').filter({ has: captainB.getByRole('heading', { name: '木叶甲队出场顺序', exact: true }) }).locator('.pill')).toHaveText('已锁定');
    const bOrder = visible(captainB, 'section.order').filter({ has: captainB.getByRole('heading', { name: '木叶乙队出场顺序', exact: true }) });
    await choose(bOrder, captainB, /^第 1 位出场/, '木叶乙一');
    await choose(bOrder, captainB, /^第 2 位出场/, '木叶乙二');
    await clickSuccess(captainB, '锁定并提交木叶乙队出场顺序');
    await expect(captainA.getByRole('button', { name: '我已准备', exact: true })).toBeVisible();
    await clickSuccess(captainA, '我已准备');
    await expect(visible(captainB, '.versus').getByText('已准备', { exact: true })).toHaveCount(1);
    await clickSuccess(captainB, '我已准备');

    const deviceId = `browser-cup-${suffix}`;
    const idle = await api(judge, `/events/${eventId}/controller/poll`, { deviceId });
    expect(idle.command).toBeNull();
    await tab(judge, '裁判');
    await expect(judge.getByRole('button', { name: '请求房主取码并发送给选手', exact: true })).toBeDisabled();
    state = await prepareArenaGameInUi(judge, [captainA, captainB], eventId);
    const firstPicks: string[] = state.bp.sides.flatMap((side: { picks: string[] }) => side.picks);
    // The host may have gone idle while players drafted; renewing it never claims a capture by itself.
    await api(judge, `/events/${eventId}/controller/heartbeat`, { deviceId, warmupRemainingSeconds: 0 });
    await expect(judge.getByRole('button', { name: '请求房主取码并发送给选手', exact: true })).toBeEnabled();
    await clickSuccess(judge, '请求房主取码并发送给选手');
    const leased = await api(judge, `/events/${eventId}/controller/poll`, { deviceId });
    expect(leased.command.type).toBe('capture_invite');
    await api(judge, `/events/${eventId}/controller/ack`, { deviceId, commandId: leased.command.id, success: true, inviteText: invitation(101), ageSeconds: 0 });
    await expect(visible(captainA, '.invite-text')).toHaveText(invitation(101));
    await expect(judge.getByRole('button', { name: /旧码冷却中/ })).toBeVisible();
    await scrollToTop(captainA);
    await expect(captainA.getByRole('button', { name: '复制邀请码', exact: true })).toBeInViewport();
    await assertNoOverflow(captainA);
    await captainA.screenshot({ path: resolve(screenshots, 'mobile-cup-invite.png') });

    // Players have completed BP before any invitation exists. The referee now checks the game seats.
    await clickSuccess(judge, '确认双方身份正确且已入席');
    await clickSuccess(judge, '我已在游戏中手动开始');
    await clickSuccess(judge, '确认本局比赛已结束');
    await choose(judge, judge, /^本小局胜者/, '木叶甲一');
    await clickSuccess(judge, '确认本局结果');
    await clickSuccess(judge, '确认两位选手已退出，席位已清空');
    state = await clickSuccess(judge, '完成本局，按赛制继续');
    expect(state.currentMatch.players).toEqual([accounts[0].user.id, accounts[3].user.id]);
    expect(state.currentMatch.scores).toEqual([0, 0]);
    expect(state.matches[0].scores).toEqual([1, 0]);
    expect(state.cup.teamMatches[0].eliminated).toEqual([[], [accounts[2].user.id]]);
    expect(state.bp.usedNinjaIds).toEqual([]);
    expect(state.bp.persistentBans).toEqual([]);
    await hostRetry(() => judge.reload());
    await expect(visible(judge, '.versus')).toContainText('木叶乙二');
    await judge.screenshot({ path: resolve(screenshots, 'desktop-cup-kof-swap.png') });
    await tab(judge, '赛程');
    await expect(judge.locator('.sequence .live')).toContainText('木叶乙二');
    await judge.getByRole('radio', { name: '晋级签表' }).click();
    await expect(judge.getByRole('heading', { name: '队际对阵表', exact: true })).toBeVisible();
    await expect(visible(judge, '.cup-bracket-row')).toHaveCount(3);
    await judge.setViewportSize({ width: 390, height: 844 });
    await assertNoOverflow(judge);
    await judge.screenshot({ path: resolve(screenshots, 'mobile-cup-bracket.png') });

    await tab(judge, '裁判');
    await judge.getByRole('button', { name: /^异常处理与判罚/ }).click();
    const personalRuling = visible(judge, '.ruling-section').filter({ has: judge.getByRole('heading', { name: '判当前个人对决负', exact: true }) });
    await choose(personalRuling, judge, /^被判负的选手/, '木叶甲一');
    await personalRuling.getByLabel('个人对决判负依据', { exact: true }).fill('浏览器测试：选手主动弃权，裁判已核实并登记确认记录');
    const rulingSubmit = personalRuling.getByRole('button', { name: '确认判所选选手本次个人对决负', exact: true });
    await expect(rulingSubmit).toBeDisabled();
    await personalRuling.getByRole('checkbox', { name: '我已核实游戏停止，双方选手席已清空。', exact: true }).check();
    await expect(rulingSubmit).toBeDisabled();
    await personalRuling.getByRole('checkbox', { name: '我确认判负对象和依据正确，提交本次个人对决判罚。', exact: true }).check();
    await expect(rulingSubmit).toBeEnabled();
    await assertNoOverflow(judge);
    await personalRuling.screenshot({ path: resolve(screenshots, 'mobile-cup-rulings.png') });
    const forfeitedDuelId = state.currentMatch.id;
    state = await clickSuccess(judge, '确认判所选选手本次个人对决负');
    expect(state.currentMatch.players).toEqual([accounts[1].user.id, accounts[3].user.id]);
    expect(state.currentMatch.scores).toEqual([0, 0]);
    const forfeitedDuel = state.matches.find((duel: { id: string }) => duel.id === forfeitedDuelId);
    expect(forfeitedDuel.winnerId).toBe(accounts[3].user.id);
    expect(forfeitedDuel.forfeit.loserId).toBe(accounts[0].user.id);
    expect(forfeitedDuel.forfeit.reason).toContain('选手主动弃权');
    expect(state.cup.teamMatches[0].eliminated).toEqual([[accounts[0].user.id], [accounts[2].user.id]]);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('外观设置、返回导航、横移返回与悬浮底栏拖动', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const suffix = Date.now().toString(36);
  try {
    await register(page, `style_${suffix}`, '外观测试');
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-ui', 'miuix');
    // Edge is Chromium, so the floating dock wears the liquid glass by default.
    await expect(page.locator('.dock.glass')).toHaveCount(1);

    await tab(page, '设置');
    await page.getByRole('button', { name: /^外观/ }).click();
    await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeVisible();
    await page.getByRole('radiogroup', { name: '主题模式' }).getByRole('radio', { name: '深色' }).click();
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: resolve(screenshots, 'mobile-appearance-dark.png') });
    await page.getByRole('switch', { name: /启用 Monet 颜色/ }).click();
    await page.getByRole('radiogroup', { name: '主题色' }).getByRole('radio', { name: '紫', exact: true }).click();
    await expect(page.getByRole('radiogroup', { name: '主题色' }).getByRole('radio', { name: '紫', exact: true })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radiogroup', { name: '界面风格' }).getByRole('radio', { name: /Material/ }).click();
    await expect(root).toHaveAttribute('data-ui', 'material');
    await assertNoOverflow(page);
    await page.screenshot({ path: resolve(screenshots, 'mobile-appearance-material.png') });

    // Browser back closes the pushed page and keeps the tab it came from.
    await page.goBack();
    await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeHidden();
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();

    // A touch drag toward the reading end pops a pushed page, as the FlClash drag-back route does.
    await page.getByRole('button', { name: /^外观/ }).click();
    await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeVisible();
    // A drag that starts while the page is still sliding in is ignored, as on a phone.
    await page.waitForFunction(() => !document.querySelector('.layer.moving'));
    await page.evaluate(async () => {
      const stack = document.querySelector('.stack')!;
      const target = [...document.querySelectorAll<HTMLElement>('.layer')].at(-1)!.querySelector('.content') as HTMLElement;
      const fire = (type: string, x: number) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: 420, isPrimary: true }));
      fire('pointerdown', 60);
      for (let x = 70; x <= 330; x += 26) { fire('pointermove', x); await new Promise(r => requestAnimationFrame(r)); }
      stack.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: 330, clientY: 420 }));
    });
    await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeHidden();
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();

    // Dragging the floating dock's lens from one destination to the other selects where it is let go.
    await page.getByRole('button', { name: /^外观/ }).click();
    await page.getByRole('radiogroup', { name: '界面风格' }).getByRole('radio', { name: /Miuix/ }).click();
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('.layer.moving'));
    const dock = page.locator('.dock');
    const box = (await dock.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2);
    await page.mouse.down();
    for (let step = 1; step <= 8; step += 1) await page.mouse.move(box.x + box.width * (0.75 - step * 0.06), box.y + box.height / 2);
    await page.mouse.up();
    await expect(page.getByRole('heading', { name: '我的赛事', exact: true })).toBeVisible();

    await tab(page, '设置');
    await page.getByRole('button', { name: /^外观/ }).click();
    await page.getByRole('radiogroup', { name: '底栏样式' }).getByRole('radio', { name: '固定底栏' }).click();
    await page.goBack();
    await expect(page.locator('.dock')).toHaveCount(0);
    await expect(page.locator('nav.navbar')).toHaveCount(1);
    await assertNoOverflow(page);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('电脑版：侧边栏、双栏、右侧抽屉、Esc 关闭、居中对话框与布局切换', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const suffix = Date.now().toString(36);
  try {
    await register(page, `desk_${suffix}`, '电脑版测试');
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-layout', 'desktop');
    // Destinations stand in a sidebar instead of the phone's dock or bottom bar.
    await expect(visible(page, 'nav.sidebar')).toHaveCount(1);
    await expect(page.locator('.dock')).toHaveCount(0);
    // Joining and creating stand in a side column beside the event list, at the top of the page.
    await expect(page.getByRole('heading', { name: '加入赛事', exact: true })).toBeVisible();
    await page.waitForFunction(() => !document.querySelector('.layer.moving'));
    // A stylesheet the host refused is fetched again (index.html), so wait for the settled layout.
    const columns = async () => {
      const list = (await page.getByRole('heading', { name: '全部赛事', exact: true }).boundingBox())!;
      const join = (await page.getByRole('heading', { name: '加入赛事', exact: true }).boundingBox())!;
      return join.x - list.x > 500 && join.y < 400;
    };
    await expect.poll(columns).toBe(true);
    await assertNoOverflow(page);
    await page.screenshot({ path: resolve(screenshots, 'desktop-home.png') });

    // A secondary page opens as a drawer over the list, which stays in view; Esc and the scrim both close it.
    await page.getByRole('button', { name: /^创建赛事/ }).click();
    const drawer = page.locator('.layer.drawer.current');
    await expect(drawer.getByRole('heading', { name: '创建赛事', exact: true })).toBeVisible();
    const drawerBox = (await drawer.boundingBox())!;
    expect(drawerBox.x).toBeGreaterThan(700);
    expect(drawerBox.width).toBeLessThanOrEqual(641);
    await page.waitForFunction(() => !document.querySelector('.layer.moving'));
    await page.keyboard.press('Escape');
    await expect(page.locator('.layer.drawer')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '我的赛事', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^创建赛事/ }).click();
    await page.waitForFunction(() => !document.querySelector('.layer.moving'));
    await page.mouse.click(200, 450);
    await expect(page.locator('.layer.drawer')).toHaveCount(0);

    await page.getByRole('button', { name: /^创建赛事/ }).click();
    await choose(page, page, /^参赛单位/, '团队');
    await page.getByLabel('赛事名称', { exact: true }).fill('电脑版测试赛');
    await page.getByLabel('开赛倒计时（秒）', { exact: true }).fill('3');
    await page.getByRole('button', { name: '创建赛事房间', exact: true }).click();
    // The event replaces the drawer as a full page with its own sidebar, which leads back to the list.
    const eventSidebar = visible(page, 'nav.sidebar');
    await expect(eventSidebar.getByRole('button', { name: '队伍', exact: true })).toBeVisible();
    await expect(eventSidebar).toContainText('电脑版测试赛');
    await expect(page.locator('.layer.drawer')).toHaveCount(0);
    for (const name of ['队伍', '赛程', '房主', '对局']) {
      await tab(page, name);
      await assertNoOverflow(page);
    }
    await page.screenshot({ path: resolve(screenshots, 'desktop-event.png') });

    // Confirmations sit in the middle of the window.
    await tab(page, '房主');
    await visible(page, 'button.cell').filter({ hasText: '退出登录' }).click();
    const dialog = page.getByRole('dialog', { name: '退出登录？' });
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(400);
    const dialogBox = (await dialog.boundingBox())!;
    expect(Math.abs(dialogBox.x + dialogBox.width / 2 - 720)).toBeLessThan(40);
    expect(Math.abs(dialogBox.y + dialogBox.height / 2 - 450)).toBeLessThan(120);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // 手机版 brings back the dock on the same window; 自动 returns to the sidebar.
    await page.getByRole('button', { name: /^外观/ }).filter({ visible: true }).click();
    await page.getByRole('radiogroup', { name: '布局' }).getByRole('radio', { name: '手机版' }).click();
    await expect(root).toHaveAttribute('data-layout', 'phone');
    await page.goBack();
    await expect(visible(page, '.dock')).toHaveCount(1);
    await expect(visible(page, 'nav.sidebar')).toHaveCount(0);
    await assertNoOverflow(page);
    await page.getByRole('button', { name: /^外观/ }).filter({ visible: true }).click();
    await page.getByRole('radiogroup', { name: '布局' }).getByRole('radio', { name: '自动' }).click();
    await expect(root).toHaveAttribute('data-layout', 'desktop');
    await page.keyboard.press('Escape');
    await expect(page.locator('.layer.drawer')).toHaveCount(0);

    await visible(page, 'nav.sidebar').getByRole('button', { name: '切换赛事', exact: true }).click();
    await expect(page.getByRole('heading', { name: '我的赛事', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^电脑版测试赛/ })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('个人模拟支持胜负路线、撤销、切换屏幕和正式结果刷新，始终不提交赛果', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await register(page, `sim_${Date.now().toString(36)}`, '赛程裁判');
  const created = await api(page, '/events', { name: '模拟对阵测试赛', format: 'tournament', tournament: {
    entrantType: 'solo', schedule: 'single', matchMode: 'manual', thirdPlace: true,
  } });
  const id = created.event.id;
  for (const name of ['甲队', '乙队', '丙队', '丁队']) await apiAction(page, id, 'tournament-add-participant', { name });
  const state = await apiAction(page, id, 'start-event');
  await page.evaluate(id => localStorage.setItem('hys-event', id), id);
  const actions: string[] = [];
  page.on('request', req => { if (req.method() === 'POST' && req.url().endsWith('/actions')) actions.push(req.url()); });
  const open = async () => {
    await hostRetry(() => page.reload());
    await tab(page, '赛程');
    await page.getByRole('radio', { name: '模拟对阵' }).click();
  };
  await open();
  const panel = page.locator('.sim .panel');
  await expect(panel).toContainText('可能遇到 丙队、丁队');
  await expect(panel).toContainText('M3 · 季军赛');
  await expect(page.locator('.sim .choice.chosen')).toHaveCount(0);
  await page.getByRole('button', { name: '模拟 M1 甲队 获胜' }).click();
  await page.getByRole('button', { name: '模拟 M2 丁队 获胜' }).click();
  await expect(panel.locator('.rival')).toContainText('对阵 丁队');
  await page.getByRole('button', { name: '随机补齐' }).click();
  await expect(panel).toContainText('模拟冠军');
  await assertNoOverflow(page);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.sim .choice.chosen')).toHaveCount(2);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open();
  await expect(panel.locator('.rival')).toContainText('对阵 丁队');
  await assertNoOverflow(page);
  expect(actions).toEqual([]);
  const official = await api(page, `/events/${id}`);
  expect(official.version).toBe(state.version);
  const m1 = official.cup.teamMatches[0];
  await apiAction(page, id, 'cup-record-result', { teamMatchId: m1.id, scores: [0, 1], expectedTeamIds: m1.teams });
  await open();
  await expect(panel.locator('.rival')).toContainText('季军赛');
  await expect(panel.locator('.rival')).toContainText('对阵 丙队');
  await expect(page.locator('.sim .choice.chosen')).toHaveCount(1);
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(page.locator('.sim .choice.chosen')).toHaveCount(0);
  await page.getByRole('radio', { name: '对战顺序' }).click();
  await page.getByLabel('搜索赛程').fill('M1');
  await expect(page.locator('.sequence .line')).toHaveCount(1);
  await expect(page.locator('.sequence .line')).toContainText('0 : 1');
});

test('窄屏赛程完整显示 64 人双败及 16 人单败季军场次', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const bracket = page.locator('.bracket');
  const tiles = bracket.locator('.cup-bracket-row');
  const picker = page.getByLabel('查看签表轮次', { exact: true });

  async function openBracket(schedule: 'single' | 'double', entrants: number) {
    let state = await api(page, '/events', { name: `${entrants} 人赛程测试`, format: 'tournament', tournament: {
      entrantType: 'solo', matchMode: 'manual', schedule, thirdPlace: schedule === 'single', bpEnabled: false,
    } });
    const path = `/events/${state.event.id}/actions`;
    for (let i = 1; i <= entrants; i += 1) {
      state = await api(page, path, { type: 'tournament-add-participant', version: state.version,
        name: i === 1 ? 'A'.repeat(39) : `赛程选手 ${i}` });
    }
    state = await api(page, path, { type: 'start-event', version: state.version });
    await page.evaluate(id => localStorage.setItem('hys-event', id), state.event.id);
    await hostRetry(() => page.reload());
    await tab(page, '赛程');
    await expect(page.getByRole('radio', { name: '对战顺序' })).toHaveAttribute('aria-checked', 'true');
    await assertNoOverflow(page);
    await page.getByRole('radio', { name: '晋级签表' }).click();
  }

  try {
    await register(page, `board_${Date.now().toString(36)}`, '赛程测试裁判');
    await openBracket('double', 64);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(tiles).toHaveCount(127);
      await expect(bracket.locator('.round')).toHaveCount(17);
      expect(await tiles.evaluateAll(items => items.every(item => {
        const box = item.getBoundingClientRect();
        return box.left >= 0 && box.right <= window.innerWidth + 1;
      }))).toBe(true);
      expect(await bracket.locator('.rounds').evaluateAll(groups => groups.every(group => group.scrollWidth <= group.clientWidth + 1))).toBe(true);
    }
    await page.locator('summary').filter({ hasText: '线下录分' }).click();
    await expect(page.getByRole('button', { name: /录入 M\d+ 比分/ })).toHaveCount(4);
    await page.getByRole('button', { name: '查看其余 28 场录分', exact: true }).click();
    await expect(page.getByRole('button', { name: /录入 M\d+ 比分/ })).toHaveCount(32);
    await page.getByRole('button', { name: '收起录分场次', exact: true }).click();
    await picker.selectOption('lower:10');
    await expect(tiles).toHaveCount(1);
    await picker.selectOption('final:0');
    await expect(tiles).toHaveCount(2);
    await picker.selectOption('');
    await page.evaluate(() => document.documentElement.style.setProperty('--safe-bottom', '34px'));
    const last = tiles.last();
    expect(await last.evaluate(item => {
      const scroll = item.closest('.scroll')!;
      scroll.scrollTop = scroll.scrollHeight;
      const box = item.getBoundingClientRect();
      return box.bottom <= window.innerHeight - 34
        && item.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    })).toBe(true);
    await last.click();
    await expect(page.getByRole('heading', { name: 'M127 · 重置决赛', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '返回', exact: true }).click();

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'desktop');
    await expect(picker).toHaveCount(0);
    expect(await bracket.locator('.rounds').first().evaluate(group => {
      group.scrollLeft = group.scrollWidth;
      return getComputedStyle(group).display === 'flex' && group.scrollLeft > 0;
    })).toBe(true);

    await page.setViewportSize({ width: 320, height: 844 });
    await openBracket('single', 16);
    await expect(tiles).toHaveCount(16);
    await picker.selectOption('final:0');
    await expect(tiles).toHaveCount(2);
    await tiles.filter({ hasText: '季军赛' }).click();
    await expect(page.getByRole('heading', { name: 'M15 · 季军赛', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('裁判处理锁定顺序、BP 事故和外部补赛并回填正式结果', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const suffix = Date.now().toString(36);
  await register(page, `rulings_${suffix}`, '异常流程裁判');
  let state = await api(page, '/events', { name: '异常处理联测', format: 'tournament', tournament: {
    entrantType: 'team', schedule: 'single', matchMode: 'naruto', rosterSize: 1, lineupSize: 1,
  } });
  const eventId = state.event.id;
  const entrants = [];
  for (const side of ['甲', '乙']) {
    const account = await api(page, '/auth/register', { username: `rulings_${entrants.length}_${suffix}`, displayName: `${side}队选手`,
      password, registrationCode: 'Browser-only-register' }, '');
    entrants.push(account);
    await api(page, '/events/join', { code: state.event.joinCode }, account.token);
    await apiAction(page, eventId, 'cup-save-team', { name: `${side}队`, captainId: account.user.id, playerIds: [account.user.id], seed: entrants.length });
  }
  await apiAction(page, eventId, 'bp-confirm-pool');
  state = await apiAction(page, eventId, 'start-event');
  const teamMatchId = state.cup.currentTeamMatchId;
  const teams = state.cup.teams;
  const submitOrders = async () => {
    for (const team of teams) state = await apiAction(page, eventId, 'cup-submit-order', { teamMatchId, teamId: team.id,
      playerIds: team.playerIds, reason: '双方队长确认代录排序' });
  };
  async function openRulings() {
    await hostRetry(() => page.reload());
    await tab(page, '裁判');
    await page.getByRole('button', { name: /^异常处理与判罚/ }).click();
  }

  await submitOrders();
  const original = state.round.id;
  await page.evaluate(id => localStorage.setItem('hys-event', id), eventId);
  await openRulings();
  const orderForm = page.getByRole('region', { name: '重交出场顺序' });
  await orderForm.getByLabel('重交出场顺序的理由', { exact: true }).fill('双方确认首次锁定的顺序有误');
  await orderForm.getByRole('checkbox').check();
  state = await clickSuccess(page, '确认重新开放出场顺序');
  expect(state.round).toBeNull();
  expect(state.cup.teamMatches[0]).toMatchObject({ status: 'lineups', orders: {} });
  await submitOrders();
  expect(state.round.id).not.toBe(original);

  for (const account of entrants) state = await apiAction(page, eventId, 'ready', {}, account.token);
  const interruptedBp = state.round.id;
  await openRulings();
  const bpForm = page.getByRole('region', { name: 'BP 事故处理' });
  await bpForm.getByRole('button', { name: /^BP 处理方式/ }).click();
  await expect(page.getByRole('option', { name: /^沿用原 BP/ })).toBeDisabled();
  await page.getByRole('option', { name: /^重新 BP/ }).click();
  await bpForm.getByLabel('BP 事故说明与依据', { exact: true }).fill('双方确认 BP 发生操作事故');
  await bpForm.getByRole('checkbox').check();
  state = await clickSuccess(page, '确认本小局 BP 事故重赛');
  expect(state.round).toMatchObject({ replayOf: interruptedBp, status: 'waiting_ready' });

  await page.getByRole('button', { name: /^打开 M1 场次详情/ }).click();
  await page.getByRole('button', { name: '转外部补赛', exact: true }).click();
  const transfer = page.getByRole('dialog', { name: 'M1 转外部补赛' });
  await transfer.getByLabel('外部场次来源', { exact: true }).fill('备用赛事 · M1');
  await transfer.getByLabel('转出原因', { exact: true }).fill('请根据裁判安排到备用房间完成');
  await transfer.getByRole('checkbox').check();
  state = await clickSuccess(page, '确认转出');
  expect(state.cup.teamMatches[0].status).toBe('external');
  expect(state.round).toBeNull();
  await expect(page.getByText('备用赛事 · M1', { exact: true })).toBeVisible();
  await expect(page.getByText('出场顺序重交前中断', { exact: true })).toBeVisible();
  await expect(page.getByText('外部补赛前中断', { exact: true })).toBeVisible();

  const playerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const player = await playerContext.newPage();
    await player.goto('/');
    await player.evaluate(({ token, eventId }) => { localStorage.setItem('hys-token', token); localStorage.setItem('hys-event', eventId); },
      { token: entrants[0].token, eventId });
    await hostRetry(() => player.reload());
    await expect(player.getByText('M1 已转外部补赛', { exact: true })).toBeVisible();
    await player.getByRole('button', { name: '查看补赛场次', exact: true }).click();
    await expect(player.getByRole('heading', { name: 'M1 · 总决赛', exact: true })).toBeVisible();
    await expect(player.getByRole('main').getByText('备用赛事 · M1', { exact: true })).toBeVisible();
  } finally {
    await playerContext.close();
  }

  await page.getByLabel('甲队 比分', { exact: true }).fill('1');
  await page.getByLabel('乙队 比分', { exact: true }).fill('0');
  await expect(page.getByRole('button', { name: '确认回填赛果', exact: true })).toBeDisabled();
  await page.getByLabel('外部赛果依据', { exact: true }).fill('备用房间裁判和双方截图核对一致');
  state = await clickSuccess(page, '确认回填赛果');
  expect(state.cup.teamMatches[0]).toMatchObject({ status: 'complete', reportedScores: [1, 0], winnerId: teams[0].id });
  expect(state.event.status).toBe('finished');
  await expect(page.getByText('备用房间裁判和双方截图核对一致', { exact: true })).toBeVisible();
});

test('同一赛事分场认领，裁判修改开场时间后选手自动看到', async ({ browser }) => {
  const { setupRooms } = await import('./parallel-fixture.mjs');
  const f = await setupRooms({ count: 8, size: 1, bpEnabled: false, referees: ['referee','third'], staticDir: resolve('dist') });
  const contexts = await Promise.all([1366,320,390].map(width => browser.newContext({ viewport: { width, height: 830 }, timezoneId: 'UTC' })));
  try {
    await f.act(f.A,'host','start-event');
    const [host, third, player] = await Promise.all(contexts.map(async (context,i) => {
      const page = await context.newPage();
      await page.addInitScript(([id, account]) => {
        localStorage.setItem('hys-event',id);
        localStorage.setItem('hys-token',account);
      },[f.A, ['host','third','p1-1'][i]]);
      await page.goto(f.base);
      return page;
    }));
    await Promise.all([tab(host,'裁判'),tab(third,'裁判'),tab(player,'赛程')]);
    await Promise.all([host.getByRole('button',{ name:/认领并进入 A 场 M1/ }).click(),
      third.getByRole('button',{ name:/认领并进入 C 场 M3/ }).click()]);
    await expect(third.getByText('我执裁 C 场 M3',{exact:true})).toBeVisible();
    await expect(host.getByText('我执裁 A 场 M1',{exact:true})).toBeVisible();
    await tab(host,'赛程');
    await host.getByRole('button',{name:/设置比赛时间/}).click();
    const inputs = visible(host,'input[type=datetime-local]');
    await expect(inputs).toHaveCount(8);
    for (let i = 0; i < 8; i++) await inputs.nth(i).fill('2030-12-20T' + (13+i) + ':00');
    await clickSuccess(host,/保存时间/);
    await expect(player.locator('.sequence')).toContainText('16:00');
    await expect(player.getByRole('button',{name:/修改比赛时间/})).toHaveCount(0);
    await tab(third,'赛程');
    await third.getByRole('button',{name:/修改比赛时间/}).click();
    await third.getByLabel('M4 预计开赛时间（北京时间）',{exact:true}).fill('2030-12-20T15:30');
    await clickSuccess(third,/保存时间/);
    await expect(player.locator('.sequence')).toContainText('15:30');
    await expect(player.locator('.sequence')).not.toContainText('16:00');
    await assertNoOverflow(third);
    await assertNoOverflow(player);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
    await f.close();
  }
});
