import { Command } from 'commander';
import chalk from 'chalk';
import { ZhihuBrowser } from '../../core/browser.js';

export const feedCommand = new Command('feed')
  .description('Browse Zhihu feed')
  .action(async () => {
    const browser = new ZhihuBrowser();

    try {
      await browser.launch(true);
      await browser.loadCookies();

      const { startTUI } = await import('../../tui/feed.js');
      await startTUI(browser);
    } catch (err) {
      console.log(chalk.red(`Error: ${err}`));
    } finally {
      await browser.close();
    }
  });
