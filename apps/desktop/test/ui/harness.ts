// Starts the real app in the test's browser frame against the synthetic save,
// and collects every error and warning it prints. Each test file runs in its
// own frame, so each file starts the app once (in `beforeAll`).
import { vi } from 'vitest';
import { page } from 'vitest/browser';
import type { Section, Settings } from '@/lib/types';
import type { Fixture } from '@/preview-backend';
import { installPreviewBackend } from '@/preview-backend';

export interface StartOptions {
  section?: Section;
  language?: Settings['language'];
  theme?: Settings['theme'];
  /** Hide the synthetic save's deliberate consistency problems (for README pictures). */
  clean?: boolean;
  /**
   * Show the real app version. Screenshot tests leave this off: they show
   * 0.0.0, so a version bump changes none of their pixels.
   */
  realVersion?: boolean;
}

/** Console errors and warnings, page errors and unhandled rejections seen so far. */
export const problems: string[] = [];

/** Messages third-party code prints that say nothing about this app. */
const IGNORED = [/Download the React DevTools/];

function watchConsole(): void {
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      const text = args.map((arg) => (arg instanceof Error ? (arg.stack ?? arg.message) : String(arg))).join(' ');
      if (!IGNORED.some((pattern) => pattern.test(text))) problems.push(`console.${level}: ${text}`);
      original(...args);
    };
  }
  window.addEventListener('error', (event) => problems.push(`pageerror: ${event.message}`));
  window.addEventListener('unhandledrejection', (event) =>
    problems.push(`unhandledrejection: ${String(event.reason?.stack ?? event.reason)}`),
  );
  // The store reports failed commands as error toasts, not on the console.
  const seen = new WeakSet<Element>();
  new MutationObserver(() => {
    for (const toast of document.querySelectorAll('[data-sonner-toast][data-type="error"]')) {
      if (seen.has(toast)) continue;
      seen.add(toast);
      problems.push(`error toast: ${toast.textContent?.trim()}`);
    }
  }).observe(document.body, { childList: true, subtree: true });
}

/** Starts the app on the synthetic save and waits for it to settle. */
export async function startApp({
  section = 'overview',
  language = 'en',
  theme = 'dark',
  clean = false,
  realVersion = false,
}: StartOptions = {}) {
  watchConsole();
  // Tests compare positions and pixels; nothing may still be moving.
  const style = document.createElement('style');
  style.textContent =
    '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}';
  document.head.append(style);
  if (!document.getElementById('app')) {
    const container = document.createElement('div');
    container.id = 'app';
    document.body.append(container);
  }
  const response = await fetch('/__preview/fixture.json?name=synthetic');
  if (!response.ok) throw new Error(`the synthetic save's recording did not load (${response.status})`);
  const fixture: Fixture = await response.json();
  if (!realVersion) (fixture.app_info as { version: string }).version = '0.0.0';
  if (clean) {
    const current = fixture.save_current as { consistency?: Record<string, unknown[]> };
    if (current.consistency) {
      for (const key of Object.keys(current.consistency)) current.consistency[key] = [];
    }
  }
  installPreviewBackend({
    fixture,
    settings: {
      language,
      theme,
      compactRows: false,
      showUnknown: false,
      lastFolder: null,
      grantRewards: true,
      allowUndo: false,
    },
  });
  await import('@/main.tsx');
  const { useApp } = await import('@/lib/store');
  await until(() => useApp.getState().booted && useApp.getState().save !== null, 'the app to open the save');
  await goTo(section);
  return { useApp };
}

/** Opens a section and waits for it to settle. */
export async function goTo(section: Section): Promise<void> {
  const { useApp } = await import('@/lib/store');
  useApp.getState().setSection(section);
  await settle();
}

/** Waits until no command is pending, no spinner shows, and two frames have drawn. */
export async function settle(): Promise<void> {
  const { useApp } = await import('@/lib/store');
  await until(() => {
    const state = useApp.getState();
    return state.pending === null && !state.loading && document.querySelector('[data-slot="spinner"]') === null;
  }, 'the screen to settle');
  await fonts();
  await frames(2);
}

/** Waits for `done` to hold, failing after 15 s with what was awaited. */
export async function until(done: () => boolean, what: string): Promise<void> {
  await vi.waitFor(
    () => {
      if (!done()) throw new Error(`timed out waiting for ${what}`);
    },
    { timeout: 15_000, interval: 25 },
  );
}

/** Icons are CSS backgrounds, one small file each; screenshots wait for them like images. */
const loadedIcons = new Set<string>();

async function fonts(): Promise<void> {
  await document.fonts.ready;
  const icons = new Set<string>();
  for (const element of document.querySelectorAll<HTMLElement>('[style*="icons/"]')) {
    for (const [, url] of element.style.backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) {
      if (url && !loadedIcons.has(url)) icons.add(url);
    }
  }
  await Promise.all([
    ...[...document.images].filter((image) => !image.complete).map((image) => image.decode().catch(() => undefined)),
    ...[...icons].map(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode().catch(() => undefined);
      loadedIcons.add(url);
    }),
  ]);
}

export function frames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) => (left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(count);
  });
}

/** Sets the viewport and waits for the layout to follow. */
export async function viewport(width: number, height: number): Promise<void> {
  await page.viewport(width, height);
  await settle();
}

/** Whether this host compares screenshots (Linux only; see vitest.ui.config.ts). */
export const comparePixels = import.meta.env.DSA_COMPARE_PIXELS === '1' || process.env.DSA_COMPARE_PIXELS === '1';
