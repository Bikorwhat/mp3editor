import { expect, type Page } from '@playwright/test';
import { fixture } from './audio';

export async function openStudio(page: Page, onRender?: (body: Record<string, unknown>) => void) {
  const audio = fixture();
  const source = { id: 'interaction-test', kind: 'upload', status: 'ready', progress: 100, stage: 'Ready', title: 'Interaction test', duration: 8, url: '/files/interaction-test/original.wav', expires_at: Date.now() / 1000 + 3600 };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/original.wav')) return route.fulfill({ contentType: 'audio/wav', body: audio });
    if (path.endsWith('/render')) onRender?.(route.request().postDataJSON());
    return route.fulfill({ json: path.endsWith('/health') ? { voice_model: false } : source });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Upload a file' }).click();
  await page.getByLabel('Choose audio or video').setInputFiles({ name: 'Interaction test.wav', mimeType: 'audio/wav', buffer: audio });
  await page.getByLabel('I have the right to use this audio.').check();
  await page.getByRole('button', { name: 'Convert audio' }).click();
  await page.getByRole('button', { name: 'Open studio' }).click();
  await expect(page.getByRole('button', { name: 'Save & preview' })).toBeEnabled();
  await expect(page.getByRole('slider', { name: 'Playhead' })).toBeVisible();
}

export async function drawRegion(page: Page, start: number, end: number) {
  const wave = (await page.locator('.wave-container').boundingBox())!;
  const y = wave.y + wave.height * .5;
  await page.mouse.move(wave.x + wave.width * start / 8, y);
  await page.mouse.down();
  await page.mouse.move(wave.x + wave.width * end / 8, y, { steps: 12 });
  await page.mouse.up();
  await page.getByLabel('End (seconds)').fill(String(end));
  await page.getByLabel('Start (seconds)').fill(String(start));
}
