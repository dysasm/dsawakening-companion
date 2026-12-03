import { describe, expect, it } from 'vitest';
import { stripRichText } from '@/components/game-text';
import { formatStatValue, gameText, uiText } from '@/lib/game';
import { APP_GROUP, NAV_GROUPS, NAV_ITEMS, SECTION_LABELS } from '@/lib/nav';
import { compareDbid, formatBytes, formatDate, formatNumber, itemName } from '@/lib/store';
import type { Item } from '@/lib/types';

const ITEM: Item = {
  cid: 1000001,
  nameFr: 'Or',
  nameEn: 'Gold',
  category: 'currency',
  kind: 'CURRENCY',
  grade: 'NORMAL',
  group: '0',
  iconPath: '',
  iconX: 0,
  iconY: 0,
  known: true,
  icon: false,
};

describe('formatting helpers', () => {
  it('groups large numbers with commas', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(999_999_999_999)).toBe('999,999,999,999');
  });

  it('scales byte counts', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('treats a zero timestamp as unknown', () => {
    expect(formatDate(0)).toBe('Unknown');
    expect(formatDate(Date.UTC(2024, 0, 2, 3, 4, 5))).not.toBe('Unknown');
  });

  it('falls back to English when a French name is missing', () => {
    expect(itemName(ITEM, 'en')).toBe('Gold');
    expect(itemName(ITEM, 'fr')).toBe('Or');
    expect(itemName({ ...ITEM, nameFr: '' }, 'fr')).toBe('Gold');
  });

  it('orders 64-bit ids without losing precision', () => {
    const ids = ['70000000887056247', '70000000530855168', '70000000887056248'];
    expect(ids.sort(compareDbid)).toEqual(['70000000530855168', '70000000887056247', '70000000887056248']);
    expect(compareDbid('9007199254740993', '9007199254740992')).toBe(1);
    expect(compareDbid('9007199254740993', '9007199254740993')).toBe(0);
  });

  it('formats negative percentage stats cleanly and falls back French text to English', () => {
    expect(formatStatValue(-0.0055, true)).toBe('-0.55%');
    expect(formatStatValue(0.063611, true)).toBe('6.36%');
    expect(gameText({ en: 'Attack', fr: '' }, 'fr')).toBe('Attack');
    expect(gameText({ en: 'Attack', fr: 'Attaque' }, 'fr')).toBe('Attaque');
    expect(
      uiText(
        {
          tabs: [],
          strings: { owned: { en: 'Owned: {0}', fr: '' } },
          starIcon: { iconX: 0, iconY: 0 },
          maxStamina: 100,
        },
        'owned',
        'fr',
        '$&10',
      ),
    ).toBe('Owned: $&10');
    expect(stripRichText('<Orange>Hello</> <br/>world')).toBe('Hello world');
  });
});

describe('navigation', () => {
  it('has a unique label for every section', () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of NAV_ITEMS) expect(SECTION_LABELS[item.id]).toBe(item.label);
  });

  it('keeps every section in a known group', () => {
    for (const item of NAV_ITEMS) expect([...NAV_GROUPS, APP_GROUP]).toContain(item.group);
  });

  it('keeps Settings apart from the screens that edit the save', () => {
    expect(NAV_ITEMS.find((item) => item.id === 'settings')?.group).toBe(APP_GROUP);
  });
});
