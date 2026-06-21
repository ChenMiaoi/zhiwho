import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { ZhihuBrowser } from '../../core/browser.js';
import { listCollections } from '../../core/zhihu.js';
import { formatCollectionList, formatError, formatSuccess } from '../../core/format.js';

export const collectionCommand = new Command('collection')
  .description('Manage Zhihu collections')
  .option('--headless', 'Run browser in headless mode');

collectionCommand
  .command('list')
  .description('List all collections')
  .action(async (options) => {
    const parent = collectionCommand.opts();
    const browser = new ZhihuBrowser();
    const spinner = ora('Fetching collections...').start();

    try {
      await browser.launch(parent.headless || true);
      const collections = await listCollections(browser);

      spinner.succeed(formatSuccess('Found ' + collections.length + ' collections'));
      console.log(formatCollectionList(collections));
    } catch (err) {
      spinner.fail(formatError(`Error: ${err}`));
    } finally {
      await browser.close();
    }
  });

collectionCommand
  .command('create')
  .description('Create a new collection')
  .argument('<name>', 'Collection name')
  .action(async (name: string) => {
    console.log(chalk.yellow('Creating collections via browser automation...'));
    console.log(chalk.gray('TODO: Implement collection creation'));
  });
