import type { Language } from "@/types";

const TOOL_DISPLAY_NAMES: Record<string, Record<Language, string>> = {
  list_hamhome_features: { zh: "查看功能清单", en: "List features" },
  read_hamhome_guide: { zh: "查阅使用指南", en: "Read usage guide" },
  get_hamhome_feature_detail: { zh: "查阅功能文档", en: "Read feature docs" },
  get_safe_plugin_settings: { zh: "读取插件配置", en: "Read plugin settings" },
  update_safe_plugin_settings: { zh: "更新插件配置", en: "Update plugin settings" },
  open_extension_view: { zh: "打开功能页面", en: "Open extension page" },
  get_plugin_data_summary: { zh: "读取数据概况", en: "Read data summary" },
  get_active_tab_summary: { zh: "读取当前标签页", en: "Read active tab" },
  search_bookmarks: { zh: "检索书签数据", en: "Search bookmarks" },
  continue_search: { zh: "继续检索书签", en: "Continue search" },
  apply_filter: { zh: "筛选书签", en: "Filter bookmarks" },
  get_bookmarks_by_ids: { zh: "读取书签详情", en: "Read bookmark details" },
  get_categories: { zh: "读取分类", en: "Read categories" },
  get_existing_tags: { zh: "读取标签", en: "Read tags" },
  get_search_context: { zh: "读取对话上下文", en: "Read search context" },
  get_extension_shortcuts: { zh: "读取快捷键", en: "Read shortcuts" },
  get_statistics: { zh: "统计书签", en: "Bookmark statistics" },
  create_category: { zh: "新建分类", en: "Create category" },
  update_category: { zh: "修改分类", en: "Update category" },
  delete_category: { zh: "删除分类", en: "Delete category" },
  create_bookmark: { zh: "新建书签", en: "Create bookmark" },
  update_bookmark: { zh: "修改书签", en: "Update bookmark" },
  delete_bookmark: { zh: "删除书签", en: "Delete bookmark" },
  get_custom_filters: { zh: "读取自定义筛选器", en: "Read custom filters" },
  add_custom_filter: { zh: "新建自定义筛选器", en: "Add custom filter" },
  update_custom_filter: { zh: "修改自定义筛选器", en: "Update custom filter" },
  delete_custom_filter: { zh: "删除自定义筛选器", en: "Delete custom filter" },
  get_tab_group_rules: { zh: "读取标签页分组规则", en: "Read tab group rules" },
  add_tab_group_rule: { zh: "新建标签页分组规则", en: "Add tab group rule" },
  update_tab_group_rule: { zh: "修改标签页分组规则", en: "Update tab group rule" },
  delete_tab_group_rule: { zh: "删除标签页分组规则", en: "Delete tab group rule" },
  list_open_tabs: { zh: "查看打开的标签页", en: "List open tabs" },
  get_tab_lifecycle_status: { zh: "读取标签页概况", en: "Read tab overview" },
  search_tab_archive: { zh: "搜索标签页归档", en: "Search tab archive" },
  restore_archived_tabs: { zh: "恢复归档的标签页", en: "Restore archived tabs" },
  move_tabs_to_read_later: { zh: "稍后读并关闭标签页", en: "Read later & close tabs" },
  archive_tabs: { zh: "归档并关闭标签页", en: "Archive & close tabs" },
  list_read_later: { zh: "查看稍后读", en: "List Read later" },
  update_read_later_status: { zh: "更新稍后读状态", en: "Update Read later items" },
};

/**
 * User-facing name of an agent tool, falling back to the raw tool name.
 *
 * Example:
 * ```ts
 * getToolDisplayName("delete_bookmark", "zh"); // "删除书签"
 * ```
 */
export function getToolDisplayName(toolName: string, language: Language): string {
  return TOOL_DISPLAY_NAMES[toolName]?.[language] || toolName;
}
