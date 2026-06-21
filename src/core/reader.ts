import { ZhihuBrowser } from './browser.js';
import chalk from 'chalk';
import readline from 'node:readline';

export interface AnswerSummary {
  index: number;
  author: string;
  upvotes: number;
  preview: string;
}

export interface AnswerDetail {
  author: string;
  upvotes: number;
  content: string;
  comments?: Comment[];
}

export interface Comment {
  author: string;
  content: string;
  upvotes: number;
}

export interface QuestionInfo {
  title: string;
  followerCount: number;
  answerCount: number;
  answers: AnswerSummary[];
}

export async function fetchQuestionInfo(
  browser: ZhihuBrowser,
  questionUrl: string
): Promise<QuestionInfo> {
  await browser.navigate(questionUrl);
  await new Promise(resolve => setTimeout(resolve, 5000));

  const info = await browser.evaluate<QuestionInfo>(`
    (() => {
      const title = document.querySelector('.QuestionHeader-title')?.textContent?.trim() || '';

      // Try multiple selectors for counts
      let followerCount = 0;
      let answerCount = 0;

      // Answer count
      const answerCountEl = document.querySelector('.List-headerText span, .QuestionAnswers-AnswerCount');
      if (answerCountEl) {
        const text = answerCountEl.textContent || '';
        const match = text.match(/(\\d+)/);
        if (match) answerCount = parseInt(match[1]);
      }

      // Follower count
      const followerEl = document.querySelector('.QuestionFollowers .Button, [data-za-detail-view-name="FollowButton"]');
      if (followerEl) {
        const text = followerEl.textContent || '';
        const match = text.match(/(\\d+)/);
        if (match) followerCount = parseInt(match[1]);
      }

      const answers = Array.from(document.querySelectorAll('.AnswerItem')).map((item, i) => {
        const author = item.querySelector('.AuthorInfo-name a')?.textContent?.trim() || 'Anonymous';
        const upvoteBtn = item.querySelector('.VoteButton--up');
        const upvotes = parseInt(upvoteBtn?.textContent?.replace(/[^0-9]/g, '') || '0');
        const contentEl = item.querySelector('.RichContent-inner');
        const preview = contentEl?.innerText?.substring(0, 100) || '';

        return { index: i, author, upvotes, preview };
      });

      return { title, followerCount, answerCount, answers };
    })()
  `);

  return info;
}

export async function fetchAnswerDetail(
  browser: ZhihuBrowser,
  questionUrl: string,
  answerIndex: number
): Promise<AnswerDetail | null> {
  // Scroll to load the answer
  await browser.evaluate(`
    (() => {
      const items = document.querySelectorAll('.AnswerItem');
      if (items[${answerIndex}]) {
        items[${answerIndex}].scrollIntoView({ behavior: 'instant' });
      }
    })()
  `);

  await new Promise(resolve => setTimeout(resolve, 2000));

  const detail = await browser.evaluate<AnswerDetail | null>(`
    (() => {
      const items = document.querySelectorAll('.AnswerItem');
      const item = items[${answerIndex}];
      if (!item) return null;

      const author = item.querySelector('.AuthorInfo-name a')?.textContent?.trim() || 'Anonymous';
      const upvoteBtn = item.querySelector('.VoteButton--up');
      const upvotes = parseInt(upvoteBtn?.textContent?.replace(/[^0-9]/g, '') || '0');
      const contentEl = item.querySelector('.RichContent-inner');
      const content = contentEl?.innerText || '';

      // Try to get comments
      const commentItems = item.querySelectorAll('.CommentItem');
      const comments = Array.from(commentItems).map(c => ({
        author: c.querySelector('.CommentItem-author')?.textContent?.trim() || '',
        content: c.querySelector('.CommentItem-content')?.textContent?.trim() || '',
        upvotes: parseInt(c.querySelector('.CommentItem-votes')?.textContent?.replace(/[^0-9]/g, '') || '0'),
      }));

      return { author, upvotes, content, comments };
    })()
  `);

  return detail;
}

export async function interactiveRead(
  browser: ZhihuBrowser,
  questionUrl: string
): Promise<void> {
  // Fetch question info
  const info = await fetchQuestionInfo(browser, questionUrl);

  // Display question header
  console.log('');
  console.log(chalk.bold.white('╔' + '═'.repeat(58) + '╗'));
  console.log(chalk.bold.white('║ ') + chalk.bold.cyan(info.title));
  console.log(chalk.bold.white('║ ') + chalk.gray(
    `${info.answerCount} 回答 · ${info.followerCount} 关注者`
  ));
  console.log(chalk.bold.white('╚' + '═'.repeat(58) + '╝'));
  console.log('');

  if (info.answers.length === 0) {
    console.log(chalk.yellow('No answers found.'));
    return;
  }

  // Show answer list
  displayAnswerList(info.answers);

  // Start interactive mode
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let currentIndex = -1;

  const showHelp = () => {
    console.log(chalk.gray('\nCommands:'));
    console.log(chalk.gray('  <number>    View answer by number'));
    console.log(chalk.gray('  n / next    Next answer'));
    console.log(chalk.gray('  p / prev    Previous answer'));
    console.log(chalk.gray('  l / list    Show answer list'));
    console.log(chalk.gray('  c / comments Toggle comments'));
    console.log(chalk.gray('  h / help    Show this help'));
    console.log(chalk.gray('  q / quit    Exit reader\n'));
  };

  const showAnswer = async (index: number) => {
    if (index < 0 || index >= info.answers.length) {
      console.log(chalk.yellow(`Invalid answer number. Use 1-${info.answers.length}`));
      return;
    }

    currentIndex = index;
    const summary = info.answers[index];

    console.log(chalk.cyan('\n─'.repeat(40)));
    console.log(
      chalk.bold.cyan(` #${index + 1} `) +
      chalk.bold.white(summary.author) +
      chalk.gray(' · ') +
      chalk.yellow(`${summary.upvotes} 赞同`)
    );
    console.log(chalk.cyan('─'.repeat(40)));

    const detail = await fetchAnswerDetail(browser, questionUrl, index);
    if (detail) {
      console.log('');
      console.log(detail.content);
      console.log('');

      if (detail.comments && detail.comments.length > 0) {
        console.log(chalk.gray(`── ${detail.comments.length} 条评论 ──`));
        for (const comment of detail.comments.slice(0, 5)) {
          console.log(
            chalk.gray('  ') +
            chalk.bold(comment.author) +
            chalk.gray(': ') +
            comment.content
          );
        }
        if (detail.comments.length > 5) {
          console.log(chalk.gray(`  ... 还有 ${detail.comments.length - 5} 条评论`));
        }
        console.log('');
      }
    }
  };

  showHelp();

  const prompt = () => {
    rl.question(chalk.green(`zhiwho[${currentIndex + 1}/${info.answers.length}]> `), async (input: string) => {
      const trimmed = input.trim().toLowerCase();

      if (trimmed === 'q' || trimmed === 'quit' || trimmed === 'exit') {
        rl.close();
        return;
      }

      if (trimmed === 'h' || trimmed === 'help') {
        showHelp();
      } else if (trimmed === 'l' || trimmed === 'list') {
        displayAnswerList(info.answers);
      } else if (trimmed === 'n' || trimmed === 'next') {
        const next = currentIndex + 1;
        if (next < info.answers.length) {
          await showAnswer(next);
        } else {
          console.log(chalk.yellow('Already at the last answer.'));
        }
      } else if (trimmed === 'p' || trimmed === 'prev') {
        const prev = currentIndex - 1;
        if (prev >= 0) {
          await showAnswer(prev);
        } else {
          console.log(chalk.yellow('Already at the first answer.'));
        }
      } else if (trimmed === 'c' || trimmed === 'comments') {
        if (currentIndex >= 0) {
          await showAnswer(currentIndex);
        } else {
          console.log(chalk.yellow('Select an answer first.'));
        }
      } else {
        // Try to parse as number
        const num = parseInt(trimmed) - 1;
        if (!isNaN(num)) {
          await showAnswer(num);
        } else {
          console.log(chalk.yellow('Unknown command. Type "help" for usage.'));
        }
      }

      prompt();
    });
  };

  prompt();
}

function displayAnswerList(answers: AnswerSummary[]): void {
  console.log(chalk.bold.white('Answers'));
  console.log(chalk.gray('─'.repeat(50)));
  console.log('');

  for (const a of answers) {
    console.log(
      chalk.bold.cyan(` ${a.index + 1}. `) +
      chalk.bold.white(a.author.padEnd(15)) +
      chalk.yellow(`${String(a.upvotes).padStart(5)} 赞同`) +
      chalk.gray(`  ${a.preview.substring(0, 40)}...`)
    );
  }

  console.log('');
  console.log(chalk.gray(`Enter a number (1-${answers.length}) to view, "help" for commands`));
  console.log('');
}
