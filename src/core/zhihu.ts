import { ZhihuBrowser } from './browser.js';
import fs from 'node:fs/promises';

export interface Answer {
  author: string;
  content: string;
  upvotes: number;
}

export interface Article {
  title: string;
  content: string;
  author: string;
}

export async function readAnswers(
  browser: ZhihuBrowser,
  questionUrl: string,
  limit = 5
): Promise<Answer[]> {
  await browser.navigate(questionUrl);

  // Wait for answers to load
  await new Promise(resolve => setTimeout(resolve, 5000));

  const answers = await browser.evaluate<Answer[]>(`
    Array.from(document.querySelectorAll('.AnswerItem')).slice(0, ${limit}).map(item => {
      const authorEl = item.querySelector('.AuthorInfo-name a');
      const contentEl = item.querySelector('.RichContent-inner');
      const upvoteEl = item.querySelector('.VoteButton--up');
      return {
        author: authorEl?.textContent?.trim() || 'Anonymous',
        content: contentEl?.innerText?.substring(0, 500) || '',
        upvotes: parseInt(upvoteEl?.textContent?.replace(/[^0-9]/g, '') || '0'),
      };
    })
  `);

  return answers;
}

export async function readArticle(
  browser: ZhihuBrowser,
  articleUrl: string
): Promise<Article> {
  await browser.navigate(articleUrl);

  await new Promise(resolve => setTimeout(resolve, 3000));

  const article = await browser.evaluate<Article>(`
    ({
      title: document.querySelector('.Post-Title')?.textContent?.trim() || '',
      content: document.querySelector('.Post-RichText')?.innerText || '',
      author: document.querySelector('.AuthorInfo-name a')?.textContent?.trim() || '',
    })
  `);

  return article;
}

export async function publishArticle(
  browser: ZhihuBrowser,
  markdownFile: string,
  collectionName?: string
): Promise<string> {
  const content = await fs.readFile(markdownFile, 'utf-8');

  // Extract title from first # heading or use filename
  const titleMatch = content.match(/^#\s+(.+)$/m);
  const title = titleMatch?.[1] || markdownFile.replace(/\.md$/, '');

  // Navigate to write page
  await browser.navigate('https://zhuanlan.zhihu.com/write');
  await new Promise(resolve => setTimeout(resolve, 5000));

  const page = browser.getPage();

  // Fill title
  const titleInput = page.locator('.WriteIndex-titleInput, [placeholder*="标题"]');
  await titleInput.fill(title);

  // Fill content -知乎 supports markdown
  const editor = page.locator('[contenteditable="true"]');
  await editor.click();
  await page.keyboard.insertText(content);

  await new Promise(resolve => setTimeout(resolve, 2000));

  // Click publish
  const publishBtn = page.locator('button:has-text("发布"), button.Button--primary');
  await publishBtn.click();

  await new Promise(resolve => setTimeout(resolve, 5000));

  // Get published URL
  const url = page.url();
  return url;
}

export async function answerQuestion(
  browser: ZhihuBrowser,
  questionUrl: string,
  markdownFile: string
): Promise<void> {
  const content = await fs.readFile(markdownFile, 'utf-8');

  await browser.navigate(questionUrl);
  await new Promise(resolve => setTimeout(resolve, 3000));

  const page = browser.getPage();

  // Click answer button if needed
  const answerBtn = page.locator('button:has-text("写回答")');
  if (await answerBtn.isVisible()) {
    await answerBtn.click();
    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  // Fill content
  const editor = page.locator('[contenteditable="true"]');
  await editor.click();
  await page.keyboard.insertText(content);

  await new Promise(resolve => setTimeout(resolve, 2000));

  // Submit
  const submitBtn = page.locator('button:has-text("提交回答"), button.AnswerForm-submit');
  await submitBtn.click();

  await new Promise(resolve => setTimeout(resolve, 3000));
}

export interface Collection {
  name: string;
  url: string;
  articleCount: number;
}

export async function listCollections(browser: ZhihuBrowser): Promise<Collection[]> {
  await browser.navigate('https://www.zhihu.com/people/self/collections');
  await new Promise(resolve => setTimeout(resolve, 3000));

  const collections = await browser.evaluate<Collection[]>(`
    Array.from(document.querySelectorAll('.CollectionCard')).map(card => ({
      name: card.querySelector('.CollectionCard-title')?.textContent?.trim() || '',
      url: card.querySelector('a')?.href || '',
      articleCount: parseInt(card.querySelector('.CollectionCard-count')?.textContent?.replace(/[^0-9]/g, '') || '0'),
    }))
  `);

  return collections;
}
