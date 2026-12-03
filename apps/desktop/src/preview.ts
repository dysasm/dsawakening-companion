// Browser preview: the real UI against answers recorded from one save by the
// `preview_fixture` example. Read commands replay the recording; writes do
// nothing. Served only by `pnpm preview:ui`, never built into the app.
//
// Query parameters set the starting view: `fixture` (a recording's name when
// several are served), `section`, `hero` (a CID), `tab` (the hero tab), `theme`, `rewards=off` and
// `undo` for the two world-progress settings, and `trace` to list commands the recording does not
// answer.
import type { HeroTab, Section, Settings } from '@/lib/types';
import { type Fixture, installPreviewBackend } from './preview-backend';

// Headless screenshots have no console, so failures are printed on the page.
function report(text: string): void {
  const line = document.createElement('pre');
  line.style.cssText =
    'position:fixed;left:0;right:0;bottom:0;z-index:9999;margin:0;padding:8px;background:#7f1d1d;color:#fff;font:12px monospace;white-space:pre-wrap';
  line.textContent = text;
  document.body.append(line);
}
window.addEventListener('error', (event) => report(`error: ${event.message}`));
window.addEventListener('unhandledrejection', (event) =>
  report(`rejection: ${String(event.reason?.stack ?? event.reason)}`),
);

const params = new URLSearchParams(window.location.search);
const VALID_THEMES = new Set<Settings['theme']>(['system', 'light', 'dark']);
const rawTheme = params.get('theme') ?? 'dark';
const theme: Settings['theme'] = VALID_THEMES.has(rawTheme as Settings['theme'])
  ? (rawTheme as Settings['theme'])
  : 'dark';
const settings: Settings = {
  language: 'en',
  theme,
  compactRows: false,
  showUnknown: false,
  lastFolder: null,
  grantRewards: params.get('rewards') !== 'off',
  allowUndo: params.has('undo'),
};

const response = await fetch(`/__preview/fixture.json?name=${encodeURIComponent(params.get('fixture') ?? 'fixture')}`);
if (!response.ok) throw new Error(`Preview fixture failed to load (${response.status})`);
const fixture: Fixture = await response.json();

installPreviewBackend({
  fixture,
  settings,
  onUnrecorded: params.has('trace') ? (command) => report(`unrecorded command: ${command}`) : undefined,
});

await import('./main.tsx');

const { NAV_ITEMS } = await import('@/lib/nav');
const { useApp } = await import('@/lib/store');
const rawSection = params.get('section');
const section = NAV_ITEMS.some((item) => item.id === rawSection) ? (rawSection as Section) : null;
const hero = params.get('hero');
const tab = params.get('tab') as HeroTab | null;
let applied = false;
function applyQueryParams(): void {
  const state = useApp.getState();
  if (applied || !state.booted || !state.save) return;
  applied = true;
  if (section) state.setSection(section);
  if (tab) state.setHeroTab(tab);
  if (hero) void state.selectCharacter(Number(hero));
}
const unsubscribe = useApp.subscribe(() => {
  applyQueryParams();
  if (applied) unsubscribe();
});
applyQueryParams();
