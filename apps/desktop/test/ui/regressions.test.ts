// One test per UI bug the user reported (plan.md, section 2). Each fails on
// the code that had the bug.
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { Skill } from '@/lib/types';
import { goTo, problems, settle, startApp, until, viewport } from './harness';
import { layoutProblems, rects } from './layout';

let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  app = await startApp();
});

afterEach(() => {
  expect(problems.splice(0)).toEqual([]);
});

/** The tiles of the screen's grid, in order. */
function tiles(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('#app button[aria-pressed]')].filter(
    (button) => !button.closest('[role="dialog"]'),
  );
}

/** The detail panel beside the grid. */
function panel(): HTMLElement {
  const aside = document.querySelector<HTMLElement>('#app aside');
  if (!aside) throw new Error('no detail panel');
  return aside;
}

async function click(element: Element | null | undefined, modifiers: Array<'Shift' | 'Control'> = []): Promise<void> {
  if (!element) throw new Error('nothing to click');
  await page.elementLocator(element).click({ modifiers });
  await settle();
}

describe('equipment', () => {
  test('#1 a Shift-click selects the range and every selected tile shows the selection ring', async () => {
    await goTo('equipment');
    const grid = tiles();
    await click(grid[0]);
    await click(grid[4], ['Shift']);
    const selected = tiles().slice(0, 5);
    expect(selected.map((tile) => tile.getAttribute('aria-pressed'))).toEqual(Array(5).fill('true'));
    // In Chromium a Shift-click leaves the clicked tile with keyboard-style
    // focus; Playwright's click does not, so the test tabs onto it. Its ring
    // must still be the selection's.
    const [, , , fourth, fifth] = selected;
    if (!fourth || !fifth) throw new Error('fewer than five tiles');
    fourth.focus();
    await userEvent.keyboard('{Tab}');
    await settle();
    expect(document.activeElement).toBe(fifth);
    expect(fifth.matches(':focus-visible')).toBe(true);
    // A focused tile's ring may be thicker, but it keeps the selection's colour.
    const ringColour = (tile: Element) =>
      getComputedStyle(tile)
        .boxShadow.split(/,(?![^(]*\))/)
        .map((shadow) => shadow.trim())
        .find((shadow) => !shadow.startsWith('rgba(0, 0, 0, 0)'))
        ?.replace(/\s+[\d.]+px.*$/, '');
    const colours = selected.map(ringColour);
    expect(new Set(colours).size, colours.join('\n')).toBe(1);
    expect(colours[0]).toBeTruthy();
    await click(tiles()[0]);
  });

  test('#5 #9 the gear panel keeps its card and its column with the longest stat names', async () => {
    await goTo('equipment');
    // The first piece of each grade carries the longest stat names there are.
    await click(tiles()[0]);
    await until(() => panel().querySelectorAll('[data-slot="select-trigger"]').length > 0, 'the stat menus');
    expect(layoutProblems()).toEqual([]);
  });

  test('#9 an open stat menu fits the window', async () => {
    await goTo('equipment');
    await click(tiles()[0]);
    const trigger = panel().querySelector('[data-slot="select-trigger"]');
    if (!trigger) throw new Error('no stat menu');
    await click(trigger);
    await until(() => document.querySelector('[role="listbox"]') !== null, 'the menu to open');
    const menu = document.querySelector('[role="listbox"]');
    const rect = menu?.getBoundingClientRect();
    expect(rect && rect.right <= window.innerWidth && rect.left >= 0).toBe(true);
    expect(layoutProblems()).toEqual([]);
    await userEvent.keyboard('{Escape}');
    await settle();
  });

  test('#6 switching pieces does not move or resize the card', async () => {
    await goTo('equipment');
    // The panel's content grows with a piece's sub stats; its box and its card may not move.
    const card = () => panel().firstElementChild;
    const box = () => panel().closest('[data-slot="scroll-area"]');
    await click(tiles()[0]);
    const frame = () => box()?.parentElement;
    const before = rects({ box: box(), card: card() }, frame());
    for (const index of [1, 7, 13, 2]) {
      await click(tiles()[index]);
      expect(rects({ box: box(), card: card() }, frame())).toEqual(before);
    }
  });
});

describe('inventory', () => {
  test('#2 picking items keeps the add dialog and its buttons in place', async () => {
    await goTo('inventory');
    const open = [...document.querySelectorAll('#app button')].find(
      (button) => button.textContent?.trim() === 'Add item',
    );
    if (!open) throw new Error('no Add item button');
    await click(open);
    await until(() => document.querySelectorAll('[role="dialog"] button[aria-pressed]').length > 4, 'the catalog');
    const dialog = document.querySelector('[role="dialog"]');
    const options = () => document.querySelectorAll('[role="dialog"] button[aria-pressed]');
    // The dialog and its footer never move. The picked list opens with the
    // first pick (taking room from the catalog); its own buttons then stay put.
    const footer = () =>
      Object.fromEntries(
        [...(dialog?.querySelectorAll('[data-slot="dialog-footer"] button') ?? [])].map((button, index) => [
          `footer ${index}`,
          button,
        ]),
      );
    const panel = () =>
      Object.fromEntries(
        [...(dialog?.querySelectorAll('button:not([aria-pressed]):not([data-slot="dialog-close"])') ?? [])]
          .filter((button) => !button.closest('[data-slot="dialog-footer"]') && button.textContent?.trim())
          .map((button, index) => [`panel ${index}`, button]),
      );
    const frame = rects({ dialog, ...footer() });
    // Nothing picked: one line, not an empty box.
    expect(Object.keys(panel())).toEqual([]);
    await click(options()[0]);
    expect(rects({ dialog, ...footer() })).toEqual(frame);
    const controls = rects(panel());
    expect(Object.keys(controls).length).toBeGreaterThan(0);
    for (let index = 1; index < 4; index += 1) {
      await click(options()[index], ['Control']);
      expect(rects({ dialog, ...footer() })).toEqual(frame);
      expect(rects(panel())).toEqual(controls);
    }
    expect(layoutProblems()).toEqual([]);
    await userEvent.keyboard('{Escape}');
    await settle();
  });
});

describe('heroes', () => {
  test('#3 a skill reaching its cap keeps its buttons where they were', async () => {
    const { useApp } = app;
    await goTo('characters');
    const hero = useApp
      .getState()
      .characters.find((character) => character.joined && character.level < character.limits.level);
    if (!hero) throw new Error('no hero below the level cap');
    await useApp.getState().selectCharacter(hero.cid);
    useApp.getState().setHeroTab('skills');
    await goTo('characters');
    const skills = useApp.getState().skills;
    const chosen = skills.find((skill) => skill.editable);
    if (!chosen) throw new Error('no editable skill');
    // The panel shows the first skill: put the chosen one there, then change only its level.
    const withLevel = (level: number) =>
      useApp.setState({
        skills: [{ ...chosen, level, saved: true }, ...skills.filter((skill: Skill) => skill !== chosen)],
      });
    withLevel(1);
    await settle();
    const controls = () => {
      const aside = [...document.querySelectorAll('#app aside')].at(-1) ?? null;
      const buttons = [...(aside?.querySelectorAll('button') ?? [])];
      return {
        lower: buttons.find((button) => button.textContent?.startsWith('Lower')) ?? null,
        raise: buttons.find((button) => button.textContent?.startsWith('Raise')) ?? null,
        max: buttons.find((button) => button.textContent?.startsWith('Max')) ?? null,
      };
    };
    const cap = Number(controls().max?.textContent?.replace(/\D/g, ''));
    expect(cap).toBeGreaterThan(1);
    const before = rects(controls());
    for (const level of [2, cap - 1, cap]) {
      withLevel(level);
      await settle();
      expect(rects(controls())).toEqual(before);
    }
  });
});

describe('breakthrough', () => {
  test('#10 a hero breaks through only at the level cap of its stage', async () => {
    const { useApp } = app;
    await goTo('characters');
    const heroes = useApp.getState().characters.filter((hero) => hero.joined && hero.ascend < hero.limits.ascend);
    const below = heroes.find((hero) => hero.level < hero.limits.level);
    const atCap = heroes.find((hero) => hero.level >= hero.limits.level);
    if (!below || !atCap) throw new Error('the save needs a hero below the cap and one at it');
    const button = () =>
      [...document.querySelectorAll<HTMLButtonElement>('#app button')].find(
        (each) => each.textContent?.trim() === 'Break through',
      );
    for (const [hero, enabled] of [
      [below, false],
      [atCap, true],
    ] as const) {
      await useApp.getState().selectCharacter(hero.cid);
      await settle();
      expect(button()?.disabled, `Lv. ${hero.level} / ${hero.limits.level}`).toBe(!enabled);
    }
  });
});

describe('icons', () => {
  test('#11 a screen loads its own small icon files, never the whole sprite sheet', async () => {
    for (const section of ['mounts', 'inventory', 'characters'] as const) {
      await goTo(section);
      const urls = new Set<string>();
      for (const element of document.querySelectorAll('#app *')) {
        for (const [, url] of getComputedStyle(element).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) {
          if (url) urls.add(url);
        }
      }
      const all = [...urls];
      expect(
        all.filter((url) => url.includes('sprite')),
        `${section} draws from the 4096-pixel sheet`,
      ).toEqual([]);
      const icons = all.filter((url) => /\/icons\/[0-9a-f]{8}\/\d+\.webp$/.test(url));
      expect(icons.length, `${section} icons`).toBeGreaterThan(5);
      for (const url of icons) {
        const image = new Image();
        image.src = url;
        await image.decode();
        expect(Math.max(image.naturalWidth, image.naturalHeight), url).toBeLessThanOrEqual(128);
      }
    }
  });
});

describe('karma', () => {
  test('#7 a karma above its level cap says so', async () => {
    await goTo('karma');
    const labels: string[] = [];
    for (const tile of tiles()) {
      await click(tile);
      const button = [...panel().querySelectorAll('button')].find((each) => /level cap/.test(each.textContent ?? ''));
      labels.push(button?.textContent?.trim() ?? '');
    }
    expect(labels.some((label) => label.startsWith('Above the level cap'))).toBe(true);
  });
});

describe('costumes', () => {
  test('#8 a costume worn by another hero shows that hero, not "Not worn"', async () => {
    await goTo('costumes');
    const worn = tiles().filter((tile) => tile.textContent?.includes('Worn'));
    expect(worn.length).toBeGreaterThan(0);
    for (const tile of worn) {
      await click(tile);
      const wearer = panel().querySelector('[aria-label="Costume wearer"]');
      expect(wearer, 'the wearer menu').not.toBeNull();
      // The menu shows the hero wearing it: not "Not worn", and not blank.
      const shown = wearer?.textContent?.trim() ?? '';
      expect(shown).not.toBe('');
      expect(shown).not.toBe('Not worn');
    }
  });
});

describe('quests', () => {
  test('#12 the category tabs wrap below each other, not over the search field', async () => {
    try {
      // Narrow enough that the seven tabs take two rows.
      await viewport(1000, 800);
      await goTo('quests');
      const list = document.querySelector<HTMLElement>('#app [role="tablist"]');
      const search = document.querySelector<HTMLElement>('#app input[placeholder^="Search quests"]');
      if (!list || !search) throw new Error('no quest tabs or search field');
      const triggers = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
      const rows = new Set(triggers.map((each) => Math.round(each.getBoundingClientRect().top)));
      expect(rows.size, 'tab rows at 1000 px').toBeGreaterThan(1);
      const box = list.getBoundingClientRect();
      for (const trigger of triggers) {
        expect(trigger.getBoundingClientRect().bottom, trigger.textContent ?? '').toBeLessThanOrEqual(box.bottom + 1);
      }
      expect(box.bottom).toBeLessThanOrEqual(search.getBoundingClientRect().top);
    } finally {
      await viewport(1280, 800);
    }
  });

  test('#13 quest names show "&", not the XML entity "&amp;"', async () => {
    await goTo('quests');
    const all = [...document.querySelectorAll<HTMLElement>('#app [role="tab"]')].find((tab) =>
      tab.textContent?.startsWith('All'),
    );
    const search = document.querySelector<HTMLInputElement>('#app input[placeholder^="Search quests"]');
    if (!all || !search) throw new Error('no All tab or search field');
    await click(all);
    await userEvent.fill(search, 'Rolling');
    await settle();
    const text = document.querySelector('#app main')?.textContent ?? '';
    expect(text).toContain('Rolling & Jumping');
    expect(text).not.toMatch(/&(amp|lt|gt|quot|apos|#\d+);/);
    await userEvent.fill(search, '');
    await settle();
  });
});
