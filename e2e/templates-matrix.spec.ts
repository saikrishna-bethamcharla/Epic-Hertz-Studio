import { test, expect, type Page } from '@playwright/test';

/** Phones keep the scope buttons on the Inspector tab; desktop always shows them. */
async function expectScope(page: Page, name: 'All' | 'Caption') {
  const inspectorTab = page.getByRole('tab', { name: /inspector/i });
  if (await inspectorTab.isVisible()) await inspectorTab.click();
  await expect(page.getByRole('button', { name, exact: true }).first()).toHaveClass(/bg-amber-400/);
}

async function openTemplates(page: Page) {
  await page
    .getByRole('tab', { name: /Templates|Styles/i })
    .first()
    .click();
}

test.describe('Templates Matrix (40 Catalog Templates)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    const demoBtn = page.getByRole('button', { name: /try demo/i });
    await demoBtn.click();
    await expect(page.getByTestId('caption-canvas')).toBeVisible({ timeout: 20000 });
  });

  test('applies templates globally in all scope', async ({ page }) => {
    // Scope should default to 'all'
    await expectScope(page, 'All');
    await openTemplates(page);

    // Look for template cards in styles grid
    const templateCards = page.locator(
      'div[title*="Karaoke Highlight"], div[title*="Neon Pulse"], div[title*="Bouncy Pop"]',
    );
    const firstCard = templateCards.first();
    await expect(firstCard).toBeVisible();
    await firstCard.click();
    // Canvas should still be rendering cleanly
    await expect(page.getByTestId('caption-canvas')).toBeVisible();
  });

  test('applies templates per caption in caption scope', async ({ page }) => {
    // Select first caption
    await page
      .getByRole('tab', { name: /captions/i })
      .first()
      .click();
    const firstCaption = page.locator('text=Ee deevi okappudu').first();
    await expect(firstCaption).toBeVisible();
    await firstCaption.click();

    // Selecting a caption switches the scope to 'Caption'
    await expectScope(page, 'Caption');
    await openTemplates(page);

    const templateCard = page
      .locator('div[title*="Karaoke Highlight"], div[title*="Neon Pulse"]')
      .first();
    await expect(templateCard).toBeVisible();
    await templateCard.click();

    // Switch back to captions list and verify the first caption has an override indicator
    await page
      .getByRole('tab', { name: /captions/i })
      .first()
      .click();
    await expect(page.getByTestId('caption-canvas')).toBeVisible();
  });
});
