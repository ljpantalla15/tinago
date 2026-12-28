import { test, expect } from '@playwright/test';
import { ADMIN, BHW, mockApi, passGate, session } from './helpers.js';

// Every main screen fits small phones, phones held sideways, tablets, and large monitors (BUILD_PLAN.md 5.2).
const SIZES = [[320, 568], [430, 932], [667, 375], [768, 1024], [1024, 768], [1920, 1080]];
const SCREENS = {
  BHW: ['/', '/round', '/households', '/households/new', '/residents', '/masterlists', '/me'],
  ADMIN: ['/rounds', '/households', '/residents', '/masterlists', '/users', '/me'],
};

for (const [role, user] of [['BHW', BHW], ['ADMIN', ADMIN]]) {
  for (const path of SCREENS[role]) {
    test(`${role} ${path} has no sideways scroll at any size`, async ({ page, viewport }) => {
      test.skip(viewport.width !== 360, 'Sizes are set inside the test, so one project is enough');
      await session(page, user);
      await mockApi(page);
      await page.goto(path);
      if (role === 'BHW') await passGate(page);
      await expect(page.locator('[data-screen-title]')).toBeVisible();
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await expect.poll(() => page.evaluate((w) => document.documentElement.scrollWidth - w, width), { message: `${width} x ${height}` }).toBeLessThanOrEqual(0);
      }
    });
  }
}
