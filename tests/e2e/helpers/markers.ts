import { expect, type Page } from '@playwright/test';

/** Exercise the real handles, including reversals and release outside the waveform. */
export async function checkMarkerDragging(page: Page, waveSelector = '.wave-container') {
  await page.getByLabel('End (seconds)', { exact: true }).fill('6');
  await page.getByLabel('Start (seconds)', { exact: true }).fill('2');
  const wave = page.locator(waveSelector);
  const bounds = (await wave.boundingBox())!;
  const start = page.getByRole('slider', { name: 'Selection start marker', exact: true });
  const end = page.getByRole('slider', { name: 'Selection end marker', exact: true });
  const clip = page.locator('.editor-track-lane.selected .timeline-clip');
  const placement = await clip.count() ? await clip.getAttribute('style') : null;
  const scroll = await page.locator('.timeline-scroll').count() ? await page.locator('.timeline-scroll').evaluate(element => element.scrollLeft) : 0;
  await page.evaluate(() => {
    document.getSelection()?.removeAllRanges();
    document.documentElement.dataset.markerNativeDrags = '0';
    document.addEventListener('dragstart', () => { document.documentElement.dataset.markerNativeDrags = String(Number(document.documentElement.dataset.markerNativeDrags) + 1); }, { capture: true });
  });
  const pixelsPerSecond = bounds.width / 8;
  let handle = (await start.boundingBox())!;
  const x = handle.x + 8, y = handle.y + 20;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + pixelsPerSecond, y, { steps: 10 });
  await expect(page.getByLabel('Start (seconds)', { exact: true })).toHaveValue('3');
  await expect(page.getByLabel('End (seconds)', { exact: true })).toHaveValue('6');
  // Reverse before releasing: the opposite endpoint and the clip must stay fixed.
  await page.mouse.move(x - pixelsPerSecond, y, { steps: 15 }); await page.mouse.up();
  await expect(page.getByLabel('Start (seconds)', { exact: true })).toHaveValue('1');
  await expect(page.getByLabel('End (seconds)', { exact: true })).toHaveValue('6');
  handle = (await end.boundingBox())!;
  await page.mouse.move(handle.x + handle.width - 8, handle.y + 20); await page.mouse.down();
  await page.mouse.move(handle.x + handle.width - 8 - pixelsPerSecond, handle.y + 20, { steps: 10 });
  // Release above the editor to verify pointer capture keeps ownership.
  await page.mouse.move(handle.x + handle.width - 8 - pixelsPerSecond, bounds.y - 20); await page.mouse.up();
  await expect(page.getByLabel('End (seconds)', { exact: true })).toHaveValue('5');
  await expect(page.getByLabel('Start (seconds)', { exact: true })).toHaveValue('1');
  // At zero, the visible playhead line must not steal the coral marker's edge.
  await page.getByLabel('Start (seconds)', { exact: true }).fill('0');
  handle = (await start.boundingBox())!;
  await page.mouse.move(handle.x + 2, handle.y + 20); await page.mouse.down();
  await page.mouse.move(handle.x + 2 + pixelsPerSecond / 2, handle.y + 20, { steps: 8 }); await page.mouse.up();
  await expect(page.getByLabel('Start (seconds)', { exact: true })).toHaveValue('0.5');
  await page.getByLabel('Start (seconds)', { exact: true }).fill('1');
  await expect(start).toHaveCount(1); await expect(end).toHaveCount(1);
  await expect(page.getByRole('slider', { name: 'Playhead', exact: true })).toHaveAttribute('aria-valuenow', '0.00');
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('');
  expect(await page.evaluate(() => document.documentElement.dataset.markerNativeDrags)).toBe('0');
  if (placement !== null) {
    await expect(clip).toHaveAttribute('style', placement);
    expect(await page.locator('.timeline-scroll').evaluate(element => element.scrollLeft)).toBe(scroll);
    await expect(page.getByLabel('Clip start (seconds)')).toHaveValue('0');
  }
}
