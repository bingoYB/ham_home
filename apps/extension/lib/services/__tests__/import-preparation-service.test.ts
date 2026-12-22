import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAnalysisItem, LibraryAnalysisOutcome } from '@/lib/agent/services/library-analysis-service';
import type { BookmarkToImport } from '@/lib/storage/import-task-storage';
import { normalizeBookmarkUrl } from '@/lib/bookmarks/bookmark-dedup';

const mocks = vi.hoisted(() => ({ analyze: vi.fn(), normalize: vi.fn() }));
vi.mock('@/lib/agent/services/library-analysis-service', () => ({ libraryAnalysisService: { analyze: mocks.analyze } }));
vi.mock('@/lib/storage/bookmark-storage', () => ({ bookmarkStorage: { normalizeUrlPublic: mocks.normalize } }));

import { prepareImport, type PreparedBookmark } from '../import-preparation-service';

const row = (url: string, parentCategoryId: string | null = null): BookmarkToImport => ({ url, title: `标题 ${url}`, parentCategoryId });
const WITH_AI = { preserveFolders: false, enableAIAnalysis: true, fetchPageContent: true };

async function prepare(
  rows: BookmarkToImport[],
  options = WITH_AI,
  { existing = [], signal }: { existing?: string[]; signal?: AbortSignal } = {},
): Promise<PreparedBookmark[][]> {
  const steps: PreparedBookmark[][] = [];
  const existingUrls = new Set(existing.map(normalizeBookmarkUrl));
  for await (const step of prepareImport({ rows, options, existingUrls, signal })) steps.push(step);
  return steps;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.normalize.mockImplementation(normalizeBookmarkUrl);
  // Two bookmarks per answer.
  mocks.analyze.mockImplementation(async function* ({ items }: { items: LibraryAnalysisItem[] }) {
    for (let at = 0; at < items.length; at += 2) {
      yield items.slice(at, at + 2).map(({ id, title }): LibraryAnalysisOutcome =>
        ({ id, result: { description: `摘要 ${title}`, categoryId: 'ai', tags: ['AI'], newCategories: [] } }));
    }
  });
});

describe('prepareImport', () => {
  it('yields the rows in their order, as soon as AI has answered for them', async () => {
    const rows = ['https://a.test', 'chrome://settings', 'https://b.test', 'https://c.test', 'javascript:void(0)'].map((url) => row(url));
    const steps = await prepare(rows);
    expect(steps.map((step) => step.map(({ bookmark }) => bookmark.url))).toEqual([
      ['https://a.test', 'chrome://settings', 'https://b.test'], ['https://c.test'], ['javascript:void(0)'],
    ]);
    expect(steps.flat().map(({ analyzed }) => analyzed)).toEqual([true, false, true, true, false]);
    expect(steps[0][0]).toMatchObject({ status: 'ready', description: '摘要 标题 https://a.test', categoryId: 'ai', tags: ['AI'] });
    expect(steps[0][1]).toMatchObject({ status: 'ready', description: '', categoryId: null });
  });

  it('asks AI about no duplicate and no broken row', async () => {
    const steps = await prepare(
      [row('https://known.test/'), row('https://new.test/'), row('https://new.test/?utm_source=x'), row('not a url'), row('')],
      WITH_AI, { existing: ['https://known.test'] },
    );
    expect(mocks.analyze.mock.calls[0][0].items.map(({ url }: LibraryAnalysisItem) => url)).toEqual(['https://new.test/']);
    expect(steps.flat().map(({ status }) => status)).toEqual(['duplicate', 'ready', 'duplicate', 'invalid', 'invalid']);
    expect(steps.flat().map(({ failure }) => failure?.code)).toEqual([undefined, undefined, undefined, 'invalidUrl', 'missingUrl']);
  });

  it('keeps a bookmark AI failed on, with the reason', async () => {
    const error = new Error('429 busy');
    mocks.analyze.mockImplementation(async function* () { yield [{ id: '0', error }]; });
    expect((await prepare([row('https://a.test')])).flat()).toEqual([
      expect.objectContaining({ status: 'ready', analyzed: false, aiError: error, description: '', tags: [] }),
    ]);
  });

  it.each([
    ['AI analysis is off', { ...WITH_AI, enableAIAnalysis: false }],
    ['the folders are kept', { ...WITH_AI, preserveFolders: true }],
  ])('writes many rows at once when %s', async (_name, options) => {
    const steps = await prepare(Array.from({ length: 450 }, (_, n) => row(`https://site-${n}.test`, 'folder')), options);
    expect(steps.map((step) => step.length)).toEqual([200, 200, 50]);
    expect(steps[0][0]).toMatchObject({ status: 'ready', categoryId: 'folder', analyzed: false });
    expect(mocks.analyze).not.toHaveBeenCalled();
  });

  it('says whether pages may be read, and stops when it is cancelled', async () => {
    const controller = new AbortController();
    await prepare([row('https://a.test')], { ...WITH_AI, fetchPageContent: false }, { signal: controller.signal });
    expect(mocks.analyze.mock.calls[0][0]).toMatchObject({ fetchPages: false, signal: controller.signal });

    controller.abort();
    await expect(prepare([row('https://a.test')], { ...WITH_AI, enableAIAnalysis: false }, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});
