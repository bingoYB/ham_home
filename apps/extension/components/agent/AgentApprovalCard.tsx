import { useTranslation } from "react-i18next";
import { ShieldAlert } from "lucide-react";
import type { ApprovalProps } from "@pi-web-harness/ui-react";

const BUTTON_CLASS =
  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-50";

/** Whole minutes left before the host answers no by itself, at least one. */
export function minutesUntil(expiresAt: number, now = Date.now()): number {
  return Math.max(1, Math.round((expiresAt - now) / 60_000));
}

/**
 * The question before a high-risk tool call, in HamHome's look. The host's
 * title, target and description may quote the model, so they are text. The
 * buttons only answer once the chat has armed them, so a click that was
 * already on its way cannot allow a call.
 */
export function AgentApprovalCard({ approval, armed, decide }: ApprovalProps) {
  const { t } = useTranslation("ai");
  const confirmClass = approval.destructive
    ? "bg-destructive text-destructive-foreground"
    : "bg-primary text-primary-foreground";

  return (
    <div
      role="group"
      aria-label={t("agent.approval.title")}
      className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm shadow-sm"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-amber-600">
        <ShieldAlert className="h-4 w-4" aria-hidden="true" />
        {t("agent.approval.title")}
      </div>
      <div className="mt-2 font-medium text-foreground">{approval.title ?? approval.tool}</div>
      {approval.target && (
        <div className="mt-0.5 break-all text-foreground/80">{approval.target}</div>
      )}
      {approval.description && (
        <p className="mt-1.5 text-xs text-muted-foreground">{approval.description}</p>
      )}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {approval.expiresAt
            ? t("agent.approval.timeoutHint", { minutes: minutesUntil(approval.expiresAt) })
            : null}
        </span>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            disabled={!armed}
            onClick={() => decide("deny")}
            className={`${BUTTON_CLASS} border border-border bg-background text-foreground`}
          >
            {t("agent.approval.reject")}
          </button>
          <button
            type="button"
            disabled={!armed}
            onClick={() => decide("allow")}
            className={`${BUTTON_CLASS} ${confirmClass}`}
          >
            {t("agent.approval.approve")}
          </button>
        </div>
      </div>
    </div>
  );
}
