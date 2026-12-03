// Generic layout checks, run on every screen and every opened panel, dialog
// or menu. Each returns a list of problems, empty when the layout is sound, so
// a failing test names every offending element at once.
//
// An element may opt out of one check with `data-layout-ok="overflow"` (or
// "aspect"), for a deliberate effect; say why next to it.

/** Menus, dialogs and tooltips render in portals on `document.body`. */
export const PORTALS =
  '[data-radix-popper-content-wrapper], [role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]';

/** The roots to check: the app itself and every open portal. */
export function roots(): Element[] {
  const app = document.getElementById('app');
  return [...(app ? [app] : []), ...document.querySelectorAll(PORTALS)];
}

function visible(element: Element): boolean {
  if (element.closest('[aria-hidden="true"], .sr-only, [hidden], [data-state="closed"], defs')) return false;
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || style.position === 'fixed') return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function describe(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const slot = element.getAttribute('data-slot');
  const label = element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40) ?? '';
  const classes = typeof element.className === 'string' ? element.className.split(/\s+/).slice(0, 4).join('.') : '';
  return `<${tag}${slot ? ` data-slot=${slot}` : ''}${classes ? ` .${classes}` : ''}> "${label}"`;
}

function optedOut(element: Element, check: string): boolean {
  return element.closest(`[data-layout-ok~="${check}"]`) !== null;
}

/** The nearest ancestor that clips horizontally, below `root`. */
function clipper(element: Element, root: Element): Element | null {
  for (let node = element.parentElement; node && node !== root.parentElement; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowX;
    if (overflow !== 'visible') return node;
  }
  return null;
}

/**
 * Elements cut off on the right or left: wider than the box that clips them,
 * when that box cannot scroll sideways. This is the cut-off side panel (#9).
 * Content inside a box that scrolls sideways is fine; so is the page itself
 * scrolling sideways, which `noPageScroll` reports instead.
 */
export function horizontalOverflow(scope: Element[] = roots()): string[] {
  const found: string[] = [];
  for (const root of scope) {
    for (const element of root.querySelectorAll('*')) {
      if (!visible(element) || optedOut(element, 'overflow')) continue;
      const box = clipper(element, root);
      if (!box) continue;
      const overflow = getComputedStyle(box).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') continue;
      const inner = element.getBoundingClientRect();
      const outer = box.getBoundingClientRect();
      const style = getComputedStyle(box);
      const left = outer.left + Number.parseFloat(style.borderLeftWidth);
      const right = outer.right - Number.parseFloat(style.borderRightWidth);
      if (inner.right > right + 1 || inner.left < left - 1) {
        found.push(
          `${describe(element)} spans ${Math.round(inner.left)}–${Math.round(inner.right)}px but ${describe(box)} shows ${Math.round(left)}–${Math.round(right)}px`,
        );
      }
    }
  }
  return dedupe(found);
}

/** The document scrolling sideways means something is wider than the window. */
export function noPageScroll(): string[] {
  const { scrollWidth, clientWidth } = document.documentElement;
  return scrollWidth > clientWidth + 1 ? [`the page is ${scrollWidth}px wide in a ${clientWidth}px window`] : [];
}

/**
 * Elements with an aspect ratio that lost it: the squashed card (#5). A flex
 * column that shrinks its children ignores `aspect-ratio`, so a card drawn at
 * 460/200 can end up a sliver.
 */
export function collapsed(scope: Element[] = roots()): string[] {
  const found: string[] = [];
  for (const root of scope) {
    for (const element of root.querySelectorAll('*')) {
      if (!visible(element) || optedOut(element, 'aspect')) continue;
      const ratio = getComputedStyle(element).aspectRatio;
      if (!ratio || ratio === 'auto') continue;
      const [width, height = '1'] = ratio.replace('auto', '').trim().split('/');
      const wanted = Number.parseFloat(width ?? '') / Number.parseFloat(height);
      if (!Number.isFinite(wanted) || wanted <= 0) continue;
      const rect = element.getBoundingClientRect();
      const actual = rect.width / rect.height;
      if (Math.abs(actual - wanted) / wanted > 0.05) {
        found.push(`${describe(element)} is ${rect.width.toFixed(0)}×${rect.height.toFixed(0)}, not ${ratio}`);
      }
    }
  }
  return dedupe(found);
}

/**
 * Scroll areas whose content is cut off but cannot scroll. Radix's viewport is
 * `height: 100%`, so a root with only a `max-h-*` and no definite height clips
 * its content without ever scrolling.
 */
export function stuckScrollAreas(scope: Element[] = roots()): string[] {
  const found: string[] = [];
  for (const root of scope) {
    for (const area of root.querySelectorAll('[data-slot="scroll-area"]')) {
      if (!visible(area)) continue;
      const viewport = area.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
      if (!viewport) continue;
      const content = viewport.firstElementChild?.getBoundingClientRect().height ?? 0;
      const shown = area.getBoundingClientRect().height;
      const scrolls = viewport.scrollHeight > viewport.clientHeight + 1;
      if (content > shown + 1 && !scrolls) {
        found.push(`${describe(area)} shows ${shown.toFixed(0)}px of ${content.toFixed(0)}px and cannot scroll`);
      }
    }
  }
  return dedupe(found);
}

/** Every generic check at once. */
export function layoutProblems(scope?: Element[]): string[] {
  return [...noPageScroll(), ...horizontalOverflow(scope), ...collapsed(scope), ...stuckScrollAreas(scope)];
}

/**
 * Where named elements are, compared before and after an action. With an
 * `anchor`, positions are relative to it, so scrolling the page does not count
 * as a move.
 */
export function rects(elements: Record<string, Element | null>, anchor?: Element | null): Record<string, string> {
  const origin = anchor?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return Object.fromEntries(
    Object.entries(elements).map(([name, element]) => {
      if (!element) return [name, 'missing'];
      const rect = element.getBoundingClientRect();
      const left = Math.round(rect.left - origin.left);
      const top = Math.round(rect.top - origin.top);
      return [name, `${left},${top} ${Math.round(rect.width)}×${Math.round(rect.height)}`];
    }),
  );
}

function dedupe(list: string[]): string[] {
  return [...new Set(list)].slice(0, 20);
}
