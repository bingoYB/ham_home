import { useLayoutEffect, useReducer, useRef } from "react";
import type { Positioner } from "masonic";

interface MasonryJumpOptions {
  positioner: Positioner;
  scrollElement: HTMLElement | null;
  count: number;
  scrollTop: number;
  syncScrollTop: () => void;
  height: number;
  itemHeightEstimate: number;
  gutter: number;
}

/**
 * masonic 会为最短列到目标位置之间的所有未测项创建隐藏 DOM。
 * 远跳时先为跳过的区域填入位置估计，只让视口附近的卡片参与实际测量。
 * 反向滚动到估算区时，共享的 ResizeObserver 会用实测值修正列高。
 */
export function useMasonryJump({
  positioner,
  scrollElement,
  count,
  scrollTop,
  syncScrollTop,
  height,
  itemHeightEstimate,
  gutter,
}: MasonryJumpOptions) {
  const [, refresh] = useReducer((version: number) => version + 1, 0);
  const target = scrollTop - height;
  const pending = height > 0 && positioner.size() < count && positioner.shortestColumn() < target;

  useLayoutEffect(() => {
    if (!pending) return;
    // estimateHeight 按整行估算剩余空间，set 则会再加上 gutter。
    const estimate = Math.max(1, itemHeightEstimate - gutter);
    while (positioner.size() < count && positioner.shortestColumn() < target) {
      positioner.set(positioner.size(), estimate);
    }
    refresh();
  }, [pending, positioner, target, count, itemHeightEstimate, gutter]);

  // 拖到底时，最后几张图片的实际高度可能超过占位高度。
  // 只在用户仍停留在底部时跟随增高，向上滚动或换数据立即解除。
  const end = useRef<number | null>(null);
  useLayoutEffect(() => {
    end.current = null;
    if (!scrollElement) return;
    const trackEnd = () => {
      const { scrollTop, clientHeight, scrollHeight } = scrollElement;
      // 由下方重定位触发的 scroll 可能晚于下一张图片加载。
      if (scrollTop === end.current) return;
      end.current = scrollTop > 0 && scrollHeight - clientHeight - scrollTop <= 1
        ? scrollTop
        : null;
    };
    scrollElement.addEventListener("scroll", trackEnd, { passive: true });
    return () => scrollElement.removeEventListener("scroll", trackEnd);
  }, [scrollElement, positioner]);

  useLayoutEffect(() => {
    if (!scrollElement || end.current === null) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollElement;
    // 容器变短会自动夹紧 scrollTop，记录新位置，避免误判为向上滚动。
    if (scrollTop < end.current && scrollHeight - clientHeight - scrollTop > 1) return;
    scrollElement.scrollTop = scrollHeight;
    end.current = scrollElement.scrollTop || null;
    if (end.current !== scrollTop) syncScrollTop();
  });

  return { pending };
}
