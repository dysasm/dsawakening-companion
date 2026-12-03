// Every screen, at two window sizes: no layout problem, nothing printed to the
// console, and (on Linux) the same pixels as the committed screenshot.
import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { NAV_ITEMS } from '@/lib/nav';
import { comparePixels, goTo, problems, startApp, viewport } from './harness';
import { layoutProblems } from './layout';

const SIZES = [
  [1280, 800],
  [1920, 1080],
] as const;

beforeAll(async () => {
  await startApp();
});

describe.each(SIZES)('at %i×%i', (width, height) => {
  test.each(NAV_ITEMS.map((item) => [item.id]))('%s', async (section) => {
    await viewport(width, height);
    await goTo(section);
    expect(layoutProblems()).toEqual([]);
    expect(problems.splice(0)).toEqual([]);
    if (comparePixels) await expect(page.elementLocator(document.body)).toMatchScreenshot(`${section}-${width}`);
  });
});
