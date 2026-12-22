import {
  BookOpen,
  Bookmark,
  Briefcase,
  Download,
  Folder,
  HeartPulse,
  Info,
  Layers,
  PanelsTopLeft,
  Settings,
  Shield,
  Tag,
  Trash2,
  type LucideIcon,
} from "lucide-react";

/** Hash route of a page reachable from the app sidebar */
export type AppNavView =
  | "all"
  | "read-later"
  | "categories"
  | "tags"
  | "tabs"
  | "tab-groups"
  | "workspaces"
  | "health"
  | "import-export"
  | "trash"
  | "settings"
  | "privacy"
  | "about";

export interface AppNavItemConfig {
  view: AppNavView;
  titleKey: string;
  icon: LucideIcon;
}

export interface AppNavGroupConfig {
  id: string;
  labelKey: string;
  items: readonly AppNavItemConfig[];
}

/** App sidebar menu, in display order */
export const APP_NAV_GROUPS: readonly AppNavGroupConfig[] = [
  {
    id: "bookmarks",
    labelKey: "common:common.navGroups.bookmarks",
    items: [
      { view: "all", titleKey: "bookmark:bookmark.all", icon: Bookmark },
      { view: "read-later", titleKey: "bookmark:readLater.navTitle", icon: BookOpen },
      { view: "categories", titleKey: "bookmark:bookmark.categories", icon: Folder },
      { view: "tags", titleKey: "bookmark:bookmark.tags", icon: Tag },
    ],
  },
  {
    id: "browsing",
    labelKey: "common:common.navGroups.browsing",
    items: [
      { view: "tabs", titleKey: "bookmark:tabCenter.navTitle", icon: PanelsTopLeft },
      { view: "tab-groups", titleKey: "bookmark:tabGroups.navTitle", icon: Layers },
      { view: "workspaces", titleKey: "bookmark:workspace.title", icon: Briefcase },
    ],
  },
  {
    id: "maintenance",
    labelKey: "common:common.navGroups.maintenance",
    items: [
      { view: "health", titleKey: "bookmark:healthCenter.navTitle", icon: HeartPulse },
      { view: "import-export", titleKey: "settings:settings.importExport.title", icon: Download },
      { view: "trash", titleKey: "bookmark:trash.navTitle", icon: Trash2 },
    ],
  },
  {
    id: "system",
    labelKey: "common:common.navGroups.system",
    items: [
      { view: "settings", titleKey: "settings:settings.title", icon: Settings },
      { view: "privacy", titleKey: "bookmark:bookmark.privacy", icon: Shield },
      { view: "about", titleKey: "settings:settings.about.title", icon: Info },
    ],
  },
];
