import { expect, test } from '@playwright/test';
import { openStudio } from './helpers/studio';

test('edits keep the preview visible and retain unchanged selections', async ({ page }) => {
  await openStudio(page);
  const wave = page.locator('.wave-container');
  const originalWave = await wave.elementHandle();
  const region = await wave.locator('[part~="region"]').elementHandle();
  await page.getByLabel('Start (seconds)').fill('2');
  await page.getByLabel('End (seconds)').fill('6');
  const head = page.getByRole('slider', { name: 'Playhead' });
  await head.focus(); await head.press('ArrowRight');
  await wave.evaluate(element => {
    const state = window as unknown as { previewFrames: { blank: number; covered: number; total: number; running: boolean } };
    state.previewFrames = { blank: 0, covered: 0, total: 0, running: true };
    const frame = () => {
      if (!state.previewFrames.running) return;
      state.previewFrames.total++;
      if (!element.querySelector('div')?.shadowRoot?.querySelector('canvas')) state.previewFrames.blank++;
      if (document.querySelector('.wave-loading')) state.previewFrames.covered++;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.getByRole('tab', { name: 'Volume', exact: true }).click();
  await page.getByRole('slider', { name: 'Volume', exact: true }).fill('-6');
  await page.getByRole('button', { name: 'Apply volume' }).click();
  await expect(page.getByRole('button', { name: 'Save & preview' })).toBeEnabled();
  expect(await originalWave!.evaluate(element => element.isConnected)).toBe(true);
  expect(await region!.evaluate(element => element.isConnected)).toBe(true);
  await expect(page.getByLabel('Start (seconds)')).toHaveValue('2');
  await expect(page.getByLabel('End (seconds)')).toHaveValue('6');
  await expect(head).toHaveAttribute('aria-valuenow', '0.10');
  await page.getByRole('tab', { name: 'Trim', exact: true }).click();
  await page.getByRole('button', { name: 'Apply trim' }).click();
  await expect(head).toHaveAttribute('aria-valuemax', '4');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(head).toHaveAttribute('aria-valuemax', '8');
  await expect(page.getByRole('button', { name: 'Save & preview' })).toBeEnabled();
  await page.getByLabel('Start (seconds)').fill('2');
  await page.getByLabel('End (seconds)').fill('4');
  await page.getByRole('tab', { name: 'Cut', exact: true }).click();
  await page.getByRole('button', { name: 'Apply cut' }).click();
  await expect(head).toHaveAttribute('aria-valuemax', '6');
  const frames = await page.evaluate(() => {
    const state = (window as unknown as { previewFrames: { blank: number; covered: number; total: number; running: boolean } }).previewFrames;
    state.running = false;
    return state;
  });
  expect(frames.total).toBeGreaterThan(0);
  expect(frames.blank).toBe(0);
  expect(frames.covered).toBe(0);
});

test('a slow effect leaves the waveform and markers visible', async ({ page }) => {
  await openStudio(page);
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/render', async route => {
    await hold;
    await route.fulfill({ json: { id: 'effect', status: 'ready' } });
  });
  await page.getByRole('tab', { name: 'Noise reduction', exact: true }).click();
  await page.getByRole('button', { name: 'Apply & preview', exact: true }).click();
  await expect(page.locator('.wave-update-status')).toBeVisible();
  await expect(page.locator('.wave-loading')).toHaveCount(0);
  await expect(page.locator('.wave-container canvas').first()).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Selection start marker' }).first()).toBeVisible();
  release();
  await expect(page.getByRole('button', { name: 'Save & preview' })).toBeEnabled();
});
