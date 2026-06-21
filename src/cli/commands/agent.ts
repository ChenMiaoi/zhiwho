import { Command } from 'commander';
import chalk from 'chalk';
import { execSync } from 'child_process';
import readline from 'node:readline';

export const agentCommand = new Command('agent')
  .description('AI agent for Zhihu operations')
  .argument('[prompt]', 'Natural language prompt')
  .option('-i, --interactive', 'Enter interactive agent mode')
  .action(async (prompt: string | undefined, options) => {
    if (options.interactive || !prompt) {
      console.log(chalk.bold.cyan('Zhihu AI Agent'));
      console.log(chalk.gray('─'.repeat(40)));
      console.log(chalk.gray('Type "help" for commands, "exit" to quit\n'));
      console.log(chalk.gray('Examples:'));
      console.log(chalk.gray('  "搜索 Rust 相关的高赞回答"'));
      console.log(chalk.gray('  "帮我写一篇关于 AI 的文章并发布"'));
      console.log(chalk.gray('  "查看我的收藏夹"\n'));

      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      rl.on('close', () => {
        console.log(chalk.gray('\nBye!'));
        process.exit(0);
      });

      const ask = () => {
        rl.question(chalk.green('zhiwho> '), async (input: string) => {
          const trimmed = input.trim();
          if (trimmed === 'exit' || trimmed === 'quit') {
            rl.close();
            return;
          }
          if (trimmed === 'help') {
            console.log(chalk.gray('\nCommands:'));
            console.log(chalk.gray('  read <url>         - Read Zhihu content'));
            console.log(chalk.gray('  publish <file>     - Publish article'));
            console.log(chalk.gray('  answer <url> <f>   - Answer question'));
            console.log(chalk.gray('  collection list    - List collections'));
            console.log(chalk.gray('  config show        - Show config'));
            console.log(chalk.gray('  exit               - Exit agent\n'));
          } else if (trimmed) {
            await executeAgentPrompt(trimmed);
          }
          ask();
        });
      };
      ask();
    } else {
      await executeAgentPrompt(prompt);
    }
  });

async function executeAgentPrompt(prompt: string): Promise<void> {
  console.log(chalk.gray(`\nProcessing: "${prompt}"\n`));

  try {
    const piPath = execSync('which pi 2>/dev/null || echo ""', { encoding: 'utf-8' }).trim();

    if (piPath) {
      console.log(chalk.cyan('Using pi agent...'));
      execSync(`pi "${prompt}"`, { stdio: 'inherit' });
    } else {
      console.log(chalk.yellow('pi not found, using built-in parser...\n'));
      await parseAndExecute(prompt);
    }
  } catch (err) {
    console.log(chalk.red(`Agent error: ${err}`));
  }
}

async function parseAndExecute(prompt: string): Promise<void> {
  const lower = prompt.toLowerCase();

  if (lower.includes('搜索') || lower.includes('search')) {
    console.log(chalk.bold('Search'));
    console.log(chalk.gray('Provide a Zhihu question URL to read answers.'));
    console.log(chalk.gray('Example: zhiwho read https://www.zhihu.com/question/123456\n'));
  } else if (lower.includes('发布') || lower.includes('publish')) {
    console.log(chalk.bold('Publish'));
    console.log(chalk.gray('Use: zhiwho publish <file.md>\n'));
  } else if (lower.includes('回答') || lower.includes('answer')) {
    console.log(chalk.bold('Answer'));
    console.log(chalk.gray('Use: zhiwho answer <url> -f <file.md>\n'));
  } else if (lower.includes('收藏') || lower.includes('collection')) {
    console.log(chalk.bold('Collection'));
    console.log(chalk.gray('Use: zhiwho collection list\n'));
  } else {
    console.log(chalk.gray('I can help with:'));
    console.log(chalk.gray('  - Searching: provide a Zhihu question URL'));
    console.log(chalk.gray('  - Publishing: zhiwho publish <file.md>'));
    console.log(chalk.gray('  - Answering: zhiwho answer <url> -f <file.md>'));
    console.log(chalk.gray('  - Collections: zhiwho collection list\n'));
  }
}
