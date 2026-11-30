import { expect, test, type Page } from '@playwright/test';
import type { Snapshot } from '../src/types';

const raw = '888:/火影忍者#【仅浏览器回归测试，不可入房】,复制链接打开游戏,和我切磋吧';

function fixture(): Snapshot {
  const match = { id: 'match', stage: 1, index: 0, players: ['player', 'opponent'], scores: [0, 0], winnerId: null, status: 'active' };
  return {
    serverTime: Date.now(), version: 1, pollAfterMs: 30000,
    event: { id: 'ios-test', name: 'iPhone 入房流程回归', format: 'single_elimination', bestOf: 1, countdownSeconds: 0, status: 'active', paused: false, joinCode: 'TEST', ownerId: 'owner' },
    role: 'player', players: [{ id: 'player', name: '测试选手', seed: 1 }, { id: 'opponent', name: '对手', seed: 2 }],
    matches: [match], currentMatch: match,
    round: { id: 'round', number: 1, status: 'waiting_seated', ready: ['player', 'opponent'],
      invite: { raw, firstCopiedAt: Date.now(), expiresAt: Date.now() + 55000, version: 1 },
      seatedConfirmed: false, startedAt: null, endedAt: null, resultWinnerId: null, resultRecorded: false, clearConfirmed: false, startAt: null, lastError: null },
    controller: { deviceId: 'host', lastSeen: Date.now(), online: true, ready: true },
    audit: [], capabilities: { isStaff: false, isOwner: false, isCurrentPlayer: true }, standings: [],
  };
}

async function prepare(page: Page, mode: 'modern' | 'legacy' | 'denied' | 'manual' | 'real' = 'modern') {
  const state = fixture();
  let reads = 0;
  let beforeRead = () => {};
  await page.addInitScript(({ mode }) => {
    localStorage.setItem('hys-token', 'isolated-browser-token');
    localStorage.setItem('hys-event', 'ios-test');
    localStorage.removeItem('hys-server');
    const probe = { inClick: false, writes: [] as string[], started: 0 };
    Object.assign(window, { __inviteProbe: probe });
    // A deliberately stricter fake than Chromium's long transient activation: any await before write fails.
    document.addEventListener('click', () => { probe.inClick = true; }, true);
    document.addEventListener('click', () => { probe.inClick = false; });
    const check = () => {
      probe.started += 1;
      if (!probe.inClick || mode === 'denied') throw new DOMException('Clipboard denied', 'NotAllowedError');
    };
    const clipboard = mode === 'manual' ? undefined : {
      writeText: async (text: string) => { check(); probe.writes.push(text); },
      ...(mode !== 'legacy' ? { write: async (items: ClipboardItem[]) => {
        check();
        for (const item of items) probe.writes.push(await (await item.getType('text/plain')).text());
      } } : {}),
    };
    if (mode !== 'real') Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
  }, { mode });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/health') return route.fulfill({ json: { ok: true, registrationCodeRequired: true } });
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { id: 'player', username: 'ios_player', displayName: '测试选手' } } });
    if (url.pathname === '/api/events/ios-test') {
      reads += 1; beforeRead();
      return route.fulfill({ json: { ...state, serverTime: Date.now() } });
    }
    if (url.pathname === '/api/events') return route.fulfill({ json: { events: [] } });
    return route.fulfill({ status: 404, json: { error: 'Unexpected isolated test request' } });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: '复制邀请码', exact: true })).toBeEnabled();
  return { state, reads: () => reads, onRead: (fn: () => void) => { beforeRead = fn; } };
}

const copy = (page: Page) => page.getByRole('button', { name: '复制邀请码', exact: true });
const open = (page: Page) => page.getByTestId('web-invite-copied');
const written = (page: Page) => page.evaluate(() => (window as unknown as { __inviteProbe: { writes: string[] } }).__inviteProbe.writes);

test('浏览器原生剪贴板写入成功，Chromium 额外读回完整原文', async ({ page, context, browserName }, info) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await prepare(page, 'real');
  await copy(page).click();
  await expect(open(page)).toBeVisible();
  if (browserName === 'webkit') {
    // Windows WebKit accepted write() but denies readText() even in a click. The product only writes.
    info.annotations.push({ type: 'limitation', description: 'WebKit validates native write resolution only; host readback is denied. iPhone/game readback remains a physical-device test.' });
    return;
  }
  // Only the test harness reads clipboard. The shipped app never asks to read the player's clipboard.
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.textContent = '测试读取剪贴板';
    button.style.cssText = 'position:fixed;top:80px;left:10px;z-index:99999;padding:16px;background:white;color:black';
    button.addEventListener('click', async () => {
      try { Object.assign(window, { __realClipboardResult: await navigator.clipboard.readText() }); }
      catch (error) { Object.assign(window, { __realClipboardResult: String(error) }); }
    });
    document.body.append(button);
  });
  await page.getByRole('button', { name: '测试读取剪贴板', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __realClipboardResult?: string }).__realClipboardResult)).toBe(raw);
});

test('网页在用户点击内发起复制，服务器新鲜校验通过后才显示复制成功并提示手动打开', async ({ page }) => {
  const app = await prepare(page);
  const before = app.reads();
  await expect(open(page)).toHaveCount(0);
  await copy(page).click();
  await expect(open(page)).toContainText('手动打开火影忍者手游');
  await expect(page.locator('a[href^="tencentmsdk"]')).toHaveCount(0);
  expect(app.reads()).toBeGreaterThan(before);
  expect(await written(page)).toEqual([raw]);
  await expect(page.getByText(/iPhone 请复制后手动切回游戏/)).toBeVisible();
  // Returning from another app clears the local success mark; it does not claim that the user joined.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(open(page)).toHaveCount(0);
});

test('断网立即移除复制成功状态，恢复连接后需要重新复制', async ({ page }) => {
  const app = await prepare(page);
  await copy(page).click();
  await expect(open(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(open(page)).toHaveCount(0);
  await expect(copy(page)).toBeDisabled();
  const before = app.reads();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(copy(page)).toBeEnabled();
  expect(app.reads()).toBeGreaterThan(before);
  await expect(open(page)).toHaveCount(0);
  await copy(page).click();
  await expect(open(page)).toBeVisible();
  expect(await written(page)).toEqual([raw, raw]);
});

test('新鲜响应发现邀请码轮换时不复制旧码，下次点击才能复制新码', async ({ page }) => {
  const app = await prepare(page);
  app.onRead(() => { app.state.round!.invite!.raw = raw.replace('回归测试', '第二份回归测试'); app.state.round!.invite!.version = 2; });
  await copy(page).click();
  await expect(page.getByRole('alert')).toContainText('已变化');
  expect(await written(page)).toEqual([]);
  await expect(open(page)).toHaveCount(0);
  await copy(page).click();
  await expect(open(page)).toBeVisible();
  expect(await written(page)).toEqual([app.state.round!.invite!.raw]);
});

for (const reason of ['失去选手权限', '已开赛', '码不足十秒'] as const) {
  test(`请求期间${reason}时拒绝写入剪贴板`, async ({ page }) => {
    const app = await prepare(page);
    app.onRead(() => {
      if (reason === '失去选手权限') app.state.capabilities.isCurrentPlayer = false;
      if (reason === '已开赛') app.state.round!.startedAt = Date.now();
      if (reason === '码不足十秒') app.state.round!.invite!.expiresAt = Date.now() + 6000;
    });
    await copy(page).click();
    await expect(page.getByRole('alert')).toContainText('已变化');
    expect(await written(page)).toEqual([]);
    await expect(open(page)).toHaveCount(0);
    if (reason !== '失去选手权限') await expect(copy(page)).toBeDisabled();
  });
}

test('拒绝剪贴板权限会显示手动复制说明，不显示成功或复制成功标记', async ({ page }) => {
  await prepare(page, 'denied');
  await copy(page).click();
  await expect(page.getByRole('alert')).toContainText('浏览器未允许复制');
  await expect(page.getByText('自动复制未完成。可重试，或长按上方完整邀请码复制后手动打开游戏。')).toBeVisible();
  await expect(open(page)).toHaveCount(0);
  expect(await written(page)).toEqual([]);
});

test('只有 writeText 的浏览器先核验再显式确认复制，仍保留点击手势', async ({ page }) => {
  await prepare(page, 'legacy');
  await copy(page).click();
  const confirm = page.getByRole('button', { name: '确认复制邀请码', exact: true });
  await expect(confirm).toBeEnabled();
  expect(await written(page)).toEqual([]);
  await confirm.click();
  await expect(open(page)).toBeVisible();
  expect(await written(page)).toEqual([raw]);
});

test('不支持剪贴板时保留可选择的原文及手动打开说明', async ({ page }) => {
  await prepare(page, 'manual');
  await copy(page).click();
  await expect(page.getByText('浏览器不支持自动复制，请长按上方完整邀请码复制，再手动打开游戏。')).toBeVisible();
  await expect(page.locator('.invite-text')).toHaveText(raw);
  await expect(open(page)).toHaveCount(0);
});
