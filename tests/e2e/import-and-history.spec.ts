import { expect, test } from '@playwright/test';
import { fixture } from './helpers/audio';
import { openStudio } from './helpers/studio';

for (const width of [1280, 390]) {
  test(`local upload has clear actions and clears completed inputs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('.wav')) return route.fulfill({ contentType: 'audio/wav', body: fixture() });
      return route.fulfill({ json: { id: 'upload-test', kind: 'upload', status: 'ready', progress: 100, stage: 'Ready', title: 'My local recording', duration: 8, url: '/files/upload-test/original.wav', expires_at: Date.now() / 1000 + 3600 } });
    });
    await page.goto('/');
    await page.getByRole('tab', { name: 'Upload a file' }).click();
    await expect(page.getByRole('button', { name: 'Choose file', exact: true })).toBeVisible();
    const input = page.getByLabel('Choose audio or video');
    const file = { name: 'My local recording.wav', mimeType: 'audio/wav', buffer: fixture() };
    await input.setInputFiles(file);
    await expect(page.getByText('Ready to convert', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change file', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Convert audio', exact: true })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Remove selected file' }).click();
    expect(await input.evaluate((element: HTMLInputElement) => element.files?.length)).toBe(0);
    await input.setInputFiles(file);
    await page.getByRole('tab', { name: 'Paste a link' }).click();
    await page.getByLabel('One link. Endless possibilities.').fill('https://www.instagram.com/reel/ABC123/');
    await page.getByRole('tab', { name: 'Upload a file' }).click();
    await page.getByLabel('I have the right to use this audio.').check();
    await page.getByRole('button', { name: 'Convert audio', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Download audio', exact: true })).toBeVisible();
    await expect(page.getByText('Audio ready. Download it now or open the studio to edit.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Convert another', exact: true }).first().click();
    await page.getByRole('tab', { name: 'Paste a link' }).click();
    await expect(page.getByLabel('One link. Endless possibilities.')).toHaveValue('');
    expect(await input.evaluate((element: HTMLInputElement) => element.files?.length)).toBe(0);
    await page.getByLabel('One link. Endless possibilities.').fill('https://www.tiktok.com/@creator/video/123');
    await input.setInputFiles(file);
    await page.reload();
    await expect(page.getByLabel('One link. Endless possibilities.')).toHaveValue('');
    expect(await input.evaluate((element: HTMLInputElement) => element.files?.length)).toBe(0);
    await expect(page.getByLabel('I have the right to use this audio.')).not.toBeChecked();
  });
}

test('Undo and Redo show the edit that changed', async ({ page }) => {
  await openStudio(page);
  await page.getByRole('tab', { name: 'Volume', exact: true }).click();
  await page.getByRole('slider', { name: 'Volume', exact: true }).fill('-6');
  await page.getByRole('button', { name: 'Apply volume' }).click();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.history-feedback')).toHaveText('Undid: Volume -6 dB');
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.history-feedback')).toHaveText('Redid: Volume -6 dB');
});
