import { chromium, Browser, BrowserContext, Page } from 'playwright';
import path from 'node:path';
import fs from 'node:fs/promises';

const CONFIG_DIR = path.join(process.env.HOME || '~', '.zhiwho');
const COOKIES_FILE = path.join(CONFIG_DIR, 'cookies.json');

export class ZhihuBrowser {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  async launch(headless = false): Promise<void> {
    this.browser = await chromium.launch({
      headless,
      args: [
        '--disable-blink-features=AutomationControlled',
      ],
    });

    this.context = await this.browser.newContext({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'zh-CN',
    });

    await this.context.addInitScript(`
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
    `);

    this.page = await this.context.newPage();
  }

  async loadCookies(): Promise<boolean> {
    try {
      const data = await fs.readFile(COOKIES_FILE, 'utf-8');
      const cookies = JSON.parse(data);
      if (this.context && cookies.length > 0) {
        await this.context.addCookies(cookies);
        return true;
      }
    } catch {
      // No cookies file
    }
    return false;
  }

  async saveCookies(): Promise<void> {
    if (!this.context) return;
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    const cookies = await this.context.cookies();
    await fs.writeFile(COOKIES_FILE, JSON.stringify(cookies, null, 2));
  }

  async importCookies(filePath: string): Promise<void> {
    const data = await fs.readFile(filePath, 'utf-8');
    const cookies = JSON.parse(data);
    if (this.context) {
      await this.context.addCookies(cookies);
      await this.saveCookies();
    }
  }

  getPage(): Page {
    if (!this.page) throw new Error('Browser not launched. Call launch() first.');
    return this.page;
  }

  isAlive(): boolean {
    return this.page !== null && this.browser !== null;
  }

  async navigate(url: string): Promise<void> {
    const page = this.getPage();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (err) {
      // If navigation fails, try to recover by creating a new page
      if (this.context) {
        try {
          this.page = await this.context.newPage();
          await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        } catch {
          throw err; // Throw original error if recovery fails
        }
      } else {
        throw err;
      }
    }
  }

  async waitForContent(selector: string, timeout = 10000): Promise<void> {
    const page = this.getPage();
    await page.waitForSelector(selector, { timeout });
  }

  async screenshot(path: string): Promise<void> {
    const page = this.getPage();
    await page.screenshot({ path, fullPage: true });
  }

  async evaluate<T = unknown>(expression: string): Promise<T> {
    const page = this.getPage();
    return await page.evaluate(expression as never) as T;
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
      this.page = null;
    }
  }
}
