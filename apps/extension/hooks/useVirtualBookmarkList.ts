import { useCallback, useRef, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

interface UseVirtualBookmarkListOptions {
  items: readonly { id: string }[];
  /** 已有的 ScrollArea viewport；独立列表也可使用返回的 parentRef */
  parentRef?: RefObject<HTMLDivElement | null>;
  /** 每行的高度（包含行间距） */
  estimateSize?: number;
  columns?: number;
  overscan?: number;
}

/** 等高行虚拟化。只在当前视图内订阅滚动，避免带动整页重渲染。 */
export function useVirtualBookmarkList({
  items,
  parentRef: externalRef,
  estimateSize = 88,
  columns = 1,
  overscan = 5,
}: UseVirtualBookmarkListOptions) {
  const localRef = useRef<HTMLDivElement>(null);
  const parentRef = externalRef ?? localRef;

  // TanStack 用 getItemKey 的引用判断测量缓存是否失效。滚动时保持稳定，
  // 换数据、换列或行高变化时才重算（单改 estimateSize 不会失效）。
  const getItemKey = useCallback(
    (row: number) => items[row * columns]?.id ?? row,
    [items, columns, estimateSize],
  );
  const virtualizer = useVirtualizer({
    count: Math.ceil(items.length / columns),
    getScrollElement: () => parentRef.current,
    initialOffset: () => parentRef.current?.scrollTop ?? 0,
    estimateSize: () => estimateSize,
    overscan,
    getItemKey,
  });

  const scrollToBookmark = useCallback(
    (bookmarkId: string) => {
      const index = items.findIndex((item) => item.id === bookmarkId);
      if (index !== -1) {
        virtualizer.scrollToIndex(Math.floor(index / columns), {
          align: "center",
          behavior: "smooth",
        });
      }
    },
    [items, columns, virtualizer],
  );

  return {
    parentRef,
    virtualizer,
    virtualItems: virtualizer.getVirtualItems(),
    totalSize: virtualizer.getTotalSize(),
    scrollToBookmark,
  };
}
