import { Command } from 'commander';
import { loginCommand } from './commands/login.js';
import { readCommand } from './commands/read.js';
import { publishCommand, answerCommand } from './commands/publish.js';
import { collectionCommand } from './commands/collection.js';
import { configCommand } from './commands/config.js';
import { agentCommand } from './commands/agent.js';
import { feedCommand } from './commands/feed.js';

export function createCLI(): Command {
  const program = new Command();

  program
    .name('zhiwho')
    .description('Zhihu CLI tool - browse, read, and publish on Zhihu')
    .version('0.1.0');

  // Default action: open TUI
  program.action(async () => {
    const { ZhihuBrowser } = await import('../core/browser.js');

    const browser = new ZhihuBrowser();

    try {
      await browser.launch(true);
      await browser.loadCookies();

      const { startTUI } = await import('../tui/feed.js');
      await startTUI(browser);
    } catch (err) {
      console.log(`Error: ${err}`);
    } finally {
      await browser.close();
    }
  });

  program.addCommand(feedCommand);
  program.addCommand(loginCommand);
  program.addCommand(readCommand);
  program.addCommand(publishCommand);
  program.addCommand(answerCommand);
  program.addCommand(collectionCommand);
  program.addCommand(configCommand);
  program.addCommand(agentCommand);

  return program;
}
