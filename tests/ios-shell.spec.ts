import { test, expect, devices, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const password = 'IOS-shell-test-2026';
const screenshots = resolve('artifacts/private/ios-web');
const visibleGuide = (page: Page) => page.locator('.web-app-guide').filter({ visible: true });

async function login(page: Page) {
  const username = `ios_shell_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const account = await page.request.post('/api/auth/register', {
    data: { username, displayName: 'iPhone 网页测试选手', password, registrationCode: 'Browser-only-register' },
  });
  expect(account.ok(), await account.text()).toBe(true);
  // Account creation is setup only; authentication is exercised through the actual sign-in form.
  await page.getByLabel('账号', { exact: true }).fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '我的赛事', exact: true })).toBeVisible();
  await expect(page.getByText('服务器已连接', { exact: true }).filter({ visible: true })).toBeVisible();
}

async function settings(page: Page) {
  await page.getByRole('navigation', { name: '主页', exact: true }).getByRole('button', { name: '设置', exact: true }).click();
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1
    && [...document.querySelectorAll<HTMLElement>('.scroll')]
      .filter(element => getComputedStyle(element).visibility !== 'hidden')
      .every(element => element.scrollWidth <= element.clientWidth + 1))).toBe(true);
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  mkdirSync(screenshots, { recursive: true });
  await page.screenshot({ path: resolve(screenshots, `${info.project.name}-${name}.png`) });
}

test('iPhone 网页可登录，主屏幕资源可读取，窄屏页面不横向溢出', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
  await expect(visibleGuide(page)).toContainText('添加到 iPhone 主屏幕');
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
  await noOverflow(page);
  await screenshot(page, info, 'login');

  const manifestResponse = await page.request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('/');
  const icons = manifest.icons.filter((icon: { type: string }) => icon.type === 'image/png');
  expect(icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(appleIcon).toBeTruthy();
  for (const icon of [...icons, { src: appleIcon!, sizes: '180x180' }]) {
    const response = await page.request.get(icon.src);
    expect(response.ok(), icon.src).toBe(true);
    expect(response.headers()['content-type']).toContain('image/png');
    const body = await response.body();
    expect(body.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const [width, height] = icon.sizes.split('x').map(Number);
    expect(body.readUInt32BE(16)).toBe(width);
    expect(body.readUInt32BE(20)).toBe(height);
  }

  await login(page);
  await noOverflow(page);
  await screenshot(page, info, 'events');
});

test('安装提示关闭后刷新保持关闭，登录后仍可在设置查看使用说明', async ({ page }, info) => {
  await page.goto('/');
  await expect(visibleGuide(page)).toContainText('作为网页 App 打开');
  await visibleGuide(page).getByRole('button', { name: '关闭提示', exact: true }).click();
  await expect(visibleGuide(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
  await expect(visibleGuide(page)).toHaveCount(0);
  await login(page);
  await expect(visibleGuide(page)).toHaveCount(0);
  await settings(page);
  await expect(visibleGuide(page)).toContainText('添加到 iPhone 主屏幕');
  await expect(visibleGuide(page)).toContainText('手动打开火影忍者手游');
  await noOverflow(page);
  await screenshot(page, info, 'settings-help');
});

test('内置浏览器建议用 Safari；模拟主屏幕模式显示已安装说明', async ({ browser, baseURL }, info) => {
  // These are UA/standalone simulations, not evidence of a real iPhone installation or game handoff.
  const device = devices['iPhone 13'];
  const embedded = await browser.newContext({ ...device, baseURL, userAgent: `${device.userAgent} MicroMessenger/8.0` });
  const standalone = await browser.newContext({ ...device, baseURL });
  try {
    const embeddedPage = await embedded.newPage();
    await embeddedPage.goto('/');
    await expect(visibleGuide(embeddedPage)).toContainText('请用 Safari 打开');
    await expect(visibleGuide(embeddedPage)).toContainText('当前是微信或 QQ 内置浏览器');
    await noOverflow(embeddedPage);
    await screenshot(embeddedPage, info, 'embedded-browser-simulation');

    await standalone.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true }));
    const standalonePage = await standalone.newPage();
    await standalonePage.goto('/');
    await expect(standalonePage.getByRole('button', { name: '登录', exact: true })).toBeVisible();
    await expect(visibleGuide(standalonePage)).toHaveCount(0);
    await login(standalonePage);
    await expect(visibleGuide(standalonePage)).toHaveCount(0);
    await settings(standalonePage);
    await expect(visibleGuide(standalonePage)).toContainText('已从主屏幕打开');
    await expect(visibleGuide(standalonePage)).not.toContainText('添加到主屏幕');
    await noOverflow(standalonePage);
    await screenshot(standalonePage, info, 'standalone-simulation');
  } finally {
    await embedded.close();
    await standalone.close();
  }
});
