import { z } from "zod";
import type { TaskDefinition } from "@pi-web-harness/runtime-host";
import { getAgentErrorMessage } from "../errors";
import { runAgentTask } from "../harness/run-task";

type TargetLanguage = "zh" | "en";

interface TranslateTextInput {
  text: string;
  targetLang: TargetLanguage;
}

const translationSchema = z.object({
  translatedText: z.string().trim().min(1),
});

type TranslationOutput = z.infer<typeof translationSchema>;

function buildTranslationSystemPrompt(targetLang: TargetLanguage): string {
  return targetLang === "zh"
    ? "你是精准翻译助手。请保留原始含义、术语、Markdown 结构与列表格式，只返回翻译后的文本。"
    : "You are a precise translation assistant. Preserve meaning, terminology, markdown structure, and list formatting. Return only the translated text.";
}

/** Harness task: translate text into Chinese or English. */
export const translateTextTask: TaskDefinition<TranslateTextInput, TranslationOutput> = {
  name: "translateText",
  description: "Translate text into the target language.",
  inputSchema: {
    type: "object",
    properties: {
      text: { type: "string" },
      targetLang: { type: "string", enum: ["zh", "en"] },
    },
    required: ["text", "targetLang"],
  },
  outputSchema: {
    type: "object",
    properties: {
      translatedText: { type: "string", minLength: 1 },
    },
    required: ["translatedText"],
    additionalProperties: false,
  },
  prepare: ({ text, targetLang }) => ({
    systemPrompt: buildTranslationSystemPrompt(targetLang),
    prompt: `targetLanguage: ${targetLang}\n\ntext:\n${text}`,
    temperature: 0.1,
    retries: 1,
  }),
};

class TranslationService {
  async translate(text: string, targetLang: TargetLanguage = "zh"): Promise<string> {
    try {
      const output = await runAgentTask(translateTextTask, { text, targetLang });
      return translationSchema.parse(output).translatedText.trim();
    } catch (error) {
      throw new Error(getAgentErrorMessage(error, "翻译失败"));
    }
  }
}

export const translationService = new TranslationService();
