/**
 * BookmarkPanel - 书签面板主容器
 * 整合 Header + List，管理面板展开/收起
 */
import { useEffect, useCallback, useMemo, useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cn, toast } from "@hamhome/ui";
import { BookmarkHeader } from "./BookmarkHeader";
import { BookmarkListView } from "./BookmarkListView";
import { PinnedSection } from "./PinnedSection";
import { ReadLaterQuickSection } from "./ReadLaterQuickSection";
import { AgentChatPanel } from "@/components/agent/AgentChatPanel";
import { useBookmarkSearch } from "@/hooks/useBookmarkSearch";
import { useGlobalAgent } from "@/hooks/useGlobalAgent";
import { useReadLaterQuickList } from "@/hooks/useReadLaterQuickList";
import { FaviconLoadingContext } from "@/hooks/useSafeFavicon";
import { nanoid } from "nanoid";
import { configStorage } from "@/lib/storage/config-storage";
import { useContentUI } from "@/utils/ContentUIContext";
import { filterBookmarksBySources } from "@/components/agent/agent-chat-config";
import type {
  LocalBookmark,
  LocalCategory,
  PanelPosition,
  FilterCondition,
  CustomFilter,
} from "@/types";

export interface BookmarkPanelProps {
  bookmarks: LocalBookmark[];
  categories: LocalCategory[];
  isOpen: boolean;
  animate?: boolean;
  position: PanelPosition;
  onClose: () => void;
  onOpenBookmark?: (url: string) => void;
  onOpenSettings?: (view?: string) => void;
}

export function BookmarkPanel({
  bookmarks,
  categories,
  isOpen,
  animate = true,
  position,
  onClose,
  onOpenBookmark,
  onOpenSettings,
}: BookmarkPanelProps) {
  // 自定义筛选器管理
  const [customFilters, setCustomFilters] = useState<CustomFilter[]>([]);
  const [selectedCustomFilterId, setSelectedCustomFilterId] = useState<
    string | undefined
  >();

  const bookmarkRefs = useRef<Map<string, HTMLElement>>(new Map());

  const { t } = useTranslation(["bookmark", "ai"]);
  const { container: portalContainer } = useContentUI();

  // The assistant, connected only while the panel is open; its latest answer's sources filter the list
  const agent = useGlobalAgent({ active: isOpen });
  // Read later quick list, loaded only while the panel is open
  const readLater = useReadLaterQuickList(isOpen);
  // 加载自定义筛选器
  useEffect(() => {
    const loadCustomFilters = async () => {
      try {
        const filters = await configStorage.getCustomFilters();
        setCustomFilters(filters);
      } catch (error) {
        console.error(
          t("bookmark:contentPanel.loadCustomFiltersFailed"),
          error,
        );
      }
    };
    loadCustomFilters();
  }, [t]);

  // 获取当前选中的自定义筛选器
  const selectedCustomFilter = useMemo(() => {
    if (!selectedCustomFilterId) return null;
    return customFilters.find((f) => f.id === selectedCustomFilterId) || null;
  }, [selectedCustomFilterId, customFilters]);

  // 搜索筛选
  const {
    searchQuery,
    setSearchQuery,
    selectedTags,
    toggleTagSelection,
    clearTagFilters,
    setSelectedCategory,
    timeRange,
    setTimeRange,
    clearTimeFilter,
    filteredBookmarks: keywordFilteredBookmarks,
    hasFilters,
  } = useBookmarkSearch({
    bookmarks,
    categories,
    customFilter: selectedCustomFilter,
  });

  // While the assistant is open and its latest answer used bookmarks, list those, in the answer's order
  const filteredBookmarks = useMemo(
    () =>
      agent.isOpen && agent.sources.length > 0
        ? filterBookmarksBySources(bookmarks, agent.sources)
        : keywordFilteredBookmarks,
    [agent.isOpen, agent.sources, bookmarks, keywordFilteredBookmarks],
  );


  // 提取所有唯一标签
  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    bookmarks.forEach((b) => b.tags.forEach((t) => tagSet.add(t)));
    return Array.from(tagSet).sort();
  }, [bookmarks]);

  // ESC 键关闭
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // 打开书签
  const handleOpenBookmark = useCallback(
    (url: string) => {
      if (onOpenBookmark) {
        onOpenBookmark(url);
      } else {
        window.open(url, "_blank");
      }
    },
    [onOpenBookmark],
  );

  const handleSelectPinnedCategory = useCallback(
    (categoryId: string) => {
      setSearchQuery("");
      setSelectedCategory(categoryId);
    },
    [setSearchQuery, setSelectedCategory],
  );

  // 处理遮罩点击 - 阻止事件冒泡到面板
  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onClose();
    },
    [onClose],
  );

  // 阻止面板内部点击冒泡到遮罩
  const handlePanelClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
  }, []);

  // 保存自定义筛选器
  const handleSaveCustomFilter = useCallback(
    async (name: string, conditions: FilterCondition[]) => {
      const newFilter: CustomFilter = {
        id: nanoid(),
        name,
        conditions,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      try {
        await configStorage.addCustomFilter(newFilter);
        setCustomFilters((prev) => [...prev, newFilter]);
        // 自动应用新创建的筛选器
        setSelectedCustomFilterId(newFilter.id);
      } catch (error) {
        console.error(t("bookmark:contentPanel.saveCustomFilterFailed"), error);
      }
    },
    [t],
  );

  // 选择自定义筛选器
  const handleSelectCustomFilter = useCallback((filterId: string | null) => {
    setSelectedCustomFilterId(filterId || undefined);
  }, []);


  return (
    <FaviconLoadingContext.Provider value={isOpen}>
      {/* 背景遮罩 - 覆盖整个屏幕 */}
      <div
        className={cn(
          "absolute inset-0 z-1 bg-black/20 backdrop-blur-[2px] w-screen",
          animate && "transition-[opacity,visibility] duration-200",
          isOpen
            ? "visible pointer-events-auto opacity-100"
            : "invisible pointer-events-none opacity-0",
        )}
        onClick={handleOverlayClick}
      />

      {/* 面板 */}
      <div
        data-slot="bookmark-panel"
        onClick={handlePanelClick}
        // 内联 transform + visibility：不依赖 Tailwind 的 --tw-translate-* 自定义属性。
        // 这些属性由 @property 注册在 document 级样式中，一旦被页面移除，
        // translate 声明会整体失效，收起的面板就会意外显形（issue #13）。
        style={{
          transform: isOpen
            ? "translateX(0)"
            : position === "left"
              ? "translateX(-100%)"
              : "translateX(100%)",
        }}
        className={cn(
          "absolute top-1 bottom-1 z-2",
          "w-[360px] max-w-[90vw]",
          "bg-background border-border shadow-2xl",
          "flex flex-col overflow-hidden",
          animate && "transition-[transform,visibility] duration-200 ease-drawer motion-reduce:transition-none",
          "rounded-lg",
          position === "left" ? "left-1 border-r" : "right-1 border-l",
          isOpen
            ? "visible pointer-events-auto"
            : "invisible pointer-events-none",
        )}
      >
        {/* 头部 */}
        <BookmarkHeader
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          bookmarkCount={bookmarks.length}
          filteredCount={filteredBookmarks.length}
          allTags={allTags}
          selectedTags={selectedTags}
          onToggleTag={toggleTagSelection}
          onClearTagFilter={clearTagFilters}
          timeRange={timeRange}
          onTimeRangeChange={setTimeRange}
          onClearTimeFilter={clearTimeFilter}
          customFilters={customFilters}
          selectedCustomFilterId={selectedCustomFilterId}
          onSelectCustomFilter={handleSelectCustomFilter}
          onSaveCustomFilter={handleSaveCustomFilter}
        />

        <PinnedSection
          bookmarks={bookmarks}
          categories={categories}
          onOpenBookmark={handleOpenBookmark}
          onSelectCategory={handleSelectPinnedCategory}
          t={t}
        />

        {/* Read later quick list; gives way to the results while searching or filtering */}
        {!hasFilters && (
          <ReadLaterQuickSection
            items={readLater.items}
            unreadCount={readLater.unreadCount}
            onOpen={(bookmarkId) => {
              readLater.open(bookmarkId);
              onClose();
            }}
            onViewAll={() => {
              readLater.openAll();
              onClose();
            }}
          />
        )}

        {/* 列表 - 确保有明确高度限制以启用滚动 */}
        <BookmarkListView
          bookmarks={filteredBookmarks}
          categories={categories}
          searchQuery={searchQuery}
          hasFilters={hasFilters}
          bookmarkRefs={bookmarkRefs}
          onOpenBookmark={handleOpenBookmark}
          className="flex-1 min-h-0 pb-2"
        />

        {/* 全局 AI Agent 入口 */}
        <div className="shrink-0 p-3 border-t bg-background/50 backdrop-blur-md">
          <AgentChatPanel
            agent={agent}
            inline
            portalContainer={portalContainer}
            panelPosition={position}
          />
        </div>
      </div>
    </FaviconLoadingContext.Provider>
  );
}
