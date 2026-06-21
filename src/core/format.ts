import chalk from 'chalk';
import { marked } from 'marked';

// Configure marked for terminal output
marked.setOptions({
  breaks: true,
});

export function formatAnswer(index: number, author: string, upvotes: number, content: string): string {
  const lines: string[] = [];

  // Header with border
  lines.push('');
  lines.push(chalk.cyan('─'.repeat(60)));
  lines.push(
    chalk.bold.cyan(` #${index + 1} `) +
    chalk.bold.white(author) +
    chalk.gray(` · `) +
    chalk.yellow(`${upvotes} 赞同`)
  );
  lines.push(chalk.cyan('─'.repeat(60)));
  lines.push('');

  // Content with proper formatting
  const formatted = formatContent(content);
  lines.push(formatted);
  lines.push('');

  return lines.join('\n');
}

export function formatArticle(title: string, author: string, content: string): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold.white('━'.repeat(60)));
  lines.push(chalk.bold.white(title));
  lines.push(chalk.gray(`作者: ${author}`));
  lines.push(chalk.bold.white('━'.repeat(60)));
  lines.push('');

  const formatted = formatContent(content);
  lines.push(formatted);
  lines.push('');

  return lines.join('\n');
}

function formatContent(content: string): string {
  // Clean up the content
  let cleaned = content
    .replace(/\n{3,}/g, '\n\n') // Remove excessive newlines
    .replace(/\s+$/gm, '') // Remove trailing whitespace
    .trim();

  // Simple formatting for numbered lists
  cleaned = cleaned.replace(/^(\d+)\.\s/gm, chalk.bold.cyan('$1. '));

  // Bold text
  cleaned = cleaned.replace(/\*\*(.+?)\*\*/g, chalk.bold('$1'));

  // Italic text
  cleaned = cleaned.replace(/\*(.+?)\*/g, chalk.italic('$1'));

  // Links (just show the text)
  cleaned = cleaned.replace(/\[([^\]]+)\]\([^)]+\)/g, chalk.underline('$1'));

  // Images (show placeholder)
  cleaned = cleaned.replace(/!\[([^\]]*)\]\([^)]+\)/g, chalk.gray('[图片: $1]'));

  // Code blocks
  cleaned = cleaned.replace(/`([^`]+)`/g, chalk.bgGray.white(' $1 '));

  // Quote blocks
  cleaned = cleaned.replace(/^>\s(.+)$/gm, chalk.italic.gray('│ $1'));

  return cleaned;
}

export function formatQuestionTitle(title: string, followerCount?: number, answerCount?: number): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold.white('╔' + '═'.repeat(58) + '╗'));
  lines.push(chalk.bold.white('║ ') + chalk.bold.cyan(title));
  if (followerCount !== undefined || answerCount !== undefined) {
    const stats = [];
    if (answerCount !== undefined) stats.push(chalk.yellow(`${answerCount} 回答`));
    if (followerCount !== undefined) stats.push(chalk.green(`${followerCount} 关注`));
    lines.push(chalk.bold.white('║ ') + chalk.gray(stats.join(' · ')));
  }
  lines.push(chalk.bold.white('╚' + '═'.repeat(58) + '╝'));
  lines.push('');

  return lines.join('\n');
}

export function formatCollectionList(collections: { name: string; articleCount: number; url: string }[]): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold.white('收藏夹列表'));
  lines.push(chalk.gray('─'.repeat(40)));
  lines.push('');

  for (const c of collections) {
    lines.push(
      chalk.bold.cyan(c.name) +
      chalk.gray(` (${c.articleCount} 篇)`)
    );
    lines.push(chalk.gray(`  ${c.url}`));
  }

  lines.push('');
  return lines.join('\n');
}

export function formatConfig(config: Record<string, unknown>): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold.white('当前配置'));
  lines.push(chalk.gray('─'.repeat(40)));

  for (const [key, value] of Object.entries(config)) {
    const displayValue = value === null ? chalk.gray('(未设置)') : chalk.green(String(value));
    lines.push(`  ${chalk.bold(key)}: ${displayValue}`);
  }

  lines.push('');
  return lines.join('\n');
}

export function formatSuccess(message: string): string {
  return chalk.green('✓ ') + message;
}

export function formatError(message: string): string {
  return chalk.red('✗ ') + message;
}

export function formatWarning(message: string): string {
  return chalk.yellow('⚠ ') + message;
}

export function formatInfo(message: string): string {
  return chalk.blue('ℹ ') + message;
}
