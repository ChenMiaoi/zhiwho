import { ZhihuBrowser } from './browser.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { marked } from 'marked';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import type { Page } from 'playwright';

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

export interface ArticlePreview {
  title: string;
  sourceType: 'markdown' | 'latex';
  parts: Array<
    | { type: 'text'; text: string }
    | { type: 'math'; text: string; displayMode: boolean }
  >;
}

const mathAdaptor = liteAdaptor();
RegisterHTMLHandler(mathAdaptor);
const texInput = new TeX({ packages: AllPackages });
const svgOutput = new SVG({ fontCache: 'local' });
const mathDocument = mathjax.document('', { InputJax: texInput, OutputJax: svgOutput });

type RenderPart =
  | { type: 'html'; html: string; text: string }
  | { type: 'math'; svg: string; alt: string; displayMode: boolean };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extractTitle(content: string, filePath: string): string {
  const titleMatch = content.match(/^#\s+(.+)$/m) || content.match(/\\title\{([^}]+)\}/);
  return titleMatch?.[1].trim() || path.basename(filePath).replace(/\.(md|markdown|tex)$/i, '');
}

function removeFirstMarkdownTitle(content: string): string {
  return content.replace(/^#\s+.+(?:\r?\n)+/m, '');
}

function latexToMarkdown(content: string): string {
  return content
    .replace(/\\title\{([^}]+)\}/g, '# $1\n')
    .replace(/\\section\{([^}]+)\}/g, '## $1\n')
    .replace(/\\subsection\{([^}]+)\}/g, '### $1\n')
    .replace(/\\subsubsection\{([^}]+)\}/g, '#### $1\n')
    .replace(/\\paragraph\{([^}]+)\}/g, '**$1**\n')
    .replace(/\\textbf\{([^}]+)\}/g, '**$1**')
    .replace(/\\(?:emph|textit)\{([^}]+)\}/g, '*$1*')
    .replace(/\\href\{([^}]+)\}\{([^}]+)\}/g, '[$2]($1)')
    .replace(/\\begin\{(?:itemize|enumerate)\}/g, '')
    .replace(/\\end\{(?:itemize|enumerate)\}/g, '')
    .replace(/\\item\s+/g, '- ')
    .replace(/\\begin\{quote\}/g, '> ')
    .replace(/\\end\{quote\}/g, '')
    .replace(/\\begin\{verbatim\}/g, '```\n')
    .replace(/\\end\{verbatim\}/g, '\n```')
    .replace(/\\\[/g, '$$')
    .replace(/\\\]/g, '$$')
    .replace(/\\\(/g, '$')
    .replace(/\\\)/g, '$');
}

function renderMathSvg(math: string, displayMode: boolean): string | null {
  const node = mathDocument.convert(math, { display: displayMode });
  const outer = mathAdaptor.outerHTML(node);
  const svg = outer.match(/<svg[\s\S]*<\/svg>/)?.[0];
  if (!svg) return null;

  return svg.replace(/currentColor/g, '#121212');
}

function splitMarkdownMath(markdown: string): Array<{ type: 'markdown'; value: string } | { type: 'math'; value: string; displayMode: boolean }> {
  const parts: Array<{ type: 'markdown'; value: string } | { type: 'math'; value: string; displayMode: boolean }> = [];
  let markdownBuffer = '';
  let index = 0;
  let inFence = false;

  const flushMarkdown = () => {
    if (markdownBuffer) {
      parts.push({ type: 'markdown', value: markdownBuffer });
      markdownBuffer = '';
    }
  };

  while (index < markdown.length) {
    if (markdown.startsWith('```', index)) {
      inFence = !inFence;
      markdownBuffer += '```';
      index += 3;
      continue;
    }

    if (!inFence && markdown.startsWith('$$', index)) {
      const end = markdown.indexOf('$$', index + 2);
      if (end !== -1) {
        flushMarkdown();
        parts.push({ type: 'math', value: markdown.slice(index + 2, end).trim(), displayMode: true });
        index = end + 2;
        continue;
      }
    }

    if (!inFence && markdown[index] === '$' && markdown[index - 1] !== '$' && markdown[index - 1] !== '\\') {
      const end = markdown.indexOf('$', index + 1);
      if (end !== -1 && !markdown.slice(index + 1, end).includes('\n')) {
        flushMarkdown();
        parts.push({ type: 'math', value: markdown.slice(index + 1, end).trim(), displayMode: false });
        index = end + 1;
        continue;
      }
    }

    markdownBuffer += markdown[index];
    index += 1;
  }

  flushMarkdown();
  return parts;
}

async function renderMarkdownPart(markdown: string): Promise<RenderPart | null> {
  const trimmed = markdown.trim();
  if (!trimmed) return null;

  const html = await marked.parse(trimmed, {
    async: false,
    breaks: false,
    gfm: true,
  });

  return { type: 'html', html, text: trimmed };
}

async function renderDocumentForZhihu(filePath: string, content: string): Promise<{ title: string; parts: RenderPart[] }> {
  const title = extractTitle(content, filePath);
  const isLatex = /\.tex$/i.test(filePath);
  const markdown = isLatex ? latexToMarkdown(content) : content;
  const bodyMarkdown = removeFirstMarkdownTitle(markdown).trim();
  const parts: RenderPart[] = [];

  for (const part of splitMarkdownMath(bodyMarkdown)) {
    if (part.type === 'markdown') {
      const rendered = await renderMarkdownPart(part.value);
      if (rendered) parts.push(rendered);
      continue;
    }

    const svg = renderMathSvg(part.value, part.displayMode);
    if (svg) {
      parts.push({ type: 'math', svg, alt: part.value, displayMode: part.displayMode });
    } else {
      const fallback = part.displayMode ? `$$${part.value}$$` : `$${part.value}$`;
      const rendered = await renderMarkdownPart(escapeHtml(fallback));
      if (rendered) parts.push(rendered);
    }
  }

  return { title, parts };
}

export async function previewArticleFile(filePath: string): Promise<ArticlePreview> {
  const content = await fs.readFile(filePath, 'utf-8');
  const rendered = await renderDocumentForZhihu(filePath, content);
  return {
    title: rendered.title,
    sourceType: /\.tex$/i.test(filePath) ? 'latex' : 'markdown',
    parts: rendered.parts.map(part => {
      if (part.type === 'html') {
        return { type: 'text', text: part.text };
      }
      return {
        type: 'math',
        text: part.displayMode ? `$$${part.alt}$$` : `$${part.alt}$`,
        displayMode: part.displayMode,
      };
    }),
  };
}

async function pasteRichText(page: Page, html: string, text: string): Promise<void> {
  const inserted = await page.evaluate(
    ({ html: htmlContent, text: textContent }) => {
      const browserGlobal = globalThis as unknown as {
        document: {
          activeElement: EventTarget | null;
          execCommand(commandId: string, showUI?: boolean, value?: string): boolean;
        };
        DataTransfer: new () => {
          setData(format: string, data: string): void;
        };
        ClipboardEvent: new (type: string, eventInitDict?: Record<string, unknown>) => Event;
      };

      const active = browserGlobal.document.activeElement;
      if (!active) return false;

      const dataTransfer = new browserGlobal.DataTransfer();
      dataTransfer.setData('text/html', htmlContent);
      dataTransfer.setData('text/plain', textContent);

      const pasteEvent = new browserGlobal.ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      });

      const handled = !active.dispatchEvent(pasteEvent);
      if (!handled) {
        browserGlobal.document.execCommand('insertHTML', false, htmlContent);
      }

      return true;
    },
    { html, text }
  );

  if (!inserted) {
    await page.keyboard.insertText(text);
  }
}

async function pasteFormulaImage(page: Page, svg: string, alt: string, displayMode: boolean): Promise<void> {
  const pasted = await page.evaluate(
    async ({ svg: svgContent, alt: altText, displayMode: isDisplayMode }) => {
      const browserGlobal = globalThis as unknown as {
        document: {
          activeElement: EventTarget | null;
          createElement(tagName: 'canvas'): {
            width: number;
            height: number;
            getContext(contextId: '2d'): {
              clearRect(x: number, y: number, w: number, h: number): void;
              drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
            } | null;
            toBlob(callback: (blob: Blob | null) => void, type?: string): void;
          };
        };
        Blob: typeof Blob;
        ClipboardEvent: new (type: string, eventInitDict?: Record<string, unknown>) => Event;
        DataTransfer: new () => {
          items: { add(file: File): void };
        };
        File: typeof File;
        Image: new () => {
          onload: (() => void) | null;
          onerror: (() => void) | null;
          src: string;
          width: number;
          height: number;
        };
        URL: {
          createObjectURL(blob: Blob): string;
          revokeObjectURL(url: string): void;
        };
      };

      const active = browserGlobal.document.activeElement;
      if (!active) return false;

      const viewBoxMatch = svgContent.match(/viewBox="([^"]+)"/);
      const viewBox = viewBoxMatch?.[1].split(/\s+/).map(Number);
      const viewBoxWidth = viewBox?.[2] && Number.isFinite(viewBox[2]) ? viewBox[2] : 2400;
      const viewBoxHeight = viewBox?.[3] && Number.isFinite(viewBox[3]) ? viewBox[3] : 900;
      const width = isDisplayMode ? Math.min(560, Math.max(220, viewBoxWidth / 18)) : Math.min(180, Math.max(48, viewBoxWidth / 24));
      const height = Math.max(28, width * (viewBoxHeight / viewBoxWidth));

      const svgBlob = new browserGlobal.Blob([svgContent], { type: 'image/svg+xml' });
      const svgUrl = browserGlobal.URL.createObjectURL(svgBlob);
      const image = new browserGlobal.Image();

      const pngBlob = await new Promise<Blob | null>(resolve => {
        image.onload = () => {
          const canvas = browserGlobal.document.createElement('canvas');
          canvas.width = Math.ceil(width);
          canvas.height = Math.ceil(height);

          const context = canvas.getContext('2d');
          if (!context) {
            resolve(null);
            return;
          }

          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(resolve, 'image/png');
        };
        image.onerror = () => resolve(null);
        image.src = svgUrl;
      });

      browserGlobal.URL.revokeObjectURL(svgUrl);
      if (!pngBlob) return false;

      const dataTransfer = new browserGlobal.DataTransfer();
      const file = new browserGlobal.File([pngBlob], `zhiwho-formula-${Date.now()}.png`, { type: 'image/png' });
      dataTransfer.items.add(file);

      const pasteEvent = new browserGlobal.ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      });

      active.dispatchEvent(pasteEvent);
      return true;
    },
    { svg, alt, displayMode }
  );

  if (!pasted) {
    await page.keyboard.insertText(displayMode ? `\n$$${alt}$$\n` : `$${alt}$`);
  }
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
  const rendered = await renderDocumentForZhihu(markdownFile, content);

  // Navigate to write page
  await browser.navigate('https://zhuanlan.zhihu.com/write');
  await new Promise(resolve => setTimeout(resolve, 5000));

  const page = browser.getPage();

  // Fill title
  const titleInput = page.locator('textarea[placeholder*="标题"], input[placeholder*="标题"]').first();
  await titleInput.fill(rendered.title);

  // Fill content through a rich-text paste so Zhihu converts HTML to editor nodes.
  const editor = page.locator('[contenteditable="true"]');
  await editor.click();
  for (const part of rendered.parts) {
    if (part.type === 'html') {
      await pasteRichText(page, part.html, part.text);
    } else {
      await pasteFormulaImage(page, part.svg, part.alt, part.displayMode);
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  await new Promise(resolve => setTimeout(resolve, 2000));

  // Click publish
  const publishBtn = page.getByRole('button', { name: '发布', exact: true });
  await publishBtn.click();

  await new Promise(resolve => setTimeout(resolve, 5000));

  // Get published URL
  const url = page.url();
  return url;
}

async function clickFirstVisible(locator: ReturnType<Page['locator']>): Promise<boolean> {
  const count = await locator.count();
  for (let index = 0; index < count; index++) {
    const item = locator.nth(index);
    if (await item.isVisible().catch(() => false)) {
      await item.click();
      return true;
    }
  }
  return false;
}

export async function deleteArticle(
  browser: ZhihuBrowser,
  articleUrl: string
): Promise<void> {
  await browser.navigate(articleUrl);
  await new Promise(resolve => setTimeout(resolve, 3000));

  const page = browser.getPage();

  const openedMenu = await clickFirstVisible(page.locator([
    '.Post-Header button[aria-label*="更多"]',
    '.Post-Header button[aria-label*="设置"]',
    '.Post-Header button:has-text("更多")',
    '.Post-Header .Button:has-text("更多")',
    '.Post-Header .Popover button',
    '.Post-Header button',
    'button[aria-label*="更多"]',
    'button[aria-label*="More"]',
    'button:has-text("更多")',
    '.Button:has-text("更多")',
  ].join(', ')));

  if (!openedMenu) {
    throw new Error('未找到文章操作菜单');
  }

  await new Promise(resolve => setTimeout(resolve, 800));

  const clickedDelete = await clickFirstVisible(page.locator([
    '[role="menuitem"]:has-text("删除文章")',
    '[role="menuitem"]:has-text("删除")',
    '.Menu-item:has-text("删除文章")',
    '.Menu-item:has-text("删除")',
    '.Popover-content button:has-text("删除文章")',
    '.Popover-content button:has-text("删除")',
    'button:has-text("删除文章")',
    'button:has-text("删除")',
  ].join(', ')));

  if (!clickedDelete) {
    throw new Error('未找到删除文章入口。请确认这是当前账号发布的文章');
  }

  await new Promise(resolve => setTimeout(resolve, 800));

  const confirmed = await clickFirstVisible(page.locator([
    '[role="dialog"] button:has-text("确认")',
    '[role="dialog"] button:has-text("确定")',
    '[role="dialog"] button:has-text("删除")',
    '.Modal button:has-text("确认")',
    '.Modal button:has-text("确定")',
    '.Modal button:has-text("删除")',
    'button:has-text("确认删除")',
  ].join(', ')));

  if (!confirmed) {
    throw new Error('未找到删除确认按钮，已停在确认界面');
  }

  await new Promise(resolve => setTimeout(resolve, 2000));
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
