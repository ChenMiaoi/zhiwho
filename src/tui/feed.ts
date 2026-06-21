import { ZhihuBrowser } from '../core/browser.js';
import { readCache, writeCache, type CacheMeta } from '../core/cache.js';
import { deleteArticle, previewArticleFile, publishArticle, type ArticlePreview } from '../core/zhihu.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import chalk from 'chalk';

interface FeedItem {
  index: number;
  type: 'question' | 'article' | 'pin' | 'video';
  title: string;
  excerpt: string;
  author: string;
  url: string;
  stats: string;
}

interface DetailPage {
  title: string;
  subtitle: string;
  lines: string[];
  action: 'article' | 'answer' | 'comment' | 'none';
  actionIndex: number;
}

interface PersonalPost {
  title: string;
  type: string;
  contentType: FeedItem['type'];
  url: string;
  stats: string;
}

interface PersonalStats {
  name: string;
  headline: string;
  posts: PersonalPost[];
  categoryPosts?: Partial<Record<ProfileCategory, PersonalPost[]>>;
  userToken?: string;
  totalPosts: number;
  totalLikes: number;
  totalComments: number;
  answerCount?: number;
  articleCount?: number;
  questionCount?: number;
  videoCount?: number;
  pinCount?: number;
  thankedCount?: number;
}

interface FilePickerEntry {
  name: string;
  fullPath: string;
  isDirectory: boolean;
  isSupportedFile: boolean;
}

const TYPE_COLORS: Record<string, (s: string) => string> = {
  question: chalk.green,
  article: chalk.blue,
  pin: chalk.magenta,
  video: chalk.red,
};

const TYPE_LABELS: Record<string, string> = {
  question: '问题',
  article: '文章',
  pin: '想法',
  video: '视频',
};

const TYPE_ACCENTS: Record<string, (s: string) => string> = {
  question: chalk.hex('#22c55e'),
  article: chalk.hex('#38bdf8'),
  pin: chalk.hex('#e879f9'),
  video: chalk.hex('#fb7185'),
};

const PROFILE_CACHE_KEY = 'tui:profile';
const APP_NAME = 'Zhiwho';

type FeedMode = 'recommend' | 'hot';
type FeedState = {
  items: FeedItem[];
  selectedIndex: number;
  scrollOffset: number;
};

const FEED_MODES: Record<FeedMode, { label: string; url: string; cacheKey: string; color: string; activeBg: string }> = {
  recommend: {
    label: '推荐',
    url: 'https://www.zhihu.com/',
    cacheKey: 'tui:recommend-feed',
    color: '#38bdf8',
    activeBg: '#075985',
  },
  hot: {
    label: '热门',
    url: 'https://www.zhihu.com/hot',
    cacheKey: 'tui:hot-feed',
    color: '#f97316',
    activeBg: '#9a3412',
  },
};

type ProfileCategory = 'dynamic' | 'answers' | 'articles' | 'questions' | 'pins' | 'videos';

const PROFILE_CATEGORIES: { key: ProfileCategory; label: string; suffix: string }[] = [
  { key: 'dynamic', label: '动态', suffix: '' },
  { key: 'answers', label: '回答', suffix: 'answers' },
  { key: 'articles', label: '文章', suffix: 'posts' },
  { key: 'questions', label: '提问', suffix: 'asks' },
  { key: 'pins', label: '想法', suffix: 'pins' },
  { key: 'videos', label: '视频', suffix: 'zvideos' },
];

export async function startTUI(browser: ZhihuBrowser): Promise<void> {
  const previousRawMode = process.stdin.isTTY ? process.stdin.isRaw : false;
  let resolveDone: (() => void) | null = null;
  const done = new Promise<void>(resolve => {
    resolveDone = resolve;
  });

  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
  }
  process.stdin.resume();
  process.stdin.setEncoding('utf-8');

  let items: FeedItem[] = [];
  let selectedIndex = 0;
  let scrollOffset = 0;
  let feedMode: FeedMode = 'recommend';
  const feedStates: Record<FeedMode, FeedState> = {
    recommend: { items: [], selectedIndex: 0, scrollOffset: 0 },
    hot: { items: [], selectedIndex: 0, scrollOffset: 0 },
  };
  let viewingDetail = false;
  let detailPages: DetailPage[] = [];
  let detailPageIndex = 0;
  let detailScroll = 0;
  let viewingProfile = false;
  let profileStats: PersonalStats | null = null;
  let profileScroll = 0;
  let profileSelectedIndex = 0;
  let profileCategory: ProfileCategory = 'dynamic';
  let profileStatus = '';
  let replyTarget: DetailPage | null = null;
  let replyText = '';
  let status = '';
  let closed = false;
  let detailToken = 0;
  let detailReturnView: 'feed' | 'profile' = 'feed';
  let inputQueue = Promise.resolve();
  let pendingInput = '';
  let pendingInputTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingDeleteUrl: string | null = null;
  let pendingDeleteUntil = 0;
  let uploadMode: 'picker' | 'preview' | 'publishing' | null = null;
  let uploadDir = process.cwd();
  let uploadEntries: FilePickerEntry[] = [];
  let uploadSelectedIndex = 0;
  let uploadScroll = 0;
  let uploadStatus = '';
  let uploadFilePath = '';
  let uploadPreview: ArticlePreview | null = null;
  let uploadPreviewLines: string[] = [];
  let uploadPreviewScroll = 0;
  let uploadPublishedUrl = '';

  const terminalColumns = () => Math.max(20, process.stdout.columns || 88);
  const rawTerminalRows = () => Math.max(10, process.stdout.rows || 24);
  const topSafeRows = () => {
    const configured = Number(process.env.ZHIWHO_TUI_TOP_PADDING);
    if (Number.isFinite(configured) && configured >= 0) {
      return Math.min(5, Math.floor(configured));
    }
    return 2;
  };
  const terminalRows = () => Math.max(10, rawTerminalRows() - topSafeRows());
  const contentWidth = () => Math.max(18, terminalColumns() - 2);
  const listRowBudget = () => Math.max(1, terminalRows() - (status ? 10 : 9));
  const separator = () => chalk.hex('#334155')('─'.repeat(contentWidth()));
  const clearScreen = () => process.stdout.write('\x1B[H\x1B[2J' + '\n'.repeat(topSafeRows()));
  const enterFullscreen = () => {
    if (process.stdout.isTTY) {
      process.stdout.write('\x1B[?1049h\x1B[?25l\x1B[2J\x1B[H');
    }
  };
  const leaveFullscreen = () => {
    if (process.stdout.isTTY) {
      process.stdout.write('\x1B[?25h\x1B[?1049l');
    }
  };
  const sleep = async (ms: number) => {
    const end = Date.now() + ms;
    while (!closed && Date.now() < end) {
      await new Promise(resolve => setTimeout(resolve, Math.min(100, end - Date.now())));
    }
  };
  const formatCacheAge = (meta: CacheMeta) => {
    const minutes = Math.floor(meta.ageMs / 60000);
    if (minutes < 1) return '刚刚缓存';
    if (minutes < 60) return `缓存 ${minutes} 分钟前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `缓存 ${hours} 小时前`;
    return `缓存 ${Math.floor(hours / 24)} 天前`;
  };
  const stripAnsi = (value: string) => value.replace(/\x1B\[[0-9;]*m/g, '');
  const charWidth = (char: string) => {
    const code = char.codePointAt(0) || 0;
    if (code === 0) return 0;
    if (code < 32 || (code >= 0x7f && code < 0xa0)) return 0;
    return code >= 0x1100 &&
      (code <= 0x115f || code === 0x2329 || code === 0x232a ||
        (code >= 0x2e80 && code <= 0xa4cf) ||
        (code >= 0xac00 && code <= 0xd7a3) ||
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xfe10 && code <= 0xfe19) ||
        (code >= 0xfe30 && code <= 0xfe6f) ||
        (code >= 0xff00 && code <= 0xff60) ||
        (code >= 0xffe0 && code <= 0xffe6))
      ? 2 : 1;
  };
  const displayWidth = (value: string) => [...stripAnsi(value)].reduce((sum, char) => sum + charWidth(char), 0);
  const truncate = (value: string, max: number) => {
    const text = value.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
    let width = 0;
    let output = '';
    for (const char of text) {
      const nextWidth = width + charWidth(char);
      if (nextWidth > Math.max(0, max - 1)) return output + '…';
      width = nextWidth;
      output += char;
    }
    return output;
  };
  const pad = (value: string, width: number) => value + ' '.repeat(Math.max(0, width - displayWidth(value)));
  const isSupportedArticleFile = (filePath: string) => /\.(md|markdown|tex)$/i.test(filePath);
  const activeFeed = () => FEED_MODES[feedMode];
  const activeFeedLabel = () => activeFeed().label;
  const saveFeedState = () => {
    feedStates[feedMode] = {
      items,
      selectedIndex,
      scrollOffset,
    };
  };
  const restoreFeedState = () => {
    const state = feedStates[feedMode];
    items = state.items;
    selectedIndex = state.selectedIndex;
    scrollOffset = state.scrollOffset;
  };
  const compactProfileStats = (value: string) => {
    const text = value.replace(/[\u200B-\u200D\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
    const parts: string[] = [];
    const vote = text.match(/已?赞同\s*(\d+)?/);
    if (vote?.[1]) parts.push('赞同 ' + vote[1]);
    else if (vote) parts.push('赞同');
    const comment = text.match(/(\d+)\s*条评论/);
    if (comment?.[1]) parts.push('评论 ' + comment[1]);
    if (/收藏/.test(text)) parts.push('收藏');
    if (/喜欢/.test(text)) parts.push('喜欢');
    if (/分享/.test(text)) parts.push('分享');
    if (/设置/.test(text)) parts.push('设置');
    return parts.length > 0 ? parts.join(' · ') : text;
  };
  const currentProfilePosts = () => {
    if (!profileStats) return [];
    const categoryPosts = profileStats.categoryPosts?.[profileCategory];
    if (profileCategory === 'dynamic' && (!categoryPosts || categoryPosts.length === 0)) {
      return profileStats.posts;
    }
    return categoryPosts ?? [];
  };
  const inferContentType = (url: string): FeedItem['type'] => {
    if (url.includes('/p/')) return 'article';
    if (url.includes('/pin/')) return 'pin';
    if (url.includes('/zvideo/')) return 'video';
    return 'question';
  };
  const isFeedContentUrl = (url: string) =>
    /\/question\/\d+/.test(url) ||
    /\/answer\/\d+/.test(url) ||
    /\/p\/\d+/.test(url) ||
    /\/pin\/\d+/.test(url) ||
    /\/zvideo\/\d+/.test(url);
  const profileCategoryLabel = (key = profileCategory) => PROFILE_CATEGORIES.find(category => category.key === key)?.label || '动态';
  const profileCategorySuffix = (key = profileCategory) => PROFILE_CATEGORIES.find(category => category.key === key)?.suffix || '';
  const profilePostToFeedItem = (post: PersonalPost, index: number): FeedItem => ({
    index,
    type: post.contentType || inferContentType(post.url),
    title: post.title,
    excerpt: compactProfileStats(post.stats),
    author: profileStats?.name || '',
    url: post.url,
    stats: compactProfileStats(post.stats),
  });
  const resetDeleteConfirm = () => {
    pendingDeleteUrl = null;
    pendingDeleteUntil = 0;
  };
  const expectedProfileCategoryCount = (category = profileCategory) => {
    if (!profileStats) return 0;
    if (category === 'dynamic') return profileStats.posts.length;
    if (category === 'answers') return profileStats.answerCount ?? 0;
    if (category === 'articles') return profileStats.articleCount ?? 0;
    if (category === 'questions') return profileStats.questionCount ?? 0;
    if (category === 'pins') return profileStats.pinCount ?? 0;
    if (category === 'videos') return profileStats.videoCount ?? 0;
    return 0;
  };
  const keepProfileSelectionVisible = () => {
    const posts = currentProfilePosts();
    if (posts.length === 0) {
      profileSelectedIndex = 0;
      profileScroll = 0;
      return;
    }
    profileSelectedIndex = Math.max(0, Math.min(posts.length - 1, profileSelectedIndex));
    if (profileSelectedIndex < profileScroll) profileScroll = profileSelectedIndex;
    const rows = Math.max(1, terminalRows() - 12);
    if (profileSelectedIndex >= profileScroll + rows) {
      profileScroll = Math.max(0, profileSelectedIndex - rows + 1);
    }
  };
  const normalizeItems = (rawItems: FeedItem[]) => {
    const seen = new Set<string>();
    return rawItems
      .filter(item => item.title && item.url && isFeedContentUrl(item.url) && !seen.has(item.url) && seen.add(item.url))
      .map((item, index) => ({ ...item, index }));
  };
  const targetFeedCount = () => Math.max(30, terminalRows() + 8);
  const feedExtractor = (startIndex = 0) => `
    (() => {
      const normalizeUrl = href => {
        try {
          return new URL(href || '', window.location.origin).toString();
        } catch {
          return '';
        }
      };
      const getType = url => {
        if (url.includes('/p/')) return 'article';
        if (url.includes('/pin/')) return 'pin';
        if (url.includes('/zvideo/')) return 'video';
        return 'question';
      };
      const isFeedContentUrl = url =>
        /\\/question\\/\\d+/.test(url) ||
        /\\/answer\\/\\d+/.test(url) ||
        /\\/p\\/\\d+/.test(url) ||
        /\\/pin\\/\\d+/.test(url) ||
        /\\/zvideo\\/\\d+/.test(url);
      const selectors = [
        '.Topstory-mainColumn .ContentItem',
        '.TopstoryItem .ContentItem',
        '.Card.TopstoryItem .ContentItem',
        '.HotList-list .HotItem',
        '.HotItem',
        'main .List-item .ContentItem',
        '.Question-mainColumn .ContentItem',
      ];
      let cards = [];
      for (const selector of selectors) {
        cards = Array.from(document.querySelectorAll(selector));
        if (cards.length > 0) break;
      }
      if (cards.length === 0) {
        cards = Array.from(document.querySelectorAll('.ContentItem, .HotItem'));
      }
      return cards.slice(${startIndex}).map((item, offset) => {
        const titleEl = item.querySelector('.ContentItem-title a, h2 a, a[data-za-detail-view-id], .HotItem-title, .HotItem-title a');
        if (!titleEl) return null;
        const title = titleEl.textContent?.trim() || '';
        const linkEl = titleEl.closest?.('a') || titleEl.querySelector?.('a') || item.querySelector('a[href*="/question/"], a[href*="/answer/"], a[href*="/p/"], a[href*="/pin/"], a[href*="/zvideo/"]');
        const url = normalizeUrl(linkEl?.getAttribute('href') || titleEl.getAttribute?.('href') || '');
        if (!isFeedContentUrl(url)) return null;
        const authorEl = item.querySelector('.AuthorInfo-name a, .UserLink-link, .AuthorInfo-name');
        const author = authorEl?.textContent?.trim() || '';
        const excerptEl = item.querySelector('.RichContent-inner, .RichText, .HotItem-excerpt, .ContentItem-actions');
        const excerpt = excerptEl?.textContent?.trim()?.replace(/\\s+/g, ' ').substring(0, 120) || '';
        const upvoteEl = item.querySelector('.VoteButton--up, .HotItem-metrics');
        const metricText = upvoteEl?.textContent?.trim()?.replace(/\\s+/g, ' ') || '';
        const upvotes = metricText.replace(/[^0-9]/g, '') || '0';
        return {
          index: ${startIndex} + offset,
          type: getType(url),
          title,
          excerpt,
          author,
          url,
          stats: metricText || (upvotes !== '0' ? upvotes + ' 赞同' : ''),
        };
      }).filter(Boolean);
    })()
  `;

  const prepareFeedViewport = async (attempt: number) => {
    await browser.evaluate(`
      (() => {
        const clickText = /动态被收起|展开|显示更多|更多动态|查看更多/;
        for (const el of Array.from(document.querySelectorAll('button, .Button, a, [role="button"], .Topstory-feedGroupCollapsedItem'))) {
          const text = (el.textContent || '').replace(/\\s+/g, ' ').trim();
          if (clickText.test(text)) {
            try { el.click(); } catch {}
          }
        }
        const step = Math.max(window.innerHeight || 800, 900);
        if (${attempt} % 3 === 2) {
          window.scrollTo(0, document.body.scrollHeight);
        } else {
          window.scrollBy(0, step);
        }
      })()
    `);
  };

  const waitForFeedGrowth = async (beforeCount: number, timeoutMs = 2400) => {
    const deadline = Date.now() + timeoutMs;
    while (!closed && Date.now() < deadline) {
      await sleep(300);
      const count = await browser.evaluate<number>('document.querySelectorAll(".ContentItem, .HotItem").length');
      if (count > beforeCount) return count;
    }
    return beforeCount;
  };

  const collectFeedItems = async (targetCount = targetFeedCount(), maxScrolls = 9) => {
    let collected: FeedItem[] = [];
    const merged = new Map<string, FeedItem>();
    let stalledAttempts = 0;

    for (let attempt = 0; attempt <= maxScrolls; attempt++) {
      if (closed) return collected;
      const snapshot = normalizeItems(await browser.evaluate<FeedItem[]>(feedExtractor(0)));
      for (const item of snapshot) {
        if (!merged.has(item.url)) merged.set(item.url, item);
      }
      collected = normalizeItems([...merged.values()]);
      if (collected.length >= targetCount) break;
      if (attempt > 0 && collected.length === 0) {
        await sleep(1000);
      }
      status = `正在加载${activeFeedLabel()}页… ${collected.length}/${targetCount}`;
      render();
      const beforeDomCount = await browser.evaluate<number>('document.querySelectorAll(".ContentItem, .HotItem").length');
      await prepareFeedViewport(attempt);
      await waitForFeedGrowth(beforeDomCount);
      const beforeUniqueCount = collected.length;
      const afterSnapshot = normalizeItems(await browser.evaluate<FeedItem[]>(feedExtractor(0)));
      for (const item of afterSnapshot) {
        if (!merged.has(item.url)) merged.set(item.url, item);
      }
      collected = normalizeItems([...merged.values()]);
      const afterCount = await browser.evaluate<number>('document.querySelectorAll(".ContentItem, .HotItem").length');
      stalledAttempts = afterCount <= beforeDomCount && collected.length <= beforeUniqueCount ? stalledAttempts + 1 : 0;
      if (stalledAttempts >= 3) break;
    }

    return collected;
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    process.stdin.off('data', handleInput);
    process.off('SIGINT', handleSigint);
    process.off('exit', cleanup);
    process.stdout.off('resize', handleResize);
    detailToken++;
    if (pendingInputTimer) {
      clearTimeout(pendingInputTimer);
      pendingInputTimer = null;
    }
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(previousRawMode);
    }
    process.stdin.pause();
    clearScreen();
    leaveFullscreen();
    resolveDone?.();
  };

  const exitTUI = () => {
    cleanup();
  };

  const handleSigint = () => {
    process.exitCode = 130;
    cleanup();
  };

  const loadFeed = async (mode: 'replace' | 'refresh' = 'replace') => {
    const feed = activeFeed();
    const cached = await readCache<FeedItem[]>(feed.cacheKey);
    if (mode === 'replace' && cached && items.length === 0) {
      items = normalizeItems(cached.value);
      selectedIndex = 0;
      scrollOffset = 0;
      status = formatCacheAge(cached.meta) + ` · 正在刷新${feed.label}页…`;
      render();
    }

    if (!browser.isAlive()) {
      status = cached ? formatCacheAge(cached.meta) + ' · 浏览器已关闭' : '浏览器已关闭';
      render();
      return;
    }

    status = mode === 'refresh'
      ? `正在强制刷新最新${feed.label}内容…`
      : cached ? formatCacheAge(cached.meta) + ` · 正在刷新${feed.label}页…` : `正在加载${feed.label}页…`;
    render();

    try {
      if (mode === 'refresh') {
        selectedIndex = 0;
        scrollOffset = 0;
      }
      await browser.navigate('about:blank');
      await browser.navigate(feed.url + (feed.url.includes('?') ? '&' : '?') + 'zhtui_refresh=' + Date.now());
      await sleep(2500);
      if (closed) return;
      await browser.evaluate('window.scrollTo(0, 0)');
      const requestedCount = targetFeedCount();
      const refreshedItems = await collectFeedItems(requestedCount);
      items = refreshedItems;
      status = items.length === 0
        ? '未读取到内容，请确认已登录知乎'
        : items.length < requestedCount
          ? `已刷新 ${items.length} 条；Space 可继续向下加载`
          : mode === 'refresh' ? `已强制刷新${feed.label} ${items.length} 条` : '';
      selectedIndex = 0;
      scrollOffset = 0;
      saveFeedState();
      if (items.length > 0) {
        await writeCache(feed.cacheKey, items);
      }
    } catch (err) {
      status = (cached ? formatCacheAge(cached.meta) + ' · ' : '') + '加载失败: ' + (err instanceof Error ? err.message : String(err));
    }

    render();
  };

  const loadMore = async () => {
    if (!browser.isAlive()) {
      status = '浏览器已关闭';
      render();
      return;
    }

    status = '正在向下加载更多历史内容…';
    render();

    try {
      const beforeLen = items.length;
      await prepareFeedViewport(0);
      await sleep(1200);
      if (closed) return;
      const nextItems = await collectFeedItems(Math.max(items.length + 10, targetFeedCount()), 4);
      const existing = new Set(items.map(item => item.url));
      const appended = nextItems.filter(item => !existing.has(item.url));
      items = normalizeItems([...items, ...appended]);
      saveFeedState();
      if (items.length > 0) {
        await writeCache(activeFeed().cacheKey, items);
      }
      status = appended.length > 0 ? `已向下加载 ${appended.length} 条，共 ${items.length} 条` : `没有更多历史内容，当前 ${beforeLen} 条`;
    } catch (err) {
      status = '加载失败: ' + (err instanceof Error ? err.message : String(err));
    }

    render();
  };

  const switchFeedMode = async (nextMode: FeedMode) => {
    if (feedMode === nextMode) return;
    saveFeedState();
    feedMode = nextMode;
    restoreFeedState();
    status = '';
    render();
    if (items.length === 0) {
      await loadFeed();
    }
  };

  const printHeader = (title: string, subtitle?: string) => {
    const width = contentWidth();
    const innerWidth = width - 2;
    const top = '╭' + '─'.repeat(innerWidth) + '╮';
    const bottom = '╰' + '─'.repeat(innerWidth) + '╯';
    const titleText = chalk.bold.hex('#f8fafc')(truncate(title, innerWidth - 2));
    const subtitleText = subtitle ? chalk.hex('#94a3b8')(truncate(subtitle, innerWidth - 2)) : '';
    console.log(chalk.hex('#06b6d4')(top));
    console.log(chalk.hex('#06b6d4')('│') + pad('  ' + titleText, innerWidth) + chalk.hex('#06b6d4')('│'));
    if (subtitle) {
      console.log(chalk.hex('#06b6d4')('│') + pad('  ' + subtitleText, innerWidth) + chalk.hex('#06b6d4')('│'));
    }
    console.log(chalk.hex('#7c3aed')(bottom));
  };

  const wrapText = (content: string, width: number) => {
    const lines: string[] = [];
    for (const paragraph of content.replace(/\r/g, '').split('\n')) {
      const text = paragraph.trim();
      if (!text) {
        lines.push('');
        continue;
      }
      const continuationPrefix = text.startsWith('> ') ? '> ' : '';
      let current = '';
      let currentWidth = 0;
      for (const char of text) {
        const nextWidth = currentWidth + charWidth(char);
        if (nextWidth > width && current) {
          lines.push(current);
          current = continuationPrefix + char;
          currentWidth = displayWidth(continuationPrefix) + charWidth(char);
        } else {
          current += char;
          currentWidth = nextWidth;
        }
      }
      if (current) lines.push(current);
    }
    return lines.length > 0 ? lines : ['暂无内容'];
  };
  const renderRichDetailLine = (line: string, width: number) => {
    const text = line.trim();
    if (!text) {
      console.log('');
      return;
    }

    const available = Math.max(8, width - 4);
    if (/^#{1,6}\s+/.test(text)) {
      console.log(chalk.bold.hex('#38bdf8')('  ' + truncate(text.replace(/^#{1,6}\s+/, ''), available)));
      return;
    }
    if (/^(https?:\/\/|[\w.-]+\.[a-z]{2,}\/?)/i.test(text)) {
      console.log(chalk.underline.hex('#60a5fa')('  ' + truncate(text, available)));
      return;
    }
    if (/^>\s?/.test(text)) {
      console.log(chalk.hex('#22d3ee')('  ▌ ') + chalk.hex('#94a3b8')(truncate(text.replace(/^>\s?/, ''), available - 2)));
      return;
    }
    if (/^(\d+[.)]|[-*•])\s+/.test(text)) {
      const body = text.replace(/^(\d+[.)]|[-*•])\s+/, '');
      console.log(chalk.hex('#06b6d4')('  • ') + chalk.hex('#cbd5e1')(truncate(body, available - 2)));
      return;
    }
    if (/^(const|let|var|function|class|interface|type|return|if|for|while|template|typename|using|namespace|#include|std::|public:|private:|protected:|\{|\}|\/\/)/.test(text) || /[{};=<>]{2,}/.test(text)) {
      console.log(chalk.hex('#93c5fd')('  ' + truncate(text, available)));
      return;
    }
    if (displayWidth(text) <= 34 && !/[，。！？,.!?；;]/.test(text)) {
      console.log(chalk.bold.hex('#e2e8f0')('  ' + truncate(text, available)));
      return;
    }
    console.log(chalk.hex('#cbd5e1')('  ' + truncate(text, available)));
  };

  const detailViewportRows = () => Math.max(3, terminalRows() - 9);

  const renderDetailPage = () => {
    if (!viewingDetail || closed) return;
    const page = detailPages[detailPageIndex];
    if (!page) return;

    const viewportRows = detailViewportRows();
    const maxScroll = Math.max(0, page.lines.length - viewportRows);
    detailScroll = Math.max(0, Math.min(maxScroll, detailScroll));

    clearScreen();
    const pageLabel = detailPages.length > 1 ? `第 ${detailPageIndex + 1}/${detailPages.length} 页 · ` : '';
    printHeader(truncate(page.title, contentWidth() - 6), truncate(pageLabel + page.subtitle, contentWidth() - 6));
    console.log('');

    const visible = page.lines.slice(detailScroll, detailScroll + viewportRows);
    for (const line of visible) {
      renderRichDetailLine(line, contentWidth());
    }
    for (let i = visible.length; i < viewportRows; i++) {
      console.log('');
    }

    const scrollLabel = page.lines.length > viewportRows ? `行 ${detailScroll + 1}-${Math.min(page.lines.length, detailScroll + viewportRows)}/${page.lines.length}` : '全文已显示';
    console.log(separator());
    console.log(chalk.hex('#64748b')('  ' + truncate(scrollLabel, contentWidth() - 2)));
    console.log(chalk.hex('#64748b')('  ' + truncate('↑↓ 滚动 · PgUp/PgDn 翻屏 · ←→ 页面 · l 点赞 · c 回复 · Esc 返回 · q 退出', contentWidth() - 2)));
  };

  const buildUploadPreviewLines = (preview: ArticlePreview) => {
    const lines: string[] = [];
    for (const part of preview.parts) {
      const text = part.type === 'math' && part.displayMode ? '\n' + part.text + '\n' : part.text;
      const nextLines = wrapText(text, contentWidth() - 4);
      if (lines.length > 0 && nextLines.length > 0) lines.push('');
      lines.push(...nextLines);
    }
    return lines.length > 0 ? lines : ['暂无正文内容'];
  };

  const loadUploadDirectory = async (dirPath = uploadDir) => {
    uploadMode = 'picker';
    uploadDir = path.resolve(dirPath);
    uploadStatus = '正在读取目录…';
    renderUploadPicker();

    try {
      const dirents = await fs.readdir(uploadDir, { withFileTypes: true });
      const entries = dirents
        .filter(entry => entry.isDirectory() || isSupportedArticleFile(entry.name))
        .map(entry => {
          const fullPath = path.join(uploadDir, entry.name);
          return {
            name: entry.name,
            fullPath,
            isDirectory: entry.isDirectory(),
            isSupportedFile: !entry.isDirectory() && isSupportedArticleFile(entry.name),
          };
        })
        .sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.name.localeCompare(b.name, 'zh-CN');
        });

      const parent = path.dirname(uploadDir);
      uploadEntries = parent !== uploadDir
        ? [{ name: '..', fullPath: parent, isDirectory: true, isSupportedFile: false }, ...entries]
        : entries;
      uploadSelectedIndex = Math.min(uploadSelectedIndex, Math.max(0, uploadEntries.length - 1));
      uploadScroll = 0;
      uploadStatus = uploadEntries.length === 0 ? '当前目录没有 Markdown、LaTeX 文件或子目录' : '';
    } catch (err) {
      uploadEntries = [];
      uploadSelectedIndex = 0;
      uploadScroll = 0;
      uploadStatus = '读取目录失败: ' + (err instanceof Error ? err.message : String(err));
    }

    renderUploadPicker();
  };

  const keepUploadSelectionVisible = () => {
    if (uploadEntries.length === 0) {
      uploadSelectedIndex = 0;
      uploadScroll = 0;
      return;
    }
    uploadSelectedIndex = Math.max(0, Math.min(uploadEntries.length - 1, uploadSelectedIndex));
    const rows = Math.max(1, terminalRows() - 9);
    if (uploadSelectedIndex < uploadScroll) uploadScroll = uploadSelectedIndex;
    if (uploadSelectedIndex >= uploadScroll + rows) {
      uploadScroll = Math.max(0, uploadSelectedIndex - rows + 1);
    }
  };

  const renderUploadPicker = () => {
    if (uploadMode !== 'picker' || closed) return;
    clearScreen();
    const width = contentWidth();
    keepUploadSelectionVisible();
    printHeader('上传文章', truncate(uploadDir, width - 6));
    console.log('');

    const rows = Math.max(1, terminalRows() - 9);
    let used = 0;
    if (uploadEntries.length === 0) {
      console.log(chalk.hex('#64748b')('  ' + (uploadStatus || '当前目录为空')));
      used++;
    } else {
      for (let i = uploadScroll; i < uploadEntries.length && used < rows; i++) {
        const entry = uploadEntries[i];
        const selected = i === uploadSelectedIndex;
        const marker = selected ? chalk.bgHex('#06b6d4').hex('#020617')(' 选中 ') : chalk.hex('#334155')('      ');
        const icon = entry.isDirectory ? '目录' : entry.name.toLowerCase().endsWith('.tex') ? 'TeX ' : 'MD  ';
        const name = entry.isDirectory ? entry.name + '/' : entry.name;
        console.log(
          marker + ' ' +
          chalk.hex(entry.isDirectory ? '#38bdf8' : '#cbd5e1')('[' + icon + '] ') +
          chalk.hex(selected ? '#f8fafc' : '#cbd5e1')(truncate(name, width - 18))
        );
        used++;
      }
    }
    for (let i = used; i < rows; i++) console.log('');
    if (uploadStatus) {
      console.log(chalk.hex('#facc15')('  ' + truncate(uploadStatus, width - 2)));
    }
    console.log(separator());
    const scrollLabel = uploadEntries.length > 0 ? `${Math.min(uploadEntries.length, uploadScroll + 1)}-${Math.min(uploadEntries.length, uploadScroll + rows)}/${uploadEntries.length}` : '无内容';
    console.log(chalk.hex('#64748b')('  ' + truncate(scrollLabel, width - 2)));
    console.log(chalk.hex('#64748b')('  ' + truncate('↑↓ 选择 · Enter/→ 打开 · ← 返回上级 · Esc 取消 · q 退出', width - 2)));
  };

  const openUploadEntry = async () => {
    const entry = uploadEntries[uploadSelectedIndex];
    if (!entry) return;
    if (entry.isDirectory) {
      uploadSelectedIndex = 0;
      await loadUploadDirectory(entry.fullPath);
      return;
    }
    if (!entry.isSupportedFile) {
      uploadStatus = '目前只支持 Markdown 和 LaTeX 文件';
      renderUploadPicker();
      return;
    }

    uploadStatus = '正在生成预览…';
    renderUploadPicker();
    try {
      uploadFilePath = entry.fullPath;
      uploadPreview = await previewArticleFile(entry.fullPath);
      uploadPreviewLines = buildUploadPreviewLines(uploadPreview);
      uploadPreviewScroll = 0;
      uploadPublishedUrl = '';
      uploadStatus = '';
      uploadMode = 'preview';
      renderUploadPreview();
    } catch (err) {
      uploadStatus = '预览失败: ' + (err instanceof Error ? err.message : String(err));
      renderUploadPicker();
    }
  };

  const renderUploadPreview = () => {
    if ((uploadMode !== 'preview' && uploadMode !== 'publishing') || closed) return;
    clearScreen();
    const width = contentWidth();
    const preview = uploadPreview;
    const title = preview?.title || path.basename(uploadFilePath) || '文章预览';
    const subtitle = [
      preview?.sourceType === 'latex' ? 'LaTeX' : 'Markdown',
      uploadFilePath,
    ].filter(Boolean).join(' · ');
    printHeader(truncate(title, width - 6), truncate(subtitle, width - 6));
    console.log('');

    const rows = Math.max(3, terminalRows() - 10);
    const maxScroll = Math.max(0, uploadPreviewLines.length - rows);
    uploadPreviewScroll = Math.max(0, Math.min(maxScroll, uploadPreviewScroll));
    const visible = uploadPreviewLines.slice(uploadPreviewScroll, uploadPreviewScroll + rows);
    for (const line of visible) {
      renderRichDetailLine(line, width);
    }
    for (let i = visible.length; i < rows; i++) console.log('');
    if (uploadStatus) {
      console.log(chalk.hex(uploadMode === 'publishing' ? '#facc15' : '#22c55e')('  ' + truncate(uploadStatus, width - 2)));
    }
    if (uploadPublishedUrl) {
      console.log(chalk.hex('#60a5fa')('  ' + truncate(uploadPublishedUrl, width - 2)));
    }
    console.log(separator());
    const scrollLabel = uploadPreviewLines.length > rows ? `行 ${uploadPreviewScroll + 1}-${Math.min(uploadPreviewLines.length, uploadPreviewScroll + rows)}/${uploadPreviewLines.length}` : '全文已显示';
    console.log(chalk.hex('#64748b')('  ' + truncate(scrollLabel, width - 2)));
    const hint = uploadMode === 'publishing'
      ? '正在上传，请稍候 · q 退出'
      : uploadPublishedUrl
        ? 'Esc 返回文件选择 · q 退出'
        : '↑↓ 滚动 · PgUp/PgDn 翻屏 · y 确认上传 · Esc 返回文件选择 · q 退出';
    console.log(chalk.hex('#64748b')('  ' + truncate(hint, width - 2)));
  };

  const publishUploadPreview = async () => {
    if (!uploadFilePath || uploadMode === 'publishing') return;
    uploadMode = 'publishing';
    uploadStatus = '正在上传到知乎…';
    uploadPublishedUrl = '';
    renderUploadPreview();

    try {
      const url = await publishArticle(browser, uploadFilePath);
      uploadPublishedUrl = 'URL: ' + url;
      uploadStatus = '上传完成';
      uploadMode = 'preview';
    } catch (err) {
      uploadStatus = '上传失败: ' + (err instanceof Error ? err.message : String(err));
      uploadMode = 'preview';
    }

    renderUploadPreview();
  };

  const showDetail = async (item: FeedItem, returnView: 'feed' | 'profile' = 'feed') => {
    const token = ++detailToken;
    detailReturnView = returnView;
    viewingDetail = true;
    detailPages = [];
    detailPageIndex = 0;
    detailScroll = 0;
    clearScreen();
    printHeader(truncate(item.title, contentWidth() - 6), truncate([item.author && '作者: ' + item.author, item.stats].filter(Boolean).join(' · '), contentWidth() - 6));
    console.log('');
    console.log(chalk.yellow('  正在打开内容…'));

    const isCurrentDetail = () => !closed && viewingDetail && token === detailToken;
    const baseSubtitle = [item.author && '作者: ' + item.author, item.stats].filter(Boolean).join(' · ');

    try {
      if (!browser.isAlive()) throw new Error('浏览器已关闭');
      await browser.navigate(item.url);
      if (!isCurrentDetail()) return;
      await sleep(2000);
      if (!isCurrentDetail()) return;

      if (item.type === 'question') {
        const answers = await browser.evaluate<{ author: string; content: string; upvotes: number }[]>(`
          (() => {
            return Array.from(document.querySelectorAll('.AnswerItem')).slice(0, 10).map(el => ({
              author: el.querySelector('.AuthorInfo-name a, .AuthorInfo-name')?.textContent?.trim() || '匿名用户',
              content: el.querySelector('.RichContent-inner, .RichText')?.innerText?.replace(/\\n{3,}/g, '\\n\\n').substring(0, 2500) || '',
              upvotes: parseInt(el.querySelector('.VoteButton--up')?.textContent?.replace(/[^0-9]/g, '') || '0'),
            })).filter(answer => answer.content);
          })()
        `);
        if (!isCurrentDetail()) return;

        const visibleAnswers = answers.filter(answer => typeof answer.content === 'string' && answer.content.trim());
        detailPages = visibleAnswers.length > 0
          ? visibleAnswers.map((answer, index) => {
            const upvotes = Number.isFinite(answer.upvotes) ? answer.upvotes : 0;
            return {
              title: item.title,
              subtitle: `回答 ${index + 1} · ${answer.author || '匿名用户'} · ${upvotes} 赞同`,
              lines: wrapText(answer.content, contentWidth() - 4),
              action: 'answer',
              actionIndex: index,
            };
          })
          : [{
            title: item.title,
            subtitle: baseSubtitle || '问题',
            lines: ['暂无可读取回答'],
            action: 'none',
            actionIndex: -1,
          }];
      } else {
        const content = await browser.evaluate<string>(`
          (() => {
            const cleanText = value => String(value || '').replace(/[\\u200B-\\u200D\\uFEFF]/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim();
            const root = document.querySelector('.Post-RichText, .RichText, .RichContent-inner');
            if (!root) return '暂无内容';
            const blocks = [];
            const append = value => {
              const text = cleanText(value);
              if (text) blocks.push(text);
            };
            const appendBlock = el => {
              const tag = el.tagName?.toLowerCase() || '';
              const text = cleanText(el.innerText || el.textContent);
              if (!text) return;
              if (/^h[1-6]$/.test(tag)) append('# ' + text);
              else if (tag === 'blockquote') append('> ' + text.replace(/\\n/g, '\\n> '));
              else if (tag === 'pre' || tag === 'code') append(text);
              else if (tag === 'li') append('- ' + text);
              else append(text);
            };
            const children = Array.from(root.children || []);
            if (children.length === 0) return cleanText(root.innerText) || '暂无内容';
            for (const child of children) {
              if (child.matches?.('figure, img, noscript, script, style')) continue;
              if (child.matches?.('ul, ol')) {
                Array.from(child.querySelectorAll(':scope > li')).forEach(appendBlock);
              } else {
                appendBlock(child);
              }
            }
            return blocks.join('\\n\\n') || cleanText(root.innerText) || '暂无内容';
          })()
        `);
        const comments = await browser.evaluate<{ author: string; content: string; likes: number }[]>(`
          (() => Array.from(document.querySelectorAll('.CommentItem')).slice(0, 10).map(el => ({
            author: el.querySelector('.UserLink-link, .AuthorInfo-name, a')?.textContent?.trim() || '匿名用户',
            content: el.querySelector('.CommentItem-content, .RichText, .CommentContent')?.textContent?.trim()?.replace(/\\s+/g, ' ') || '',
            likes: parseInt(el.querySelector('.CommentItem-likeBtn, .Button')?.textContent?.replace(/[^0-9]/g, '') || '0'),
          })).filter(comment => comment.content))()
        `);
        if (!isCurrentDetail()) return;
        detailPages = [{
          title: item.title,
          subtitle: baseSubtitle || TYPE_LABELS[item.type] || '内容',
          lines: wrapText(content, contentWidth() - 4),
          action: 'article',
          actionIndex: 0,
        }];
        for (const [index, comment] of comments.entries()) {
          const likes = Number.isFinite(comment.likes) ? comment.likes : 0;
          detailPages.push({
            title: item.title,
            subtitle: `评论 ${index + 1} · ${comment.author || '匿名用户'} · ${likes} 赞`,
            lines: wrapText(comment.content, contentWidth() - 4),
            action: 'comment',
            actionIndex: index,
          });
        }
      }
    } catch (err) {
      if (!isCurrentDetail()) return;
      detailPages = [{
        title: item.title,
        subtitle: '加载失败',
        lines: [
          '加载失败: ' + (err instanceof Error ? err.message : String(err)),
          '地址: ' + item.url,
        ],
        action: 'none',
        actionIndex: -1,
      }];
    }

    if (!isCurrentDetail()) return;
    renderDetailPage();
  };
  const renderReplyPrompt = () => {
    if (!replyTarget || closed) return;
    clearScreen();
    printHeader('回复', replyTarget.subtitle);
    console.log('');
    console.log(chalk.hex('#94a3b8')('  输入回复内容，Enter 发送，Esc 取消，Backspace 删除'));
    console.log('');
    console.log(chalk.hex('#f8fafc')('  ' + (replyText || chalk.hex('#64748b')('（空）'))));
    console.log('');
    console.log(separator());
  };

  const likeCurrentPage = async () => {
    const page = detailPages[detailPageIndex];
    if (!page || page.action === 'none') {
      status = '当前页面不支持点赞';
      renderDetailPage();
      return;
    }

    try {
      const result = await browser.evaluate<string>(`
        (() => {
          const clickButton = button => {
            if (!button) return '未找到点赞按钮';
            button.click();
            return button.textContent?.trim() || '已点赞';
          };
          const action = ${JSON.stringify(page.action)};
          const index = ${page.actionIndex};
          if (action === 'answer') {
            const answer = document.querySelectorAll('.AnswerItem')[index];
            return clickButton(answer?.querySelector('.VoteButton--up, button[aria-label*="赞同"]'));
          }
          if (action === 'comment') {
            const comment = document.querySelectorAll('.CommentItem')[index];
            return clickButton(comment?.querySelector('.CommentItem-likeBtn, button[aria-label*="赞"]'));
          }
          return clickButton(document.querySelector('.VoteButton--up, button[aria-label*="赞同"], button[aria-label*="赞"]'));
        })()
      `);
      status = result.includes('未找到') ? result : '点赞成功: ' + result;
    } catch (err) {
      status = '点赞失败: ' + (err instanceof Error ? err.message : String(err));
    }
    renderDetailPage();
  };

  const submitReply = async () => {
    const target = replyTarget;
    const text = replyText.trim();
    replyTarget = null;
    replyText = '';

    if (!target || !text) {
      status = '回复已取消';
      renderDetailPage();
      return;
    }

    try {
      const result = await browser.evaluate<string>(`
        (async () => {
          const text = ${JSON.stringify(text)};
          const action = ${JSON.stringify(target.action)};
          const index = ${target.actionIndex};
          const click = el => { if (el) el.click(); return Boolean(el); };
          const buttonWithText = (root, pattern) => Array.from((root || document).querySelectorAll('button, .Button')).find(el => pattern.test(el.textContent || ''));
          if (action === 'answer') {
            const answer = document.querySelectorAll('.AnswerItem')[index];
            click(answer?.querySelector('button[aria-label*="评论"], .ContentItem-action') || buttonWithText(answer, /评论|回复/));
          } else if (action === 'comment') {
            const comment = document.querySelectorAll('.CommentItem')[index];
            click(comment?.querySelector('button[aria-label*="回复"], button[aria-label*="评论"], .Button') || buttonWithText(comment, /回复|评论/));
          } else {
            click(document.querySelector('button[aria-label*="评论"], .ContentItem-action') || buttonWithText(document, /评论|回复/));
          }
          await new Promise(resolve => setTimeout(resolve, 300));
          const editor = document.querySelector('textarea, [contenteditable="true"]');
          if (!editor) return '未找到回复输入框';
          if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
            editor.value = text;
            editor.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            editor.textContent = text;
            editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          }
          await new Promise(resolve => setTimeout(resolve, 100));
          const submit = Array.from(document.querySelectorAll('button')).find(button => /发布|发送|评论|回复/.test(button.textContent || '') && !button.disabled);
          if (!submit) return '已填写回复，请在页面中手动提交';
          submit.click();
          return '回复已提交';
        })()
      `);
      status = result;
    } catch (err) {
      status = '回复失败: ' + (err instanceof Error ? err.message : String(err));
    }
    renderDetailPage();
  };

  const deleteSelectedProfileArticle = async () => {
    const posts = currentProfilePosts();
    const post = posts[profileSelectedIndex];
    if (!post || post.contentType !== 'article' || profileCategory !== 'articles') {
      resetDeleteConfirm();
      profileStatus = '只有“我的 > 文章”列表里的文章支持删除';
      renderProfile();
      return;
    }

    const now = Date.now();
    if (pendingDeleteUrl !== post.url || now > pendingDeleteUntil) {
      pendingDeleteUrl = post.url;
      pendingDeleteUntil = now + 8000;
      profileStatus = '再次按 d 确认删除：' + truncate(post.title, Math.max(12, contentWidth() - 18));
      renderProfile();
      return;
    }

    resetDeleteConfirm();
    profileStatus = '正在删除文章…';
    renderProfile();

    try {
      await deleteArticle(browser, post.url);
      if (!profileStats) return;

      const removeDeleted = (values?: PersonalPost[]) => values?.filter(item => item.url !== post.url) ?? [];
      const nextCategoryPosts: Partial<Record<ProfileCategory, PersonalPost[]>> = {};
      for (const category of PROFILE_CATEGORIES) {
        const values = profileStats.categoryPosts?.[category.key];
        if (values) nextCategoryPosts[category.key] = removeDeleted(values);
      }

      profileStats = {
        ...profileStats,
        posts: removeDeleted(profileStats.posts),
        categoryPosts: nextCategoryPosts,
        totalPosts: Math.max(0, profileStats.totalPosts - 1),
        articleCount: Math.max(0, (profileStats.articleCount ?? 1) - 1),
      };
      keepProfileSelectionVisible();
      await writeCache(PROFILE_CACHE_KEY, profileStats);
      profileStatus = '文章已删除';
    } catch (err) {
      profileStatus = '删除失败: ' + (err instanceof Error ? err.message : String(err));
    }

    renderProfile();
  };

  const loadProfile = async (navigate = true) => {
    viewingProfile = true;
    if (navigate) profileCategory = 'dynamic';
    const cached = await readCache<PersonalStats>(PROFILE_CACHE_KEY);
    profileStats = navigate ? cached?.value ?? null : profileStats ?? cached?.value ?? null;
    profileScroll = 0;
    profileSelectedIndex = 0;
    profileStatus = cached ? formatCacheAge(cached.meta) + ' · 正在刷新个人数据…' : '正在加载个人发帖数据…';
    renderProfile();

    try {
      const me = await browser.evaluate<{
        url_token?: string;
        name?: string;
        headline?: string;
        answer_count?: number;
        articles_count?: number;
        question_count?: number;
        zvideo_count?: number;
        pins_count?: number;
        voteup_count?: number;
        thanked_count?: number;
        creation_count?: number;
      }>(`
        (async () => {
          const response = await fetch('/api/v4/me', { credentials: 'include' });
          if (!response.ok) throw new Error('无法读取当前登录用户: HTTP ' + response.status);
          return await response.json();
        })()
      `);

      if (!me.url_token) {
        throw new Error('无法识别当前用户，请确认已登录知乎');
      }

      if (navigate) {
        await browser.navigate('https://www.zhihu.com/people/' + encodeURIComponent(me.url_token));
        await sleep(2000);
      }
      if (closed || !viewingProfile) return;
      profileStats = await browser.evaluate<PersonalStats>(`
        (() => {
          const me = ${JSON.stringify(me)};
          const cleanText = value => String(value || '').replace(/[\\u200B-\\u200D\\uFEFF]/g, ' ').replace(/\\s+/g, ' ').trim();
          const parseNumber = value => {
            const text = cleanText(value).replace(/,/g, '');
            const match = text.match(/(\\d+(?:\\.\\d+)?)(万)?/);
            if (!match) return 0;
            const number = Number(match[1]);
            return Math.round(number * (match[2] ? 10000 : 1));
          };
          if (/用户不存在/.test(document.body?.innerText || '')) {
            throw new Error('个人主页不存在: ' + location.href);
          }
          const name = cleanText(me.name) || cleanText(document.querySelector('.ProfileHeader-name, .UserLink-name, h1')?.textContent) || '我';
          const headline = cleanText(me.headline) || cleanText(document.querySelector('.ProfileHeader-headline, .ProfileHeader-info')?.textContent);
          const getContentType = url => {
            if (url.includes('/p/')) return 'article';
            if (url.includes('/pin/')) return 'pin';
            if (url.includes('/zvideo/')) return 'video';
            return 'question';
          };
          const seen = new Set();
          const cards = Array.from(document.querySelectorAll('.List-item'));
          const posts = cards.map(card => {
            const titleEl = card.querySelector('.ContentItem-title a, h2 a, a[data-za-detail-view-id]');
            const title = cleanText(titleEl?.textContent);
            const href = titleEl?.getAttribute('href') || '';
            const url = href ? new URL(href, location.origin).toString() : '';
            if (!title || !url || seen.has(url)) return null;
            seen.add(url);
            const cardText = cleanText(card.textContent);
            const stats = cleanText(card.querySelector('.ContentItem-actions, .RichContent-actions')?.textContent) || cardText.slice(0, 80);
            const action = cleanText(card.querySelector('.ContentItem-status')?.textContent) ||
              (cardText.match(/^(赞同了文章|赞同了回答|回答了问题|发表了文章|提出了问题|发布了想法)/)?.[1] || '');
            let type = action || '动态';
            if (!action && href.includes('/p/')) type = '文章';
            else if (!action && href.includes('/answer/')) type = '回答';
            else if (!action && href.includes('/pin/')) type = '想法';
            return { title, type, contentType: getContentType(url), url, stats };
          }).filter(Boolean).slice(0, 30);
          const totalLikes = Number(me.voteup_count) || posts.reduce((sum, post) => sum + (/赞/.test(post.stats) ? parseNumber(post.stats) : 0), 0);
          const totalComments = posts.reduce((sum, post) => sum + (/评论/.test(post.stats) ? parseNumber(post.stats) : 0), 0);
          return {
            name,
            headline,
            posts,
            categoryPosts: { dynamic: posts },
            userToken: me.url_token,
            totalPosts: Number(me.creation_count) || posts.length,
            totalLikes,
            totalComments,
            answerCount: Number(me.answer_count) || 0,
            articleCount: Number(me.articles_count) || 0,
            questionCount: Number(me.question_count) || 0,
            videoCount: Number(me.zvideo_count) || 0,
            pinCount: Number(me.pins_count) || 0,
            thankedCount: Number(me.thanked_count) || 0,
          };
        })()
      `);
      await writeCache(PROFILE_CACHE_KEY, profileStats);
      profileStatus = '';
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (cached) {
        profileStats = cached.value;
        profileStatus = formatCacheAge(cached.meta) + ' · 刷新失败: ' + message;
      } else {
        profileStats = {
          name: '加载失败',
          headline: message,
          posts: [],
          totalPosts: 0,
          totalLikes: 0,
          totalComments: 0,
        };
        profileStatus = '';
      }
    }
    renderProfile();
  };

  const loadProfileCategory = async (category: ProfileCategory) => {
    profileCategory = category;
    profileSelectedIndex = 0;
    profileScroll = 0;

    if (category === 'dynamic') {
      profileStatus = '';
      renderProfile();
      return;
    }

    const existing = profileStats?.categoryPosts?.[category];
    if (existing && existing.length > 0) {
      profileStatus = '';
      renderProfile();
      return;
    }

    const token = profileStats?.userToken;
    if (!token) {
      profileStatus = '缺少用户标识，正在重新加载个人数据…';
      renderProfile();
      await loadProfile(true);
      return;
    }

    profileStatus = '正在加载' + profileCategoryLabel(category) + '…';
    renderProfile();

    try {
      const suffix = profileCategorySuffix(category);
      await browser.navigate('https://www.zhihu.com/people/' + encodeURIComponent(token) + (suffix ? '/' + suffix : ''));
      await sleep(3500);
      if (closed || !viewingProfile || profileCategory !== category) return;
      const posts = await browser.evaluate<PersonalPost[]>(`
        (() => {
          const cleanText = value => String(value || '').replace(/[\\u200B-\\u200D\\uFEFF]/g, ' ').replace(/\\s+/g, ' ').trim();
          const getContentType = url => {
            if (url.includes('/p/')) return 'article';
            if (url.includes('/pin/')) return 'pin';
            if (url.includes('/zvideo/')) return 'video';
            return 'question';
          };
          const seen = new Set();
          return Array.from(document.querySelectorAll('.List-item')).map(card => {
            const titleEl = card.querySelector('.ContentItem-title a, h2 a, a[data-za-detail-view-id]');
            const title = cleanText(titleEl?.textContent);
            const href = titleEl?.getAttribute('href') || '';
            const url = href ? new URL(href, location.origin).toString() : '';
            if (!title || !url || seen.has(url)) return null;
            seen.add(url);
            const cardText = cleanText(card.textContent);
            const stats = cleanText(card.querySelector('.ContentItem-actions, .RichContent-actions')?.textContent) || cardText.slice(0, 80);
            const action = cleanText(card.querySelector('.ContentItem-status')?.textContent) ||
              (cardText.match(/^(赞同了文章|赞同了回答|回答了问题|发表了文章|提出了问题|发布了想法)/)?.[1] || '');
            let type = action || ${JSON.stringify(profileCategoryLabel(category))};
            if (!action && url.includes('/p/')) type = '文章';
            else if (!action && url.includes('/answer/')) type = '回答';
            else if (!action && url.includes('/pin/')) type = '想法';
            return { title, type, contentType: getContentType(url), url, stats };
          }).filter(Boolean).slice(0, 50);
        })()
      `);

      if (!profileStats) return;
      const expectedCount = expectedProfileCategoryCount(category);
      if (posts.length === 0 && expectedCount > 0) {
        profileStatus = '暂未读取到' + profileCategoryLabel(category) + '，按 r 重试';
      } else {
        profileStats = {
          ...profileStats,
          categoryPosts: {
            ...(profileStats.categoryPosts || {}),
            [category]: posts,
          },
        };
        await writeCache(PROFILE_CACHE_KEY, profileStats);
        profileStatus = posts.length > 0 ? '' : profileCategoryLabel(category) + '暂无内容';
      }
    } catch (err) {
      profileStatus = '加载' + profileCategoryLabel(category) + '失败: ' + (err instanceof Error ? err.message : String(err));
    }

    renderProfile();
  };

  const renderProfile = () => {
    if (!viewingProfile || closed) return;
    clearScreen();
    const width = contentWidth();
    const stats = profileStats;
    printHeader('个人数据', stats ? `${stats.name}${stats.headline ? ' · ' + stats.headline : ''}` : '正在加载…');
    console.log('');
    if (!stats) {
      console.log(chalk.hex('#94a3b8')('  ' + (profileStatus || '正在加载个人发帖数据…')));
      return;
    }

    const summaryItems = [
      `创作 ${stats.totalPosts}`,
      `回答 ${stats.answerCount ?? 0}`,
      `文章 ${stats.articleCount ?? 0}`,
      `提问 ${stats.questionCount ?? 0}`,
      `视频 ${stats.videoCount ?? 0}`,
      `想法 ${stats.pinCount ?? 0}`,
      `赞同 ${stats.totalLikes}`,
      `感谢 ${stats.thankedCount ?? 0}`,
    ];
    const summaryLine = summaryItems.join(' · ');
    const summaryLines = displayWidth(summaryLine) > width - 2 && width >= 42
      ? [
        summaryItems.slice(0, Math.ceil(summaryItems.length / 2)).join(' · '),
        summaryItems.slice(Math.ceil(summaryItems.length / 2)).join(' · '),
      ]
      : [summaryLine];
    for (const line of summaryLines) {
      console.log(chalk.hex('#38bdf8')('  ' + truncate(line, width - 2)));
    }
    if (profileStatus) {
      console.log(chalk.hex('#facc15')('  ' + truncate(profileStatus, width - 2)));
    }
    const tabLine = PROFILE_CATEGORIES.map((category, index) => {
      const active = category.key === profileCategory;
      const label = `${index + 1}.${category.label}`;
      return active ? chalk.bgHex('#06b6d4').hex('#020617')(' ' + label + ' ') : chalk.hex('#64748b')(label);
    }).join(chalk.hex('#334155')('  '));
    console.log('  ' + tabLine);
    console.log('');
    const lineBudget = Math.max(1, terminalRows() - 9 - summaryLines.length - (profileStatus ? 1 : 0));
    const posts = currentProfilePosts();
    keepProfileSelectionVisible();
    let linesUsed = 0;
    let lastVisibleIndex = profileScroll;
    if (posts.length === 0) {
      console.log(chalk.hex('#64748b')('  暂无可显示的' + profileCategoryLabel() + '内容'));
      linesUsed++;
    } else {
      for (let i = profileScroll; i < posts.length && linesUsed < lineBudget; i++) {
        const post = posts[i];
        const isSelected = i === profileSelectedIndex;
        const needsStatsLine = Boolean(post.stats);
        const requiredLines = needsStatsLine ? 2 : 1;
        if (linesUsed > 0 && linesUsed + requiredLines > lineBudget) break;
        const bullet = isSelected ? ' 选中 ' : '  • ';
        const typeText = ` [${post.type}]`;
        const typeWidth = displayWidth(typeText);
        const titleWidth = Math.max(6, width - displayWidth(stripAnsi(bullet)) - typeWidth - 2);
        console.log(
          (isSelected ? chalk.bgHex('#06b6d4').hex('#020617')(bullet) : chalk.hex('#94a3b8')(bullet)) +
          chalk.hex(isSelected ? '#f8fafc' : '#cbd5e1')(truncate(post.title, titleWidth)) +
          chalk.hex('#64748b')(typeText)
        );
        linesUsed++;
        if (needsStatsLine && linesUsed < lineBudget) {
          const prefix = isSelected ? '  │ ' : '    ';
          console.log(chalk.hex(isSelected ? '#06b6d4' : '#334155')(prefix) + chalk.hex('#64748b')(truncate(compactProfileStats(post.stats), width - 6)));
          linesUsed++;
        }
        lastVisibleIndex = i;
      }
    }
    for (let i = linesUsed; i < lineBudget; i++) console.log('');
    const scrollLabel = posts.length > 0 ? `${Math.min(posts.length, profileScroll + 1)}-${Math.min(posts.length, lastVisibleIndex + 1)}/${posts.length}` : '无内容';
    console.log(separator());
    console.log(chalk.hex('#64748b')('  ' + truncate(scrollLabel, width - 2)));
    const deleteHint = profileCategory === 'articles' ? ' · d 删除' : '';
    console.log(chalk.hex('#64748b')('  ' + truncate('←→/1-6 分类 · ↑↓ 选择 · Enter 查看 · r 刷新' + deleteHint + ' · Esc 返回 · q 退出', width - 2)));
  };


  const hideDetail = async () => {
    detailToken++;
    viewingDetail = false;
    detailPages = [];
    detailPageIndex = 0;
    detailScroll = 0;
    if (detailReturnView === 'profile') {
      detailReturnView = 'feed';
      viewingProfile = true;
      renderProfile();
      return;
    }
    clearScreen();
    status = '正在返回列表…';
    render();
    try {
      if (browser.isAlive()) {
        await browser.navigate(activeFeed().url);
        await sleep(1000);
        if (closed) return;
      }
      status = '';
    } catch (err) {
      status = '返回失败: ' + (err instanceof Error ? err.message : String(err));
    }
    render();
  };

  const render = () => {
    if (uploadMode || viewingDetail || viewingProfile || closed) return;

    clearScreen();
    const width = contentWidth();
    const modeLine = (Object.keys(FEED_MODES) as FeedMode[]).map(mode => {
      const feed = FEED_MODES[mode];
      const label = ' ' + feed.label + ' ';
      return mode === feedMode
        ? chalk.bgHex(feed.activeBg).hex('#f8fafc')(label)
        : chalk.hex(feed.color)(feed.label);
    }).join(' / ');
    printHeader(APP_NAME, modeLine + ' · ' + items.length + ' 条内容 · ↑↓ 选择 · Enter 查看');
    console.log('');

    let rowsUsed = 0;
    const budget = listRowBudget();

    if (items.length === 0) {
      console.log(chalk.hex('#64748b')(status ? '  等待内容…' : '  暂无内容'));
      rowsUsed++;
    } else {
      for (let i = scrollOffset; i < items.length && rowsUsed < budget; i++) {
        const item = items[i];
        const isSelected = i === selectedIndex;
        const colorFn = TYPE_ACCENTS[item.type] || chalk.white;
        const label = TYPE_LABELS[item.type] || '?';
        const meta = [item.author, item.stats].filter(Boolean).join(' · ');
        const marker = isSelected ? chalk.bgHex('#06b6d4').hex('#020617')(' 选中 ') : chalk.hex('#334155')('      ');
        const labelRaw = '[' + label + ']';
        const titleBudget = Math.max(8, width - displayWidth(stripAnsi(marker)) - displayWidth(' ' + labelRaw + ' ') - 2);
        const labelText = isSelected ? chalk.bgHex('#1e293b')(colorFn(labelRaw)) : colorFn(labelRaw);
        const title = labelText + ' ' + chalk.bold.hex(isSelected ? '#f8fafc' : '#cbd5e1')(truncate(item.title, titleBudget));

        console.log(marker + ' ' + title);
        rowsUsed++;
        if (isSelected && rowsUsed < budget) {
          const detail = [meta, item.excerpt].filter(Boolean).join(' · ');
          if (detail) {
            console.log(chalk.hex('#06b6d4')('  │ ') + chalk.hex('#64748b')(truncate(detail, width - 6)));
            rowsUsed++;
          }
        }
      }
    }

    console.log('');
    if (status) {
      console.log(chalk.hex('#facc15')('  ' + truncate(status, width - 2)));
    }

    console.log(separator());
    console.log(chalk.hex('#64748b')('  ' + truncate('↑↓/PgUp/PgDn 移动 · Enter 查看 · Space 向下加载更多', width - 2)));
    console.log(chalk.hex('#64748b')('  ' + truncate('Tab/←→ 切换推荐/热门 · r 刷新当前 · u 上传 · m 我的 · q 退出', width - 2)));
  };

  const keepSelectionVisible = () => {
    if (items.length === 0) {
      selectedIndex = 0;
      scrollOffset = 0;
      return;
    }
    selectedIndex = Math.max(0, Math.min(items.length - 1, selectedIndex));
    if (selectedIndex < scrollOffset) scrollOffset = selectedIndex;
    const rows = listRowBudget();
    if (selectedIndex >= scrollOffset + rows) {
      scrollOffset = Math.max(0, selectedIndex - rows + 1);
    }
  };

  const isPageUpKey = (key: string) => key === '\u001B[5~' || key === '【' || key === '[';
  const isPageDownKey = (key: string) => key === '\u001B[6~' || key === '】' || key === ']';

  const renderCurrent = () => {
    if (closed) return;
    if (replyTarget) {
      renderReplyPrompt();
    } else if (uploadMode === 'picker') {
      renderUploadPicker();
    } else if (uploadMode === 'preview' || uploadMode === 'publishing') {
      renderUploadPreview();
    } else if (viewingProfile) {
      renderProfile();
    } else if (viewingDetail) {
      renderDetailPage();
    } else {
      keepSelectionVisible();
      render();
    }
  };

  const handleResize = () => {
    renderCurrent();
  };

  const processInput = async (key: string) => {
    if (closed) return;

    if (key === '\u0003') {
      handleSigint();
      return;
    }


    if (replyTarget) {
      if (key === '\u001B') {
        replyTarget = null;
        replyText = '';
        status = '回复已取消';
        renderDetailPage();
      } else if (key === '\r' || key === '\n') {
        await submitReply();
      } else if (key === '\u007F') {
        replyText = [...replyText].slice(0, -1).join('');
        renderReplyPrompt();
      } else if (!key.startsWith('\u001B') && key >= ' ') {
        replyText += key;
        renderReplyPrompt();
      }
      return;
    }

    if (key === 'q') {
      exitTUI();
      return;
    }

    if (uploadMode === 'picker') {
      const rows = Math.max(1, terminalRows() - 9);
      if (key === '\u001B') {
        uploadMode = null;
        uploadStatus = '';
        render();
      } else if (key === '\u001B[A') {
        uploadSelectedIndex = Math.max(0, uploadSelectedIndex - 1);
        keepUploadSelectionVisible();
        renderUploadPicker();
      } else if (key === '\u001B[B') {
        uploadSelectedIndex = Math.min(Math.max(0, uploadEntries.length - 1), uploadSelectedIndex + 1);
        keepUploadSelectionVisible();
        renderUploadPicker();
      } else if (isPageUpKey(key)) {
        uploadSelectedIndex = Math.max(0, uploadSelectedIndex - rows);
        keepUploadSelectionVisible();
        renderUploadPicker();
      } else if (isPageDownKey(key)) {
        uploadSelectedIndex = Math.min(Math.max(0, uploadEntries.length - 1), uploadSelectedIndex + rows);
        keepUploadSelectionVisible();
        renderUploadPicker();
      } else if (key === '\u001B[D') {
        uploadSelectedIndex = 0;
        await loadUploadDirectory(path.dirname(uploadDir));
      } else if (key === '\u001B[C' || key === '\r' || key === '\n') {
        await openUploadEntry();
      } else if (key === 'r') {
        await loadUploadDirectory(uploadDir);
      }
      return;
    }

    if (uploadMode === 'preview' || uploadMode === 'publishing') {
      if (uploadMode === 'publishing') {
        renderUploadPreview();
        return;
      }
      const rows = Math.max(3, terminalRows() - 10);
      const maxScroll = Math.max(0, uploadPreviewLines.length - rows);
      if (key === '\u001B') {
        uploadMode = 'picker';
        uploadStatus = '';
        renderUploadPicker();
      } else if (key === '\u001B[A') {
        uploadPreviewScroll = Math.max(0, uploadPreviewScroll - 1);
        renderUploadPreview();
      } else if (key === '\u001B[B') {
        uploadPreviewScroll = Math.min(maxScroll, uploadPreviewScroll + 1);
        renderUploadPreview();
      } else if (isPageUpKey(key)) {
        uploadPreviewScroll = Math.max(0, uploadPreviewScroll - rows);
        renderUploadPreview();
      } else if (isPageDownKey(key)) {
        uploadPreviewScroll = Math.min(maxScroll, uploadPreviewScroll + rows);
        renderUploadPreview();
      } else if (key === 'y' && !uploadPublishedUrl) {
        await publishUploadPreview();
      }
      return;
    }

    if (viewingProfile) {
      const posts = currentProfilePosts();
      const rows = Math.max(1, terminalRows() - 12);
      const maxIndex = Math.max(0, posts.length - 1);
      const categoryIndex = PROFILE_CATEGORIES.findIndex(category => category.key === profileCategory);
      const switchCategory = (nextIndex: number) => {
        const next = PROFILE_CATEGORIES[(nextIndex + PROFILE_CATEGORIES.length) % PROFILE_CATEGORIES.length];
        void loadProfileCategory(next.key);
      };
      if (key === '\u001B' || key === '\u007F') {
        resetDeleteConfirm();
        viewingProfile = false;
        profileStats = null;
        profileScroll = 0;
        profileSelectedIndex = 0;
        profileStatus = '';
        status = '';
        render();
      } else if (key === '\u001B[A') {
        resetDeleteConfirm();
        profileSelectedIndex = Math.max(0, profileSelectedIndex - 1);
        keepProfileSelectionVisible();
        renderProfile();
      } else if (key === '\u001B[B') {
        resetDeleteConfirm();
        profileSelectedIndex = Math.min(maxIndex, profileSelectedIndex + 1);
        keepProfileSelectionVisible();
        renderProfile();
      } else if (isPageUpKey(key)) {
        resetDeleteConfirm();
        profileSelectedIndex = Math.max(0, profileSelectedIndex - rows);
        keepProfileSelectionVisible();
        renderProfile();
      } else if (isPageDownKey(key)) {
        resetDeleteConfirm();
        profileSelectedIndex = Math.min(maxIndex, profileSelectedIndex + rows);
        keepProfileSelectionVisible();
        renderProfile();
      } else if (key === '\u001B[D') {
        resetDeleteConfirm();
        switchCategory(categoryIndex - 1);
      } else if (key === '\u001B[C') {
        resetDeleteConfirm();
        switchCategory(categoryIndex + 1);
      } else if (/^[1-6]$/.test(key)) {
        resetDeleteConfirm();
        switchCategory(Number(key) - 1);
      } else if (key === '\r' || key === '\n') {
        resetDeleteConfirm();
        const post = posts[profileSelectedIndex];
        if (post) {
          viewingProfile = false;
          void showDetail(profilePostToFeedItem(post, profileSelectedIndex), 'profile');
        }
      } else if (key === 'd') {
        await deleteSelectedProfileArticle();
      } else if (key === 'r') {
        resetDeleteConfirm();
        if (profileCategory === 'dynamic') {
          void loadProfile(false);
        } else if (profileStats) {
          profileStats = {
            ...profileStats,
            categoryPosts: {
              ...(profileStats.categoryPosts || {}),
              [profileCategory]: [],
            },
          };
          void loadProfileCategory(profileCategory);
        }
      }
      return;
    }

    if (viewingDetail) {
      const page = detailPages[detailPageIndex];
      const viewportRows = detailViewportRows();
      const maxScroll = Math.max(0, (page?.lines.length || 0) - viewportRows);
      if (key === '\u001B' || key === '\u007F') {
        await hideDetail();
      } else if (key === '\u001B[A') {
        detailScroll = Math.max(0, detailScroll - 1);
        renderDetailPage();
      } else if (key === '\u001B[B') {
        detailScroll = Math.min(maxScroll, detailScroll + 1);
        renderDetailPage();
      } else if (isPageUpKey(key)) {
        detailScroll = Math.max(0, detailScroll - viewportRows);
        renderDetailPage();
      } else if (isPageDownKey(key)) {
        detailScroll = Math.min(maxScroll, detailScroll + viewportRows);
        renderDetailPage();
      } else if (key === '\u001B[D' && detailPages.length > 1) {
        detailPageIndex = (detailPageIndex + detailPages.length - 1) % detailPages.length;
        detailScroll = 0;
        renderDetailPage();
      } else if (key === '\u001B[C' && detailPages.length > 1) {
        detailPageIndex = (detailPageIndex + 1) % detailPages.length;
        detailScroll = 0;
        renderDetailPage();
      } else if (key === 'l') {
        await likeCurrentPage();
      } else if (key === 'c' && page?.action !== 'none') {
        replyTarget = page;
        replyText = '';
        renderReplyPrompt();
      }
      return;
    }

    if (key === '\u001B[A') {
      selectedIndex = Math.max(0, selectedIndex - 1);
      keepSelectionVisible();
      render();
      return;
    }

    if (key === '\u001B[B') {
      selectedIndex = Math.min(Math.max(0, items.length - 1), selectedIndex + 1);
      keepSelectionVisible();
      render();
      return;
    }

    if (key === '\t' || key === '\u001B[D' || key === '\u001B[C') {
      await switchFeedMode(feedMode === 'recommend' ? 'hot' : 'recommend');
      return;
    }

    if (isPageUpKey(key)) {
      selectedIndex = Math.max(0, selectedIndex - 10);
      keepSelectionVisible();
      render();
      return;
    }

    if (isPageDownKey(key)) {
      selectedIndex = Math.min(Math.max(0, items.length - 1), selectedIndex + 10);
      keepSelectionVisible();
      render();
      return;
    }

    switch (key) {
      case '\r':
      case '\n':
        if (items[selectedIndex]) {
          void showDetail(items[selectedIndex]);
        }
        break;
      case 'r':
        await loadFeed('refresh');
        break;
      case ' ':
        await loadMore();
        break;
      case 'm':
        void loadProfile();
        break;
      case 'u':
        uploadSelectedIndex = 0;
        uploadScroll = 0;
        uploadPreviewScroll = 0;
        uploadPublishedUrl = '';
        void loadUploadDirectory(uploadDir);
        break;
    }
  };

  const parseInput = (input: string) => {
    const keys: string[] = [];
    const sequences = ['\u001B[5~', '\u001B[6~', '\u001B[A', '\u001B[B', '\u001B[C', '\u001B[D'];
    for (let i = 0; i < input.length;) {
      if (input[i] === '\u001B') {
        const sequence = sequences.find(value => input.startsWith(value, i));
        if (sequence) {
          keys.push(sequence);
          i += sequence.length;
        } else {
          keys.push('\u001B');
          i++;
        }
      } else {
        keys.push(input[i]);
        i++;
      }
    }
    return keys;
  };

  function handleInput(chunk: string) {
    pendingInput += chunk;
    if (pendingInputTimer) {
      clearTimeout(pendingInputTimer);
    }

    pendingInputTimer = setTimeout(() => {
      const keys = parseInput(pendingInput);
      pendingInput = '';
      inputQueue = inputQueue
        .then(async () => {
          for (const key of keys) {
            await processInput(key);
            if (closed) break;
          }
        })
        .catch(err => {
          status = '输入处理失败: ' + (err instanceof Error ? err.message : String(err));
          render();
        });
    }, 10);
  }

  enterFullscreen();
  process.stdin.on('data', handleInput);
  process.on('SIGINT', handleSigint);
  process.on('exit', cleanup);
  process.stdout.on('resize', handleResize);

  void loadFeed();
  await done;
}
