// The README's screenshots: every screen, plus a hero's Skills tab, at
// 1440×900 on the synthetic save. Run `pnpm readme:images` from the repository
// root; the files land in docs/images as <name>-<theme>.png.
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import type { Section } from '@/lib/types';
import { goTo, settle, startApp, viewport } from '../harness';

/** README file names; the four older ones keep theirs. */
export const PICTURES: Array<[name: string, section: Section]> = [
  ['overview', 'overview'],
  ['currencies', 'currencies'],
  ['inventory', 'inventory'],
  ['hero', 'characters'],
  ['equipment', 'equipment'],
  ['gems', 'gems'],
  ['karma', 'karma'],
  ['costumes', 'costumes'],
  ['familiars', 'mounts'],
  ['titles', 'titles'],
  ['cooking', 'cooking'],
  ['world', 'world'],
  ['quests', 'quests'],
  ['raw', 'raw'],
  ['settings', 'settings'],
];

export function pictures(theme: 'light' | 'dark'): void {
  test.skipIf(!import.meta.env.DSA_README_IMAGES)(`README pictures, ${theme}`, async () => {
    const { useApp } = await startApp({ theme, clean: true, realVersion: true });
    await viewport(1440, 900);
    const shoot = async (name: string) => {
      await settle();
      // Relative to this file: apps/desktop/test/ui/readme → docs/images.
      await page.screenshot({ path: `../../../../../docs/images/${name}-${theme}.png`, element: document.body });
    };
    for (const [name, section] of PICTURES) {
      await goTo(section);
      // The first table is empty; show one with rows.
      if (section === 'raw') await useApp.getState().loadRawPage('tb_character', 0, '');
      await shoot(name);
    }
    await goTo('characters');
    useApp.getState().setHeroTab('skills');
    await shoot('skills');
    useApp.getState().setHeroTab('info');
    expect(true).toBe(true);
  });
}
