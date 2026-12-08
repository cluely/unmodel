import type { Issue } from "../../core/issues";
import type { ResponseReport, UsageReport } from "../../core/report";
import type { ModelInfo } from "../../core/catalog-types";
import { resolveModelInfo } from "../../core/catalog-lookup";
import { computeCostUSD } from "../../core/cost";

/**
 * Structural subset of a generateContent response — the parsed wire JSON and
 * @google/genai's `GenerateContentResponse` are both assignable.
 */
export interface ChatResponseLike {
  candidates?: Array<{
    finishReason?: string;
    /** Returned with `finishReason` CONTINUATION (Gemini 4 long decode); resend it to continue. */
    continuationToken?: string;
    content?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
      }>;
    };
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    cachedContentTokenCount?: number;
    toolUsePromptTokenCount?: number;
    totalTokenCount?: number;
    /**
     * Per-modality breakdown of `promptTokenCount`, e.g.
     * `[{ modality: "TEXT", tokenCount: 5 }, { modality: "AUDIO", tokenCount: 1 }]`.
     *
     * Confirmed against a live response, which is why it is typed rather than
     * guessed: the entries **sum to** `promptTokenCount`, they do not extend
     * it — so the AUDIO slice is handed to `computeCostUSD` as
     * `audioInputTokens`, which re-rates it out of the text bill at the
     * model's `inputAudio` rate. On the audio-capable Gemini models that
     * publish both, audio is 2–4x text.
     */
    promptTokensDetails?: Array<{ modality?: string; tokenCount?: number }>;
  };
  modelVersion?: string;
}

/**
 * The AUDIO slice of `promptTokensDetails`, or undefined when the response
 * carries no per-modality breakdown.
 *
 * Exported because it is the fact, not the plumbing: a caller reading raw
 * usage off a response wants the same number `checkChat`/`checkStt` price
 * with. It matters most on a transcription, whose prompt is almost entirely
 * audio — the difference between a right price and a 3x-low one.
 */
export function audioPromptTokens(
  meta: ChatResponseLike["usageMetadata"],
): number | undefined {
  const details = meta?.promptTokensDetails;
  if (details === undefined) return undefined;
  let audio: number | undefined;
  for (const entry of details) {
    if (entry?.modality?.toUpperCase() !== "AUDIO") continue;
    audio = (audio ?? 0) + (entry.tokenCount ?? 0);
  }
  return audio;
}

/** finishReason values that mean the provider filtered/blocked the output. */
const FILTERED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION",
]);

/**
 * The `candidates[0].finishReason` values a generateContent response can
 * carry, as `checkChat` reports them on `finishReason`.
 *
 * PUBLIC API — keep in sync with the branches below: `"MAX_TOKENS"` (the
 * truncation branch) and every member of `FILTERED_FINISH_REASONS` above (the
 * content-filtering branch). `"STOP"` is the ordinary success value, which the
 * checker does not branch on but every caller compares against
 * (`check.test.ts` asserts it), so it is listed too.
 *
 * Tail-open, per this library's `(string & {})` convention: the checker never
 * refuses an off-list finish reason — `check.test.ts` pins that an
 * unrecognized one is passed through and NOT treated as filtering — and the
 * Gemini enum grows with each modality (the four `IMAGE_*` members arrived
 * that way). The union drives autocomplete; it does not gate values.
 */
export type GoogleFinishReason =
  | "STOP"
  | "MAX_TOKENS"
  | "CONTINUATION"
  | "SAFETY"
  | "RECITATION"
  | "BLOCKLIST"
  | "PROHIBITED_CONTENT"
  | "SPII"
  | "IMAGE_SAFETY"
  | "IMAGE_PROHIBITED_CONTENT"
  | "IMAGE_RECITATION"
  | (string & {});

/**
 * Catalog-agnostic post-generation report for a Gemini-dialect generateContent
 * response. Shared by `unmodel/google` and `unmodel/google-vertex` so Vertex
 * never drags the Gemini API catalog or chat chunk into its bundle. Never throws.
 */
export function checkGenerateContent(
  response: ChatResponseLike,
  catalog: Record<string, ModelInfo>,
): ResponseReport<GoogleFinishReason> {
  const warnings: Issue[] = [];
  const finishReason = response.candidates?.[0]?.finishReason;

  if (finishReason === "MAX_TOKENS") {
    warnings.push({
      severity: "warning",
      code: "over_output_limit",
      path: ["candidates", 0, "finishReason"],
      message:
        "Response was truncated: generation stopped at the maxOutputTokens limit (finishReason MAX_TOKENS).",
      meta: { kind: "truncated", finishReason },
    });
  } else if (finishReason === "CONTINUATION") {
    warnings.push({
      severity: "warning",
      code: "over_output_limit",
      path: ["candidates", 0, "finishReason"],
      message:
        "Response is incomplete: generation stopped at the per-request token limit with more to come (finishReason CONTINUATION). Resend the same `contents` with `continuationToken` set to `candidates[0].continuationToken` to continue.",
      meta: { kind: "continuation", finishReason },
    });
  } else if (finishReason !== undefined && FILTERED_FINISH_REASONS.has(finishReason)) {
    warnings.push({
      severity: "warning",
      code: "unsupported_capability",
      path: ["candidates", 0, "finishReason"],
      message: `Response content was filtered by the provider (finishReason ${finishReason}).`,
      meta: { kind: "content_filtered", finishReason },
    });
  }

  const blockReason = response.promptFeedback?.blockReason;
  if (blockReason !== undefined && blockReason !== "BLOCK_REASON_UNSPECIFIED") {
    warnings.push({
      severity: "warning",
      code: "unsupported_capability",
      path: ["promptFeedback", "blockReason"],
      message: `Prompt was blocked before generation (blockReason ${blockReason}); candidates are empty.`,
      meta: { kind: "content_filtered", blockReason },
    });
  }

  const meta = response.usageMetadata;
  const usage: UsageReport = {};
  if (meta?.promptTokenCount !== undefined) usage.inputTokens = meta.promptTokenCount;
  if (meta?.candidatesTokenCount !== undefined) usage.outputTokens = meta.candidatesTokenCount;
  if (meta?.thoughtsTokenCount !== undefined) usage.reasoningTokens = meta.thoughtsTokenCount;
  if (meta?.cachedContentTokenCount !== undefined) usage.cachedInputTokens = meta.cachedContentTokenCount;
  if (meta?.totalTokenCount !== undefined) usage.totalTokens = meta.totalTokenCount;

  const info =
    response.modelVersion === undefined ? undefined : resolveModelInfo(catalog, response.modelVersion);
  let costUSD: number | undefined;
  if (info !== undefined && meta !== undefined) {
    // Google bills thoughts and tool-use prompt tokens at the output/input
    // rates; fold them in for costing while keeping usage fields raw.
    const billedInput =
      meta.promptTokenCount === undefined
        ? undefined
        : meta.promptTokenCount + (meta.toolUsePromptTokenCount ?? 0);
    const billedOutput =
      meta.candidatesTokenCount === undefined && meta.thoughtsTokenCount === undefined
        ? undefined
        : (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0);
    // The AUDIO slice of promptTokenCount, when the response broke it down —
    // re-rated out of the text bill at the model's inputAudio rate.
    const audioTokens = audioPromptTokens(meta);
    costUSD = computeCostUSD(info.cost, {
      ...(billedInput !== undefined && { inputTokens: billedInput }),
      ...(billedOutput !== undefined && { outputTokens: billedOutput }),
      ...(meta.cachedContentTokenCount !== undefined && {
        cachedInputTokens: meta.cachedContentTokenCount,
      }),
      ...(audioTokens !== undefined && { audioInputTokens: audioTokens }),
    });
  }

  return {
    warnings,
    ...(finishReason !== undefined && { finishReason }),
    usage,
    ...(costUSD !== undefined && { costUSD }),
  };
}
