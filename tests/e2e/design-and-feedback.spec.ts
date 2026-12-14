import { expect, test } from '@playwright/test';

for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 568]]) {
  test(`converter, merger and feedback fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const route of ['/', '/mp3-merger', '/contact']) {
      await page.goto(route);
      await expect(page.locator('main h1')).toBeVisible({ timeout: 20000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const brand = (await page.getByRole('link', { name: 'Wavecut home', exact: true }).first().boundingBox())!;
      const tools = (await page.locator('.header .tools-menu summary').boundingBox())!;
      expect(brand.x + brand.width).toBeLessThanOrEqual(tools.x);
      if (route === '/') {
        await expect(page.getByRole('button', { name: 'Convert', exact: true })).toBeInViewport({ ratio: 1 });
        await expect(page.getByLabel('I have the right to use this audio.')).toBeInViewport({ ratio: 1 });
      }
      await page.screenshot({ path: `test-results/design-${route === '/' ? 'converter' : route.slice(1)}-${width}.png`, fullPage: true, caret: 'initial' });
    }
  });
}

test('feedback categories submit the right content and show a real reference', async ({ page }) => {
  let body: Record<string, string> = {};
  await page.route('**/api/feedback', async route => {
    body = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { status: 'saved', reference: 'ABC123DEF456' } });
  });
  await page.goto('/contact');
  await page.getByText('Bug report', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Bug report Something went wrong' })).toBeChecked();
  await page.getByLabel('Which tool?').selectOption('studio');
  await page.getByLabel('Subject', { exact: true }).fill('Playback stopped after trimming');
  await page.getByLabel('Your message', { exact: false }).fill('I trimmed a track and expected playback to continue from my marker.');
  await page.getByRole('button', { name: 'Send bug report', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('ABC123DEF456');
  expect(body.category).toBe('bug'); expect(body.tool).toBe('studio'); expect(body.email).toBe('');
  await page.getByRole('button', { name: 'Send another message' }).click();
  await expect(page.getByLabel('Subject', { exact: true })).toHaveValue('');
});

test('failed feedback keeps the draft available for retry', async ({ page }) => {
  let fail = true;
  await page.route('**/api/feedback', async route => {
    await route.fulfill(fail ? { status: 503, json: { detail: 'Please try again shortly.' } } : { status: 201, json: { status: 'saved', reference: 'RETRIED12345' } });
  });
  await page.goto('/contact');
  await page.getByLabel('Subject', { exact: true }).fill('A useful feature idea');
  await page.getByLabel('Your message', { exact: false }).fill('Please let us crossfade two tracks when merging them together.');
  await page.getByRole('button', { name: 'Send suggestion', exact: true }).click();
  await expect(page.locator('.feedback-form [role="alert"]')).toContainText('Please try again');
  await expect(page.getByLabel('Subject', { exact: true })).toHaveValue('A useful feature idea');
  fail = false;
  await page.getByRole('button', { name: 'Send suggestion', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('RETRIED12345');
});
