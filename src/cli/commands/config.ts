import { Command } from 'commander';
import chalk from 'chalk';
import { loadConfig, setConfig, showConfig } from '../../core/config.js';
import { formatConfig, formatSuccess, formatInfo } from '../../core/format.js';

export const configCommand = new Command('config')
  .description('Manage zhiwho configuration');

configCommand
  .command('show')
  .description('Show current configuration')
  .action(async () => {
    const config = await loadConfig();
    console.log(formatConfig(config as unknown as Record<string, unknown>));
  });

configCommand
  .command('set')
  .description('Set a configuration value')
  .argument('<key>', 'Configuration key')
  .argument('<value>', 'Configuration value')
  .action(async (key: string, value: string) => {
    await setConfig(key, value);
    console.log(formatSuccess(`Set ${chalk.bold(key)} = ${chalk.green(value)}`));
  });

configCommand
  .command('get')
  .description('Get a configuration value')
  .argument('<key>', 'Configuration key')
  .action(async (key: string) => {
    const config = await loadConfig();
    const value = (config as unknown as Record<string, unknown>)[key];
    if (value !== undefined) {
      console.log(formatInfo(`${chalk.bold(key)}: ${chalk.green(String(value))}`));
    } else {
      console.log(formatInfo(`${chalk.bold(key)}: ${chalk.gray('(未设置)')}`));
    }
  });
