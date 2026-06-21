import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { ZhihuBrowser } from '../../core/browser.js';
import { readAnswers, readArticle } from '../../core/zhihu.js';
import { formatAnswer, formatArticle, formatError } from '../../core/format.js';

export const readCommand = new Command('read')
  .description('Read Zhihu content')
  .argument('<url>', 'URL of the question or article')
  .option('-n, --limit <number>', 'Number of answers to fetch', '5')
  .option('--batch', 'Show all answers at once (non-interactive)')
  .action(async (url: string, options) => {
    const browser = new ZhihuBrowser();
    const spinner = ora('Loading...').start();

    try {
      await browser.launch(true);

      if (url.includes('/question/')) {
        spinner.stop();

        if (options.batch) {
          const answers = await readAnswers(browser, url, parseInt(options.limit));
          console.log(chalk.bold.cyan('Found ' + answers.length + ' answers\n'));
          for (let i = 0; i < answers.length; i++) {
            const a = answers[i];
            console.log(formatAnswer(i, a.author, a.upvotes, a.content));
          }
        } else {
          await startInteractiveReader(browser, url);
        }
      } else if (url.includes('/p/') || url.includes('/zhuanlan/')) {
        spinner.text = 'Fetching article...';
        const article = await readArticle(browser, url);
        spinner.succeed('Article loaded');
        console.log(formatArticle(article.title, article.author, article.content));
      } else {
        spinner.fail(formatError('Unsupported URL format.'));
      }
    } catch (err) {
      spinner.fail(formatError('Failed: ' + err));
    } finally {
      await browser.close();
    }
  });

interface AnswerSummary {
  index: number;
  author: string;
  upvotes: number;
  preview: string;
}

async function startInteractiveReader(browser: ZhihuBrowser, questionUrl: string): Promise<void> {
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
  }
  process.stdin.resume();
  process.stdin.setEncoding('utf-8');

  await browser.navigate(questionUrl);
  await new Promise(r => setTimeout(r, 5000));

  const info = await browser.evaluate<{ title: string; answers: AnswerSummary[] }>(`
    (() => {
      const title = document.querySelector('.QuestionHeader-title')?.textContent?.trim() || '';
      const answers = Array.from(document.querySelectorAll('.AnswerItem')).map((item, i) => {
        const author = item.querySelector('.AuthorInfo-name a')?.textContent?.trim() || 'Anonymous';
        const upvoteBtn = item.querySelector('.VoteButton--up');
        const upvotes = parseInt(upvoteBtn?.textContent?.replace(/[^0-9]/g, '') || '0');
        const contentEl = item.querySelector('.RichContent-inner');
        const preview = contentEl?.innerText?.substring(0, 80) || '';
        return { index: i, author, upvotes, preview };
      });
      return { title, answers };
    })()
  `);

  let selectedIndex = 0;
  let viewingDetail = false;

  const clearScreen = () => process.stdout.write('\x1B[2J\x1B[H');

  const render = () => {
    if (viewingDetail) return;

    clearScreen();
    console.log(chalk.bold.white('╔' + '═'.repeat(58) + '╗'));
    console.log(chalk.bold.white('║ ') + chalk.bold.cyan(info.title));
    console.log(chalk.bold.white('║ ') + chalk.gray(info.answers.length + ' 个回答'));
    console.log(chalk.bold.white('╚' + '═'.repeat(58) + '╝'));
    console.log('');

    for (let i = 0; i < info.answers.length; i++) {
      const a = info.answers[i];
      const isSelected = i === selectedIndex;
      if (isSelected) {
        console.log(chalk.bgBlue.white(' ▸ ') + chalk.bold.white(a.author) + chalk.gray(' · ') + chalk.yellow(a.upvotes + ' 赞同'));
        console.log(chalk.bgBlue.white('   ') + chalk.dim('  ' + a.preview));
      } else {
        console.log('   ' + chalk.bold(a.author) + chalk.gray(' · ') + chalk.yellow(a.upvotes + ' 赞同'));
      }
    }

    console.log('');
    console.log(chalk.gray('─'.repeat(50)));
    console.log(chalk.gray(' ↑↓ 选择 · Enter 查看 · q 退出'));
  };

  const showDetail = async (index: number) => {
    viewingDetail = true;
    const answer = info.answers[index];
    clearScreen();

    console.log(chalk.cyan('─'.repeat(50)));
    console.log(chalk.bold.white(answer.author) + chalk.gray(' · ') + chalk.yellow(answer.upvotes + ' 赞同'));
    console.log(chalk.cyan('─'.repeat(50)));
    console.log('');

    const detail = await browser.evaluate<string>(`
      (() => {
        const items = document.querySelectorAll('.AnswerItem');
        const item = items[${index}];
        if (!item) return 'Answer not found';
        return item.querySelector('.RichContent-inner')?.innerText || 'No content';
      })()
    `);

    console.log(detail);
    console.log('');
    console.log(chalk.gray('按 Esc 返回'));
  };

  const hideDetail = () => {
    viewingDetail = false;
    render();
  };

  process.stdin.on('data', async (key: string) => {
    if (key === '\u0003') {
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.exit(0);
    }

    if (viewingDetail) {
      if (key === '\u001B' || key === '\u007F') hideDetail();
      return;
    }

    switch (key) {
      case '\u001B[A':
        if (selectedIndex > 0) { selectedIndex--; render(); }
        break;
      case '\u001B[B':
        if (selectedIndex < info.answers.length - 1) { selectedIndex++; render(); }
        break;
      case '\r':
        if (info.answers[selectedIndex]) await showDetail(selectedIndex);
        break;
      case 'q':
        if (process.stdin.isTTY) process.stdin.setRawMode(false);
        process.exit(0);
        break;
    }
  });

  render();
}
