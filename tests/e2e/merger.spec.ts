import { expect, test, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import { fixture } from './helpers/audio';

let server: ChildProcess, origin: string;
test.beforeAll(async () => {
  const port = await new Promise<number>(resolve => { const socket = createServer(); socket.listen(0, '127.0.0.1', () => { const address = socket.address(); const port = typeof address === 'object' && address ? address.port : 0; socket.close(() => resolve(port)); }); });
  origin = `http://127.0.0.1:${port}`;
  server = spawn(path.resolve('.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'), ['tests/e2e/helpers/merger-server.py', String(port)], { windowsHide: true });
  let errors = '';
  server.stderr?.on('data', chunk => { errors += chunk.toString(); });
  await expect.poll(async () => { if (server.exitCode !== null) throw new Error(errors); try { return (await fetch(`${origin}/health`)).ok; } catch { return false; } }, { timeout: 30000 }).toBe(true);
});
test.afterAll(async () => {
  if (!server || server.exitCode !== null) return;
  try {
    await fetch(`${origin}/__test_shutdown`, { method: 'POST' });
    await new Promise<void>(resolve => { server.once('exit', () => resolve()); setTimeout(() => { if (server.exitCode === null) server.kill(); resolve(); }, 10000).unref(); });
  } catch { server.kill(); }
});
test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${origin}${url.pathname.slice(4)}${url.search}` });
    await route.fulfill({ response });
  });
});

async function openTrack(page: Page, number: number) {
  const open = page.getByRole('button', { name: 'Edit tracks', exact: true });
  if (await open.isVisible()) await open.click();
  await expect(page.getByRole('region', { name: 'Track editor', exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.editor-track-lane')).toHaveCount(2);
  const row = page.getByRole('button', { name: new RegExp(`^Select track ${number}:`) });
  await expect(row).toBeEnabled({ timeout: 30000 });
  if (await row.getAttribute('aria-pressed') !== 'true') {
    const wave = page.locator('.editor-track-lane').nth(number - 1).locator('.track-wave-area, .wave-container');
    const bounds = (await wave.boundingBox())!;
    await wave.click({ position: { x: bounds.width / 2, y: 30 } });
  }
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.editor-track-lane.selected .wave-workspace')).toHaveAttribute('aria-busy', 'false', { timeout: 30000 });
  await expect(page.getByRole('button', { name: 'Done editing', exact: true })).toBeEnabled({ timeout: 30000 });
}
async function volume(page: Page, gain: string) {
  await page.getByRole('tab', { name: 'Volume', exact: true }).click();
  await page.getByRole('slider', { name: 'Volume', exact: true }).fill(gain);
  await page.getByRole('button', { name: 'Apply volume', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Done editing', exact: true })).toBeEnabled({ timeout: 30000 });
}

test('two real local tracks can be edited independently, reordered, merged and downloaded', async ({ page }) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByText('Tools', { exact: true }).click();
  await page.getByRole('link', { name: /MP3 Merger/ }).click();
  await expect(page.getByRole('heading', { name: 'Your tracks. One song.' })).toBeVisible({ timeout: 30000 });
  await page.getByLabel('Choose merger files').setInputFiles([
    { name: 'First track.wav', mimeType: 'audio/wav', buffer: fixture() },
    { name: 'Second track.wav', mimeType: 'audio/wav', buffer: fixture() },
  ]);
  await page.getByLabel('I have the right to use these tracks.').check();
  await page.getByRole('button', { name: 'Add tracks', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit tracks', exact: true })).toBeEnabled({ timeout: 60000 });
  await expect(page.getByRole('button', { name: 'Play track', exact: true }).first()).toBeEnabled();
  const play = page.getByRole('button', { name: 'Play track', exact: true }).first();
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause track', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Pause track', exact: true }).click();
  await page.getByRole('button', { name: 'Play track', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Pause track', exact: true })).toHaveCount(1);
  await openTrack(page, 1);
  await page.locator('.editor-track-lane').first().locator('.wave-container').evaluate(element => element.setAttribute('data-persistent-engine', 'yes'));
  await page.getByLabel('Project playback mode').selectOption('together');
  await expect(page.getByLabel('Project playhead')).toHaveAttribute('max', '8');
  await page.getByRole('button', { name: 'Play project', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause project', exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.project-lane-cursor')).toHaveCount(2);
  await openTrack(page, 2);
  await expect(page.getByRole('button', { name: 'Pause project', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stop project', exact: true }).click();
  await page.getByLabel('Project playback mode').selectOption('sequence');
  await expect(page.getByLabel('Project playhead')).toHaveAttribute('max', '16');
  await page.getByLabel('Project playhead').fill('7.8');
  await page.getByRole('button', { name: 'Play project', exact: true }).click();
  await expect.poll(async () => Number(await page.getByLabel('Project playhead').inputValue())).toBeGreaterThan(8);
  await page.getByRole('button', { name: 'Stop project', exact: true }).click();
  await openTrack(page, 1);
  await expect(page.locator('.editor-track-lane').first().locator('.wave-container')).toHaveAttribute('data-persistent-engine', 'yes');
  await page.getByLabel('End (seconds)').fill('3');
  await page.getByRole('button', { name: 'Apply trim', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Playhead', exact: true })).toHaveAttribute('aria-valuemax', '3');
  await volume(page, '-6');
  // Switch rows in the same editor without saving or closing it.
  await openTrack(page, 2);
  await expect(page.getByRole('slider', { name: 'Playhead', exact: true })).toHaveAttribute('aria-valuemax', '8');
  await expect.poll(async () => Number(await page.getByRole('slider', { name: 'Playhead', exact: true }).getAttribute('aria-valuenow'))).toBeGreaterThan(3);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await volume(page, '-3');
  await openTrack(page, 1);
  await expect(page.getByRole('slider', { name: 'Playhead', exact: true })).toHaveAttribute('aria-valuemax', '3');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  for (const [width, height] of [[1366, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('.apply-tool')).toBeInViewport({ ratio: 1 });
    const canvas = (await page.locator('.multitrack-workspace').boundingBox())!;
    expect(canvas.height).toBeGreaterThan(height * .25);
    await expect(page.getByRole('slider', { name: 'Selection start marker' })).toBeInViewport({ ratio: .9 });
    await expect(page.getByRole('slider', { name: 'Selection end marker' })).toBeInViewport({ ratio: .9 });
    expect((await page.locator('.tools-panel').boundingBox())!.height).toBeLessThanOrEqual(130);
    await expect(page.getByRole('button', { name: 'Done editing', exact: true })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `test-results/multitrack-editor-${width}.png`, fullPage: true });
  }
  await page.getByRole('button', { name: 'Done editing', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit tracks', exact: true })).toBeEnabled();
  await expect(page.getByText('00:03 \u00b7 2 edits saved')).toBeVisible();
  await page.getByRole('button', { name: 'Move track 2 up', exact: true }).click();
  await expect(page.locator('.merge-track').first()).toContainText('Second track');
  await page.getByLabel('Song name').fill('My complete song');
  await page.getByRole('button', { name: 'Merge tracks', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Merged song', exact: true })).toContainText('00:11', { timeout: 60000 });
  await page.getByRole('button', { name: 'Download song', exact: true }).click();
  await page.getByRole('radio', { name: /WAV/ }).check();
  const event = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Download audio', exact: true }).click();
  const downloaded = await event;
  expect(downloaded.suggestedFilename()).toBe('My complete song.wav');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Downloaded');
  expect(errors).toEqual([]);
});

test('multiple links become numbered tracks on a phone; a failed import can be retried', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let fail = true;
  await page.route('**/api/convert', async route => {
    const input = route.request().postDataJSON();
    if (input.url.includes('instagram') && fail) return route.fulfill({ status: 400, json: { detail: 'This post is private. Use a public link.' } });
    const response = await request.post(`${origin}/upload`, { multipart: { file: { name: input.url.includes('instagram') ? 'Instagram reel.wav' : 'YouTube track.wav', mimeType: 'audio/wav', buffer: fixture() }, rights: 'true' } });
    await route.fulfill({ status: response.status(), json: await response.json() });
  });
  await page.goto('/mp3-merger');
  await page.getByLabel('Paste links').fill('https://youtu.be/abcdefghijk\nhttps://www.instagram.com/reel/ABC123/');
  await page.getByLabel('I have the right to use these tracks.').check();
  await page.getByRole('button', { name: 'Add tracks', exact: true }).click();
  await expect(page.locator('.track-import-error [role="alert"]')).toContainText('private', { timeout: 60000 });
  await expect(page.getByRole('button', { name: 'Merge tracks', exact: true })).toBeDisabled();
  fail = false;
  await page.getByRole('button', { name: 'Retry track', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit tracks', exact: true })).toBeEnabled({ timeout: 60000 });
  await expect(page.getByRole('button', { name: 'Merge tracks', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Add more tracks', exact: true }).click();
  await expect(page.getByLabel('Paste links')).toHaveValue('');
  await page.getByRole('button', { name: 'Hide inputs', exact: true }).click();
  await page.getByRole('button', { name: 'Move track 2 up', exact: true }).click();
  await expect(page.locator('.merge-track').first()).toContainText('Instagram reel');
  await page.getByRole('button', { name: 'Remove track 2', exact: true }).click();
  await expect(page.locator('.merge-track')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Merge tracks', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/merger-mobile.png', fullPage: true, caret: 'initial' });
});

test('tracks can be added from links and files, muted, soloed and removed inside the editor', async ({ page, request }) => {
  test.setTimeout(180000);
  await page.route('**/api/convert', async route => {
    const response = await request.post(`${origin}/upload`, { multipart: { file: { name: 'Linked addition.wav', mimeType: 'audio/wav', buffer: fixture() }, rights: 'true' } });
    await route.fulfill({ status: response.status(), json: await response.json() });
  });
  await page.goto('/mp3-merger');
  await page.getByLabel('Choose merger files').setInputFiles([1, 2].map(number => ({ name: `Track ${number}.wav`, mimeType: 'audio/wav', buffer: fixture() })));
  await page.getByLabel('I have the right to use these tracks.').check();
  await page.getByRole('button', { name: 'Add tracks', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit tracks', exact: true })).toBeEnabled({ timeout: 60000 });
  await openTrack(page, 1);
  await page.getByLabel('End (seconds)').fill('5');
  await page.getByRole('button', { name: 'Add tracks', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add tracks to project' });
  await dialog.getByLabel('Paste links').fill('https://youtu.be/abcdefghijk');
  await dialog.getByLabel('I have the right to use these tracks.').check();
  await dialog.getByRole('button', { name: 'Add tracks', exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 60000 });
  await expect(page.locator('.editor-track-lane')).toHaveCount(3);
  await expect(page.getByLabel('End (seconds)')).toHaveValue('5');
  await page.getByRole('button', { name: 'Remove track 3', exact: true }).click();
  await page.getByRole('button', { name: 'Add tracks', exact: true }).click();
  await dialog.getByLabel('Choose merger files').setInputFiles({ name: 'Local addition.wav', mimeType: 'audio/wav', buffer: fixture() });
  await dialog.getByLabel('I have the right to use these tracks.').check();
  await dialog.getByRole('button', { name: 'Add tracks', exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 60000 });
  await expect(page.locator('.editor-track-lane').last()).toContainText('Local addition');
  await expect(page.getByLabel('End (seconds)')).toHaveValue('5');
  await page.getByRole('button', { name: 'Mute track 1', exact: true }).click();
  await page.getByRole('button', { name: 'Solo track 2', exact: true }).click();
  await expect(page.locator('.editor-track-lane.silenced')).toHaveCount(2);
  await page.getByLabel('Project playback mode').selectOption('together');
  await page.getByRole('button', { name: 'Play project', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause project', exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Stop project', exact: true }).click();
  for (const number of [3, 2, 1]) await page.getByRole('button', { name: `Remove track ${number}`, exact: true }).click();
  await expect(page.getByText('Add a track to keep creating.')).toBeVisible();
  await page.getByRole('button', { name: 'Done editing', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Merge tracks', exact: true })).toBeDisabled();
});
