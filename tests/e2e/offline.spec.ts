import { expect, test } from '@playwright/test';

test('the installed app can reload at the Pages path while offline', async ({ page, context }) => {
  await page.goto('./');
  const keyboard = page.getByRole('group', { name: /^Piano keys/ });
  await expect(keyboard).toBeVisible();

  const manifest = await page.locator('link[rel="manifest"]').evaluate(async (link: HTMLLinkElement) => {
    const response = await fetch(link.href);
    const data = await response.json();
    return {
      display: data.display,
      startUrl: new URL(data.start_url, response.url).href,
      scope: new URL(data.scope, response.url).href,
      icons: data.icons.map((icon: { sizes: string }) => icon.sizes),
    };
  });
  expect(manifest).toMatchObject({
    display: 'standalone',
    startUrl: page.url(),
    scope: page.url(),
    icons: ['192x192', '512x512'],
  });

  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(keyboard).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const response = await fetch('soundfonts/demo-lite/manifest.json');
    return response.ok && (await response.json()).presets.length > 0;
  })).toBe(true);
  const fonts = await page.evaluate(async () => {
    const [inter, jetbrainsMono] = await Promise.all([
      document.fonts.load('14px Inter'),
      document.fonts.load('14px "JetBrains Mono"'),
    ]);
    return [inter.length, jetbrainsMono.length];
  });
  expect(fonts).toEqual([1, 1]);
});
