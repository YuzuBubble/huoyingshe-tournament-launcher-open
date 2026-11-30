import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const invitation = (key: string) => `888:/火影忍者#【观战浏览器合成测试-${key}】,复制链接打开游戏,和我切磋吧`;
const card = (page: Page) => page.locator('.spectator-card').filter({ visible: true });

test('裁判确认入席后第三人可复制观战码，选手无观战入口，撤销与结束及时收回', async ({ browser, request, baseURL }) => {
  const api = async (path: string, token = '', body?: object, expected = 200) => {
    const response = await request.fetch(`/api${path}`, {
      method: body ? 'POST' : 'GET', headers: token ? { Authorization: `Bearer ${token}` } : {},
      ...(body ? { data: body } : {}),
    });
    expect(response.status(), await response.text()).toBe(expected);
    return response.json();
  };
  const account = (username: string) => api('/auth/register', '', {
    username, displayName: username, password: 'Spectator-test-2026', registrationCode: 'Spectator-only-register',
  }, 201);
  const owner = await account('watch_owner');
  const referee = await account('watch_referee');
  const players = await Promise.all(['watch_a', 'watch_b', 'watch_c'].map(account));
  let state = await api('/events', owner.token, { name: '隔离观战测试', format: 'single_elimination', bestOf: 3, countdownSeconds: 0 }, 201);
  const id = state.event.id;
  const get = (token = referee.token) => api(`/events/${id}`, token);
  const act = async (type: string, payload = {}, token = referee.token, expected = 200) => {
    const current = await get(token);
    return api(`/events/${id}/actions`, token, { type, version: current.version, roundId: current.round?.id, ...payload }, expected);
  };
  for (const player of players) await api('/events/join', player.token, { code: state.event.joinCode });
  await api('/events/join', referee.token, { code: state.event.refereeCode });
  state = await act('start-event');
  const observer = players.find(player => !state.currentMatch.players.includes(player.user.id))!;
  const combatants = players.filter(player => state.currentMatch.players.includes(player.user.id));
  for (const player of combatants) await act('ready', {}, player.token);
  await act('submit-invite', { text: invitation('first'), ageSeconds: 0 });

  const contexts = await Promise.all([referee, observer, combatants[0]].map(async account => {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await context.addInitScript(({ token, id }) => {
      localStorage.setItem('hys-token', token); localStorage.setItem('hys-event', id);
    }, { token: account.token, id });
    return context;
  }));
  try {
    const [judge, spectator, participant] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([judge, spectator, participant].map(page => page.goto('/')));
    await expect(spectator.getByRole('heading', { name: '对局', exact: true })).toBeVisible();
    await expect(card(spectator)).toHaveCount(0);
    await expect(card(participant)).toHaveCount(0);
    await expect(spectator.getByText(invitation('first'), { exact: true })).toHaveCount(0);
    await act('request-spectator-invite', {}, observer.token, 403);

    // Use the real referee control to open admission; its result must reach a distinct participant context.
    await judge.getByRole('navigation').getByRole('button', { name: '裁判', exact: true }).click();
    await judge.getByRole('button', { name: '确认双方身份正确且已入席', exact: true }).click();
    await expect(card(spectator)).toBeVisible();
    await expect(card(spectator).locator('.raw')).toHaveText(invitation('first'));
    await expect(card(participant)).toHaveCount(0);
    await card(spectator).getByRole('button', { name: '复制观战邀请码', exact: true }).click();
    await expect(card(spectator).getByRole('status')).toContainText('已复制');
    expect(await spectator.evaluate(() => navigator.clipboard.readText())).toBe(invitation('first'));
    await expect(card(judge).getByRole('button', { name: /秒后可重新取码/ })).toBeDisabled();
    mkdirSync('artifacts/private/spectator-ui', { recursive: true });
    await spectator.screenshot({ path: 'artifacts/private/spectator-ui/member-can-watch.png' });

    await judge.getByRole('button', { name: '选手离席，撤销入席确认及观战入口', exact: true }).click();
    await expect(card(spectator)).toHaveCount(0);
    await expect(card(judge)).toHaveCount(0);
    await spectator.reload();
    await expect(card(spectator)).toHaveCount(0);

    await judge.getByRole('button', { name: '确认双方身份正确且已入席', exact: true }).click();
    await expect(card(spectator)).toBeVisible();
    await expect(card(spectator).getByRole('button', { name: '复制观战邀请码', exact: true })).toHaveCount(0);
    await judge.getByRole('button', { name: '我已在游戏中手动开始', exact: true }).click();
    await expect(card(judge).getByText(/切磋开始后不自动点击取码/)).toBeVisible();
    await expect(card(judge).getByRole('button', { name: /请求房主获取观战码|秒后可重新取码/ })).toHaveCount(0);
    await act('request-spectator-invite', {}, referee.token, 409);

    // During battle only the explicit manual path can publish a fresh invitation; no automated ADB click.
    await card(judge).getByRole('button', { name: '手动提交观战码', exact: true }).click();
    await card(judge).getByLabel('完整观战邀请码', { exact: true }).fill(invitation('playing'));
    await card(judge).getByLabel('观战码距首次复制（秒）', { exact: true }).fill('0');
    await card(judge).getByRole('button', { name: '发布给房间成员', exact: true }).click();
    await expect(card(spectator).locator('.raw')).toHaveText(invitation('playing'));
    await card(spectator).getByRole('button', { name: '复制观战邀请码', exact: true }).click();
    await expect(card(spectator).getByRole('status')).toContainText('已复制');
    expect(await spectator.evaluate(() => navigator.clipboard.readText())).toBe(invitation('playing'));
    await expect(card(participant)).toHaveCount(0);

    await judge.getByRole('button', { name: '确认本局比赛已结束', exact: true }).click();
    await expect(card(spectator)).toHaveCount(0);
    await expect(card(judge)).toHaveCount(0);
    await spectator.reload();
    await expect(card(spectator)).toHaveCount(0);
    await act('submit-spectator-invite', { text: invitation('too-late'), ageSeconds: 0 }, referee.token, 409);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
