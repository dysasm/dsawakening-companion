// UI tests: the real screens in headless Chromium, against the synthetic save's
// recording (test/ui/global-setup.ts). `pnpm test:ui`; `pnpm test:ui -u` to
// accept new screenshots. See plan.md, phase 2.
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

// Linux and Windows draw text differently even with the same fonts, so the
// committed screenshots are Linux ones and only Linux compares pixels.
const comparePixels = process.platform === 'linux';

export default mergeConfig(
  viteConfig({ mode: 'test', command: 'serve' }),
  defineConfig({
    test: {
      name: 'ui',
      include: ['test/ui/**/*.test.ts'],
      globalSetup: ['test/ui/global-setup.ts'],
      // Each browser holds the app and its art; two keep the WSL machine responsive.
      maxWorkers: 2,
      testTimeout: 30_000,
      env: { DSA_COMPARE_PIXELS: comparePixels ? '1' : '', DSA_README_IMAGES: process.env.DSA_README_IMAGES ?? '' },
      browser: {
        enabled: true,
        headless: true,
        provider: playwright({ contextOptions: { reducedMotion: 'reduce', deviceScaleFactor: 1 } }),
        instances: [{ browser: 'chromium' }],
        viewport: { width: 1280, height: 800 },
        screenshotFailures: false,
        expect: {
          toMatchScreenshot: {
            comparatorName: 'pixelmatch',
            comparatorOptions: { threshold: 0.2, allowedMismatchedPixelRatio: 0.002 },
          },
        },
      },
    },
  }),
);
