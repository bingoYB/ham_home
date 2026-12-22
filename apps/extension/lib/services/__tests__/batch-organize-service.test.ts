import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAnalysisOutcome } from '@/lib/agent/services/library-analysis-service';
import type { LocalBookmark } from '@/types';

const mocks = vi.hoisted(() => ({
  analyze: vi.fn(),
  getBookmarks: vi.fn(),
  updateBookmarks: vi.fn(),
}));
vi.mock('@/lib/agent/services/library-analysis-service', () => ({ libraryAnalysisService: { analyze: mocks.analyze } }));
vi.mock('@/lib/storage/bookmark-storage', () => ({
  bookmarkStorage: { getBookmarks: mocks.getBookmarks, updateBookmarks: mocks.updateBookmarks },
}));

import { organizeBookmarks, type OrganizeStep } from '../batch-organize-service';

const bookmark = (id: string) => ({ id, url: `https://${id}.test/`, title: id, description: '旧摘要', tags: ['旧'], categoryId: 'old' }) as LocalBookmark;
const answered = (id: string, changes: Partial<NonNullable<LibraryAnalysisOutcome['result']>> = {}): LibraryAnalysisOutcome =>
  ({ id, result: { description: `${id} 摘要`, categoryId: 'new', tags: ['新'], newCategories: [], ...changes } });

/** Has the analysis report these outcomes, one list after the other. */
function analysisYields(...steps: LibraryAnalysisOutcome[][]): void {
  mocks.analyze.mockImplementation(async function* () { yield* steps; });
}

async function organize(bookmarkIds: string[], options: { signal?: AbortSignal } = {}): Promise<OrganizeStep[]> {
  const steps: OrganizeStep[] = [];
  for await (const step of organizeBookmarks({ bookmarkIds, mode: 'all', ...options })) steps.push(step);
  return steps;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getBookmarks.mockResolvedValue(['a', 'b', 'c', 'd'].map(bookmark));
  mocks.updateBookmarks.mockImplementation(async (updates: Array<{ id: string }>) => updates.map(({ id }) => id));
});

describe('organizeBookmarks', () => {
  it('saves each batch at once and counts it as done afterwards', async () => {
    analysisYields([answered('a'), answered('b')], [answered('c')]);
    const signal = new AbortController().signal;

    expect(await organize(['a', 'b', 'c'], { signal })).toEqual([{ processed: 2, failures: [] }, { processed: 1, failures: [] }]);
    expect(mocks.updateBookmarks.mock.calls.map(([updates]) => updates.length)).toEqual([2, 1]);
    expect(mocks.analyze).toHaveBeenCalledWith({
      items: ['a', 'b', 'c'].map((id) => expect.objectContaining({ id })), mode: 'all', fetchPages: true, inLibrary: true, signal,
    });
  });

  it('leaves alone what AI did not answer', async () => {
    analysisYields([answered('a', { description: '', tags: [] }), answered('b', { categoryId: null })]);
    await organize(['a', 'b']);
    expect(mocks.updateBookmarks).toHaveBeenCalledWith([
      { id: 'a', data: { categoryId: 'new' } },
      { id: 'b', data: { description: 'b 摘要', tags: ['新'] } },
    ]);
  });

  it('reports what failed and why, and saves the rest', async () => {
    const error = new Error('400 Content is not allowed');
    analysisYields([{ id: 'a', error }, answered('b')]);
    expect(await organize(['a', 'b'])).toEqual([
      { processed: 2, failures: [{ id: 'a', problem: { bookmark: bookmark('a'), error } }] },
    ]);
    expect(mocks.updateBookmarks.mock.calls[0][0]).toHaveLength(1);
  });

  it('counts every bookmark once when some were deleted before or during the run', async () => {
    analysisYields([answered('a'), answered('b')], [answered('c')]);
    mocks.updateBookmarks.mockImplementation(async (updates: Array<{ id: string }>) => updates.map(({ id }) => id).filter((id) => id !== 'b'));
    const steps = await organize(['gone-1', 'a', 'gone-2', 'b', 'c', 'gone-3']);
    expect(steps).toEqual([
      { processed: 4, failures: [{ id: 'b' }, { id: 'gone-1' }, { id: 'gone-2' }] },
      { processed: 1, failures: [] },
      { processed: 1, failures: [{ id: 'gone-3' }] },
    ]);
  });

  it('passes a cancellation on', async () => {
    mocks.analyze.mockImplementation(async function* () { yield [answered('a')]; throw new DOMException('stopped', 'AbortError'); });
    await expect(organize(['a', 'b'])).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.updateBookmarks).toHaveBeenCalledTimes(1);
  });
});
