import { Command } from 'commander';
import { ZhihuBrowser } from '../../core/browser.js';
import { loginInteractive, loginWithCookies } from '../../core/auth.js';

export const loginCommand = new Command('login')
  .description('Login to Zhihu (opens browser)')
  .option('--import <file>', 'Import cookies from file')
  .option('--headless', 'Run browser in headless mode')
  .action(async (options) => {
    const browser = new ZhihuBrowser();
    await browser.launch(options.headless || false);

    try {
      if (options.import) {
        await loginWithCookies(browser, options.import);
      } else {
        await loginInteractive(browser);
      }
    } finally {
      await browser.close();
    }
  });
