import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // This UI journey intentionally does not spend a Gemini key or call a live quota service.
  // Firebase Auth/Firestore behavior is exercised separately against the local emulators.
  await page.route('**/api/ai/quota', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      dailyGenerationsCount: 0,
      dailyLimit: 5,
      isPremiumUser: false
    })
  }));
});

test('editor renders in Sorani RTL and creation controls work', async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const serverRenderedHtml = await response!.text();
  expect(serverRenderedHtml).toContain('id="topic-input"');

  if (testInfo.project.name === 'mobile-chromium') {
    const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
    await mobileNavigation.getByRole('button', { name: 'دروستکردن', exact: true }).click();
  }

  const topicInput = page.locator('#topic-input');
  await expect(topicInput).toBeVisible();
  await expect(page.locator('[dir="rtl"]').first()).toBeVisible();

  await topicInput.fill('کاریگەریی ژیریی دەستکرد لەسەر پەروەردە');
  const postgraduateButton = page.getByRole('button', { name: 'ماستەر/دکتۆرا', exact: true });
  await postgraduateButton.click();
  await expect(postgraduateButton).toHaveClass(/bg-indigo-600/);

  const slideCount = page.locator('#slide-count-range');
  await slideCount.evaluate(element => {
    element.value = '9';
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(slideCount).toHaveValue('9');

  const samples = page.locator('details').filter({ hasText: 'نموونەی ئامادە' });
  await samples.locator('summary').click();
  await expect(samples).toHaveAttribute('open', '');

  await expect(page.getByRole('button', { name: 'دروستکردن بە Gemini', exact: true })).toBeEnabled();
  expect(pageErrors).toEqual([]);
});
