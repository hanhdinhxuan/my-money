import { expect, type Page } from '@playwright/test';
/** Record every baseline first, then double computed px sizes without nested compounding. */
export async function doubleText(page: Page) {
  await page.evaluate(() => {
    const measurements = Array.from(document.querySelectorAll('body *'))
      .filter((e): e is HTMLElement => e instanceof HTMLElement)
      .map((e) => ({ e, before: parseFloat(getComputedStyle(e).fontSize) }));
    for (const { e, before } of measurements) {
      e.dataset.qaBaseFontSize = String(before);
      e.style.setProperty('font-size', `${before * 2}px`, 'important');
    }
  });
  return assertDoubleText(page);
}
/** Call again after asynchronous UI has settled, immediately before each screenshot.
 * A newly rendered, unscaled node fails instead of inheriting an old proof's PASS. */
export async function assertDoubleText(page: Page, scope = 'body') {
  const proof = await page.locator(scope).evaluate((root) =>
    Array.from(root.querySelectorAll('*'))
      .filter((e): e is HTMLElement => e instanceof HTMLElement)
      .filter(
        (e) =>
          e.getBoundingClientRect().width > 0 &&
          (e.textContent?.trim() || e.matches('input,select,textarea,button')),
      )
      .map((e) => ({
        tag: e.tagName,
        base: e.dataset.qaBaseFontSize ?? null,
        after: parseFloat(getComputedStyle(e).fontSize),
      })),
  );
  expect(proof.length).toBeGreaterThan(10);
  for (const row of proof) {
    expect(row.base, JSON.stringify(row)).not.toBeNull();
    expect(row.after, JSON.stringify(row)).toBeCloseTo(Number(row.base) * 2, 2);
  }
  return proof;
}
