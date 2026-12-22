/**
 * useAppNavGroups - turns the static sidebar menu config into translated
 * groups with the active page and count badges filled in.
 */
import { useTranslation } from "react-i18next";
import type { AppSidebarNavGroup } from "@hamhome/ui";
import { APP_NAV_GROUPS, type AppNavView } from "@/lib/constants/app-nav";

export type AppNavBadges = Partial<Record<AppNavView, number>>;

interface UseAppNavGroupsOptions {
  /** Current view without its query string */
  activeView: string;
  badges: AppNavBadges;
}

export function useAppNavGroups({ activeView, badges }: UseAppNavGroupsOptions) {
  const { t } = useTranslation(["common", "bookmark", "settings"]);

  const navGroups: AppSidebarNavGroup[] = APP_NAV_GROUPS.map((group) => ({
    id: group.id,
    label: t(group.labelKey),
    items: group.items.map(({ view, titleKey, icon }) => ({
      title: t(titleKey),
      url: `#${view}`,
      icon,
      isActive: view === activeView,
      badge: badges[view],
    })),
  }));

  return { navGroups };
}
