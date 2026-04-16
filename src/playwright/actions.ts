import type { Page } from "@playwright/test";
import type { ActionStep, HooksMap } from "../types.js";

export async function highlight(page: Page, selector: string, durationMs = 2000): Promise<void> {
  await page.locator(selector).evaluate((el, duration) => {
    const overlay = document.createElement("div");
    const rect = el.getBoundingClientRect();
    Object.assign(overlay.style, {
      position: "fixed",
      top: `${rect.top - 4}px`,
      left: `${rect.left - 4}px`,
      width: `${rect.width + 8}px`,
      height: `${rect.height + 8}px`,
      border: "3px solid #3b82f6",
      borderRadius: "8px",
      backgroundColor: "rgba(59, 130, 246, 0.08)",
      zIndex: "99999",
      pointerEvents: "none",
      transition: "opacity 0.3s ease",
    });
    document.body.appendChild(overlay);
    setTimeout(() => {
      overlay.style.opacity = "0";
      setTimeout(() => overlay.remove(), 300);
    }, duration);
  }, durationMs);
  await page.waitForTimeout(durationMs + 300);
}

export async function scrollTo(page: Page, selector: string): Promise<void> {
  await page.locator(selector).evaluate((el) => {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  await page.waitForTimeout(800);
}

export async function typeNaturally(page: Page, selector: string, text: string): Promise<void> {
  await page.locator(selector).click();
  await page.locator(selector).pressSequentially(text, { delay: 60 });
}

export async function executeAction(
  page: Page,
  step: ActionStep,
  hooks?: HooksMap,
): Promise<void> {
  switch (step.type) {
    case "navigate":
      await page.goto(step.path!);
      break;
    case "click":
      await page.locator(step.selector!).click();
      break;
    case "hover":
      await page.locator(step.selector!).hover();
      break;
    case "highlight":
      await highlight(page, step.selector!);
      break;
    case "type":
      await typeNaturally(page, step.selector!, step.text!);
      break;
    case "scroll":
      await scrollTo(page, step.selector!);
      break;
    case "wait_selector":
      await page.waitForSelector(step.selector!, { timeout: 10_000 });
      break;
    case "wait_load":
      await page.waitForLoadState("networkidle");
      break;
    case "pause":
      await page.waitForTimeout((step.seconds ?? 1) * 1000);
      break;
    case "screenshot":
      await page.screenshot({ path: `debug-${Date.now()}.png` });
      break;
    case "run_hook": {
      const hook = hooks?.[step.hookName!];
      if (!hook) {
        const available = hooks ? Object.keys(hooks).join(", ") : "none";
        throw new Error(
          `Hook "${step.hookName}" not found. Available hooks: ${available}`,
        );
      }
      await hook(page);
      break;
    }
  }
}
