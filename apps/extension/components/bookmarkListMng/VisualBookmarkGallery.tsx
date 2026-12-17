import { memo, useMemo, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Image as ImageIcon, Loader2 } from "lucide-react";
import { Button, Checkbox } from "@hamhome/ui";
import { useBookmarkScreenshotUrl } from "@/hooks/useBookmarkScreenshot";
import { useVirtualBookmarkGallery } from "@/hooks/useVirtualBookmarkGallery";
import type { LocalBookmark } from "@/types";

interface VisualBookmarkGalleryProps {
  bookmarks: LocalBookmark[];
  screenshotIndex: Readonly<Record<string, unknown>>;
  viewportRef: RefObject<HTMLDivElement | null>;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  /** 画廊里的每张卡片都有界面截图，点击卡片直接看大图 */
  onViewScreenshot: (bookmark: LocalBookmark) => void;
  onOpenBookmark: (url: string) => void;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function VisualBookmarkGallery({
  bookmarks,
  screenshotIndex,
  ...props
}: VisualBookmarkGalleryProps) {
  const { t } = useTranslation("bookmark");
  const visualBookmarks = useMemo(
    () => bookmarks.filter((bookmark) => Object.hasOwn(screenshotIndex, bookmark.id)),
    [bookmarks, screenshotIndex],
  );

  if (visualBookmarks.length === 0) {
    return (
      <div className="flex h-full min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted">
          <ImageIcon className="h-7 w-7 text-muted-foreground/60" />
        </span>
        <p className="mt-4 font-medium">{t("visualGallery.empty")}</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          {t("visualGallery.emptyDesc")}
        </p>
      </div>
    );
  }

  return <GalleryGrid {...props} bookmarks={visualBookmarks} />;
}

function GalleryGrid({
  bookmarks,
  viewportRef,
  selectedIds,
  ...actions
}: Omit<VisualBookmarkGalleryProps, "screenshotIndex">) {
  const { gridRef, height, top, visible } = useVirtualBookmarkGallery(bookmarks, viewportRef);
  return (
    <div className="relative w-full shrink-0" style={{ height }}>
      <div
        ref={gridRef}
        className="absolute inset-x-0 grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-4"
        style={{ top }}
      >
        {visible.map((bookmark) => (
          <VisualCard
            key={bookmark.id}
            bookmark={bookmark}
            selected={selectedIds.has(bookmark.id)}
            {...actions}
          />
        ))}
      </div>
    </div>
  );
}

interface VisualCardProps extends Pick<
  VisualBookmarkGalleryProps, "onToggleSelect" | "onViewScreenshot" | "onOpenBookmark"
> {
  bookmark: LocalBookmark;
  selected: boolean;
}

const VisualCard = memo(function VisualCard({
  bookmark,
  selected,
  onToggleSelect,
  onViewScreenshot,
  onOpenBookmark,
}: VisualCardProps) {
  const { url, loading } = useBookmarkScreenshotUrl(bookmark.id, "thumbnail");
  const viewScreenshot = () => onViewScreenshot(bookmark);

  return (
    <article
      className={`group relative overflow-hidden rounded-2xl border bg-card transition-[box-shadow,translate] duration-200 ease-out-strong hover:shadow-lg motion-safe:hover:-translate-y-0.5 ${
        selected ? "border-primary ring-2 ring-primary/20" : "border-border"
      }`}
    >
      <button
        type="button"
        className="block aspect-[16/10] w-full overflow-hidden bg-muted text-left"
        onClick={viewScreenshot}
      >
        {url ? (
          <img
            src={url}
            alt={bookmark.title}
            loading="lazy"
            className="h-full w-full object-cover object-top transition-transform duration-500 ease-out-strong group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full items-center justify-center">
            {loading ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : (
              <ImageIcon className="h-7 w-7 text-muted-foreground/40" />
            )}
          </span>
        )}
      </button>
      <div className="absolute left-3 top-3 rounded-md bg-background/85 p-1 shadow-sm backdrop-blur-sm">
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggleSelect(bookmark.id)}
          aria-label={bookmark.title}
        />
      </div>
      <Button
        variant="secondary"
        size="icon"
        className="absolute right-3 top-3 h-8 w-8 bg-background/85 opacity-0 shadow-sm backdrop-blur-sm transition-opacity group-hover:opacity-100"
        onClick={() => onOpenBookmark(bookmark.url)}
      >
        <ExternalLink className="h-4 w-4" />
      </Button>
      <button type="button" className="w-full p-4 text-left" onClick={viewScreenshot}>
        <h3 className="truncate text-sm font-semibold">{bookmark.title}</h3>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {getHostname(bookmark.url)}
        </p>
      </button>
    </article>
  );
});
