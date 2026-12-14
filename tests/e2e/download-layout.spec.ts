import { expect, test } from '@playwright/test';
import { openStudio } from './helpers/studio';

for (const [width, height] of [[1280, 720], [390, 844], [320, 568]]) {
  test(`download action stays visible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openStudio(page);
    await page.getByRole('button', { name: 'Save & preview' }).click();
    await page.getByRole('button', { name: 'Download audio', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const download = dialog.getByRole('button', { name: 'Download audio', exact: true });
    await expect(download).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('textbox', { name: 'File name', exact: true })).toBeInViewport({ ratio: 1 });
    await dialog.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await expect(download).toBeInViewport({ ratio: 1 });
    const box = (await download.boundingBox())!;
    expect(await download.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(true);
  });
}
