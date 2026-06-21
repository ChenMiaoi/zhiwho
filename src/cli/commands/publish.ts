import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { ZhihuBrowser } from '../../core/browser.js';
import { loginWithCookies } from '../../core/auth.js';
import { publishArticle, answerQuestion } from '../../core/zhihu.js';
import { formatSuccess, formatError, formatInfo } from '../../core/format.js';

export const publishCommand = new Command('publish')
  .description('Publish an article to Zhihu')
  .argument('<file>', 'Markdown file to publish')
  .option('-c, --collection <name>', 'Publish to collection')
  .action(async (file: string, options) => {
    const browser = new ZhihuBrowser();
    const spinner = ora('Publishing...').start();

    try {
      await browser.launch(true);

      const loggedIn = await loginWithCookies(browser);
      if (!loggedIn) {
        spinner.fail(formatError('Not logged in. Run `zhiwho login` first.'));
        return;
      }

      spinner.text = 'Uploading article...';
      const url = await publishArticle(browser, file, options.collection);

      spinner.succeed(formatSuccess('Article published!'));
      console.log(formatInfo('URL: ' + url));
    } catch (err) {
      spinner.fail(formatError('Publish failed: ' + err));
    } finally {
      await browser.close();
    }
  });

export const answerCommand = new Command('answer')
  .description('Answer a question on Zhihu')
  .argument('<question-url>', 'URL of the question')
  .requiredOption('-f, --file <file>', 'Markdown file with your answer')
  .action(async (questionUrl: string, options) => {
    const browser = new ZhihuBrowser();
    const spinner = ora('Posting answer...').start();

    try {
      await browser.launch(true);

      const loggedIn = await loginWithCookies(browser);
      if (!loggedIn) {
        spinner.fail(formatError('Not logged in. Run `zhiwho login` first.'));
        return;
      }

      await answerQuestion(browser, questionUrl, options.file);
      spinner.succeed(formatSuccess('Answer posted!'));
    } catch (err) {
      spinner.fail(formatError('Failed: ' + err));
    } finally {
      await browser.close();
    }
  });
