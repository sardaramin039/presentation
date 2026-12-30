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
  const responseHeaders = response?.headers() || {};
  expect(responseHeaders['x-content-type-options']).toBe('nosniff');
  expect(responseHeaders['x-frame-options']).toBe('SAMEORIGIN');
  expect(responseHeaders['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(responseHeaders['permissions-policy']).toContain('camera=()');
  expect(responseHeaders['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
  expect(responseHeaders['content-security-policy']).toContain("frame-ancestors 'self'");
  const serverRenderedHtml = await response.text();
  expect(serverRenderedHtml).toContain('id="topic-input"');

  if (testInfo.project.name === 'mobile-chromium') {
    const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
    await mobileNavigation.getByRole('button', { name: 'دروستکردن', exact: true }).click();
  }

  const topicInput = page.locator('#topic-input');
  await expect(topicInput).toBeVisible();
  await expect(page.locator('[dir="rtl"]').first()).toBeVisible();

  await topicInput.fill('کاریگەریی ژیریی دەستکرد لەسەر پەروەردە');
  const postgraduateButton = page.getByRole('button', { name: /ماستەر\s*\/\s*دکتۆرا/ });
  await postgraduateButton.click();
  await expect(postgraduateButton).toHaveClass(/is-active/);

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

test('mocked generation creates a deck and downloads its slide-by-slide presenter DOCX', async ({ page }, testInfo) => {
  const spokenNotes = 'This is a complete presenter narration that explains the slide evidence, connects each point to the research question, and gives the speaker a natural academic explanation. '.repeat(8);
  const slides = Array.from({ length: 6 }, (_, index) => ({
    slideNumber: index + 1,
    title: index === 5 ? 'Thank You — Questions and Answers' : `Verified UI slide ${index + 1}`,
    subtitle: 'Academic presentation workflow test',
    points: [
      `Evidence point ${index + 1} with a clear explanation`,
      `A second point that connects the slide to the main topic`
    ],
    speakerNotes: spokenNotes,
    visualSuggestion: 'A clear supporting academic visual',
    sources: ['E2E fixture source — not a real scholarly citation']
  }));

  // Contract-test the real editor UI without calling Gemini or consuming API quota.
  await page.route('**/api/generate-presentation', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      title: 'Verified UI generation workflow',
      topic: 'Academic UI workflow test',
      academicLevel: 'postgrad',
      slides,
      quota: { dailyGenerationsCount: 1, dailyLimit: 5, isPremiumUser: false }
    })
  }));

  await page.goto('/');
  if (testInfo.project.name === 'mobile-chromium') {
    const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
    await mobileNavigation.getByRole('button', { name: 'دروستکردن', exact: true }).click();
  }
  await page.locator('#topic-input').fill('Academic UI workflow test');
  const generateButton = page.getByRole('button', { name: 'دروستکردن بە Gemini', exact: true });
  await generateButton.click();
  // Wait for the async generation request and editor state update before checking the canvas.
  await expect(generateButton).toBeEnabled({ timeout: 20_000 });

  // On mobile the creation drawer may remain the active view after generation.
  // Explicitly return to the canvas before asserting the newly generated slide.
  if (testInfo.project.name === 'mobile-chromium') {
    const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
    await mobileNavigation.getByRole('button', { name: 'سلایدەکان', exact: true }).click();
  }

  await expect(page.getByText('Verified UI slide 1', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Thank You — Questions and Answers', { exact: true }).first()).toBeVisible();

  if (testInfo.project.name === 'mobile-chromium') {
    const timingButton = page.getByRole('button', { name: /خشتەی کات/ });
    const advancedOptions = page.getByText('زیاتر (یاداشت و سلایدی ئامادە)', { exact: true });
    if (!(await advancedOptions.isVisible())) {
      const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
      await mobileNavigation.getByRole('button', { name: 'دروستکردن', exact: true }).click();
    }
    await advancedOptions.click();
    await timingButton.click();
  } else {
    await page.getByRole('button', { name: 'ئامرازەکانی تر' }).click();
    await page.getByRole('button', { name: 'کات و پرسیاری بینەران' }).click();
  }
  const docxButton = page.getByRole('button', {
    name: 'داگرتنی وتەی پێشکەشکار بە فۆرماتی Word'
  });
  await expect(docxButton).toBeEnabled();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    docxButton.click()
  ]);
  expect(download.suggestedFilename()).toMatch(/\.docx$/i);
});
