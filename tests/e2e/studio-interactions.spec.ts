import { expect, test } from '@playwright/test';
import { drawRegion, openStudio } from './helpers/studio';
import { checkMarkerDragging } from './helpers/markers';

test('selection markers resize only their own endpoint without dragging waveform content', async ({ page }) => {
  await openStudio(page);
  await checkMarkerDragging(page);
  await page.getByRole('tab', { name: 'Trim', exact: true }).click();
  await page.getByRole('button', { name: 'Apply trim', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Playhead', exact: true })).toHaveAttribute('aria-valuemax', '4');
});

test('playhead seeks independently, plays from the drop position, and works while zoomed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openStudio(page);
  const head = page.getByRole('slider', { name: 'Playhead' });
  const wave = (await page.locator('.wave-container').boundingBox())!;
  const grip = (await head.boundingBox())!;
  await page.mouse.move(Math.max(wave.x + 3, grip.x + grip.width / 2), grip.y + 15);
  await page.mouse.down();
  await page.mouse.move(wave.x + wave.width / 2, grip.y + 15, { steps: 15 });
  await page.mouse.up();
  await expect(head).toHaveAttribute('aria-valuenow', '4.00');
  await expect(page.getByLabel('Start (seconds)')).toHaveValue('0');
  await expect(page.getByLabel('End (seconds)')).toHaveValue('8');
  await page.getByRole('button', { name: 'Play audio', exact: true }).click();
  await expect.poll(async () => +(await head.getAttribute('aria-valuenow'))!).toBeGreaterThan(4.1);
  const movingGrip = (await head.boundingBox())!;
  await page.mouse.move(movingGrip.x + movingGrip.width / 2, movingGrip.y + 15);
  await page.mouse.down();
  await page.mouse.move(wave.x + wave.width / 4, movingGrip.y + 15, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Pause audio', exact: true })).toBeVisible();
  await expect.poll(async () => +(await head.getAttribute('aria-valuenow'))!).toBeLessThan(3);
  await page.getByRole('button', { name: 'Pause audio', exact: true }).click();
  await head.focus(); await head.press('Home');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await head.focus(); await head.press('ArrowRight');
  await expect(head).toHaveAttribute('aria-valuenow', '0.10');
  const zoomedGrip = (await head.boundingBox())!;
  await page.mouse.move(Math.max(wave.x + 3, zoomedGrip.x + zoomedGrip.width / 2), zoomedGrip.y + 15);
  await page.mouse.down();
  await page.mouse.move(wave.x + wave.width / 2, zoomedGrip.y + 15, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => +(await head.getAttribute('aria-valuenow'))!).toBeGreaterThan(2);
  await expect.poll(async () => +(await head.getAttribute('aria-valuenow'))!).toBeLessThan(3);
  expect(errors).toEqual([]);
});

test('Shift-click selects a group; volume changes only that group and exports those operations', async ({ page }) => {
  let rendered: { operations?: { type: string; start: number; end: number; value: number }[] } = {};
  await openStudio(page, body => { rendered = body; });
  await drawRegion(page, .5, 1.5);
  await drawRegion(page, 3, 4);
  await drawRegion(page, 6, 7);
  const first = page.getByRole('button', { name: 'Select region 1', exact: true });
  const second = page.getByRole('button', { name: 'Select region 2', exact: true });
  const third = page.getByRole('button', { name: 'Select region 3', exact: true });
  await first.click(); await third.click({ modifiers: ['Shift'] });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  await expect(third).toHaveAttribute('aria-pressed', 'true');
  await first.click({ modifiers: ['Shift'] }); await third.click({ modifiers: ['Shift'] });
  await expect(page.locator('.apply-tool')).toBeDisabled();
  await first.click(); await third.click({ modifiers: ['Shift'] });
  await page.getByRole('tab', { name: 'Volume', exact: true }).click();
  await page.getByRole('slider', { name: 'Volume', exact: true }).fill('-6');
  await page.getByRole('button', { name: 'Apply volume', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save & preview' })).toBeEnabled();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(third).toHaveAttribute('aria-pressed', 'true');
  const rms = await page.locator('.wave-container').locator('audio').evaluate(async element => {
    const context = new AudioContext({ sampleRate: 44100 });
    try {
      const buffer = await context.decodeAudioData(await (await fetch((element as HTMLAudioElement).src)).arrayBuffer());
      const data = buffer.getChannelData(0), rate = buffer.sampleRate;
      return [.75, 3.25, 6.25].map(start => {
        const values = data.slice(Math.floor(start * rate), Math.floor((start + .25) * rate));
        return Math.sqrt(values.reduce((sum, sample) => sum + sample * sample, 0) / values.length);
      });
    } finally { await context.close(); }
  });
  expect(rms[0] / rms[1]).toBeCloseTo(.501, 2);
  expect(rms[2] / rms[1]).toBeCloseTo(.501, 2);
  await page.screenshot({ path: 'test-results/studio-group-selection.png', caret: 'initial' });
  await page.getByRole('button', { name: 'Save & preview' }).click();
  await expect(page.getByRole('button', { name: 'Edit again' })).toBeVisible();
  expect(rendered.operations).toEqual([
    { type: 'volume', start: .5, end: 1.5, value: -6 },
    { type: 'volume', start: 6, end: 7, value: -6 },
  ]);
});

test('a region can be removed with its cancel button or a double-click without cutting audio', async ({ page }) => {
  await openStudio(page);
  await drawRegion(page, .5, 2);
  await drawRegion(page, 4, 6);
  await page.getByRole('button', { name: 'Remove region 1', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Selection start marker' })).toHaveCount(1);
  const wave = (await page.locator('.wave-container').boundingBox())!;
  await page.mouse.dblclick(wave.x + wave.width * 5 / 8, wave.y + wave.height * .5);
  await expect(page.getByRole('slider', { name: 'Selection start marker' })).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Playhead' })).toHaveAttribute('aria-valuemax', '8');
  await expect(page.locator('.studio-footnote')).toContainText('0 edits');
});

test.describe('touch selection', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('touch marker dragging changes one boundary and cancellation restores it', async ({ page }) => {
    await openStudio(page);
    await page.getByLabel('End (seconds)', { exact: true }).fill('6');
    await page.getByLabel('Start (seconds)', { exact: true }).fill('2');
    const marker = page.getByRole('slider', { name: 'Selection start marker', exact: true });
    const wave = (await page.locator('.wave-container').boundingBox())!;
    const session = await page.context().newCDPSession(page);
    for (const cancelled of [true, false]) {
      const handle = (await marker.boundingBox())!;
      const x = handle.x + 8, y = handle.y + 20;
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + wave.width / 8, y }] });
      await expect(page.getByLabel('Start (seconds)', { exact: true })).toHaveValue('3');
      await expect(page.getByLabel('End (seconds)', { exact: true })).toHaveValue('6');
      await session.send('Input.dispatchTouchEvent', { type: cancelled ? 'touchCancel' : 'touchEnd', touchPoints: [] });
      await expect(page.getByLabel('Start (seconds)', { exact: true })).toHaveValue(cancelled ? '2' : '3');
      await expect(marker).toHaveCount(1);
    }
    await session.detach();
    await page.getByRole('tab', { name: 'Cut', exact: true }).tap();
    await page.getByRole('button', { name: 'Apply cut', exact: true }).tap();
    await expect(page.getByRole('slider', { name: 'Playhead', exact: true })).toHaveAttribute('aria-valuemax', '5');
  });
  test('Multi toggle groups regions and double-tapping removes just one', async ({ page }) => {
    await openStudio(page);
    const head = page.getByRole('slider', { name: 'Playhead' });
    const touchWave = (await page.locator('.wave-container').boundingBox())!;
    const grip = (await head.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchWave.x + 3, y: grip.y + 15 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchWave.x + touchWave.width / 2, y: grip.y + 15 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(head).toHaveAttribute('aria-valuenow', '4.00');
    await head.focus(); await head.press('Home'); await session.detach();
    await drawRegion(page, 1, 3);
    await drawRegion(page, 4, 6);
    await page.getByRole('button', { name: 'Select region 1', exact: true }).tap();
    await page.getByRole('button', { name: 'Select multiple regions' }).tap();
    await page.getByRole('button', { name: 'Select region 2', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Select region 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Select region 2', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: 'test-results/studio-touch-selection.png', caret: 'initial' });
    const wave = (await page.locator('.wave-container').boundingBox())!;
    const x = wave.x + wave.width * 2 / 8, y = wave.y + wave.height * .5;
    await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y);
    await expect(page.getByRole('slider', { name: 'Selection start marker' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Save & preview' })).toBeInViewport({ ratio: 1 });
  });
});
