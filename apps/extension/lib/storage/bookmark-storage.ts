/**
 * 书签存储模块
 * 基于 WXT Storage 实现书签和分类的 CRUD 操作
 * 
 * 存储策略：
 * - 书签元数据 (local:bookmarks) - 本地存储，不含 content 字段
 *   注意：不使用 sync 是因为 Chrome sync 存储有 8KB/项 的限制，书签数量多时会超限
 * - 书签内容 (local:bookmarkContents) - 本地存储，存储大体积的 content 字段
 * - 分类 (local:categories) - 本地存储，通过 WebDAV 跨设备同步，兼容旧 sync 数据
 */
import { nanoid } from 'nanoid';
import { createProxyService, registerService, type ProxyServiceKey } from '@webext-core/proxy-service';
import { serializeService } from '../services/serialized-service';
import { categoryStorage as categoriesItem } from './category-storage';
import { normalizeBookmarkUrl } from '../bookmarks/bookmark-dedup';
import { bookmarkClipStorage } from './bookmark-clip-storage';
import { bookmarkHealthStorage } from './bookmark-health-storage';
import { bookmarkScreenshotStorage } from './bookmark-screenshot-storage';
import { bookmarkTombstoneStorage } from './bookmark-tombstone-storage';
import { readLaterStorage } from './read-later-storage';

import { syncTombstoneStorage } from './sync-tombstone-storage';
import { snapshotStorage } from './snapshot-storage';
import { vectorStore } from './vector-store';
import type {
  LocalBookmark,
  LocalCategory,
  BookmarkQuery,
  CreateBookmarkInput,
  UpdateBookmarkInput,
} from '@/types';

/**
 * 书签元数据类型（不含 content 字段，用于 sync 存储）
 */
type BookmarkMeta = Omit<LocalBookmark, 'content'>;

/**
 * 书签内容映射类型
 */
type BookmarkContentsMap = Record<string, string>;

// 定义存储项
// 书签元数据 - local 本地存储（sync 有 8KB 单项限制，书签数量多时会超限）
const bookmarkMetaItem = storage.defineItem<BookmarkMeta[]>('local:bookmarks', {
  fallback: [],
});

// 书签内容 - local 本地存储（大体积数据）
const bookmarkContentsItem = storage.defineItem<BookmarkContentsMap>('local:bookmarkContents', {
  fallback: {},
});

export class BookmarkStorage {
  // ============ 内部方法 ============

  /**
   * 从元数据和内容映射中组装完整书签
   */
  private assembleBookmark(meta: BookmarkMeta, contentsMap: BookmarkContentsMap): LocalBookmark {
    return {
      ...meta,
      content: contentsMap[meta.id],
    };
  }

  /**
   * 从完整书签中分离元数据和内容
   */
  private separateBookmark(bookmark: LocalBookmark): { meta: BookmarkMeta; content?: string } {
    const { content, ...meta } = bookmark;
    return { meta, content };
  }

  // ============ 书签操作 ============

  /**
   * 获取书签列表（支持过滤、排序、分页）
   * @param query 查询参数
   * @param includeContent 是否包含 content 字段（默认 false，节省内存）
   */
  async getBookmarks(query?: BookmarkQuery, includeContent = false): Promise<LocalBookmark[]> {
    const [metaList, contentsMap]: [BookmarkMeta[], BookmarkContentsMap] = await Promise.all([
      bookmarkMetaItem.getValue(),
      includeContent ? bookmarkContentsItem.getValue() : Promise.resolve({}),
    ]);

    let bookmarks: LocalBookmark[] = metaList.map((meta: BookmarkMeta) => 
      this.assembleBookmark(meta, contentsMap)
    );

    // 过滤已删除（除非明确查询已删除）
    if (query?.isDeleted === undefined) {
      bookmarks = bookmarks.filter((b: LocalBookmark) => !b.isDeleted);
    } else if (query.isDeleted === true) {
      bookmarks = bookmarks.filter((b: LocalBookmark) => b.isDeleted);
    } else {
      bookmarks = bookmarks.filter((b: LocalBookmark) => !b.isDeleted);
    }

    // 分类筛选
    if (query?.categoryId !== undefined) {
      bookmarks = bookmarks.filter((b: LocalBookmark) => b.categoryId === query.categoryId);
    }

    // 标签筛选
    if (query?.tags?.length) {
      bookmarks = bookmarks.filter((b: LocalBookmark) =>
        query.tags!.some((tag: string) => b.tags.includes(tag))
      );
    }

    // 搜索
    if (query?.search) {
      const searchLower = query.search.toLowerCase();
      bookmarks = bookmarks.filter(
        (b: LocalBookmark) =>
          b.title.toLowerCase().includes(searchLower) ||
          b.description.toLowerCase().includes(searchLower) ||
          b.url.toLowerCase().includes(searchLower) ||
          b.tags.some((t: string) => t.toLowerCase().includes(searchLower))
      );
    }

    // 排序
    const sortBy = query?.sortBy || 'createdAt';
    const sortOrder = query?.sortOrder || 'desc';
    bookmarks.sort((a: LocalBookmark, b: LocalBookmark) => {
      const aVal = (a[sortBy as keyof LocalBookmark] as number) || 0;
      const bVal = (b[sortBy as keyof LocalBookmark] as number) || 0;
      return sortOrder === 'desc' ? bVal - aVal : aVal - bVal;
    });

    // 分页
    if (query?.offset) bookmarks = bookmarks.slice(query.offset);
    if (query?.limit) bookmarks = bookmarks.slice(0, query.limit);

    return bookmarks;
  }

  /**
   * 根据 ID 获取书签（包含 content）
   */
  async getBookmarkById(id: string): Promise<LocalBookmark | null> {
    const [metaList, contentsMap]: [BookmarkMeta[], BookmarkContentsMap] = await Promise.all([
      bookmarkMetaItem.getValue(),
      bookmarkContentsItem.getValue(),
    ]);

    const meta = metaList.find((b: BookmarkMeta) => b.id === id);
    if (!meta) return null;

    return this.assembleBookmark(meta, contentsMap);
  }

  /**
   * 根据 URL 获取书签（不加载内容数据，节省内存）
   */
  async getBookmarkByUrl(url: string): Promise<LocalBookmark | null> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();

    const normalizedUrl = this.normalizeUrl(url);
    const meta = metaList.find(
      (b: BookmarkMeta) => this.normalizeUrl(b.url) === normalizedUrl && !b.isDeleted
    );

    if (!meta) return null;
    return { ...meta, content: undefined };
  }

  /**
   * 创建书签
   */
  async createBookmark(data: CreateBookmarkInput): Promise<LocalBookmark> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();

    // URL 去重检查
    const normalizedUrl = this.normalizeUrl(data.url);
    const exists = metaList.find(
      (b: BookmarkMeta) => this.normalizeUrl(b.url) === normalizedUrl && !b.isDeleted
    );
    if (exists) {
      throw new Error('该网址已收藏');
    }

    const now = Date.now();
    const id = nanoid();
    
    // 分离 content
    const { content, ...metaData } = data;
    
    const meta: BookmarkMeta = {
      ...metaData,
      id,
      createdAt: now,
      updatedAt: now,
    };

    // 保存元数据
    await bookmarkMetaItem.setValue([...metaList, meta]);

    // 保存内容（如果有）
    if (content) {
      const contentsMap = await bookmarkContentsItem.getValue();
      await bookmarkContentsItem.setValue({ ...contentsMap, [id]: content });
    }

    return { ...meta, content };
  }

  /**
   * 更新书签
   */
  async updateBookmark(
    id: string,
    data: UpdateBookmarkInput
  ): Promise<LocalBookmark> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();

    const index = metaList.findIndex((b: BookmarkMeta) => b.id === id);
    if (index === -1) {
      throw new Error('书签不存在');
    }

    // 分离 content
    const { content, ...metaUpdate } = data;

    // 更新元数据
    const updatedMeta: BookmarkMeta = {
      ...metaList[index],
      ...metaUpdate,
      updatedAt: Date.now(),
    };

    await bookmarkMetaItem.setValue(
      metaList.map((b: BookmarkMeta, i: number) => (i === index ? updatedMeta : b))
    );

    // 更新内容（如果提供了）
    if (content !== undefined) {
      const contentsMap = await bookmarkContentsItem.getValue();
      const nextContentsMap = { ...contentsMap };
      if (content) {
        nextContentsMap[id] = content;
      } else {
        delete nextContentsMap[id];
      }
      await bookmarkContentsItem.setValue(nextContentsMap);
    }

    // 获取完整书签返回
    const contentsMap = await bookmarkContentsItem.getValue();
    return this.assembleBookmark(updatedMeta, contentsMap);
  }

  /**
   * Updates several bookmarks, each with its own data, in a single write of the
   * bookmark list. Bookmarks that no longer exist are left out.
   * @returns the ids of the bookmarks that were updated
   */
  async updateBookmarks(
    updates: ReadonlyArray<{ id: string; data: Omit<UpdateBookmarkInput, 'content'> }>
  ): Promise<string[]> {
    if (updates.length === 0) return [];
    const dataById = new Map(updates.map(({ id, data }) => [id, data]));
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const now = Date.now();
    const updated: string[] = [];
    const nextList = metaList.map((meta: BookmarkMeta) => {
      const data = dataById.get(meta.id);
      if (!data) return meta;
      updated.push(meta.id);
      return { ...meta, ...data, updatedAt: now };
    });

    if (updated.length > 0) await bookmarkMetaItem.setValue(nextList);
    return updated;
  }

  /**
   * 删除书签
   * @param permanent true 为彻底删除（清空全部关联数据并留下墓碑），false 为移入回收站
   */
  async deleteBookmark(id: string, permanent = false): Promise<void> {
    if (permanent) {
      await this.purgeBookmarks([id]);
      return;
    }

    // 软删除：移入回收站，保留全部数据等待恢复或到期清理
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const index = metaList.findIndex((b: BookmarkMeta) => b.id === id);
    if (index !== -1) {
      const now = Date.now();
      await bookmarkMetaItem.setValue(
        metaList.map((b: BookmarkMeta, i: number) =>
          i === index ? { ...b, isDeleted: true, deletedAt: now, updatedAt: now } : b
        )
      );
    }
  }

  /**
   * 恢复已删除的书签
   */
  async restoreBookmark(id: string): Promise<LocalBookmark> {
    await bookmarkTombstoneStorage.remove([id]);
    return this.updateBookmark(id, { isDeleted: false, deletedAt: undefined });
  }

  /**
   * 获取已删除的书签（回收站）
   */
  async getDeletedBookmarks(): Promise<LocalBookmark[]> {
    return this.getBookmarks({ isDeleted: true });
  }

  /**
   * 彻底删除：清空书签本体与全部关联数据，并留下墓碑
   *
   * 墓碑是删除能同步到其他设备的唯一凭据，删数据前先写，
   * 中途失败也不会出现「本地没了、别的设备又推回来」。
   * 墓碑的保留期从这一刻起算，而不是从进回收站起算：在此之前，
   * 软删除记录本身就在传播删除，墓碑接棒后才需要完整的传播窗口。
   */
  async purgeBookmarks(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    const idSet = new Set(ids);
    const now = Date.now();

    await bookmarkTombstoneStorage.add(
      Array.from(idSet, (id) => ({ id, deletedAt: now })),
    );

    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    await bookmarkMetaItem.setValue(metaList.filter((b: BookmarkMeta) => !idSet.has(b.id)));

    const contentsMap = await bookmarkContentsItem.getValue();
    const nextContentsMap = { ...contentsMap };
    for (const id of idSet) delete nextContentsMap[id];
    await bookmarkContentsItem.setValue(nextContentsMap);

    await Promise.all([
      bookmarkClipStorage.deleteByBookmarks(ids),
      // The queue state goes with the bookmark; other devices drop it via the tombstone
      readLaterStorage.remove(ids),
      bookmarkHealthStorage.deleteMany(ids),
      bookmarkScreenshotStorage.deleteMany(ids),
      vectorStore.deleteEmbeddings(ids),
      ...ids.map((id) => snapshotStorage.deleteSnapshot(id)),
    ]);
  }

  // ============ 分类操作 ============

  /**
   * 获取所有分类
   */
  async getCategories(): Promise<LocalCategory[]> {
    return categoriesItem.getValue();
  }

  /**
   * 创建分类
   */
  async createCategory(
    name: string,
    parentId: string | null = null,
    icon?: string
  ): Promise<LocalCategory> {
    const categories: LocalCategory[] = await categoriesItem.getValue();

    // 同名检查
    if (categories.some((c: LocalCategory) => c.name === name && c.parentId === parentId)) {
      throw new Error('分类名称已存在');
    }

    const now = Date.now();
    const category: LocalCategory = {
      id: nanoid(),
      name,
      parentId,
      order: categories.length,
      createdAt: now,
      updatedAt: now,
      icon,
    };

    await categoriesItem.setValue([...categories, category]);
    return category;
  }

  /**
   * 更新分类
   */
  async updateCategory(
    id: string,
    data: Partial<Omit<LocalCategory, 'id' | 'createdAt'>>
  ): Promise<LocalCategory> {
    const categories: LocalCategory[] = await categoriesItem.getValue();

    const index = categories.findIndex((c: LocalCategory) => c.id === id);
    if (index === -1) {
      throw new Error('分类不存在');
    }

    const updated = { ...categories[index], ...data, updatedAt: Date.now() };
    await categoriesItem.setValue(
      categories.map((c: LocalCategory, i: number) => (i === index ? updated : c))
    );
    return updated;
  }

  /**
   * 删除分类（将该分类及子分类下的书签移至"未分类"）
   * @returns IDs of the removed categories, sub-categories included
   */
  async deleteCategory(id: string): Promise<string[]> {
    const [categories, metaList]: [LocalCategory[], BookmarkMeta[]] = await Promise.all([
      categoriesItem.getValue(),
      bookmarkMetaItem.getValue(),
    ]);

    // 递归获取所有子分类 ID
    const getDescendantIds = (parentId: string): string[] => {
      const children = categories.filter(c => c.parentId === parentId);
      let ids = children.map(c => c.id);
      for (const child of children) {
        ids = [...ids, ...getDescendantIds(child.id)];
      }
      return ids;
    };

    const idsToDelete = new Set([id, ...getDescendantIds(id)]);

    // 将该分类及子分类下的书签移至"未分类"
    const updatedMetaList = metaList.map((b: BookmarkMeta) =>
      b.categoryId && idsToDelete.has(b.categoryId)
        ? { ...b, categoryId: null, updatedAt: Date.now() }
        : b
    );

    // Leave deletion records, otherwise other devices' copies come back on the next sync.
    await syncTombstoneStorage.add('categories', Array.from(idsToDelete));

    await Promise.all([
      categoriesItem.setValue(categories.filter((c: LocalCategory) => !idsToDelete.has(c.id))),
      bookmarkMetaItem.setValue(updatedMetaList),
    ]);

    return Array.from(idsToDelete);
  }

  // ============ 标签操作 ============

  /**
   * 获取所有已使用的标签
   * @param bookmarks 可选，传入已加载的书签列表以避免重复读取存储
   */
  async getAllTags(bookmarks?: LocalBookmark[]): Promise<string[]> {
    const bms = bookmarks ?? await this.getBookmarks();
    const tagSet = new Set<string>();
    bms.forEach((b) => b.tags.forEach((t) => tagSet.add(t)));
    return Array.from(tagSet).sort();
  }

  // ============ 批量操作 ============

  /**
   * 批量创建书签（一次性读写存储，避免 O(N²) 的逐条读写）
   * 返回成功创建的书签列表，跳过已存在的 URL
   */
  async createBookmarks(items: CreateBookmarkInput[]): Promise<LocalBookmark[]> {
    if (items.length === 0) return [];

    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();

    // 构建已有 URL 索引，用于去重
    const existingUrls = new Set(
      metaList.filter((b) => !b.isDeleted).map((b) => this.normalizeUrl(b.url))
    );

    const now = Date.now();
    const newMetas: BookmarkMeta[] = [];
    const newContents: Record<string, string> = {};
    const results: LocalBookmark[] = [];

    for (const data of items) {
      const normalizedUrl = this.normalizeUrl(data.url);
      if (existingUrls.has(normalizedUrl)) {
        continue; // 跳过重复
      }
      existingUrls.add(normalizedUrl);

      const id = nanoid();
      const { content, ...metaData } = data;

      const meta: BookmarkMeta = {
        ...metaData,
        id,
        createdAt: now,
        updatedAt: now,
      };

      newMetas.push(meta);
      if (content) {
        newContents[id] = content;
      }
      results.push({ ...meta, content });
    }

    if (newMetas.length === 0) return [];

    // 一次性追加所有元数据
    await bookmarkMetaItem.setValue([...metaList, ...newMetas]);

    // 一次性写入所有内容
    if (Object.keys(newContents).length > 0) {
      const contentsMap = await bookmarkContentsItem.getValue();
      await bookmarkContentsItem.setValue({ ...contentsMap, ...newContents });
    }

    return results;
  }

  /**
   * 批量检查 URL 是否已存在，返回已存在的 normalized URL 集合
   * 调用方应使用 normalizeUrl 后的 URL 进行 has() 判断
   */
  async getExistingUrls(_urls?: string[]): Promise<Set<string>> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    return new Set(
      metaList.filter((b) => !b.isDeleted).map((b) => this.normalizeUrl(b.url))
    );
  }

  /**
   * 规范化 URL（公开方法，供外部调用方统一去重键）
   */
  normalizeUrlPublic(url: string): string {
    return this.normalizeUrl(url);
  }

  /**
   * 批量删除书签
   */
  async batchDeleteBookmarks(ids: string[], permanent = false): Promise<void> {
    if (ids.length === 0) return;

    if (permanent) {
      await this.purgeBookmarks(ids);
      return;
    }

    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const idSet = new Set(ids);
    const now = Date.now();
    await bookmarkMetaItem.setValue(
      metaList.map((b: BookmarkMeta) =>
        idSet.has(b.id) ? { ...b, isDeleted: true, deletedAt: now, updatedAt: now } : b
      )
    );
  }

  /**
   * 批量恢复书签
   */
  async batchRestoreBookmarks(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    await bookmarkTombstoneStorage.remove(ids);

    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const idSet = new Set(ids);
    const now = Date.now();
    await bookmarkMetaItem.setValue(
      metaList.map((b: BookmarkMeta) =>
        idSet.has(b.id)
          ? { ...b, isDeleted: false, deletedAt: undefined, updatedAt: now }
          : b
      )
    );
  }

  /**
   * 批量添加标签
   */
  async batchAddTags(ids: string[], tags: string[]): Promise<void> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const now = Date.now();
    const updated = metaList.map((b: BookmarkMeta) =>
      ids.includes(b.id)
        ? {
            ...b,
            tags: [...new Set([...b.tags, ...tags])],
            updatedAt: now,
          }
        : b
    );

    await bookmarkMetaItem.setValue(updated);
  }

  /**
   * 批量移除标签
   */
  async batchRemoveTags(ids: string[], tags: string[]): Promise<void> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const now = Date.now();
    const updated = metaList.map((b: BookmarkMeta) =>
      ids.includes(b.id)
        ? {
            ...b,
            tags: b.tags.filter((t: string) => !tags.includes(t)),
            updatedAt: now,
          }
        : b
    );

    await bookmarkMetaItem.setValue(updated);
  }

  /**
   * 批量更改分类
   */
  async batchChangeCategory(ids: string[], categoryId: string | null): Promise<void> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const now = Date.now();
    const updated = metaList.map((b: BookmarkMeta) =>
      ids.includes(b.id) ? { ...b, categoryId, updatedAt: now } : b
    );

    await bookmarkMetaItem.setValue(updated);
  }

  /**
   * 统一的批量操作接口
   */
  async batchOperate(params: {
    operation: 'delete' | 'addTags' | 'removeTags' | 'changeCategory' | 'restore';
    bookmarkIds: string[];
    tags?: string[];
    categoryId?: string | null;
    permanent?: boolean;
  }): Promise<{ success: number; failed: number; errors?: string[] }> {
    const { operation, bookmarkIds, tags, categoryId, permanent } = params;

    try {
      switch (operation) {
        case 'delete':
          await this.batchDeleteBookmarks(bookmarkIds, permanent);
          break;
        case 'restore':
          await this.batchRestoreBookmarks(bookmarkIds);
          break;
        case 'addTags':
          if (!tags || tags.length === 0) {
            throw new Error('添加标签需要提供标签列表');
          }
          await this.batchAddTags(bookmarkIds, tags);
          break;
        case 'removeTags':
          if (!tags || tags.length === 0) {
            throw new Error('移除标签需要提供标签列表');
          }
          await this.batchRemoveTags(bookmarkIds, tags);
          break;
        case 'changeCategory':
          await this.batchChangeCategory(bookmarkIds, categoryId ?? null);
          break;
        default:
          throw new Error(`未知的操作类型: ${operation}`);
      }

      return {
        success: bookmarkIds.length,
        failed: 0,
      };
    } catch (e) {
      return { success: 0, failed: bookmarkIds.length, errors: [e instanceof Error ? e.message : 'Unknown error'] };
    }
  }

  // ============ 同步辅助操作 ============

  /**
   * 获取同步所需的全部书签元数据（含软删除墓碑，不含 content）
   * getBookmarks() 会过滤掉已删除项，同步必须拿到墓碑才能把删除操作传播到其他设备
   */
  async getBookmarksForSync(): Promise<LocalBookmark[]> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    return metaList.map((meta: BookmarkMeta) => ({ ...meta, content: undefined }));
  }

  /**
   * 按映射表合并重复分类
   * 删除旧分类并将对应书签全量迁移至新分类
   */
  async mergeCategories(mapping: Record<string, string>): Promise<void> {
    if (Object.keys(mapping).length === 0) return;

    let [categories, metaList]: [LocalCategory[], BookmarkMeta[]] = await Promise.all([
      categoriesItem.getValue(),
      bookmarkMetaItem.getValue(),
    ]);

    const oldIds = new Set(Object.keys(mapping));
    
    // 过滤掉被合并的废弃分类
    categories = categories.filter((c: LocalCategory) => !oldIds.has(c.id));

    // 迁移对应书签或子分类的 parentId 和 categoryId
    const now = Date.now();
    let hasMetaChanges = false;
    metaList = metaList.map((b: BookmarkMeta) => {
      if (b.categoryId && mapping[b.categoryId]) {
        hasMetaChanges = true;
        return { ...b, categoryId: mapping[b.categoryId], updatedAt: now };
      }
      return b;
    });

    let hasCategoryChanges = false;
    categories = categories.map((c: LocalCategory) => {
      if (c.parentId && mapping[c.parentId]) {
        hasCategoryChanges = true;
        return { ...c, parentId: mapping[c.parentId], updatedAt: now };
      }
      return c;
    });

    if (hasCategoryChanges || oldIds.size > 0) {
      await categoriesItem.setValue(categories);
    }
    
    if (hasMetaChanges) {
      await bookmarkMetaItem.setValue(metaList);
    }
  }

  /**
   * 导入原始分类（用于应用远端同步的数据，保留精确的 ID 和 createdAt）
   */
  async importRawCategory(category: LocalCategory): Promise<void> {
    const categories: LocalCategory[] = await categoriesItem.getValue();
    const index = categories.findIndex((c: LocalCategory) => c.id === category.id);
    if (index !== -1) {
      await categoriesItem.setValue(
        categories.map((c: LocalCategory, i: number) =>
          i === index ? { ...c, ...category } : c
        )
      );
    } else {
      await categoriesItem.setValue([...categories, category]);
    }
  }

  /**
   * 导入原始书签（用于应用远端同步的数据，保留精确的 ID、createdAt 和 updatedAt）
   */
  async importRawBookmark(bookmark: LocalBookmark): Promise<void> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    const { content, ...meta } = bookmark;

    const index = metaList.findIndex((b: BookmarkMeta) => b.id === meta.id);
    if (index !== -1) {
      await bookmarkMetaItem.setValue(
        metaList.map((b: BookmarkMeta, i: number) => (i === index ? { ...b, ...meta } : b))
      );
    } else {
      await bookmarkMetaItem.setValue([...metaList, meta]);
    }

    if (content !== undefined) {
      const contentsMap = await bookmarkContentsItem.getValue();
      await bookmarkContentsItem.setValue({ ...contentsMap, [meta.id]: content });
    }
  }

  /**
   * Imports raw bookmarks from sync in one read/write of the metadata and content maps,
   * instead of rewriting the whole bookmark list (and firing a change event) per bookmark.
   */
  async importRawBookmarks(
    bookmarks: LocalBookmark[],
    contents: Record<string, string> = {},
    expectedBookmarks?: Record<string, LocalBookmark | null>,
  ): Promise<void> {
    const metaList: BookmarkMeta[] = await bookmarkMetaItem.getValue();
    if (expectedBookmarks) {
      // Network IO happened outside the write queue. Do not overwrite an edit or
      // resurrect a deletion made since the sync took its local snapshot.
      const current = new Map(metaList.map(meta => [meta.id, meta]));
      const tombstones = new Set((await bookmarkTombstoneStorage.getAll()).map(item => item.id));
      const unchanged = (id: string) => !tombstones.has(id)
        && Object.hasOwn(expectedBookmarks, id)
        && JSON.stringify(current.get(id) ?? null) === JSON.stringify(expectedBookmarks[id]);
      bookmarks = bookmarks.filter(bookmark => unchanged(bookmark.id));
      contents = Object.fromEntries(Object.entries(contents).filter(([id]) => unchanged(id)));
    }
    if (bookmarks.length > 0) {
      const indexById = new Map(metaList.map((b: BookmarkMeta, i: number) => [b.id, i]));
      const next = [...metaList];
      for (const bookmark of bookmarks) {
        const { content: _content, ...meta } = bookmark;
        const index = indexById.get(meta.id);
        if (index === undefined) {
          indexById.set(meta.id, next.length);
          next.push(meta);
        } else {
          next[index] = { ...next[index], ...meta };
        }
      }
      await bookmarkMetaItem.setValue(next);
    }
    await this.setBookmarkContents(contents);
  }

  /** A consistent export read, queued with all mutations in the background. */
  async getExportSnapshot() {
    const bookmarks = await this.getBookmarks(undefined, true);
    const categories = await this.getCategories();
    return { bookmarks, categories };
  }

  async clearBookmarkData(): Promise<void> {
    await bookmarkMetaItem.setValue([]);
    await bookmarkContentsItem.setValue({});
    await categoriesItem.setValue([]);
    await Promise.all([
      bookmarkClipStorage.importRawClips([]),
      bookmarkHealthStorage.clear(),
      bookmarkScreenshotStorage.clear(),
      readLaterStorage.clear(),
    ]);
  }

  // ============ 监听器 ============

  /**
   * 监听书签变化（仅监听元数据变化）
   */
  watchBookmarks(callback: (bookmarks: LocalBookmark[]) => void): () => void {
    return bookmarkMetaItem.watch(async (newValue: BookmarkMeta[] | null) => {
      const metaList = newValue ?? [];
      // 不加载 content 以提高性能
      const bookmarks = metaList.map((meta: BookmarkMeta) => ({
        ...meta,
        content: undefined,
      })) as LocalBookmark[];
      callback(bookmarks);
    });
  }

  /**
   * 监听分类变化
   */
  watchCategories(callback: (categories: LocalCategory[]) => void): () => void {
    return categoriesItem.watch((newValue: LocalCategory[] | null) => {
      callback(newValue ?? []);
    });
  }

  // ============ 内容操作 ============

  /**
   * 获取书签内容
   */
  async getBookmarkContent(bookmarkId: string): Promise<string | undefined> {
    const contentsMap = await bookmarkContentsItem.getValue();
    return contentsMap[bookmarkId];
  }

  /**
   * Reads all bookmark contents at once (used by sync to avoid reading the whole content map per bookmark).
   */
  async getContentsMap(): Promise<Record<string, string>> {
    return { ...(await bookmarkContentsItem.getValue()) };
  }

  /**
   * Writes several bookmark contents with a single read/write of the content map.
   */
  async setBookmarkContents(entries: Record<string, string>): Promise<void> {
    if (Object.keys(entries).length === 0) return;
    const contentsMap = await bookmarkContentsItem.getValue();
    await bookmarkContentsItem.setValue({ ...contentsMap, ...entries });
  }

  /**
   * 设置书签内容
   */
  async setBookmarkContent(bookmarkId: string, content: string): Promise<void> {
    const contentsMap = await bookmarkContentsItem.getValue();
    await bookmarkContentsItem.setValue({ ...contentsMap, [bookmarkId]: content });
  }

  /**
   * 删除书签内容
   */
  async deleteBookmarkContent(bookmarkId: string): Promise<void> {
    const contentsMap = await bookmarkContentsItem.getValue();
    const nextContentsMap = { ...contentsMap };
    delete nextContentsMap[bookmarkId];
    await bookmarkContentsItem.setValue(nextContentsMap);
  }

  // ============ 工具方法 ============

  /**
   * 规范化 URL（与同步、体检中心共用同一套去重规则）
   */
  private normalizeUrl(url: string): string {
    return normalizeBookmarkUrl(url);
  }
}

// Only these operations may touch mutable bookmark state. Local watches and pure
// URL helpers stay in the caller; writes from every extension context go to one queue.
const queuedMethods = [
  'createBookmark', 'updateBookmark', 'updateBookmarks', 'deleteBookmark', 'restoreBookmark',
  'purgeBookmarks', 'createCategory', 'updateCategory', 'deleteCategory',
  'createBookmarks', 'batchDeleteBookmarks', 'batchRestoreBookmarks',
  'batchAddTags', 'batchRemoveTags', 'batchChangeCategory', 'batchOperate',
  'mergeCategories', 'importRawCategory', 'importRawBookmark', 'importRawBookmarks',
  'setBookmarkContents', 'setBookmarkContent', 'deleteBookmarkContent',
  'clearBookmarkData', 'getExportSnapshot',
] as const satisfies readonly (keyof BookmarkStorage)[];
type BookmarkCommands = Pick<BookmarkStorage, typeof queuedMethods[number]>;
const BOOKMARK_SERVICE_KEY = 'BookmarkCommands' as ProxyServiceKey<BookmarkCommands>;
const localStorage = new BookmarkStorage();
let backgroundCommands: BookmarkCommands | undefined;
let remoteCommands: BookmarkCommands | undefined;

/** Called synchronously before registering background event handlers. */
export function registerBookmarkStorageService(): void {
  backgroundCommands = serializeService(localStorage, queuedMethods);
  registerService(BOOKMARK_SERVICE_KEY, backgroundCommands);
}

export const bookmarkStorage = new Proxy(localStorage, {
  get(target, property, receiver) {
    if (queuedMethods.includes(property as typeof queuedMethods[number])) {
      return (...args: unknown[]) => {
        const commands = backgroundCommands ?? (remoteCommands ??= createProxyService<BookmarkCommands>(BOOKMARK_SERVICE_KEY));
        const method = Reflect.get(commands, property) as (...values: unknown[]) => unknown;
        return method(...args);
      };
    }
    const value = Reflect.get(target, property, receiver);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
