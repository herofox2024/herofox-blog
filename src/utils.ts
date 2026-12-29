import { getCollection } from 'astro:content';
import type { CollectionEntry } from 'astro:content';
import { SITE_TAGS } from './consts';

export type BlogPost = CollectionEntry<'blog'>;

/** 全部已发布文章，按发布日期倒序（新的在前）。 */
export async function getPosts(): Promise<BlogPost[]> {
  const posts = await getCollection('blog', (post) => !post.data.draft);
  return posts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

/** 标签及其文章数，按文章数倒序。 */
export async function getTags(): Promise<{ tag: string; count: number }[]> {
  const posts = await getPosts();
  const counts = new Map<string, number>();
  // 先放入固定标签，保证顺序稳定、空标签也能显示
  for (const tag of SITE_TAGS) counts.set(tag, 0);
  // 再统计文章里用到的标签（含固定标签之外的）
  for (const post of posts) {
    for (const tag of post.data.tags ?? []) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    // 只按数量倒序；数量相同时保持上面的插入顺序（固定标签在前）
    .sort((a, b) => b.count - a.count);
}

/** 按年份分组，返回 [{ year, posts }]，年份倒序。 */
export async function getArchive(): Promise<{ year: number; posts: BlogPost[] }[]> {
  const posts = await getPosts();
  const groups = new Map<number, BlogPost[]>();
  for (const post of posts) {
    const year = post.data.pubDate.getUTCFullYear();
    const list = groups.get(year) ?? [];
    list.push(post);
    groups.set(year, list);
  }
  return [...groups.entries()]
    .map(([year, list]) => ({ year, posts: list }))
    .sort((a, b) => b.year - a.year);
}

/** 用 UTC 输出日期，避免不同时区下日期向前/向后漂一天。 */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export interface ReadingStats {
  /** 字数：中文字符数 + 英文单词数 */
  words: number;
  /** 预计阅读分钟数 */
  minutes: number;
}

/**
 * 从正文 Markdown 估算字数与阅读时长。
 * 中文按每字 1 计、英文按每词 1 计；阅读速度按 350 字/分钟估。
 */
export function getReadingStats(body?: string): ReadingStats {
  if (!body) return { words: 0, minutes: 0 };

  const cleaned = body
    .replace(/```[\s\S]*?```/g, ' ')   // 去掉代码块
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')  // 图片
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // 链接只留文字
    .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')     // 行内 HTML
    .replace(/[#>*_`~|-]/g, ' ');            // Markdown 记号

  const cjk = (cleaned.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).length;
  const latin = (cleaned.match(/[A-Za-z0-9]+/g) || []).length;
  const words = cjk + latin;
  return { words, minutes: Math.max(1, Math.round(words / 350)) };
}

export interface SiteStats {
  /** 文章篇数 */
  posts: number;
  /** 动态条数 */
  moments: number;
  /** 分类（标签）数 */
  tags: number;
  /** 全站总字数 */
  words: number;
  /** 运行天数：从建站/首篇文章日期算起 */
  days: number;
  /** 最近更新：距今天数 */
  updatedDays: number;
  /** 最近更新是哪一天 */
  lastUpdated: string;
}

/**
 * 计算侧栏「统计」卡需要的全站数据。
 * @param posts 已发布文章列表
 * @param moments 动态列表
 * @param siteStart 站点起始日期（首个版本上线日）
 */
export function getSiteStats(
  posts: BlogPost[],
  moments: { date: string }[],
  siteStart: string
): SiteStats {
  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;

  const words = posts.reduce((sum, post) => sum + getReadingStats(post.body).words, 0);
  // 与 getTags() 口径一致：先放入固定标签，保证侧栏统计卡与标签页/标签云数量一致
  const tags = new Set<string>(SITE_TAGS);
  posts.forEach((post) => (post.data.tags ?? []).forEach((t) => tags.add(t)));

  // 最近更新：文章发布日期、修改日期与动态日期中最新的一天
  let latest = 0;
  posts.forEach((post) => {
    latest = Math.max(latest, post.data.pubDate.valueOf());
    if (post.data.updatedDate) latest = Math.max(latest, post.data.updatedDate.valueOf());
  });
  moments.forEach((m) => {
    const t = new Date(m.date).valueOf();
    if (!isNaN(t)) latest = Math.max(latest, t);
  });
  if (!latest) latest = now.valueOf();

  const lastDate = new Date(latest);
  const start = new Date(siteStart);
  // 只按日期比较，避免同一天内的小时差
  const startDay = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const lastDay = Date.UTC(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());

  return {
    posts: posts.length,
    moments: moments.length,
    tags: tags.size,
    words,
    days: Math.max(1, Math.round((today - startDay) / dayMs)),
    updatedDays: Math.max(0, Math.round((today - lastDay) / dayMs)),
    lastUpdated: lastDate.toISOString().slice(0, 10),
  };
}
