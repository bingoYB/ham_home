import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { LocalBookmark } from "@/types";
import { useVirtualBookmarkList } from "./useVirtualBookmarkList";

/** CSS grid 决定列数，使用实际行高，避免按固定宽度猜测缩略图的高度。 */
export function useVirtualBookmarkGallery(
  items: LocalBookmark[],
  viewportRef: RefObject<HTMLDivElement | null>,
) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [{ columns, pitch, gap }, setLayout] = useState({
    columns: 1,
    pitch: 300,
    gap: 0,
  });

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const first = grid.firstElementChild;
      if (!first || !grid.clientWidth) return;
      const style = getComputedStyle(grid);
      const columns = style.gridTemplateColumns.split(" ").length;
      const gap = parseFloat(style.rowGap) || 0;
      const pitch = first.getBoundingClientRect().height + gap;
      if (pitch <= gap) return;
      setLayout((prev) =>
        prev.columns === columns && prev.pitch === pitch && prev.gap === gap
          ? prev
          : { columns, pitch, gap },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const { virtualItems, totalSize } = useVirtualBookmarkList({
    items,
    parentRef: viewportRef,
    columns,
    estimateSize: pitch,
    overscan: 2,
  });
  const firstRow = virtualItems[0]?.index ?? 0;
  return {
    gridRef,
    height: Math.max(0, totalSize - gap),
    top: firstRow * pitch,
    visible: items.slice(firstRow * columns, (firstRow + virtualItems.length) * columns),
  };
}
