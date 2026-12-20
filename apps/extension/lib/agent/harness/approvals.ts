import type { ApprovalPrompt, ToolCallInfo, ToolPolicy } from "@pi-web-harness/runtime-host";
import { browser } from "wxt/browser";
import {
  bookmarkStorage,
  configStorage,
  tabGroupRulesStorage,
} from "@/lib/storage";
import type { Language, LocalCategory } from "@/types";
import { getToolDisplayName } from "../tools/tool-display-names";
import { isAutoApprovedCall } from "../tools/tool-approval-rules";

/**
 * Unanswered approvals are refused after this delay, so a closed panel never
 * blocks a run and the run stays well inside the MV3 5-minute event limit.
 */
export const TOOL_APPROVAL_TIMEOUT_MS = 2 * 60 * 1000;

/** Tools whose yes removes something or closes the user's tabs. */
const DESTRUCTIVE_TOOLS = new Set([
  "delete_bookmark",
  "delete_category",
  "delete_custom_filter",
  "delete_tab_group_rule",
  "move_tabs_to_read_later",
  "archive_tabs",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * The host's per-call policy: a call that only touches one read-later item
 * runs without asking; everything else follows the tool's own policy (high
 * risk asks, the rest runs).
 *
 * Example:
 * ```ts
 * decideToolCall({ tool: "update_read_later_status", args: { bookmarkIds: ["a"] } } as ToolCallInfo); // "auto"
 * ```
 */
export function decideToolCall(call: ToolCallInfo): ToolPolicy | undefined {
  if (call.provided) return undefined;
  return isAutoApprovedCall(call.tool, isRecord(call.args) ? call.args : {})
    ? "auto"
    : undefined;
}

async function describeTabs(tabIds: number[]): Promise<string> {
  const titles = await Promise.all(
    tabIds.slice(0, 5).map(async (tabId) => {
      const tab = await browser.tabs.get(tabId).catch(() => null);
      return tab?.title || tab?.url || String(tabId);
    }),
  );
  return titles.join("、") + (tabIds.length > 5 ? ` …(${tabIds.length})` : "");
}

function countDescendants(categories: LocalCategory[], parentId: string): number {
  if (!parentId) return 0;
  return categories
    .filter((category) => category.parentId === parentId)
    .reduce((count, child) => count + 1 + countDescendants(categories, child.id), 0);
}

async function describeTarget(
  tool: string,
  input: Record<string, unknown>,
  isZh: boolean,
): Promise<Pick<ApprovalPrompt, "target" | "description">> {
  const id = typeof input.id === "string" ? input.id : "";

  switch (tool) {
    case "delete_bookmark": {
      const bookmark = id ? await bookmarkStorage.getBookmarkById(id) : null;
      return {
        target: bookmark?.title || bookmark?.url || id,
        description:
          input.permanent === true
            ? isZh ? "永久删除，无法恢复。" : "Deletes it permanently. This cannot be undone."
            : isZh ? "移入回收站，可在回收站恢复。" : "Moves it to the trash, where it can be restored.",
      };
    }
    case "delete_category": {
      const categories = await bookmarkStorage.getCategories();
      const descendantCount = countDescendants(categories, id);
      const subcategories = isZh
        ? `会同时删除 ${descendantCount} 个子分类，`
        : `Also deletes ${descendantCount} subcategories. `;
      return {
        target: categories.find((category) => category.id === id)?.name || id,
        description:
          (descendantCount > 0 ? subcategories : "") +
          (isZh ? "其中的书签会移到「未分类」。" : "Its bookmarks move to Uncategorized."),
      };
    }
    case "delete_custom_filter": {
      const filters = await configStorage.getCustomFilters();
      return { target: filters.find((filter) => filter.id === id)?.name || id };
    }
    case "delete_tab_group_rule": {
      const rules = await tabGroupRulesStorage.getRules();
      return { target: rules.find((rule) => rule.id === id)?.name || id };
    }
    case "move_tabs_to_read_later":
    case "archive_tabs": {
      const tabIds = Array.isArray(input.tabIds) ? input.tabIds.map(Number) : [];
      return {
        target: await describeTabs(tabIds),
        description:
          tool === "archive_tabs"
            ? isZh
              ? `关闭 ${tabIds.length} 个标签页，可在“标签页 → 归档”中找回。`
              : `Closes ${tabIds.length} tabs; they can be found under Tabs → Archive.`
            : isZh
              ? `加入稍后读并关闭 ${tabIds.length} 个标签页。`
              : `Adds ${tabIds.length} tabs to Read later and closes them.`,
      };
    }
    case "update_read_later_status": {
      const count = Array.isArray(input.bookmarkIds) ? input.bookmarkIds.length : 0;
      return {
        description: isZh ? `更新 ${count} 个稍后读条目。` : `Updates ${count} Read later items.`,
      };
    }
    default:
      return {};
  }
}

/**
 * What the approval card shows for a call: the tool's name in the user's
 * language, the bookmark/category/tab it acts on (looked up here, not taken
 * from the model) and what a yes does. Every call is asked on its own, as
 * before the migration: the card offers no "allow for this session".
 *
 * Example:
 * ```ts
 * await describeApproval({ tool: "delete_bookmark", args: { id: "b1" } } as ToolCallInfo, "en");
 * // { title: "Delete bookmark", target: "Some page", description: "Moves it to the trash, ...", destructive: true, remember: false }
 * ```
 */
export async function describeApproval(
  call: ToolCallInfo,
  language: Language,
): Promise<ApprovalPrompt> {
  const input = isRecord(call.args) ? call.args : {};
  const details = await describeTarget(call.tool, input, language === "zh").catch(() => ({}));
  return {
    title: getToolDisplayName(call.tool, language),
    ...details,
    destructive: DESTRUCTIVE_TOOLS.has(call.tool),
    remember: false,
  };
}
