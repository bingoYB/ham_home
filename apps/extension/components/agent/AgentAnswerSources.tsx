import { useTranslation } from "react-i18next";
import { isOpenableUrl, type AgentSource } from "@/lib/agent/agent-sources";

export interface AgentAnswerSourcesProps {
  sources: readonly AgentSource[];
  /** How many to show at most. */
  limit?: number;
}

const ITEM_CLASS =
  "block w-full rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-left text-xs no-underline";

/**
 * The bookmarks an answer is based on, below the answer. Titles and addresses
 * come from tool results, so they are shown as text, and only web addresses
 * become links.
 */
export function AgentAnswerSources({ sources, limit = 5 }: AgentAnswerSourcesProps) {
  const { t } = useTranslation("ai");
  if (sources.length === 0) return null;

  return (
    <section className="mt-2 space-y-1.5" aria-label={t("agent.sources")}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {t("agent.sources")}
      </div>
      <ol className="flex flex-col gap-1.5">
        {sources.slice(0, limit).map((source, index) => {
          const content = (
            <>
              <span className="line-clamp-1 font-medium text-foreground">
                {index + 1}. {source.title}
              </span>
              <span className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                {source.url}
              </span>
            </>
          );
          return (
            <li key={source.bookmarkId}>
              {isOpenableUrl(source.url) ? (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${ITEM_CLASS} transition-colors hover:border-primary/40 hover:bg-primary/5`}
                >
                  {content}
                </a>
              ) : (
                <div className={ITEM_CLASS}>{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
