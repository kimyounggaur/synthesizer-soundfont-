import { expect, test } from '@playwright/test';

test('saves a categorized preset and round-trips it as a JSON file', async ({ page }) => {
  await page.goto('./');
  const panel = page.getByRole('tabpanel', { name: 'Program' });

  await panel.getByRole('button', { name: 'Save Preset' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save Preset' });
  await dialog.getByRole('textbox', { name: 'Preset Name' }).fill('Practice Layer');
  await dialog.getByRole('combobox', { name: 'Category' }).selectOption('Piano');
  await dialog.getByRole('button', { name: 'Save Preset' }).click();
  await expect(panel.getByRole('button', { name: 'Piano 1', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Practice Layer Piano/ })).toBeVisible();

  const downloadReady = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export Presets' }).click();
  const download = await downloadReady;
  expect(download.suggestedFilename()).toBe('synthesizer-presets.json');
  const exportedFile = await download.path();
  if (!exportedFile) throw new Error('Preset file was not downloaded');

  await panel.getByRole('button', { name: 'Delete Practice Layer' }).click();
  await page.getByRole('dialog', { name: 'Delete Preset' }).getByRole('button', { name: 'Delete Preset' }).click();
  await expect(panel.getByRole('button', { name: 'Delete Practice Layer' })).toHaveCount(0);

  const chooserReady = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Import File' }).click();
  await (await chooserReady).setFiles(exportedFile);
  await expect(panel.getByRole('button', { name: 'Delete Practice Layer' })).toBeVisible();
  await expect(panel.getByText('Imported 1 presets.', { exact: true })).toBeVisible();
});
