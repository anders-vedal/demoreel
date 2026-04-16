import type { Page } from "@playwright/test";

export const hooks: Record<string, (page: Page) => Promise<void>> = {
  "setup-mock-data": async (page) => {
    // Intercept API calls with mock data for the demo
    await page.route("**/api/**", async (route) => {
      const url = route.request().url();

      // Example: mock a dashboard endpoint
      // if (url.includes("/api/dashboard")) {
      //   await route.fulfill({
      //     json: { metrics: { users: 1234, revenue: 56789 } },
      //   });
      //   return;
      // }

      // Let all other requests through
      await route.continue();
    });
  },
};
