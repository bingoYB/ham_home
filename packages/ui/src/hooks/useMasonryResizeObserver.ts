import { useLayoutEffect, useMemo, useReducer } from "react";
import { flushSync } from "react-dom";
import type { Positioner } from "masonic";

/**
 * masonic 4.1 的 useResizeObserver 按索引缓存 raf-schd 回调，回调的 lastArgs
 * 会一直引用上次测量的元素。这里每批只传数字给 positioner，不持有离屏 DOM。
 */
export function useMasonryResizeObserver(positioner: Positioner) {
  const [, refresh] = useReducer((version: number) => version + 1, 0);
  const resizeObserver = useMemo(
    () =>
      new ResizeObserver((entries) => {
        const updates: number[] = [];
        for (const { target } of entries) {
          if (!(target instanceof HTMLElement) || !target.isConnected) continue;
          const index = Number(target.dataset.masonryIndex);
          const position = positioner.get(index);
          if (!position) continue;
          // 和 masonic 初次挂载时的 offsetHeight 口径一致，避免亚像素反复触发重排。
          const height = target.offsetHeight;
          if (height > 0 && height !== position.height) updates.push(index, height);
        }
        if (updates.length === 0) return;
        positioner.update(updates);
        // 在本帧绘制前应用位置变化，否则高图加载时会短暂盖住下一项。
        flushSync(refresh);
      }),
    [positioner],
  );

  useLayoutEffect(() => () => resizeObserver.disconnect(), [resizeObserver]);
  return { resizeObserver };
}
