// Every screen in French: labels run 20–40% longer than English, so text that
// fits in English can overflow here.
import { beforeAll, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { NAV_ITEMS } from '@/lib/nav';
import { comparePixels, goTo, problems, startApp, viewport } from './harness';
import { layoutProblems } from './layout';

beforeAll(async () => {
  await startApp({ language: 'fr' });
  await viewport(1280, 800);
});

test.each(NAV_ITEMS.map((item) => [item.id]))('%s in French', async (section) => {
  await goTo(section);
  expect(layoutProblems()).toEqual([]);
  expect(problems.splice(0)).toEqual([]);
  if (comparePixels) await expect(page.elementLocator(document.body)).toMatchScreenshot(`${section}-fr`);
});
