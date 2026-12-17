/**
 * 书签相关工具函数
 */
import { getFavicon } from '@hamhome/utils';
import type { LocalCategory } from '@/types';

/**
 * 获取分类全路径（用 > 连接）
 */
export function getCategoryPath(
  categoryId: string | null,
  categories: LocalCategory[] | ReadonlyMap<string, LocalCategory>,
  uncategorizedLabel: string
): string {
  if (!categoryId) return uncategorizedLabel;

  const path: string[] = [];
  let currentId: string | null = categoryId;

  const seen = new Set<string>();
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const cat: LocalCategory | undefined = Array.isArray(categories)
      ? categories.find((c) => c.id === currentId)
      : categories.get(currentId);
    if (!cat) break;
    path.unshift(cat.name);
    currentId = cat.parentId;
  }

  return path.length > 0 ? path.join(' > ') : uncategorizedLabel;
}

export function createBookmarkDateFormatter(language: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * 格式化日期显示
 */
export function formatDate(
  timestamp: number,
  language: string | Intl.DateTimeFormat,
  todayLabel: string,
  yesterdayLabel: string
): string {
  const now = Date.now();
  const diff = now - timestamp;
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));

  if (days === 0) return todayLabel;
  if (days === 1) return yesterdayLabel;
  if (days < 7) return `${days}d ago`;

  const formatter = typeof language === 'string' ? createBookmarkDateFormatter(language) : language;
  return formatter.format(timestamp);
}

/**
 * 分类颜色常量
 */
export const CATEGORY_COLOR = 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30';

/**
 * 获取安全的 favicon URL，避免加载失败导致前端控制台出现 404/网络错误。
 * 除内嵌图片外，统一使用 Cravatar favicon API，避免浏览器内部图标代理地址在不同上下文中失效。
 */
export function getSafeFaviconUrl(url: string, fallbackFavicon?: string | null): string | null {
  if (fallbackFavicon && fallbackFavicon.startsWith('data:image')) {
    return fallbackFavicon;
  }

  return getFavicon(url) || null;
}
