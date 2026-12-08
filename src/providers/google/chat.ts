import { neonBillableInputTokens } from "./thinking-constraints";
import { constraintsFor, createValidator, type PipelineContext } from "../../core/pipeline";
import {
  JSON_HEADERS,
  toValidated,
  type ExactKeys,
  type RequestMeta,
  type Validated,
} from "../../core/request";
import { createToApi } from "../../core/translate/retarget";
import { targetValidationFor } from "../../retarget/target-constraints";
import type { AiSdkChatResult } from "../../core/translate/ai-sdk";
import { createAiSdkChat } from "../../core/translate/ai-sdk";
import type { ChatIR } from "../../core/translate/ir";
import { geminiSdkParams } from "../../core/translate/sdk-shapes";
import { encodeGemini } from "./interop";
// Import-graph rule 3: an endpoint module may reach another provider's
// `interop.ts` and nothing else of theirs — one codec module plus its
// type-only wire imports, not openai-compatible's schema/catalog/checks.
import { decodeOpenAIChat } from "../openai-compatible/interop";
import { availability } from "../../catalog/availability/google.gen";
import type { GoogleAvailability } from "../../catalog/availability/google.gen";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";
import type { ModelInfo } from "../../core/catalog-types";
import type { EndpointConstraints, MediaRule } from "../../core/constraint-types";
import type { ModelsWhereFalse } from "../../core/catalog-types";
import { computeCostUSD } from "../../core/cost";
import { estimateToolDefinitionTokens, PER_MESSAGE_TOKEN_OVERHEAD } from "../../core/tokens";
import { toBytes } from "../../core/media/bytes";
import { findMediaDeclaration, reportMediaIssues } from "../../core/media/check";
import { sniffImage, type SniffedImage } from "../../core/media/image";
import { chatModels } from "./chat-tts-overlay";
// The GENERATED catalog, imported alongside `chatModels`: the merged table is
// annotated `Record<string, ModelInfo>` (deliberately — its header explains
// why), which erases exactly the literals the arms below are derived from.
import { models as googleCatalogModels } from "../../catalog/google.gen";
import { GOOGLE_MODELS_BASE_URL, googleModelUrl, stripModelsPrefix } from "./model-path";
import {
  GEMINI_IMAGE_ASPECT_RATIOS,
  GEMINI_IMAGE_ASPECT_RATIO_ENUM_NAMES,
  GEMINI_IMAGE_BACKGROUNDS,
  GEMINI_IMAGE_CONFIG_VERTEX_ONLY_KEYS,
  GEMINI_IMAGE_GENERATION_DOCS_URL,
  GEMINI_IMAGE_MODEL_RULES,
  GEMINI_IMAGE_REFERENCE_TYPES,
  GEMINI_IMAGE_SIZES,
  GEMINI_IMAGE_SIZE_ENUM_NAMES,
  GEMINI_IMAGE_TASKS,
  GEMINI_IMAGE_TOKENS,
  GEMINI_LOGPROBS_RANGE,
  GEMINI_MAX_STOP_SEQUENCES,
  GEMINI_MEDIA_RESOLUTIONS,
  GEMINI_RESPONSE_MODALITIES,
  GEMINI_TEMPERATURE_RANGE,
  GEMINI_THINKING_LEVELS,
  GENERATE_CONTENT_API_DOCS_URL,
  GOOGLE_MEDIA_DOC_URLS,
  INLINE_PDF_MAX_BYTES,
  chatConstraints,
  chatFamilyRules,
  type GeminiImageRule,
} from "./constraints";
// The Gemini TTS rules live in ./tts-checks, shared verbatim with `google.tts`
// — one battery, so the narrow surface and this one cannot disagree about what
// a valid speech request is. (That module imports ./tts-constraints and ./wire
// only, never ./constraints: `unmodel/tts` asserts a catalog-free graph.)
import {
  checkAudioModalityRequested,
  checkAudioResponseFormat,
  checkGenerationCapabilities,
  checkSpeechConfig,
  checkThinkingConfig,
  isGeminiTtsModel,
} from "./tts-checks";
import { generateContentSchema } from "./wire";
import type { GenerateContentBody, GoogleContent, GooglePart } from "./wire";
import type {
  ValidatorProviderCarrier,
  ValidatorResultKind,
  ValidatorResultKindCarrier,
} from "../../core/validator-result-kind";

// The wire types and the zod schema live in ./wire.ts (a leaf that imports
// only zod), so translation machinery can reach the dialect without pulling
// in this validator. Re-exported here so the module's public surface is
// unchanged.
// The wire types the per-model arms below are written against. They are only
// RE-exported above, which does not put them in local scope — this import is
// what makes them nameable here.
import type {
  GoogleGenerationConfig,
  GoogleImageConfig,
  GoogleModality,
  GoogleSpeechConfig,
  GoogleThinkingConfig,
  GoogleTool,
} from "./wire";

export type {
  GoogleRole,
  GoogleInlineData,
  GoogleFileData,
  GoogleFunctionCall,
  GoogleFunctionResponse,
  GoogleExecutableCode,
  GoogleCodeExecutionResult,
  GoogleVideoMetadata,
  GoogleImageMetadata,
  GoogleImageReferenceType,
  GoogleToolCall,
  GoogleToolResponse,
  GooglePart,
  GoogleContent,
  GoogleFunctionDeclaration,
  GoogleTool,
  GoogleFunctionCallingConfig,
  GoogleToolConfig,
  GoogleHarmCategory,
  GoogleHarmBlockThreshold,
  GoogleSafetySetting,
  GoogleThinkingLevel,
  GoogleThinkingConfig,
  GoogleModality,
  GooglePrebuiltVoiceConfig,
  GoogleVoiceConfig,
  GoogleSpeakerVoiceConfig,
  GoogleMultiSpeakerVoiceConfig,
  GoogleSpeechConfig,
  GoogleImageAspectRatio,
  GoogleImageAspectRatioEnumName,
  GoogleImageBackground,
  GoogleImageSize,
  GoogleImageSizeEnumName,
  GoogleImageTask,
  GoogleImageConfig,
  GoogleTextResponseFormat,
  GoogleAudioResponseFormat,
  GoogleImageResponseFormat,
  GoogleResponseFormatConfig,
  GoogleGenerationConfig,
  GoogleServiceTier,
  GenerateContentBody,
} from "./wire";

// ---------------------------------------------------------------------------
// SDK view — @google/genai's ai.models.generateContent({ model, contents,
// config }) merges generationConfig fields into the TOP level of `config`,
// alongside systemInstruction/tools/toolConfig/safetySettings/cachedContent.
// The type is mapped from the caller's params so only keys actually passed
// appear. Caveat: the SDK declares TS enums for a few leaves (safety harm
// categories, mediaResolution, …); wire strings are runtime-identical but
// need a cast at the SDK call site when those fields are present.
// ---------------------------------------------------------------------------

type SdkConfigPart<T, K extends string> = T extends Record<K, infer V> ? Record<K, V> : {};

export type GenerateContentSdkParams<T extends GenerateContentBody> = {
  model: T["model"];
  contents: T["contents"];
  // `store` is deliberately absent: @google/genai has no config equivalent.
  config?: (T extends { generationConfig: infer G } ? G : {}) &
    SdkConfigPart<T, "systemInstruction"> &
    SdkConfigPart<T, "tools"> &
    SdkConfigPart<T, "toolConfig"> &
    SdkConfigPart<T, "safetySettings"> &
    SdkConfigPart<T, "cachedContent"> &
    SdkConfigPart<T, "serviceTier">;
};

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

type MediaKind = "image" | "audio" | "video" | "pdf";
type RuledKind = Exclude<MediaKind, "pdf">;

/**
 * Re-exported from `./model-path`, which is where it now lives: the image and
 * video endpoints need the same normalization, and importing it from *here*
 * dragged this module's ~100 KiB graph (wire schema, constraint tables, two
 * codecs, the retarget engine) into bundles that only wanted Imagen or Veo.
 */
export { stripModelsPrefix };

const GENERATE_CONTENT_RULES = {
  constraints: chatConstraints,
  familyRules: chatFamilyRules,
} as const;

function mediaKindOf(mimeType: string): MediaKind | undefined {
  const mime = mimeType.trim().toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf") return "pdf";
  return undefined;
}

/** "image/jpg;foo=bar" → "jpeg". */
function formatOfMime(mimeType: string): string | undefined {
  const subtype = mimeType.trim().toLowerCase().split(";")[0]?.split("/")[1];
  if (subtype === undefined || subtype === "") return undefined;
  return subtype === "jpg" ? "jpeg" : subtype;
}

function mediaRulesFor(modelId: string): Partial<Record<RuledKind, MediaRule>> {
  const merged: Partial<Record<RuledKind, MediaRule>> = {};
  for (const constraints of constraintsFor(GENERATE_CONTENT_RULES, stripModelsPrefix(modelId))) {
    for (const kind of ["image", "audio", "video"] as const) {
      const rule = constraints.media?.[kind];
      if (rule === undefined) continue;
      // Earlier (more specific) rules win field-by-field.
      merged[kind] = { ...rule, ...merged[kind] };
    }
  }
  return merged;
}

/**
 * The per-image token constant, narrowed by a part's own `mediaResolution`
 * where the table declares a number for that level.
 *
 * Gemini is the dialect that documents this: `MEDIA_RESOLUTION_LOW` is a flat
 * per-image/PDF budget (see `GEMINI_LOW_RES_IMAGE_TOKENS` in ./constraints),
 * and a per-`Part` level overrides the request-level
 * `generationConfig.mediaResolution`. The check battery already reads the
 * request-level value to widen the video-duration cap; this is the estimate
 * half of the same fact.
 */
function imageTokensFor(modelId: string, level?: string): number {
  const detail =
    level === "MEDIA_RESOLUTION_LOW"
      ? "low"
      : level === "MEDIA_RESOLUTION_MEDIUM"
        ? "medium"
        : level === "MEDIA_RESOLUTION_HIGH"
          ? "high"
          : undefined;
  for (const constraints of constraintsFor(GENERATE_CONTENT_RULES, stripModelsPrefix(modelId))) {
    if (detail !== undefined) {
      const byDetail = constraints.imageTokensByDetail?.[detail];
      if (byDetail !== undefined) return byDetail;
    }
    if (constraints.imageTokens !== undefined) return constraints.imageTokens;
  }
  return GEMINI_IMAGE_TOKENS;
}

/**
 * Built-in tools a model page marks supported although function calling is
 * not (the catalog's `toolCall: false`). Every other tool key stays refused on
 * these ids, `functionDeclarations` included, and a `toolCall: false` id with
 * no row here refuses `tools` outright. The per-model `tools` arm below reads
 * this table too.
 *
 * Each page (https://ai.google.dev/gemini-api/docs/models/<id>, retrieved
 * 2026-11-13) lists "Grounding with Google Search" as supported and "Function
 * calling", "Code execution" and "URL context" as not supported.
 * `gemini-2.5-flash-image` has no row on purpose: its page lists "Grounding
 * with Google Search" as not supported.
 */
const SUPPORTED_BUILTIN_TOOLS = {
  "gemini-nano-banana-2.1": {
    tools: ["googleSearch"],
    source: "https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1",
  },
  "gemini-nano-banana-3": {
    tools: ["googleSearch"],
    source: "https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-3",
  },
  "gemini-3-pro-image": {
    tools: ["googleSearch"],
    source: "https://ai.google.dev/gemini-api/docs/models/gemini-3-pro-image",
  },
  "gemini-3.1-flash-image": {
    tools: ["googleSearch"],
    source: "https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-image",
  },
} as const satisfies Record<string, { tools: readonly (keyof GoogleTool)[]; source: string }>;

function checkCapabilities(params: GenerateContentBody, info: ModelInfo | undefined, ctx: PipelineContext): void {
  if (info === undefined) return;
  const model = params.model;

  if (params.tools !== undefined && params.tools.length > 0 && !info.toolCall) {
    checkBuiltinTools(params.tools, model, ctx);
  }

  const config = params.generationConfig;
  if (config === undefined) return;

  for (const key of ["responseSchema", "responseJsonSchema"] as const) {
    // Tri-state, like every other structured-output check in the library:
    // absent means "the catalog has no answer" and must not fail a request.
    // Only an explicit `false` refuses.
    if (config[key] !== undefined && info.structuredOutput === false) {
      ctx.report({
        code: "unsupported_capability",
        path: ["generationConfig", key],
        model,
        message: `"${model}" does not support structured output; remove \`generationConfig.${key}\`.`,
      });
    }
  }

  // temperature / thinkingConfig / maxOutputTokens: the same three catalog-flag
  // rules `google.tts` runs, from ./tts-checks.
  checkGenerationCapabilities(config, ["generationConfig"], model, info, ctx);
}

/**
 * `tools` on a model without function calling. An id with no
 * SUPPORTED_BUILTIN_TOOLS row refuses `tools` outright; an id with one refuses
 * every tool key its page does not mark supported, one issue per key.
 */
function checkBuiltinTools(tools: readonly GoogleTool[], model: string, ctx: PipelineContext): void {
  const id = stripModelsPrefix(model);
  if (!Object.hasOwn(SUPPORTED_BUILTIN_TOOLS, id)) {
    // No page-backed row: `toolCall` is models.dev's `tool_call` — FUNCTION
    // calling, nothing wider — so only a tool carrying `functionDeclarations`
    // is refused. The built-in tools (googleSearch, urlContext, codeExecution,
    // …) have no catalog flag, and refusing them without a page that says so
    // would refuse requests the API may fulfil.
    tools.forEach((tool, i) => {
      if (tool.functionDeclarations === undefined) return;
      ctx.report({
        code: "unsupported_capability",
        path: ["tools", i, "functionDeclarations"],
        model,
        message:
          `"${model}" does not support function calling; remove \`tools[${i}].functionDeclarations\` ` +
          `(built-in tools such as googleSearch are not covered by this check).`,
      });
    });
    return;
  }
  const rule = SUPPORTED_BUILTIN_TOOLS[id as keyof typeof SUPPORTED_BUILTIN_TOOLS];
  const supported: readonly string[] = rule.tools;
  tools.forEach((tool, i) => {
    for (const [key, value] of Object.entries(tool)) {
      if (value === undefined || supported.includes(key)) continue;
      ctx.report({
        code: "unsupported_capability",
        path: ["tools", i, key],
        model,
        message:
          key === "functionDeclarations"
            ? `"${model}" does not support function calling; remove \`tools[${i}].functionDeclarations\`. Of the tools, it supports only ${supported.join(", ")}.`
            : `\`tools[${i}].${key}\` is not supported by "${model}"; of the tools, it supports only ${supported.join(", ")}.`,
        meta: { supported: [...supported], source: rule.source },
      });
    }
  });
}

// ---------------------------------------------------------------------------
// generationConfig — documented ranges/enums, and the two generative-modality
// sub-configs (image generation and speech generation). All of these live
// nested under `generationConfig`, which the pipeline's generic Layer-3 pass
// never reaches, so they are enforced here.
// ---------------------------------------------------------------------------

/** Modality enum values are compared case-insensitively (the guides mix cases). */
function normalizeModality(value: unknown): string | undefined {
  return typeof value === "string" ? value.toUpperCase() : undefined;
}

const MODALITY_TO_CATALOG: Readonly<Record<string, "text" | "image" | "audio">> = {
  TEXT: "text",
  IMAGE: "image",
  AUDIO: "audio",
};

function requestedModalities(params: GenerateContentBody): string[] {
  const requested = params.generationConfig?.responseModalities ?? [];
  return requested
    .map((value) => normalizeModality(value))
    .filter((value): value is string => value !== undefined);
}

/** Gemini 4 Neon migration guide, checked 2026-11-24. */
function checkNeonConfig(
  params: GenerateContentBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (stripModelsPrefix(params.model) !== "gemini-4-neon") return;
  const source = "https://aistudio.google.com/docs/whats-new-gemini-4-neon#migration-checklist";
  const config = params.generationConfig;
  for (const param of ["temperature", "topP", "topK"] as const) {
    const value = config?.[param];
    if (value === undefined) continue;
    if (param === "temperature" &&
        (value < GEMINI_TEMPERATURE_RANGE.min || value > GEMINI_TEMPERATURE_RANGE.max)) continue;
    if ((param === "topP" && (value < 0 || value > 1)) ||
        (param === "topK" && value < 1)) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["generationConfig", param],
        model: params.model,
        message: param === "topP" ? "Gemini 4 Neon requires topP between 0 and 1." : "Gemini 4 Neon requires a positive topK.",
        meta: { value, source },
      });
      continue;
    }
    ctx.report({
      code: "unsupported_param",
      severity: "warning",
      path: ["generationConfig", param],
      model: params.model,
      message: `Gemini 4 Neon ignores in-range custom \`${param}\` values.`,
      meta: { ignored: true, source },
    });
  }
  if (params.cachedContent !== undefined) {
    ctx.report({
      code: "unsupported_param",
      severity: "warning",
      path: ["cachedContent"],
      model: params.model,
      message: "Gemini 4 Neon supports implicit caching only. Remove `cachedContent`.",
      meta: { source },
    });
  }
}

function checkGenerationConfigRanges(
  params: GenerateContentBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const config = params.generationConfig;
  if (config === undefined) return;
  const model = params.model;
  const source = GENERATE_CONTENT_API_DOCS_URL;

  const { temperature, logprobs, responseLogprobs, stopSequences, mediaResolution } = config;

  if (
    temperature !== undefined &&
    (temperature < GEMINI_TEMPERATURE_RANGE.min || temperature > GEMINI_TEMPERATURE_RANGE.max)
  ) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["generationConfig", "temperature"],
      model,
      message: `\`generationConfig.temperature\` must be in [${GEMINI_TEMPERATURE_RANGE.min}, ${GEMINI_TEMPERATURE_RANGE.max}]; got ${temperature}.`,
      meta: { value: temperature, ...GEMINI_TEMPERATURE_RANGE, source },
    });
  }

  if (
    logprobs !== undefined &&
    (logprobs < GEMINI_LOGPROBS_RANGE.min || logprobs > GEMINI_LOGPROBS_RANGE.max)
  ) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["generationConfig", "logprobs"],
      model,
      message: `\`generationConfig.logprobs\` must be in [${GEMINI_LOGPROBS_RANGE.min}, ${GEMINI_LOGPROBS_RANGE.max}]; got ${logprobs}.`,
      meta: { value: logprobs, ...GEMINI_LOGPROBS_RANGE, source },
    });
  }

  // "Only valid if responseLogprobs=True."
  if (logprobs !== undefined && responseLogprobs !== true) {
    ctx.report({
      code: "unsupported_param",
      path: ["generationConfig", "logprobs"],
      model,
      message:
        "`generationConfig.logprobs` is only valid when `generationConfig.responseLogprobs` is true.",
      meta: { source },
    });
  }

  if (stopSequences !== undefined && stopSequences.length > GEMINI_MAX_STOP_SEQUENCES) {
    ctx.report({
      code: "invalid_shape",
      path: ["generationConfig", "stopSequences"],
      model,
      message: `\`generationConfig.stopSequences\` accepts up to ${GEMINI_MAX_STOP_SEQUENCES} sequences; got ${stopSequences.length}.`,
      meta: { limit: GEMINI_MAX_STOP_SEQUENCES, value: stopSequences.length, source },
    });
  }

  (config.responseModalities ?? []).forEach((value, i) => {
    const normalized = normalizeModality(value);
    if (
      normalized === undefined ||
      (normalized !== "MODALITY_UNSPECIFIED" &&
        !GEMINI_RESPONSE_MODALITIES.includes(normalized as (typeof GEMINI_RESPONSE_MODALITIES)[number]))
    ) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["generationConfig", "responseModalities", i],
        model,
        message: `\`generationConfig.responseModalities\` accepts ${GEMINI_RESPONSE_MODALITIES.join(", ")}; got ${JSON.stringify(value)}.`,
        meta: { value, allowed: [...GEMINI_RESPONSE_MODALITIES], source },
      });
    }
  });

  const thinkingLevel = config.thinkingConfig?.thinkingLevel;
  if (
    thinkingLevel !== undefined &&
    !GEMINI_THINKING_LEVELS.includes(
      thinkingLevel.toUpperCase() as (typeof GEMINI_THINKING_LEVELS)[number],
    )
  ) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["generationConfig", "thinkingConfig", "thinkingLevel"],
      model,
      message: `\`generationConfig.thinkingConfig.thinkingLevel\` must be one of ${GEMINI_THINKING_LEVELS.join(", ")}; got ${JSON.stringify(thinkingLevel)}.`,
      meta: { value: thinkingLevel, allowed: [...GEMINI_THINKING_LEVELS], source },
    });
  } else {
    // The per-model thinking rules (MINIMAL refusals, the Gemini 4
    // budget-vs-level exclusivity) — shared with `google.stt` via ./tts-checks.
    checkThinkingConfig(config, ["generationConfig"], model, ctx);
  }

  if (
    mediaResolution !== undefined &&
    !GEMINI_MEDIA_RESOLUTIONS.includes(mediaResolution as (typeof GEMINI_MEDIA_RESOLUTIONS)[number])
  ) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["generationConfig", "mediaResolution"],
      model,
      message: `\`generationConfig.mediaResolution\` must be one of ${GEMINI_MEDIA_RESOLUTIONS.join(", ")}; got ${JSON.stringify(mediaResolution)}.`,
      meta: { value: mediaResolution, allowed: [...GEMINI_MEDIA_RESOLUTIONS], source },
    });
  }
}

/**
 * "The requested modalities … is an exact match to the modalities of the
 * response … If the requested modalities do not match any of the supported
 * combinations, an error will be returned."
 */
function checkResponseModalities(
  params: GenerateContentBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (info === undefined) return;
  requestedModalities(params).forEach((normalized, i) => {
    const modality = MODALITY_TO_CATALOG[normalized];
    if (modality === undefined) return;
    if (info.modalities.output.includes(modality)) return;
    ctx.report({
      code: "unsupported_capability",
      path: ["generationConfig", "responseModalities", i],
      model: params.model,
      message: `"${params.model}" cannot return ${modality} output; its output modalities are ${info.modalities.output.join(", ")}.`,
      meta: {
        requested: modality,
        outputModalities: [...info.modalities.output],
        source: GENERATE_CONTENT_API_DOCS_URL,
      },
    });
  });
}

/**
 * Both first-party spellings of the image-generation knobs:
 * `generationConfig.imageConfig` (REST reference / Go + Java SDKs) and
 * `generationConfig.responseFormat.image` (the guide's REST samples).
 */
function imageConfigEntries(
  params: GenerateContentBody,
): Array<{ path: Array<string | number>; value: Record<string, unknown> }> {
  const config = params.generationConfig;
  const entries: Array<{ path: Array<string | number>; value: Record<string, unknown> }> = [];
  if (config?.imageConfig != null) {
    entries.push({
      path: ["generationConfig", "imageConfig"],
      value: config.imageConfig as unknown as Record<string, unknown>,
    });
  }
  if (config?.responseFormat?.image != null) {
    entries.push({
      path: ["generationConfig", "responseFormat", "image"],
      value: config.responseFormat.image as unknown as Record<string, unknown>,
    });
  }
  return entries;
}

/** A value passes if it is an allowed plain spelling or that spelling's proto enum name. */
function allowedSpellings(
  allowed: readonly string[],
  enumNames: Readonly<Record<string, string>>,
): string[] {
  const out: string[] = [];
  for (const value of allowed) {
    out.push(value);
    const name = enumNames[value];
    if (name !== undefined) out.push(name);
  }
  return out;
}

function checkImageGeneration(
  params: GenerateContentBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const entries = imageConfigEntries(params);
  if (entries.length === 0) return;
  const model = params.model;
  const id = stripModelsPrefix(model);

  // "An error will be returned if this field is set for models that don't
  // support these config options."
  if (info !== undefined && !info.modalities.output.includes("image")) {
    for (const entry of entries) {
      ctx.report({
        code: "unsupported_capability",
        path: entry.path,
        model,
        message: `"${model}" does not generate images, so image output config is rejected; its output modalities are ${info.modalities.output.join(", ")}.`,
        meta: {
          outputModalities: [...info.modalities.output],
          source: GENERATE_CONTENT_API_DOCS_URL,
        },
      });
    }
    return;
  }

  // The table is `as const satisfies` so the per-model literals survive for
  // the types built on it; the runtime id is a `string`, so it is widened back
  // HERE and nowhere else — one local alias rather than an annotation on the
  // table, which would erase those literals for every consumer.
  const imageRules: Readonly<Partial<Record<string, GeminiImageRule>>> = GEMINI_IMAGE_MODEL_RULES;
  const rule = Object.hasOwn(imageRules, id) ? imageRules[id] : undefined;

  for (const entry of entries) {
    for (const key of GEMINI_IMAGE_CONFIG_VERTEX_ONLY_KEYS) {
      if (entry.value[key] != null) {
        ctx.report({
          code: "unsupported_param",
          path: [...entry.path, key],
          model,
          message: `\`${key}\` is not supported by the Gemini API (it is a Vertex AI-only ImageConfig field); remove it.`,
          meta: { source: GENERATE_CONTENT_API_DOCS_URL },
        });
      }
    }

    // Unknown / uncataloged image models keep unknown_model semantics: no
    // per-model table means no aspect-ratio or size enforcement.
    if (rule === undefined) continue;

    const aspectRatio = entry.value["aspectRatio"];
    if (aspectRatio != null) {
      const allowed = allowedSpellings(rule.aspectRatios, GEMINI_IMAGE_ASPECT_RATIO_ENUM_NAMES);
      if (!allowed.includes(String(aspectRatio))) {
        ctx.report({
          code: "invalid_enum_value",
          path: [...entry.path, "aspectRatio"],
          model,
          message: `\`aspectRatio\` must be one of ${rule.aspectRatios.join(", ")} for "${model}"; got ${JSON.stringify(aspectRatio)}.`,
          meta: {
            value: aspectRatio,
            allowed: [...rule.aspectRatios],
            source: GEMINI_IMAGE_GENERATION_DOCS_URL,
          },
        });
      }
    }

    const imageSize = entry.value["imageSize"];
    if (imageSize != null) {
      if (rule.imageSizes === undefined) {
        ctx.report({
          code: "unsupported_param",
          path: [...entry.path, "imageSize"],
          model,
          message: `\`imageSize\` is not supported by "${model}": it generates a single fixed resolution per aspect ratio.`,
          meta: { source: GEMINI_IMAGE_GENERATION_DOCS_URL },
        });
      } else {
        const allowedSizes = allowedSpellings(rule.imageSizes, GEMINI_IMAGE_SIZE_ENUM_NAMES);
        if (!allowedSizes.includes(String(imageSize))) {
          ctx.report({
            code: "invalid_enum_value",
            path: [...entry.path, "imageSize"],
            model,
            message: `\`imageSize\` must be one of ${rule.imageSizes.join(", ")} for "${model}"; got ${JSON.stringify(imageSize)}.`,
            meta: {
              value: imageSize,
              allowed: [...rule.imageSizes],
              documented: [...GEMINI_IMAGE_SIZES],
              source: GEMINI_IMAGE_GENERATION_DOCS_URL,
            },
          });
        }
      }
    }

    const background = entry.value["background"];
    if (background != null) {
      if (rule.supportsBackgroundAndTask !== true) {
        ctx.report({
          code: "unsupported_capability",
          path: [...entry.path, "background"],
          model,
          message: `\`background\` is supported only on models that declare native alpha transparency (such as "gemini-nano-banana-3"), not "${model}".`,
          meta: { value: background, source: GENERATE_CONTENT_API_DOCS_URL },
        });
      } else if (!(GEMINI_IMAGE_BACKGROUNDS as readonly string[]).includes(String(background))) {
        ctx.report({
          code: "invalid_enum_value",
          path: [...entry.path, "background"],
          model,
          message: `\`background\` must be one of ${GEMINI_IMAGE_BACKGROUNDS.join(", ")}; got ${JSON.stringify(background)}.`,
          meta: {
            value: background,
            allowed: [...GEMINI_IMAGE_BACKGROUNDS],
            source: GENERATE_CONTENT_API_DOCS_URL,
          },
        });
      } else if (background === "TRANSPARENT") {
        const rfImage = (params.generationConfig?.responseFormat as Record<string, unknown> | undefined)?.["image"] as
          | Record<string, unknown>
          | undefined;
        const mimeType = entry.value["mimeType"] ?? rfImage?.["mimeType"];
        if (mimeType === "image/jpeg" || mimeType === "IMAGE_JPEG") {
          ctx.report({
            code: "invalid_shape",
            path: [...entry.path, "background"],
            model,
            message: `\`background: "TRANSPARENT"\` cannot be combined with JPEG output (${JSON.stringify(mimeType)}); omit \`mimeType\` or request PNG.`,
            meta: {
              background,
              mimeType,
              source: GENERATE_CONTENT_API_DOCS_URL,
            },
          });
        }
      }
    }

    const task = entry.value["task"];
    if (task != null) {
      if (rule.supportsBackgroundAndTask !== true) {
        ctx.report({
          code: "unsupported_capability",
          path: [...entry.path, "task"],
          model,
          message: `\`task\` is supported only on models that declare explicit image tasks (such as "gemini-nano-banana-3"), not "${model}".`,
          meta: { value: task, source: GENERATE_CONTENT_API_DOCS_URL },
        });
      } else if (!(GEMINI_IMAGE_TASKS as readonly string[]).includes(String(task))) {
        ctx.report({
          code: "invalid_enum_value",
          path: [...entry.path, "task"],
          model,
          message: `\`task\` must be one of ${GEMINI_IMAGE_TASKS.join(", ")}; got ${JSON.stringify(task)}.`,
          meta: {
            value: task,
            allowed: [...GEMINI_IMAGE_TASKS],
            source: GENERATE_CONTENT_API_DOCS_URL,
          },
        });
      } else if (task === "UPSCALE") {
        const rfImage = (params.generationConfig?.responseFormat as Record<string, unknown> | undefined)?.["image"] as
          | Record<string, unknown>
          | undefined;
        if (entry.value["aspectRatio"] != null || rfImage?.["aspectRatio"] != null) {
          ctx.report({
            code: "invalid_shape",
            path: [...entry.path, "task"],
            model,
            message:
              'Direct upsampling (`task: "UPSCALE"`) preserves each input image\'s aspect ratio; setting `aspectRatio` returns 400 INVALID_ARGUMENT.',
            meta: { task, source: GEMINI_IMAGE_GENERATION_DOCS_URL },
          });
        }
        for (let i = 0; i < params.contents.length; i++) {
          const turn = params.contents[i]!;
          if (turn.role !== undefined && turn.role !== "user") continue;
          for (let j = 0; j < turn.parts.length; j++) {
            const part = turn.parts[j]!;
            if (typeof part.text === "string" && part.text.length > 0) {
              ctx.report({
                code: "invalid_shape",
                path: ["contents", i, "parts", j, "text"],
                model,
                message:
                  'Direct upsampling (`task: "UPSCALE"`) requires image-only input; including user text returns 400 INVALID_ARGUMENT.',
                meta: { task, source: GEMINI_IMAGE_GENERATION_DOCS_URL },
              });
            }
          }
        }
      }
    }
  }
}

/**
 * Validates `Part.imageMetadata.referenceType` enum values and the hard-mask
 * requirement that `MASK` parts must be `image/png` (image/jpeg returns 400).
 */
function checkImageMetadata(
  params: GenerateContentBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const model = params.model;
  for (let i = 0; i < params.contents.length; i++) {
    const turn = params.contents[i]!;
    for (let j = 0; j < turn.parts.length; j++) {
      const part = turn.parts[j]!;
      const refType = part.imageMetadata?.referenceType;
      if (refType == null) continue;
      if (!(GEMINI_IMAGE_REFERENCE_TYPES as readonly string[]).includes(String(refType))) {
        ctx.report({
          code: "invalid_enum_value",
          path: ["contents", i, "parts", j, "imageMetadata", "referenceType"],
          model,
          message: `\`imageMetadata.referenceType\` must be one of ${GEMINI_IMAGE_REFERENCE_TYPES.join(", ")}; got ${JSON.stringify(refType)}.`,
          meta: {
            value: refType,
            allowed: [...GEMINI_IMAGE_REFERENCE_TYPES],
            source: GENERATE_CONTENT_API_DOCS_URL,
          },
        });
        continue;
      }
      if (refType === "MASK") {
        const mimeType = part.inlineData?.mimeType ?? part.fileData?.mimeType;
        if (mimeType !== undefined && mimeType.toLowerCase() !== "image/png") {
          ctx.report({
            code: "invalid_shape",
            path: ["contents", i, "parts", j, "imageMetadata", "referenceType"],
            model,
            message: `Hard mask-based editing requires \`image/png\` for \`MASK\` parts; got ${JSON.stringify(mimeType)} (returns 400 INVALID_ARGUMENT).`,
            meta: {
              referenceType: refType,
              mimeType,
              source: GEMINI_IMAGE_GENERATION_DOCS_URL,
            },
          });
        }
      }
    }
  }
}

/**
 * Speech generation on the WIDE surface: the one rule that is this endpoint's
 * alone (a `speechConfig` on a model that cannot emit audio), plus the shared
 * battery from ./tts-checks that `google.tts` runs identically.
 *
 * The S7–S11 checks arrived with `google.tts` and this surface gets them free,
 * which is the point of the shared module: `responseFormat.audio` is reachable
 * from a plain `generateContent` body too.
 */
function checkSpeechGeneration(
  params: GenerateContentBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const model = params.model;
  const id = stripModelsPrefix(model);
  const isTts = isGeminiTtsModel(id);
  const speechConfig = params.generationConfig?.speechConfig;

  // S1.
  if (isTts && info !== undefined) {
    checkAudioModalityRequested(
      requestedModalities(params),
      ["generationConfig", "responseModalities"],
      model,
      ctx,
    );
  }

  // S7–S10. Reachable without a speechConfig at all, so it runs first.
  checkAudioResponseFormat(
    params.generationConfig?.responseFormat?.audio,
    ["generationConfig", "responseFormat", "audio"],
    model,
    ctx,
  );

  if (speechConfig == null) return;

  if (info !== undefined && !info.modalities.output.includes("audio")) {
    ctx.report({
      code: "unsupported_capability",
      path: ["generationConfig", "speechConfig"],
      model,
      message: `"${model}" does not generate audio, so \`generationConfig.speechConfig\` is rejected; its output modalities are ${info.modalities.output.join(", ")}.`,
      meta: {
        outputModalities: [...info.modalities.output],
        source: GENERATE_CONTENT_API_DOCS_URL,
      },
    });
    return;
  }

  // S3–S5 + S11.
  checkSpeechConfig(speechConfig, ["generationConfig", "speechConfig"], model, isTts, ctx);
}

function checkPartMedia(
  part: GooglePart,
  path: Array<string | number>,
  params: GenerateContentBody,
  info: ModelInfo | undefined,
  rules: Partial<Record<RuledKind, MediaRule>>,
  ctx: PipelineContext,
): void {
  const inline = part.inlineData;
  const mimeType = inline?.mimeType ?? part.fileData?.mimeType;
  if (mimeType === undefined) return;
  const kind = mediaKindOf(mimeType);
  if (kind === undefined) return;
  const model = params.model;

  // Headline check: media kind vs the model's input modalities (catches e.g.
  // video sent to a text+image-only model).
  if (info !== undefined && !info.modalities.input.includes(kind)) {
    ctx.report({
      code: "unsupported_capability",
      path,
      model,
      message: `"${model}" does not accept ${kind} input ("${mimeType}"); its input modalities are ${info.modalities.input.join(", ")}.`,
      meta: { mimeType, kind, inputModalities: [...info.modalities.input] },
    });
    return;
  }

  if (kind === "pdf") {
    // PDFs carry no MediaRule (no formats/dimensions/duration) — only the
    // stricter inline byte cap. The cap is on request payload size, which
    // carries base64, so the encoded length is the right measure.
    if (inline !== undefined && inline.data.length > INLINE_PDF_MAX_BYTES) {
      ctx.report({
        code: "media_too_large",
        path,
        model,
        message: `inline pdf is ${inline.data.length} bytes encoded; "${model}" caps inline PDFs at ${INLINE_PDF_MAX_BYTES} bytes (use the Files API instead).`,
        meta: { bytes: inline.data.length, limit: INLINE_PDF_MAX_BYTES, source: "https://ai.google.dev/gemini-api/docs/files" },
      });
    }
    return;
  }

  const rule = rules[kind];
  if (rule === undefined) return;
  const source = GOOGLE_MEDIA_DOC_URLS[kind];
  const declaration = findMediaDeclaration(ctx.options.media, path);

  let sniffed: SniffedImage | undefined;
  if (inline !== undefined && kind === "image") {
    const bytes = toBytes(inline.data);
    if (bytes !== undefined) sniffed = sniffImage(bytes);
  }

  // Format by declared MIME, only when sniffing did not identify the real
  // format (sniffed truth overrides the label; reportMediaIssues covers it).
  const mimeFormat = formatOfMime(mimeType);
  if (
    sniffed === undefined &&
    mimeFormat !== undefined &&
    rule.formats !== undefined &&
    !rule.formats.includes(mimeFormat)
  ) {
    ctx.report({
      code: "media_unsupported_format",
      path,
      model,
      message: `${kind} format "${mimeFormat}" is not supported by "${model}"; supported formats: ${rule.formats.join(", ")}.`,
      meta: { format: mimeFormat, allowed: [...rule.formats], source },
    });
  }

  reportMediaIssues(ctx, {
    kind,
    // The inline byte cap only applies to inlineData; Files-API-hosted media
    // (fileData) may be up to 2GB, so declared bytes must not trip it.
    rule: inline === undefined ? { ...rule, maxBytes: undefined } : rule,
    path,
    model,
    sniffed,
    declaration,
    source,
    ...(inline !== undefined && { encodedBytes: inline.data.length }),
  });
}

function checkMedia(params: GenerateContentBody, info: ModelInfo | undefined, ctx: PipelineContext): void {
  const rules = mediaRulesFor(params.model);
  // "…videos up to 1 hour long at default media resolution or 3 hours long
  // at low media resolution" — GOOGLE_MEDIA_DOC_URLS.video. Scale the video
  // cap 3x when the request opts into low resolution.
  const video = rules.video;
  if (
    video?.maxDurationSeconds !== undefined &&
    params.generationConfig?.mediaResolution === "MEDIA_RESOLUTION_LOW"
  ) {
    rules.video = { ...video, maxDurationSeconds: video.maxDurationSeconds * 3 };
  }
  params.contents.forEach((content, i) => {
    content.parts.forEach((part, j) => {
      checkPartMedia(part, ["contents", i, "parts", j], params, info, rules, ctx);
    });
  });
}

/**
 * `displayName` on inlineData/fileData is a Vertex AI-only field — the
 * generativelanguage wire schema is exactly {mimeType, data} / {fileUri,
 * mimeType}, and the API rejects unknown fields with a 400. Top-level
 * unknown-key detection does not reach nested parts, so warn here.
 */
function checkVertexOnlyFields(
  params: GenerateContentBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  params.contents.forEach((content, i) => {
    content.parts.forEach((part, j) => {
      const record = part as unknown as Record<string, Record<string, unknown> | undefined>;
      for (const key of ["inlineData", "fileData"] as const) {
        if (record[key]?.["displayName"] !== undefined) {
          ctx.report({
            code: "unknown_param",
            path: ["contents", i, "parts", j, key, "displayName"],
            model: params.model,
            message: `\`${key}.displayName\` is a Vertex AI-only field; the Gemini API (generativelanguage) rejects unknown fields with a 400 — remove it.`,
          });
        }
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Estimation
// ---------------------------------------------------------------------------

function estimate(params: GenerateContentBody, info: ModelInfo | undefined, ctx: PipelineContext) {
  // The per-part level wins over the request-level one, which is what Gemini
  // documents: `Part.mediaResolution` overrides `generationConfig.mediaResolution`.
  const requestLevel = params.generationConfig?.mediaResolution;
  let inputTokens = 0;

  const countContent = (content: GoogleContent): void => {
    inputTokens += PER_MESSAGE_TOKEN_OVERHEAD;
    for (const part of content.parts) {
      if (part.text !== undefined) inputTokens += ctx.tokenizer.count(part.text);
      const mimeType = part.inlineData?.mimeType ?? part.fileData?.mimeType;
      if (mimeType !== undefined && mediaKindOf(mimeType) === "image") {
        inputTokens += imageTokensFor(params.model, part.mediaResolution?.level ?? requestLevel);
      }
      if (part.functionCall !== undefined) {
        inputTokens += estimateToolDefinitionTokens(ctx.tokenizer, part.functionCall);
      }
      if (part.functionResponse !== undefined) {
        inputTokens += estimateToolDefinitionTokens(ctx.tokenizer, part.functionResponse);
      }
    }
  };

  for (const content of params.contents) countContent(content);
  if (params.systemInstruction !== undefined) countContent(params.systemInstruction);
  for (const tool of params.tools ?? []) {
    inputTokens += estimateToolDefinitionTokens(ctx.tokenizer, tool);
  }

  // Worst case: the model produces the full requested/possible output.
  const outputTokens = params.generationConfig?.maxOutputTokens ?? info?.limit.output ?? 0;
  const billedInput = info?.id === "gemini-4-neon"
    ? neonBillableInputTokens(inputTokens, outputTokens)
    : inputTokens;
  const costUSD = computeCostUSD(info?.cost, { inputTokens: billedInput, outputTokens });
  return costUSD === undefined ? { inputTokens } : { inputTokens, costUSD };
}

// ---------------------------------------------------------------------------
// Finalize: wire body (model stripped — it lives in the URL) + .toSdk(target)
// + .request + .toApi(provider)
// ---------------------------------------------------------------------------

export const GENERATE_CONTENT_BASE_URL = GOOGLE_MODELS_BASE_URL;

/**
 * Endpoint URL for a model id. Accepts both the bare id ("gemini-2.5-flash")
 * and the REST-documented "models/gemini-2.5-flash" form users copy from
 * listModels — both yield the same URL.
 */
export function generateContentUrl(model: string): string {
  return googleModelUrl(model, "generateContent");
}

/**
 * The shaping itself lives in `core/translate/sdk-shapes.ts` because a
 * retargeted `.toApi("google")` result must offer the *same* `toSdk("google")`
 * — and the retarget engine is forbidden from importing `src/providers/**`.
 * Sharing the function is what stops the two from drifting.
 * (`store` has no @google/genai config equivalent; it rides only in the wire body.)
 */
function buildSdkParams(model: string, body: Omit<GenerateContentBody, "model">): Record<string, unknown> {
  return geminiSdkParams(model, body);
}

/**
 * The SDK targets this endpoint declares: `@google/genai`'s
 * `ai.models.generateContent()`, whose params re-nest the wire body into
 * `{ model, contents, config }` (see `buildSdkParams`).
 */
export type ChatSdkTargets<T extends GenerateContentBody = GenerateContentBody> = {
  google: () => GenerateContentSdkParams<T>;
  "ai-sdk": () => AiSdkChatResult;
};

/**
 * `.toApi(provider)` for `google.chat`.
 *
 * The spec's `Body` is the *unstripped* params so `modelId` can read `model`
 * off it; `withModelId` then drops it again, because Gemini puts the model id
 * in the URL path (`models/{id}:generateContent`) and a `model` key on the
 * body would break the "enumerable properties are exactly the wire body"
 * invariant. The endpoint table interpolates the target's spelling into the
 * URL instead.
 *
 * One decoder, because the only same-dialect target in the generated data is
 * google-vertex — factory-configured, and therefore out of the one-argument
 * union — so every reachable edge (openrouter, vercel) crosses into the
 * OpenAI chat-completions dialect.
 */
const retargetGenerateContent = createToApi<GenerateContentBody, ChatIR>({
  from: "gemini",
  endpoint: "google.chat",
  modelId: (params) => stripModelsPrefix(params.model),
  availability,
  withModelId: ({ model: _model, ...body }) => body,
  encode: encodeGemini,
  decoders: { "openai-chat": decodeOpenAIChat },
  // Layers 1 + 3 against the TARGET (design-types §4.4).
  targetValidation: targetValidationFor,
});

/** `.toSdk("ai-sdk")`: the same encoder, decoded to `generateText` options. */
const toAiSdk = createAiSdkChat<GenerateContentBody>({
  endpoint: "google.chat",
  provider: "google",
  encode: encodeGemini,
});

function finalize(params: GenerateContentBody): unknown {
  const { model, ...body } = params;
  const request: RequestMeta = {
    url: generateContentUrl(model),
    method: "POST",
    headers: JSON_HEADERS,
  };
  return toValidated(body, request, {
    sdk: {
      google: () => buildSdkParams(model, body),
      // The AI SDK target needs the model id back on the body, because the
      // encoder reads it off there; it never reaches the emitted options.
      "ai-sdk": () => toAiSdk({ model, ...body }),
    },
    // A fresh object, not the caller's `params`: `.toApi` is called later, and
    // must not observe mutations the caller makes to their own literal after
    // validating — the same reason `finalize` copies everywhere else.
    api: retargetGenerateContent({ model, ...body }),
  });
}

const validator = createValidator<GenerateContentBody, unknown>({
  endpoint: "google.chat",
  schema: generateContentSchema,
  modelId: (params) => stripModelsPrefix(params.model),
  catalog: chatModels,
  constraints: chatConstraints,
  familyRules: chatFamilyRules,
  checks: [
    checkCapabilities,
    checkGenerationConfigRanges,
    checkNeonConfig,
    checkResponseModalities,
    checkImageGeneration,
    checkImageMetadata,
    checkSpeechGeneration,
    checkMedia,
    checkVertexOnlyFields,
  ],
  estimate,
  promptPath: ["contents"],
  finalize,
});

// ---------------------------------------------------------------------------
// Per-model narrowing (Tier A)
//
// This endpoint had NO per-model constraint table at all (`chatConstraints` is
// `{}`), while four run-time checks narrow it per model: checkResponseModalities,
// checkImageGeneration, checkSpeechGeneration and checkCapabilities. Every arm
// below restates one of those four, keyed off the same source the check reads —
// the generated catalog, GEMINI_IMAGE_MODEL_RULES, or SUPPORTED_BUILTIN_TOOLS —
// so no hand-copied id list exists to drift, and `chat.test.ts` pins the
// resolved unions so a `bun run codegen` that flips a flag surfaces as a test
// diff.
//
// `generationConfig` is a NESTED object, which is the mechanically interesting
// part: the refusals have to be spelled `?: never` rather than omitted, or the
// intersection the callable performs re-admits every excess key below the top
// level. (Same finding as `openai.realtimeSession`'s transcription arms.)
//
// The honest ceiling, stated once: a caller who hoists
// `const generationConfig: GoogleGenerationConfig = {…}` and passes the
// variable gets the wide type back. Arms narrow the call site, not the world.
// ---------------------------------------------------------------------------

/** The generated catalog itself — `chatModels` is annotated, so its literals are gone. */
type GoogleCatalog = typeof googleCatalogModels;

/** Both wire spellings of one catalog modality, and only the ones the wire has. */
type ModalitySpellings<O extends string> = Extract<
  GoogleModality,
  Uppercase<O> | Capitalize<O>
>;

/**
 * The `responseModalities` vocabulary one model actually serves.
 *
 * `MODALITY_UNSPECIFIED` rides on every arm because `checkResponseModalities`
 * maps it to nothing and passes it: refusing it here would be an error the
 * validator does not raise. A model whose only output modality has no wire
 * spelling at all (video) keeps the full union rather than collapsing to
 * `never`, for the same reason.
 */
type OutputModalityOf<M extends string> = M extends keyof GoogleCatalog
  ? [ModalitySpellings<GoogleCatalog[M]["modalities"]["output"][number]>] extends [never]
    ? GoogleModality
    : ModalitySpellings<GoogleCatalog[M]["modalities"]["output"][number]> | "MODALITY_UNSPECIFIED"
  : GoogleModality;

type ImageRules = typeof GEMINI_IMAGE_MODEL_RULES;
type AspectRatioEnumNames = typeof GEMINI_IMAGE_ASPECT_RATIO_ENUM_NAMES;
type ImageSizeEnumNames = typeof GEMINI_IMAGE_SIZE_ENUM_NAMES;

/** A ratio plus its proto-JSON enum name — exactly what `allowedSpellings` accepts. */
type AspectRatioSpelling<R extends string> =
  | R
  | (R extends keyof AspectRatioEnumNames ? AspectRatioEnumNames[R] : never);

/** A size plus its proto-JSON enum name. */
type ImageSizeSpelling<S extends string> =
  | S
  | (S extends keyof ImageSizeEnumNames ? ImageSizeEnumNames[S] : never);

/**
 * `imageConfig` for one model, from the guide's own resolution table.
 *
 * A model with no `imageSizes` row has a single fixed output resolution and
 * takes no `imageSize` at all — `never`, which is what `checkImageGeneration`
 * reports for it. A model not in the table keeps the wide config.
 */
type ImageConfigOf<M extends string> = M extends keyof ImageRules
  ? Omit<GoogleImageConfig, "aspectRatio" | "imageSize" | "background" | "task"> & {
      aspectRatio?: AspectRatioSpelling<ImageRules[M]["aspectRatios"][number]>;
      imageSize?: ImageRules[M] extends { imageSizes: infer S extends readonly string[] }
        ? ImageSizeSpelling<S[number]>
        : never;
      background?: ImageRules[M] extends { supportsBackgroundAndTask: true }
        ? GoogleImageConfig["background"]
        : never;
      task?: ImageRules[M] extends { supportsBackgroundAndTask: true }
        ? GoogleImageConfig["task"]
        : never;
    }
  : GoogleImageConfig;

/** `generationConfig` with its five per-model fields replaced for one model id. */
type NarrowedGenerationConfig<M extends string> = Omit<
  GoogleGenerationConfig,
  "temperature" | "thinkingConfig" | "responseModalities" | "imageConfig" | "speechConfig"
> & {
  temperature?: M extends ModelsWhereFalse<GoogleCatalog, "temperature"> ? never : number;
  thinkingConfig?: M extends ModelsWhereFalse<GoogleCatalog, "reasoning">
    ? never
    : GoogleThinkingConfig;
  responseModalities?: Array<OutputModalityOf<M>>;
  imageConfig?: ImageConfigOf<M>;
  speechConfig?: "AUDIO" extends OutputModalityOf<M> ? GoogleSpeechConfig : never;
};

type BuiltinTools = typeof SUPPORTED_BUILTIN_TOOLS;

/** One `tools[]` entry that may set only the keys `K`; every other tool key is `?: never`. */
type BuiltinToolEntry<K extends keyof GoogleTool> = Pick<GoogleTool, K> & {
  [P in Exclude<keyof GoogleTool, K>]?: never;
};

/**
 * `tools` for one model: the built-in tools its page admits when it has a
 * SUPPORTED_BUILTIN_TOOLS row; on any other `toolCall: false` row every tool
 * but `functionDeclarations` (the runtime gate's exact scope); and the wide
 * array everywhere else.
 */
type ToolsOf<M extends string> = M extends keyof BuiltinTools
  ? Array<BuiltinToolEntry<BuiltinTools[M]["tools"][number]>>
  : M extends ModelsWhereFalse<GoogleCatalog, "toolCall">
    ? Array<Omit<GoogleTool, "functionDeclarations"> & { functionDeclarations?: never }>
    : GenerateContentBody["tools"];

/** `GenerateContentBody` narrowed to one model id. */
export type GenerateContentArm<M extends string> = Omit<
  GenerateContentBody,
  "model" | "tools" | "generationConfig"
> & {
  model: M;
  tools?: ToolsOf<M>;
  generationConfig?: NarrowedGenerationConfig<M>;
};

/** Registry-instantiable form of this endpoint's generic result. */
export interface GoogleChatResultKind extends ValidatorResultKind {
  // `& GenerateContentArm<…>` keeps the composition idiom compiling — the same
  // one-line mitigation `AnthropicChatResultKind` carries, for the same reason.
  readonly output: this["input"] extends GenerateContentBody
    ? Validated<
        Omit<this["input"] & GenerateContentArm<this["input"]["model"] & string>, "model">,
        ChatSdkTargets<this["input"]>,
        GoogleAvailability,
        this["input"]["model"] & string
      >
    : never;
}

/**
 * Validates raw wire params for Gemini `models.{model}:generateContent`.
 *
 * The returned object's enumerable props are the exact fetch JSON body —
 * `model` is stripped, because on the wire it lives only in the URL
 * (`.request.url` already has it interpolated). `.toSdk("google")` re-shapes
 * the body for `@google/genai`'s `ai.models.generateContent()`, and
 * `.toApi(provider)` offers exactly the providers the models.dev catalog says
 * serve this model. Auth is your job: add an `x-goog-api-key` header (or
 * `?key=`) when fetching.
 *
 * ```ts
 * const params = google.chat({ model: "gemini-2.5-flash", contents: [...] });
 * await fetch(params.request.url, {
 *   method: params.request.method,
 *   headers: { ...params.request.headers, "x-goog-api-key": process.env.GEMINI_API_KEY! },
 *   body: JSON.stringify(params),
 * });
 * ```
 */
export const chat = validator as unknown as {
  <M extends GenerateContentBody["model"], T extends GenerateContentArm<M>>(
    params: T & { model: M } & ExactKeys<T, GenerateContentBody>,
    options?: ValidateOptions<T>,
  ): Validated<
    Omit<T, "model">,
    ChatSdkTargets<T & { model: M }>,
    GoogleAvailability,
    M & string
  >;
  safe<M extends GenerateContentBody["model"], T extends GenerateContentArm<M>>(
    params: T & { model: M } & ExactKeys<T, GenerateContentBody>,
    options?: ValidateOptions<T>,
  ): ValidateResult<
    Validated<Omit<T, "model">, ChatSdkTargets<T & { model: M }>, GoogleAvailability, M & string>
  >;
  constraintsFor(modelId: string): EndpointConstraints[];
} & ValidatorResultKindCarrier<GoogleChatResultKind> & ValidatorProviderCarrier<"google">;
