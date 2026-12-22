import { useState } from "react";
import { useBookmarks } from "@/contexts/BookmarkContext";
import type { AIConfig } from "@/types";

export interface UseAIConfigReturn {
  aiConfig: AIConfig;
  newTag: string;
  setNewTag: (val: string) => void;
  updateAIConfig: (updates: Partial<AIConfig>) => Promise<void>;
  onAddTag: () => void;
  onRemoveTag: (index: number) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * The AI settings every endpoint shares: temperature, image analysis and
 * preset tags. The endpoints themselves are in `useAIEndpoints`.
 *
 * Example:
 * ```ts
 * const { aiConfig, updateAIConfig } = useAIConfig();
 * ```
 */
export function useAIConfig(): UseAIConfigReturn {
  const { aiConfig, updateAIConfig } = useBookmarks();
  const [newTag, setNewTag] = useState("");

  const handleAddTag = () => {
    const tag = newTag.trim();
    const currentTags = aiConfig.presetTags || [];
    if (!tag || currentTags.includes(tag)) return;
    void updateAIConfig({ presetTags: [...currentTags, tag] });
    setNewTag("");
  };

  const handleRemoveTag = (indexToRemove: number) => {
    const currentTags = aiConfig.presetTags || [];
    void updateAIConfig({ presetTags: currentTags.filter((_, index) => index !== indexToRemove) });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddTag();
    }
  };

  return {
    aiConfig,
    newTag,
    setNewTag,
    updateAIConfig,
    onAddTag: handleAddTag,
    onRemoveTag: handleRemoveTag,
    onKeyDown: handleKeyDown,
  };
}
