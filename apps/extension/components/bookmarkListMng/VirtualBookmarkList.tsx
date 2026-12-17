import { memo, type RefObject } from "react";
import { useVirtualBookmarkList } from "@/hooks/useVirtualBookmarkList";
import type { LocalBookmark } from "@/types";
import { BookmarkListItem, type BookmarkListItemProps } from "./BookmarkListItem";

interface VirtualBookmarkListProps {
  bookmarks: LocalBookmark[];
  viewportRef: RefObject<HTMLDivElement | null>;
  getItemProps: (bookmark: LocalBookmark) => BookmarkListItemProps;
}

// 滚动时只为进出窗口的行创建操作菜单、格式化日期和解析分类路径。
const BookmarkRow = memo(function BookmarkRow({
  bookmark,
  getItemProps,
}: Pick<VirtualBookmarkListProps, "getItemProps"> & { bookmark: LocalBookmark }) {
  return <BookmarkListItem {...getItemProps(bookmark)} />;
});

export function VirtualBookmarkList({
  bookmarks,
  viewportRef,
  getItemProps,
}: VirtualBookmarkListProps) {
  const { virtualItems, totalSize } = useVirtualBookmarkList({
    items: bookmarks,
    parentRef: viewportRef,
    estimateSize: 104,
  });

  return (
    <div
      data-testid="bookmark-virtual-list"
      className="relative w-full shrink-0"
      style={{ height: totalSize }}
    >
      {virtualItems.map((row) => (
        <div
          key={row.key}
          data-index={row.index}
          className="absolute inset-x-0"
          style={{ top: row.start, height: row.size }}
        >
          <BookmarkRow bookmark={bookmarks[row.index]} getItemProps={getItemProps} />
        </div>
      ))}
    </div>
  );
}
