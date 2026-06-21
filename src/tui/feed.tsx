import React, { useState, useEffect, useCallback } from 'react';
import { render, Box, Text, useInput, useApp } from 'ink';
import { ZhihuBrowser } from '../core/browser.js';

interface FeedItem {
  index: number;
  type: 'question' | 'article' | 'pin' | 'video';
  title: string;
  excerpt: string;
  author: string;
  url: string;
  stats: string;
}

interface DetailViewProps {
  item: FeedItem;
  onBack: () => void;
  browser: ZhihuBrowser;
}

function DetailView({ item, onBack, browser }: DetailViewProps) {
  const [content, setContent] = useState<string>('Loading...');
  const [answers, setAnswers] = useState<{ author: string; content: string; upvotes: number }[]>([]);
  const { exit } = useApp();

  useEffect(() => {
    (async () => {
      await browser.navigate(item.url);
      await new Promise(r => setTimeout(r, 3000));

      if (item.type === 'question') {
        const result = await browser.evaluate<{ author: string; content: string; upvotes: number }[]>(`
          (() => {
            return Array.from(document.querySelectorAll('.AnswerItem')).slice(0, 5).map(el => ({
              author: el.querySelector('.AuthorInfo-name a')?.textContent?.trim() || '',
              content: el.querySelector('.RichContent-inner')?.innerText?.substring(0, 500) || '',
              upvotes: parseInt(el.querySelector('.VoteButton--up')?.textContent?.replace(/[^0-9]/g, '') || '0'),
            }));
          })()
        `);
        setAnswers(result);
        setContent('');
      } else {
        const result = await browser.evaluate<string>(`
          document.querySelector('.Post-RichText')?.innerText ||
          document.querySelector('.RichContent-inner')?.innerText || 'No content'
        `);
        setContent(result);
      }
    })();
  }, []);

  useInput((input, key) => {
    if (input === 'q' || key.escape) {
      onBack();
    }
  });

  return (
    <Box flexDirection="column" padding={1}>
      <Box borderStyle="round" borderColor="cyan" padding={1} flexDirection="column">
        <Text bold color="cyan">{item.title}</Text>
        {item.author && <Text dimColor>作者: {item.author}</Text>}
        {item.stats && <Text dimColor>{item.stats}</Text>}
      </Box>

      <Box marginTop={1} flexDirection="column">
        {answers.length > 0 ? (
          answers.map((a, i) => (
            <Box key={i} flexDirection="column" marginBottom={1}>
              <Text>
                <Text bold color="cyan"> #{i + 1} </Text>
                <Text bold>{a.author}</Text>
                <Text dimColor> · </Text>
                <Text color="yellow">{a.upvotes} 赞同</Text>
              </Text>
              <Text wrap="wrap">{a.content}</Text>
            </Box>
          ))
        ) : (
          <Text wrap="wrap">{content}</Text>
        )}
      </Box>

      <Box marginTop={1} borderStyle="single" borderColor="gray" paddingX={1}>
        <Text dimColor>按 Esc 或 q 返回</Text>
      </Box>
    </Box>
  );
}

interface FeedViewProps {
  browser: ZhihuBrowser;
}

function FeedView({ browser }: FeedViewProps) {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [selectedItem, setSelectedItem] = useState<FeedItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('Loading...');
  const { exit } = useApp();

  useEffect(() => {
    loadFeed();
  }, []);

  const loadFeed = async () => {
    setLoading(true);
    setStatus('Loading feed...');
    await browser.navigate('https://www.zhihu.com/follow');
    await new Promise(r => setTimeout(r, 5000));

    const result = await browser.evaluate<FeedItem[]>(`
      (() => {
        const items = [];
        document.querySelectorAll('.ContentItem').forEach((item, i) => {
          const titleEl = item.querySelector('.ContentItem-title a');
          if (!titleEl) return;
          const title = titleEl.textContent?.trim() || '';
          const href = titleEl.getAttribute('href') || '';
          const authorEl = item.querySelector('.AuthorInfo-name a') || item.querySelector('.UserLink-link');
          const author = authorEl?.textContent?.trim() || '';
          const excerptEl = item.querySelector('.RichContent-inner');
          const excerpt = excerptEl?.textContent?.trim()?.substring(0, 100) || '';
          const upvoteEl = item.querySelector('.VoteButton--up');
          const upvotes = upvoteEl?.textContent?.replace(/[^0-9]/g, '') || '0';
          let type = 'question';
          if (href.includes('/p/')) type = 'article';
          else if (href.includes('/pin/')) type = 'pin';
          else if (href.includes('/zvideo/')) type = 'video';
          items.push({
            index: i, type, title, excerpt, author,
            url: href.startsWith('http') ? href : 'https://www.zhihu.com' + href,
            stats: upvotes !== '0' ? upvotes + ' 赞同' : '',
          });
        });
        return items;
      })()
    `);

    setItems(result);
    setLoading(false);
    setStatus('');
  };

  const loadMore = async () => {
    setStatus('Loading more...');
    await browser.evaluate('window.scrollTo(0, document.body.scrollHeight)');
    await new Promise(r => setTimeout(r, 3000));

    const moreItems = await browser.evaluate<FeedItem[]>(`
      (() => {
        const newItems = [];
        const allItems = document.querySelectorAll('.ContentItem');
        for (let i = ${items.length}; i < allItems.length; i++) {
          const item = allItems[i];
          const titleEl = item.querySelector('.ContentItem-title a');
          if (!titleEl) continue;
          const title = titleEl.textContent?.trim() || '';
          const href = titleEl.getAttribute('href') || '';
          const authorEl = item.querySelector('.AuthorInfo-name a');
          const author = authorEl?.textContent?.trim() || '';
          const excerptEl = item.querySelector('.RichContent-inner');
          const excerpt = excerptEl?.textContent?.trim()?.substring(0, 100) || '';
          const upvoteEl = item.querySelector('.VoteButton--up');
          const upvotes = upvoteEl?.textContent?.replace(/[^0-9]/g, '') || '0';
          let type = 'question';
          if (href.includes('/p/')) type = 'article';
          newItems.push({
            index: i, type, title, excerpt, author,
            url: href.startsWith('http') ? href : 'https://www.zhihu.com' + href,
            stats: upvotes !== '0' ? upvotes + ' 赞同' : '',
          });
        }
        return newItems;
      })()
    `);

    if (moreItems.length > 0) {
      setItems(prev => [...prev, ...moreItems]);
      setStatus('Loaded ' + moreItems.length + ' more');
    } else {
      setStatus('No more items');
    }
  };

  const refresh = async () => {
    await loadFeed();
  };

  useInput((input, key) => {
    if (selectedItem) return;

    if (input === 'q') {
      exit();
    } else if (key.upArrow) {
      setSelectedIndex(prev => Math.max(0, prev - 1));
    } else if (key.downArrow) {
      setSelectedIndex(prev => Math.min(items.length - 1, prev + 1));
    } else if (key.return) {
      if (items[selectedIndex]) {
        setSelectedItem(items[selectedIndex]);
      }
    } else if (key.pageUp) {
      setSelectedIndex(prev => Math.max(0, prev - 10));
    } else if (key.pageDown) {
      setSelectedIndex(prev => Math.min(items.length - 1, prev + 10));
    } else if (input === 'r') {
      refresh();
    } else if (input === ' ') {
      loadMore();
    }
  });

  if (selectedItem) {
    return (
      <DetailView
        item={selectedItem}
        onBack={() => setSelectedItem(null)}
        browser={browser}
      />
    );
  }

  const typeColors: Record<string, string> = {
    question: 'green',
    article: 'blue',
    pin: 'magenta',
    video: 'red',
  };

  const typeLabels: Record<string, string> = {
    question: '问题',
    article: '文章',
    pin: '想法',
    video: '视频',
  };

  return (
    <Box flexDirection="column" padding={1}>
      <Box borderStyle="double" borderColor="cyan" paddingX={2} paddingY={0} marginBottom={1}>
        <Text bold color="cyan" dimColor>{items.length} 条内容</Text>
      </Box>

      <Box flexDirection="column">
        {loading ? (
          <Text color="yellow">{status}</Text>
        ) : (
          items.map((item, i) => {
            const isSelected = i === selectedIndex;
            const color = typeColors[item.type] || 'white';
            const label = typeLabels[item.type] || '?';

            return (
              <Box
                key={i}
                paddingX={1}
                flexDirection="column"
                backgroundColor={isSelected ? 'blue' : undefined}
              >
                <Text>
                  <Text color={isSelected ? 'white' : color} bold>
                    [{label}]
                  </Text>
                  <Text color={isSelected ? 'white' : undefined} bold={isSelected}>
                    {' '}{item.title}
                  </Text>
                </Text>
                {isSelected && item.excerpt && (
                  <Text dimColor wrap="wrap">  {item.excerpt}</Text>
                )}
                {isSelected && item.author && (
                  <Text dimColor>  {item.author}</Text>
                )}
              </Box>
            );
          })
        )}
      </Box>

      <Box marginTop={1} borderStyle="single" borderColor="gray" paddingX={1} justifyContent="space-between">
        <Text dimColor>↑↓ 选择 · Enter 查看 · Space 加载更多 · r 刷新 · q 退出</Text>
        {status && <Text color="yellow">{status}</Text>}
      </Box>
    </Box>
  );
}

export async function startTUI(browser: ZhihuBrowser) {
  const { waitUntilExit } = render(
    <FeedView browser={browser} />
  );
  await waitUntilExit();
}
