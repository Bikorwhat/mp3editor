import { expect, test } from '@playwright/test';
import { fixture } from './helpers/audio';

for (const [width, height] of [[1366, 768], [1280, 640], [390, 844], [320, 568]]) {
  test(`Studio controls fit without scrolling at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const audio = fixture();
    const source = { id: 'layout-test', kind: 'upload', status: 'ready', progress: 100, stage: 'Ready', title: 'Marker test', duration: 8, url: '/files/layout-test/original.wav', expires_at: Date.now() / 1000 + 3600 };
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/original.wav')) return route.fulfill({ contentType: 'audio/wav', body: audio });
      return route.fulfill({ json: path.endsWith('/health') ? { voice_model: false } : source });
    });
    await page.goto('/');
    await page.getByRole('tab', { name: 'Upload a file' }).click();
    await page.getByLabel('Choose audio or video').setInputFiles({ name: 'Marker test.wav', mimeType: 'audio/wav', buffer: audio });
    await page.getByLabel('I have the right to use this audio.').check();
    await page.getByRole('button', { name: 'Convert audio' }).click();
    await page.getByRole('button', { name: 'Open studio' }).click();
    const start = page.getByRole('slider', { name: 'Selection start marker' });
    await expect(start).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('button', { name: 'Save & preview' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Mark a region' })).toHaveCount(0);

    // Exercise the visible marker itself, rather than creating a region through a separate button.
    const handle = (await start.boundingBox())!;
    const wave = (await page.locator('.wave-container').boundingBox())!;
    await page.mouse.move(handle.x + 8, handle.y + 20);
    await page.mouse.down();
    await page.mouse.move(wave.x + wave.width / 4, handle.y + 20, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => +(await page.getByLabel('Start (seconds)').inputValue())).toBeGreaterThan(1);
    await expect.poll(async () => +(await page.getByLabel('Start (seconds)').inputValue())).toBeLessThan(3);
    await page.getByLabel('End (seconds)').fill('5');
    await page.getByLabel('Start (seconds)').fill('2');

    for (const name of ['Trim', 'Cut', 'Volume', 'Fade', 'Noise reduction', 'Voice level']) {
      await page.getByRole('tab', { name, exact: true }).click();
      await expect(page.locator('.apply-tool')).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Save & preview' })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.getByRole('tab', { name: 'Volume', exact: true }).click();
    await page.screenshot({ path: `test-results/studio-layout-${width}-${height}.png`, fullPage: true });

    // Starting a fresh selection is also a direct waveform gesture.
    await page.getByRole('button', { name: 'Clear selection' }).click();
    await page.mouse.move(wave.x + wave.width * .2, wave.y + wave.height / 2);
    await page.mouse.down();
    await page.mouse.move(wave.x + wave.width * .6, wave.y + wave.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByRole('slider', { name: 'Selection start marker' })).toHaveCount(1);
    await expect.poll(async () => +(await page.getByLabel('Start (seconds)').inputValue())).toBeGreaterThan(1);
  });
}
