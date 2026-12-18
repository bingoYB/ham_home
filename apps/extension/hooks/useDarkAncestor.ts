import { useEffect, useState } from "react";

/** The element and its ancestors, crossing shadow roots up to the document. */
function ancestorsOf(element: Element): Element[] {
  const chain: Element[] = [];
  let node: Node | null = element;
  while (node) {
    if (node instanceof Element) chain.push(node);
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
  }
  return chain;
}

export interface UseDarkAncestorReturn {
  dark: boolean;
  /** Attach to the element whose theme to follow. */
  ref: (element: HTMLElement | null) => void;
}

/**
 * Whether HamHome's dark theme applies to an element: some ancestor, in the
 * page or across the content UI's shadow root, has the `.dark` class. Follows
 * changes of that class.
 *
 * Example:
 * ```tsx
 * const { dark, ref } = useDarkAncestor();
 * return <div ref={ref}>{dark ? "dark" : "light"}</div>;
 * ```
 */
export function useDarkAncestor(): UseDarkAncestorReturn {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    if (!element) return;
    const chain = ancestorsOf(element);
    const update = () => setDark(chain.some((node) => node.classList.contains("dark")));
    update();
    const observer = new MutationObserver(update);
    for (const node of chain) {
      observer.observe(node, { attributes: true, attributeFilter: ["class"] });
    }
    return () => observer.disconnect();
  }, [element]);

  return { dark, ref: setElement };
}
