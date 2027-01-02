import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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
  test.setTimeout(60_000);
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

  console.log('[Presenter DOCX E2E] open creation screen');
  await page.goto('/');
  if (testInfo.project.name === 'mobile-chromium') {
    const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
    await mobileNavigation.getByRole('button', { name: 'دروستکردن', exact: true }).click();
  }
  await page.locator('#topic-input').fill('Academic UI workflow test');
  console.log('[Presenter DOCX E2E] submit mocked generation');
  const generateButton = page.getByRole('button', { name: 'دروستکردن بە Gemini', exact: true });
  const generationResponsePromise = page.waitForResponse(response =>
    response.url().includes('/api/generate-presentation') &&
    response.request().method() === 'POST'
  );
  await generateButton.click();
  const generationResponse = await generationResponsePromise;
  console.log('[Presenter DOCX E2E] generation response received:', generationResponse.status());
  expect(generationResponse.ok()).toBe(true);

  // Wait for the app to finish mapping the response into the editable editor state.
  await expect(generateButton).toBeEnabled({ timeout: 20_000 });

  // On mobile, select the canvas explicitly after the asynchronous state update.
  if (testInfo.project.name === 'mobile-chromium') {
    const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
    await mobileNavigation.getByRole('button', { name: 'سلایدەکان', exact: true }).click();
  }

  // Desktop sidebar and mobile canvas both retain thumbnail DOM nodes. Select
  // only visible headings so the hidden desktop copy cannot shadow the mobile one.
  console.log('[Presenter DOCX E2E] verify generated slide headings');
  const firstSlideTitle = page.locator('h4:visible').filter({ hasText: 'Verified UI slide 1' }).first();
  try {
    await expect(firstSlideTitle).toBeVisible({ timeout: 15_000 });
  } catch (error) {
    console.log('Presenter DOCX E2E editor text after generation:', (await page.locator('body').innerText()).slice(0, 5000));
    throw error;
  }
  const closingSlideTitle = page.locator('h4:visible').filter({ hasText: 'Thank You — Questions and Answers' }).first();
  await expect(closingSlideTitle).toBeVisible();

  // Exercise the real client-side PowerPoint export path in desktop and mobile
  // browser projects, not only the mocked generation response or unit service.
  const pptxButton = page.locator('button.editor-export-button').filter({ hasText: 'PowerPoint' }).first();
  await expect(pptxButton).toBeVisible();
  await expect(pptxButton).toBeEnabled();
  const [pptxDownload] = await Promise.all([
    page.waitForEvent('download'),
    pptxButton.click()
  ]);
  expect(pptxDownload.suggestedFilename()).toMatch(/\.pptx$/i);
  const pptxPath = testInfo.outputPath('generated-presentation.pptx');
  await pptxDownload.saveAs(pptxPath);
  const pptxBytes = await readFile(pptxPath);
  expect(pptxBytes.byteLength).toBeGreaterThan(1_000);
  // A PPTX is an OOXML ZIP package with the local-file signature 50 4B 03 04.
  expect(pptxBytes.subarray(0, 4).toString('hex')).toBe('504b0304');

  console.log('[Presenter DOCX E2E] open presenter preparation modal');
  if (testInfo.project.name === 'mobile-chromium') {
    const mobileNavigation = page.getByRole('navigation', { name: 'Mobile Navigation' });
    const designButton = mobileNavigation.getByRole('button', { name: 'دیزاین', exact: true });
    // Speaker preparation and the timing action live in designStudioContent,
    // not in the mobile creation drawer. Open and scope to the correct drawer.
    await designButton.click();
    const mobileDesignDrawer = page.getByRole('complementary', {
      name: 'دروستکردنی پرێزێنتەیشن و دیزاین'
    });
    await expect(mobileDesignDrawer).toBeVisible();
    const advancedOptions = mobileDesignDrawer.getByText('زیاتر (یاداشت و سلایدی ئامادە)', { exact: true });
    await expect(advancedOptions).toBeVisible();
    await advancedOptions.click();
    console.log('[Presenter DOCX E2E] mobile design advanced options expanded');
    const timingButton = mobileDesignDrawer.getByRole('button', { name: 'خشتەی کات', exact: true });
    await expect(timingButton).toBeVisible();
    await timingButton.click();
    console.log('[Presenter DOCX E2E] mobile timing modal opened');
  } else {
    await page.getByRole('button', { name: 'ئامرازەکانی تر' }).click();
    await page.getByRole('button', { name: 'کات و پرسیاری بینەران' }).click();
  }
  console.log('[Presenter DOCX E2E] verify and click DOCX download');
  const docxButton = page.getByRole('button', {
    name: 'داگرتنی وتەی پێشکەشکار بە فۆرماتی Word'
  });
  await expect(docxButton).toBeEnabled();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    docxButton.click()
  ]);
  console.log('[Presenter DOCX E2E] downloaded:', download.suggestedFilename());
  expect(download.suggestedFilename()).toMatch(/\.docx$/i);
});
