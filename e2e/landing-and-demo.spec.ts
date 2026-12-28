import { test, expect } from '@playwright/test';

test.describe('Landing and Demo Entry', () => {
  test('renders landing page with headline and demo button', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Epic Hertz/i);
    const demoBtn = page.getByRole('button', { name: /try demo/i });
    await expect(demoBtn).toBeVisible();
  });

  test('clicking Try Demo loads demo video and transitions to editor', async ({ page }) => {
    await page.goto('/');
    const demoBtn = page.getByRole('button', { name: /try demo/i });
    await demoBtn.click();

    // Editor should load timeline, video preview, and library
    await expect(page.getByTestId('caption-canvas')).toBeVisible({ timeout: 10000 });
    // Verify demo captions exist in editor
    await expect(page.getByText('Ee deevi okappudu').first()).toBeVisible({
      timeout: 5000,
    });
  });

  test('file input accepts video files', async ({ page }) => {
    await page.goto('/');
    const fileInput = page.locator('input[type="file"]').first();
    await expect(fileInput).toHaveAttribute('accept', /video\/\*,audio\/\*/);
  });

  test('offers the Windows app download', async ({ page }) => {
    await page.goto('/');
    const link = page.getByRole('link', { name: 'Download for Windows' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', /releases\/latest\/download\/.+\.exe$/);
  });
});
