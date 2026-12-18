import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AgentChip } from "./agent-chat-config";

export interface AgentChipsProps {
  chips: readonly AgentChip[];
  /** Send a chip's text as the user's message. */
  onSend: (text: string) => void;
  onOpenSettings: () => void;
  /** Copy the answer's links. Resolves to whether it worked. */
  onCopyLinks: () => Promise<boolean>;
}

const CHIP_CLASS =
  "cursor-pointer rounded-full border border-border bg-background/60 px-3 py-1.5 text-[11px] font-medium text-muted-foreground shadow-sm transition-[translate,border-color,color] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:text-primary";

/**
 * Suggestion chips below the latest answer: follow-up questions, opening the
 * AI settings, and copying the answer's links.
 */
export function AgentChips({ chips, onSend, onOpenSettings, onCopyLinks }: AgentChipsProps) {
  const { t } = useTranslation("ai");
  const [copied, setCopied] = useState(false);
  if (chips.length === 0) return null;

  const handle = async (chip: AgentChip) => {
    if (chip.action === "openSettings") return onOpenSettings();
    if (chip.action === "send") return onSend(chip.text ?? chip.label);
    setCopied(await onCopyLinks());
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t("agent.suggestions.label")}>
      {chips.map((chip) => (
        <button
          key={`${chip.action}-${chip.label}`}
          type="button"
          className={CHIP_CLASS}
          onClick={() => void handle(chip)}
        >
          {chip.action === "copyLinks" && copied ? t("agent.suggestions.copied") : chip.label}
        </button>
      ))}
    </div>
  );
}
