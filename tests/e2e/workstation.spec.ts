import { expect, test } from '@playwright/test';

test('desktop editor and MIDI controls remain reachable', async ({ page }) => {
  for (const width of [1280, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Keyboard' })).toBeInViewport();
    await page.getByRole('tab', { name: 'Oscillators' }).click();
    const editor = page.getByRole('tabpanel', { name: 'Oscillators' });
    const dimensions = await editor.evaluate((panel) => {
      const scrollRegion = [panel, ...panel.querySelectorAll<HTMLElement>('*')].find((item) =>
        /auto|scroll/.test(getComputedStyle(item).overflowY) && item.scrollHeight > item.clientHeight,
      );
      if (!scrollRegion) return { clipped: panel.scrollHeight > panel.clientHeight + 1, canScroll: false };
      scrollRegion.scrollTop = scrollRegion.scrollHeight;
      return { clipped: false, canScroll: scrollRegion.scrollTop > 0 };
    });
    expect(dimensions.clipped).toBe(false);
    if (width === 1440) expect(dimensions.canScroll).toBe(true);
    await expect(page.getByRole('button', { name: /^connect$/i })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  }
});

test.describe('mobile performance', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('offers presets, pads and a scrollable keyboard before opening the editor', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('combobox', { name: 'Play a preset' })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Kick', exact: true })).toBeInViewport();
    await expect(page.getByRole('group', { name: /^Piano keys/ })).toBeInViewport();
    await expect(page.getByRole('tablist')).toBeHidden();
    const range = page.getByRole('slider', { name: 'Key range' });
    await range.fill('350');
    await expect.poll(() => page.locator('.keyboard-scroll').evaluate((node) => node.scrollLeft)).toBeGreaterThan(200);
    await page.getByRole('button', { name: 'Open Sound Editor' }).tap();
    await expect(page.getByRole('tablist')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });
});

test('keyboard respects shortcuts, independent release and Hold', async ({ page }) => {
  await page.goto('./');
  const key = page.locator('.keyboard-key').first();
  const meter = page.getByRole('region', { name: 'Output level meter' });
  const velocity = page.getByRole('slider', { name: 'Velocity' });
  await velocity.focus();
  await page.keyboard.down('z');
  await expect(key).toHaveClass(/is-active/);
  await expect.poll(async () => Number(await meter.getAttribute('data-active-voices'))).toBeGreaterThan(0);
  await page.keyboard.up('z');
  await expect(key).not.toHaveClass(/is-active/);

  const shortcutWasAllowed = await velocity.evaluate((node) => node.dispatchEvent(new KeyboardEvent('keydown', {
    code: 'KeyZ', key: 'z', ctrlKey: true, bubbles: true, cancelable: true,
  })));
  expect(shortcutWasAllowed).toBe(true);
  await expect(key).not.toHaveClass(/is-active/);

  const hold = page.getByRole('button', { name: 'Hold', exact: true });
  await hold.click();
  await page.keyboard.press('z');
  await expect(key).toHaveClass(/is-active/);
  await hold.click();
  await expect(key).not.toHaveClass(/is-active/);

  await page.keyboard.down('z');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(key).not.toHaveClass(/is-active/);
  await expect(meter).toHaveAttribute('data-active-voices', '0');
  await page.keyboard.up('z');
});

test('pointer glissando moves between piano keys and secondary click is silent', async ({ page }) => {
  await page.goto('./');
  const first = page.locator('.keyboard-key.is-white').nth(0);
  const next = page.locator('.keyboard-key.is-white').nth(1);
  await first.click({ button: 'right' });
  await expect(first).not.toHaveClass(/is-active/);
  const from = await first.boundingBox();
  const to = await next.boundingBox();
  if (!from || !to) throw new Error('Visible piano keys are required');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height - 8);
  await page.mouse.down();
  await expect(first).toHaveClass(/is-active/);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 8);
  await expect(first).not.toHaveClass(/is-active/);
  await expect(next).toHaveClass(/is-active/);
  await page.mouse.up();
  await expect(next).not.toHaveClass(/is-active/);
});

test('Web MIDI uses the navigator receiver and forwards note, bend and modulation', async ({ page }) => {
  await page.addInitScript(() => {
    const input = { id: 'test-keyboard', name: 'Test Keys', manufacturer: 'MIDI', state: 'connected', connection: 'open', onmidimessage: null as ((event: { data: Uint8Array }) => void) | null };
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async function (this: Navigator) {
      if (this !== navigator) throw new TypeError('Invalid Web MIDI receiver');
      return { inputs: new Map([[input.id, input]]), onstatechange: null };
    } });
    window.addEventListener('test-midi', (event) => {
      input.onmidimessage?.({ data: new Uint8Array((event as CustomEvent<number[]>).detail) });
    });
  });
  await page.goto('./');
  await page.getByRole('button', { name: /^connect$/i }).click();
  await expect(page.getByText('MIDI Test Keys')).toBeVisible();
  const send = (bytes: number[]) => page.evaluate((detail) => window.dispatchEvent(new CustomEvent('test-midi', { detail })), bytes);
  await send([0x90, 60, 100]);
  await expect(page.locator('[data-keyboard-note="60"]')).toHaveClass(/is-active/);
  await send([0xe0, 0x7f, 0x7f]);
  await expect(page.getByText('BEND 100%')).toBeVisible();
  await send([0xb0, 1, 64]);
  await expect(page.getByText('MOD 50%')).toBeVisible();
  await send([0x80, 60, 0]);
  await expect(page.locator('[data-keyboard-note="60"]')).not.toHaveClass(/is-active/);
});

test('storage denial leaves the workstation playable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('Blocked', 'SecurityError'); } });
  });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Vector Sample Workstation' })).toBeVisible();
  await page.keyboard.down('z');
  await expect(page.locator('.keyboard-key').first()).toHaveClass(/is-active/);
  await page.keyboard.up('z');
});

test('partial legacy presets can be imported, renamed, restored and deleted', async ({ page }) => {
  await page.goto('./');
  const panel = page.getByRole('tabpanel', { name: 'Program' });
  await panel.getByText('Paste preset JSON', { exact: true }).click();
  await panel.getByRole('textbox', { name: 'Preset JSON' }).fill(JSON.stringify({
    id: 'legacy-test', name: 'Legacy Classroom', category: 'Lead', author: 'Teacher', engine: { filter: { cutoff: 'invalid' } },
  }));
  await panel.getByRole('button', { name: 'Import JSON', exact: true }).click();
  await expect(panel.getByText(/Imported 1 presets.*1 repaired/)).toBeVisible();
  await panel.getByRole('button', { name: 'Rename Legacy Classroom' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename Preset' });
  await rename.getByRole('textbox', { name: 'Preset Name' }).fill('Classroom Lead');
  await rename.getByRole('button', { name: 'Rename Preset' }).click();
  await expect(panel.getByRole('button', { name: 'Delete Classroom Lead' })).toBeVisible();

  await page.getByRole('slider', { name: 'Master Volume' }).fill('0.45');
  await page.reload();
  await expect(page.getByRole('slider', { name: 'Master Volume' })).toHaveValue('0.45');
  await panel.getByRole('button', { name: /^BANK C: USER/ }).click();
  await panel.getByRole('button', { name: 'Delete Classroom Lead' }).click();
  await page.getByRole('dialog', { name: 'Delete Preset' }).getByRole('button', { name: 'Cancel' }).click();
  await panel.getByRole('button', { name: 'Delete Classroom Lead' }).click();
  await page.getByRole('dialog', { name: 'Delete Preset' }).getByRole('button', { name: 'Delete Preset' }).click();
  await expect(panel.getByText('Deleted Classroom Lead.', { exact: true })).toBeVisible();
});
