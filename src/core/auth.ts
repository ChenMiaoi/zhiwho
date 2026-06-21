import { ZhihuBrowser } from './browser.js';
import chalk from 'chalk';
import ora from 'ora';

export async function isLoggedIn(browser: ZhihuBrowser): Promise<boolean> {
  try {
    await browser.navigate('https://www.zhihu.com');
    await new Promise(resolve => setTimeout(resolve, 3000));

    const hasAvatar = await browser.evaluate<boolean>(`
      !!document.querySelector('.AppHeader-profile')
        || !!document.querySelector('[data-za-detail-view-name="ProfileHeader"]')
        || !!document.querySelector('img.Avatar')
    `);

    return hasAvatar;
  } catch {
    return false;
  }
}

export async function loginWithCookies(
  browser: ZhihuBrowser,
  cookieFile?: string
): Promise<boolean> {
  const spinner = ora('Loading cookies...').start();

  if (cookieFile) {
    await browser.importCookies(cookieFile);
    spinner.text = 'Imported cookies, verifying...';
  } else {
    const loaded = await browser.loadCookies();
    if (!loaded) {
      spinner.fail('No cookies found. Run `zhiwho login` first.');
      return false;
    }
    spinner.text = 'Cookies loaded, verifying...';
  }

  const loggedIn = await isLoggedIn(browser);

  if (loggedIn) {
    spinner.succeed('Logged in successfully');
  } else {
    spinner.fail('Cookie login failed. Try `zhiwho login` again.');
  }

  return loggedIn;
}

export async function loginInteractive(browser: ZhihuBrowser): Promise<void> {
  console.log(chalk.cyan('\nOpening Zhihu login page...'));
  console.log(chalk.gray('Please log in manually in the browser window.'));
  console.log(chalk.gray('Waiting for login to complete...\n'));

  const page = browser.getPage();
  await page.goto('https://www.zhihu.com/signin', { waitUntil: 'domcontentloaded' });

  const spinner = ora('Waiting for login...').start();

  const maxAttempts = 150; // 5 minutes
  let attempts = 0;

  while (attempts < maxAttempts) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    attempts++;

    try {
      const currentUrl = page.url();
      const loggedIn = await page.evaluate<boolean>(`
        !!document.querySelector('.AppHeader-profile')
          || !!document.querySelector('img.Avatar')
      `).catch(() => false);

      if (loggedIn || !currentUrl.includes('signin')) {
        await browser.saveCookies();
        spinner.succeed('Login successful! Cookies saved.');
        return;
      }

      spinner.text = `Waiting for login... (${attempts * 2}s)`;
    } catch {
      // Page might be navigating
    }
  }

  spinner.fail('Login timeout (5 minutes). Please try again.');
}
