import { expect, test } from '@playwright/test';
import { fixture } from './helpers/audio';

for (const [width, height] of [[1280, 720], [390, 844], [320, 568]]) {
  test(`homepage shows honest progress and a visible download at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    let progress = 1;
    await page.route('**/api/**', async route => {
      if (new URL(route.request().url()).pathname.endsWith('.wav')) return route.fulfill({ contentType: 'audio/wav', body: fixture() });
      return route.fulfill({ json: { id: 'home-test', kind: 'youtube', status: progress === 100 ? 'ready' : 'working', progress, stage: progress === 1 ? 'Connecting to YouTube' : 'Fetching audio from YouTube', title: 'My YouTube title', duration: 8, url: '/files/home-test/original.wav', expires_at: Date.now() / 1000 + 3600 } });
    });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Convert', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel('I have the right to use this audio.')).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Your files stay yours. Deleted after 1 hour.')).toBeInViewport({ ratio: 1 });
    await page.getByLabel('One link. Endless possibilities.').fill('https://youtu.be/abcdefghijk');
    await page.getByLabel('I have the right to use this audio.').check();
    await page.getByRole('button', { name: 'Convert', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Connecting to YouTube');
    await expect(page.getByRole('status')).not.toContainText('1%');
    await expect(page.getByRole('progressbar')).not.toHaveAttribute('value');
    progress = 60;
    await expect(page.getByRole('status')).toContainText('60%');
    progress = 100;
    await expect(page.getByRole('button', { name: 'Download audio', exact: true })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
}
