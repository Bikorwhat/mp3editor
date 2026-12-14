import { expect, test } from '@playwright/test';

for (const preference of [
  { theme: 'dark', reducedMotion: 'no-preference' as const },
  { theme: 'light', reducedMotion: 'no-preference' as const },
  { theme: 'dark', reducedMotion: 'reduce' as const },
]) {
  test(`home hydrates without warnings: ${preference.theme}, ${preference.reducedMotion}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(theme => localStorage.setItem('wavecut-theme', theme), preference.theme);
    await page.emulateMedia({ reducedMotion: preference.reducedMotion });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', preference.theme);
    // A working tab confirms React has attached the page's event handlers.
    await page.getByRole('tab', { name: 'Upload a file' }).click();
    await expect(page.getByRole('button', { name: 'Drop your audio or video here', exact: false })).toBeVisible();
    const heights = await page.locator('.mini-wave > i, .teaser-wave > i').evaluateAll(bars =>
      bars.map(bar => (bar as HTMLElement).style.height),
    );
    expect(heights).toHaveLength(120);
    expect(heights.every(height => /^\d+px$/.test(height))).toBe(true);
    expect(errors).toEqual([]);
  });
}
