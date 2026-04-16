import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";

export interface ContextOptions {
  resolution: { width: number; height: number };
  recordVideo: boolean;
  videoDir?: string;
  baseURL?: string;
  storageState?: ReturnType<BrowserContext["storageState"]> extends Promise<infer T> ? T : never;
}

export interface BrowserSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
}

export async function launch(headless: boolean): Promise<Browser> {
  return chromium.launch({ headless });
}

export async function createContext(
  browser: Browser,
  options: ContextOptions,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: options.resolution,
    ...(options.baseURL ? { baseURL: options.baseURL } : {}),
    ...(options.storageState ? { storageState: options.storageState } : {}),
    ...(options.recordVideo && options.videoDir
      ? { recordVideo: { dir: options.videoDir, size: options.resolution } }
      : {}),
  });
  const page = await context.newPage();
  return { context, page };
}

export async function closeContext(
  context: BrowserContext,
): Promise<string | undefined> {
  const pages = context.pages();
  const videoPath = pages[0]?.video()?.path();
  await context.close();
  return videoPath;
}

/** Convenience: launch browser + create single context (used by validate) */
export async function launchBrowser(options: {
  headless: boolean;
  resolution: { width: number; height: number };
  recordVideo: boolean;
  videoDir?: string;
  baseURL?: string;
}): Promise<BrowserSession> {
  const browser = await launch(options.headless);
  const { context, page } = await createContext(browser, options);
  return { browser, context, page };
}

export async function closeBrowser(session: BrowserSession): Promise<string | undefined> {
  const videoPath = session.page.video()?.path();
  await session.context.close();
  await session.browser.close();
  return videoPath;
}
