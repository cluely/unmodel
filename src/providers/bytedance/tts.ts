/**
 * BytePlus ModelArk audio generation (Seed Audio 1.5) —
 * POST https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations
 *
 * Wire notes (verified against
 * https://docs.byteplus.com/docs/en/modelark/generate-audio-api.md and
 * https://docs.byteplus.com/docs/en/modelark/model-pricing.md on 2026-12-04):
 * - Synchronous JSON endpoint: returns `{ id, model, created, content: { audios,
 *   subtitles?, subtitles_source?, video_url? }, output_format, audio_config,
 *   dubbing_config?, usage: { duration_ms, final_duration_ms }, error? }`.
 *   Pass the response to {@link checkTts} to surface in-band errors, empty
 *   audio, and `usage.duration_ms`-based cost.
 * - One route serves four mutually exclusive tasks selected by `content`:
 *   1. Text-to-audio: `[text]`.
 *   2. Multimodal reference-to-audio: `text` + up to 6 `reference_audio`, OR
 *      0–1 `reference_image` (cannot combine with audio or video), OR 0–1
 *      `reference_video`.
 *   3. Audio track separation: `text` + 1 `separate_audio`.
 *   4. Video translation & dubbing: 1 `dubbing_video` alone + `dubbing_config`.
 * - `audio_config.sample_rate`: `ogg_opus` only supports `48000`; `wav`/`mp3`/
 *   `pcm` accept `8000 | 16000 | 24000 | 32000 | 44100 | 48000` (default 44100).
 * - `audio_config.{loudness_rate, pitch_rate, speech_rate}` are not supported
 *   for video dubbing or audio track separation tasks.
 * - Auth is `Authorization: Bearer <ARK_API_KEY>` — unmodel never touches keys.
 */

import { z } from "zod";
import { createValidator, type PipelineContext } from "../../core/pipeline";
import { JSON_HEADERS, toValidated, type ExactKeys, type Validated } from "../../core/request";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";
import type { FutureModelId, ModelInfo } from "../../core/catalog-types";
import type { EndpointConstraints } from "../../core/constraint-types";
import type { Issue } from "../../core/issues";
import type { ResponseReport } from "../../core/report";
import { audioModels } from "./models";
import {
  AUDIO_API_SOURCE,
  AUDIO_CONTENT_ROLES,
  AUDIO_DIALOGUE_ENHANCEMENT,
  AUDIO_DUBBING_LANGUAGES,
  AUDIO_IMAGE_INPUT_RULE,
  AUDIO_INCLUDE_ARTIFACTS,
  AUDIO_LOUDNESS_RANGE,
  AUDIO_MAX_GLOSSARY_TERMS,
  AUDIO_MAX_REFERENCE_AUDIO,
  AUDIO_OUTPUT_FORMATS,
  AUDIO_PITCH_RANGE,
  AUDIO_SAMPLE_RATES,
  AUDIO_SPEECH_RATE_RANGE,
  AUDIO_TEXT_MAX_CHARACTERS,
  audioConstraints,
} from "./constraints";
import { arkBaseUrl, checkInlineImage, type ArkRegion } from "./shared";
import { audioCostUSD, type SeedAudioTaskKind } from "./pricing";

/** Audio generation URL for a ModelArk region (default AP). */
export function contentGenerationsUrl(region: ArkRegion = "ap-southeast-1"): string {
  return `${arkBaseUrl(region)}/contents/generations`;
}

export const CONTENT_GENERATIONS_URL = contentGenerationsUrl();

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

export type ArkAudioOutputFormat = (typeof AUDIO_OUTPUT_FORMATS)[number];
export type ArkAudioSampleRate = (typeof AUDIO_SAMPLE_RATES)[number];
export type ArkAudioContentRole = (typeof AUDIO_CONTENT_ROLES)[number];
export type ArkAudioIncludeArtifact = (typeof AUDIO_INCLUDE_ARTIFACTS)[number];
export type ArkDubbingLanguage = (typeof AUDIO_DUBBING_LANGUAGES)[number];
export type ArkDialogueEnhancement = (typeof AUDIO_DIALOGUE_ENHANCEMENT)[number];

export interface ArkAudioTextContent {
  type: "text";
  /** Text prompt or script to synthesize (auto-truncated past 10,000 characters). */
  text: string;
}

export interface ArkAudioInputContent {
  type: "audio_url";
  /** Public HTTPS URL or `data:audio/<fmt>;base64,…`. */
  audio_url: { url: string };
  role: "reference_audio" | "separate_audio";
}

export interface ArkAudioImageInputContent {
  type: "image_url";
  /** Public HTTPS URL or `data:image/<fmt>;base64,…` (≤ 10 MB). */
  image_url: { url: string };
  role: "reference_image";
}

export interface ArkAudioVideoInputContent {
  type: "video_url";
  /** Public HTTPS URL or `data:video/<fmt>;base64,…`. */
  video_url: { url: string };
  role: "reference_video" | "dubbing_video";
}

export type ArkAudioGenerationContent =
  | ArkAudioTextContent
  | ArkAudioInputContent
  | ArkAudioImageInputContent
  | ArkAudioVideoInputContent;

export interface ArkAudioConfig {
  /** Volume adjustment percentage in `[-50, 100]`, default 0. Not for dubbing/separation. */
  loudness_rate?: number;
  /** Pitch adjustment in semitones in `[-12, 12]`, default 0. Not for dubbing/separation. */
  pitch_rate?: number;
  /** Sample rate in Hz; `ogg_opus` supports `48000` only. Default 44100. */
  sample_rate?: ArkAudioSampleRate;
  /** Speech rate percentage in `[-50, 100]`, default 0. Not for dubbing/separation. */
  speech_rate?: number;
}

export interface ArkCustomSubtitle {
  format: "srt";
  url: string;
}

export interface ArkDubbingGlossary {
  source: string;
  target?: string;
}

export interface ArkDubbingConfig {
  /** Required target language (one of the 30 documented languages). */
  target_language: ArkDubbingLanguage;
  /** External SRT subtitle track; mutually exclusive with `glossaries`. */
  custom_subtitle?: ArkCustomSubtitle;
  /** Dialogue enhancement strength. Default `"off"`. */
  dialogue_enhancement?: ArkDialogueEnhancement;
  /** Terminology table (≤ 20 word pairs); mutually exclusive with `custom_subtitle`. */
  glossaries?: ArkDubbingGlossary[];
}

/** BytePlus Seed Audio 1.5 (`POST /api/v3/contents/generations`). */
export interface SeedAudio15Body {
  model: "dola-seed-audio-1-5-261128";
  content: ArkAudioGenerationContent[];
  audio_config?: ArkAudioConfig;
  dubbing_config?: ArkDubbingConfig;
  include?: ArkAudioIncludeArtifact[];
  /** Output audio format. Default `"wav"`. */
  output_format?: ArkAudioOutputFormat;
  /** Invisible audio watermark. Default false. */
  watermark?: boolean;
}

/** Escape hatch for ids unmodel has no arm for (future models, `ep-…` endpoints). */
export interface UnknownAudioModelBody<Model extends string> {
  model: FutureModelId<Model, keyof AudioBodyByModel>;
  content: unknown[];
  [key: string]: unknown;
}

/**
 * Closed over documented audio models by default. Supply a future model or
 * endpoint id to opt into the loose arm: `ContentGenerationsBody<"ep-…">`.
 */
export type ContentGenerationsBody<FutureModel extends string = never> =
  | SeedAudio15Body
  | UnknownAudioModelBody<FutureModel>;

export interface AudioBodyByModel {
  "dola-seed-audio-1-5-261128": SeedAudio15Body;
}

type AudioArm<M extends string> = M extends keyof AudioBodyByModel
  ? AudioBodyByModel[M]
  : UnknownAudioModelBody<M>;

type AnyContentGenerationsBody = ContentGenerationsBody<string>;
type AudioModelInput = keyof AudioBodyByModel | (string & {});

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const urlObjectSchema = z.looseObject({ url: z.string().min(1) });

const audioContentItemSchema = z.looseObject({
  type: z.string(),
  text: z.string().optional(),
  audio_url: urlObjectSchema.optional(),
  image_url: urlObjectSchema.optional(),
  video_url: urlObjectSchema.optional(),
  role: z.string().optional(),
});

const audioConfigSchema = z.looseObject({
  loudness_rate: z.number().int().min(AUDIO_LOUDNESS_RANGE.min).max(AUDIO_LOUDNESS_RANGE.max).optional(),
  pitch_rate: z.number().int().min(AUDIO_PITCH_RANGE.min).max(AUDIO_PITCH_RANGE.max).optional(),
  sample_rate: z.number().int().optional(),
  speech_rate: z.number().int().min(AUDIO_SPEECH_RATE_RANGE.min).max(AUDIO_SPEECH_RATE_RANGE.max).optional(),
});

const customSubtitleSchema = z.looseObject({
  format: z.literal("srt"),
  url: z.string().min(1),
});

const glossarySchema = z.looseObject({
  source: z.string().min(1),
  target: z.string().optional(),
});

const dubbingConfigSchema = z.looseObject({
  target_language: z.enum(AUDIO_DUBBING_LANGUAGES),
  custom_subtitle: customSubtitleSchema.optional(),
  dialogue_enhancement: z.enum(AUDIO_DIALOGUE_ENHANCEMENT).optional(),
  glossaries: z.array(glossarySchema).max(AUDIO_MAX_GLOSSARY_TERMS).optional(),
});

const audioSchema = z.looseObject({
  model: z.string(),
  content: z.array(audioContentItemSchema).min(1, "content must contain at least one item"),
  audio_config: audioConfigSchema.optional(),
  dubbing_config: dubbingConfigSchema.optional(),
  include: z.array(z.string()).optional(),
  output_format: z.string().optional(),
  watermark: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

type AnyRecord = Record<string, unknown>;

const KNOWN_AUDIO_CONTENT_TYPES = ["text", "audio_url", "image_url", "video_url"] as const;

const ALLOWED_ROLES_BY_TYPE: Readonly<Record<string, readonly ArkAudioContentRole[]>> = {
  audio_url: ["reference_audio", "separate_audio"],
  image_url: ["reference_image"],
  video_url: ["reference_video", "dubbing_video"],
};

interface AudioContentTally {
  text: number;
  referenceAudio: number;
  separateAudio: number;
  referenceImage: number;
  referenceVideo: number;
  dubbingVideo: number;
}

function audioContentItems(params: AnyContentGenerationsBody): AnyRecord[] {
  const content = (params as AnyRecord)["content"];
  if (!Array.isArray(content)) return [];
  return content.filter((item): item is AnyRecord => typeof item === "object" && item !== null);
}

function tallyAudioContent(items: AnyRecord[]): AudioContentTally {
  const tally: AudioContentTally = {
    text: 0,
    referenceAudio: 0,
    separateAudio: 0,
    referenceImage: 0,
    referenceVideo: 0,
    dubbingVideo: 0,
  };
  for (const item of items) {
    const type = item["type"];
    const role = item["role"];
    if (type === "text") tally.text += 1;
    else if (type === "audio_url") {
      if (role === "separate_audio") tally.separateAudio += 1;
      else tally.referenceAudio += 1;
    } else if (type === "image_url") {
      tally.referenceImage += 1;
    } else if (type === "video_url") {
      if (role === "dubbing_video") tally.dubbingVideo += 1;
      else tally.referenceVideo += 1;
    }
  }
  return tally;
}

function checkAudioContent(
  params: AnyContentGenerationsBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const items = audioContentItems(params);
  const model = params.model;

  items.forEach((item, index) => {
    const type = item["type"];
    if (typeof type !== "string") return;
    if (!KNOWN_AUDIO_CONTENT_TYPES.includes(type as (typeof KNOWN_AUDIO_CONTENT_TYPES)[number])) {
      ctx.report({
        code: "unknown_param",
        path: ["content", index, "type"],
        model,
        message: `\`content[${index}].type\` "${type}" is not a content type unmodel knows for this endpoint (${KNOWN_AUDIO_CONTENT_TYPES.join(", ")}); it was passed through unvalidated.`,
        meta: { source: AUDIO_API_SOURCE },
      });
      return;
    }
    const companion = type === "text" ? "text" : type;
    if (item[companion] == null) {
      ctx.report({
        code: "invalid_shape",
        path: ["content", index, companion],
        model,
        message: `\`content[${index}]\` has type "${type}" but no \`${companion}\` payload.`,
        meta: { source: AUDIO_API_SOURCE },
      });
    }
    if (type === "text" && typeof item["text"] === "string" && item["text"].length > AUDIO_TEXT_MAX_CHARACTERS) {
      ctx.report({
        severity: "warning",
        code: "over_output_limit",
        path: ["content", index, "text"],
        model,
        message: `\`content[${index}].text\` is ${item["text"].length} characters; Seed Audio 1.5 auto-truncates text beyond ${AUDIO_TEXT_MAX_CHARACTERS} characters.`,
        meta: {
          limitCharacters: AUDIO_TEXT_MAX_CHARACTERS,
          actualCharacters: item["text"].length,
          source: AUDIO_API_SOURCE,
        },
      });
    }
    const role = item["role"];
    const allowedRoles = ALLOWED_ROLES_BY_TYPE[type];
    if (allowedRoles !== undefined) {
      if (typeof role !== "string" || role.length === 0) {
        ctx.report({
          code: "invalid_shape",
          path: ["content", index, "role"],
          model,
          message: `\`content[${index}].role\` is required for "${type}" items (${allowedRoles.map((r) => JSON.stringify(r)).join(" or ")}).`,
          meta: { allowed: [...allowedRoles], source: AUDIO_API_SOURCE },
        });
      } else if (!allowedRoles.includes(role as ArkAudioContentRole)) {
        ctx.report({
          code: "invalid_enum_value",
          path: ["content", index, "role"],
          model,
          message: `\`content[${index}].role\` for "${type}" must be one of ${allowedRoles.map((r) => JSON.stringify(r)).join(", ")}; got ${JSON.stringify(role)}.`,
          meta: { allowed: [...allowedRoles], value: role, source: AUDIO_API_SOURCE },
        });
      }
    } else if (typeof role === "string" && !AUDIO_CONTENT_ROLES.includes(role as ArkAudioContentRole)) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["content", index, "role"],
        model,
        message: `\`content[${index}].role\` must be one of ${AUDIO_CONTENT_ROLES.map((r) => JSON.stringify(r)).join(", ")}; got ${JSON.stringify(role)}.`,
        meta: { allowed: [...AUDIO_CONTENT_ROLES], value: role, source: AUDIO_API_SOURCE },
      });
    }
    if (type === "image_url") {
      const url = (item["image_url"] as AnyRecord | undefined)?.["url"];
      checkInlineImage(
        ctx,
        url,
        ["content", index, "image_url", "url"],
        model,
        AUDIO_IMAGE_INPUT_RULE,
        AUDIO_API_SOURCE,
      );
    }
  });

  if (info === undefined) return;
  const tally = tallyAudioContent(items);
  const record = params as AnyRecord;

  const isDubbing = tally.dubbingVideo > 0;
  const isSeparation = tally.separateAudio > 0;

  if (isDubbing && isSeparation) {
    ctx.report({
      code: "unsupported_capability",
      path: ["content"],
      model,
      message: "video dubbing (`dubbing_video`) and audio track separation (`separate_audio`) cannot be mixed in one request.",
      meta: { source: AUDIO_API_SOURCE },
    });
    return;
  }

  if (isDubbing) {
    if (tally.dubbingVideo > 1) {
      ctx.report({
        code: "unsupported_capability",
        path: ["content"],
        model,
        message: `video dubbing accepts at most 1 \`dubbing_video\` item; got ${tally.dubbingVideo}.`,
        meta: { count: tally.dubbingVideo, limit: 1, source: AUDIO_API_SOURCE },
      });
    }
    if (tally.text > 0 || tally.referenceAudio > 0 || tally.referenceImage > 0 || tally.referenceVideo > 0) {
      ctx.report({
        code: "unsupported_capability",
        path: ["content"],
        model,
        message: "video dubbing (`dubbing_video`) must be sent alone, without text, image, audio, or other video items.",
        meta: { source: AUDIO_API_SOURCE },
      });
    }
    if (record["dubbing_config"] == null) {
      ctx.report({
        code: "invalid_shape",
        path: ["dubbing_config"],
        model,
        message: "video dubbing (`dubbing_video`) requires `dubbing_config` with a `target_language`.",
        meta: { source: AUDIO_API_SOURCE },
      });
    }
    checkRateFieldsUnsupported(record, model, "video translation and dubbing", ctx);
    return;
  }

  if (isSeparation) {
    if (tally.text === 0) {
      ctx.report({
        code: "invalid_shape",
        path: ["content"],
        model,
        message: "audio track separation (`separate_audio`) requires a `text` prompt describing the tracks to separate.",
        meta: { source: AUDIO_API_SOURCE },
      });
    } else if (tally.text > 1) {
      ctx.report({
        code: "unsupported_capability",
        path: ["content"],
        model,
        message: `"${model}" accepts at most 1 \`text\` prompt; got ${tally.text}.`,
        meta: { count: tally.text, limit: 1, source: AUDIO_API_SOURCE },
      });
    }
    if (tally.separateAudio > 1) {
      ctx.report({
        code: "unsupported_capability",
        path: ["content"],
        model,
        message: `audio track separation accepts at most 1 \`separate_audio\` item; got ${tally.separateAudio}.`,
        meta: { count: tally.separateAudio, limit: 1, source: AUDIO_API_SOURCE },
      });
    }
    if (tally.referenceAudio > 0 || tally.referenceImage > 0 || tally.referenceVideo > 0) {
      ctx.report({
        code: "unsupported_capability",
        path: ["content"],
        model,
        message: "audio track separation (`separate_audio`) cannot be combined with reference audio, image, or video inputs.",
        meta: { source: AUDIO_API_SOURCE },
      });
    }
    if (record["dubbing_config"] != null) {
      ctx.report({
        code: "unsupported_param",
        path: ["dubbing_config"],
        model,
        message: "`dubbing_config` takes effect only for video translation and dubbing tasks (`dubbing_video`).",
        meta: { source: AUDIO_API_SOURCE },
      });
    }
    if (Array.isArray(record["include"]) && record["include"].length > 0) {
      ctx.report({
        code: "unsupported_param",
        path: ["include"],
        model,
        message: "`include` is not supported for audio track separation tasks.",
        meta: { source: AUDIO_API_SOURCE },
      });
    }
    checkRateFieldsUnsupported(record, model, "audio track separation", ctx);
    return;
  }

  // Text-to-audio / multimodal reference-to-audio
  if (tally.text === 0) {
    ctx.report({
      code: "invalid_shape",
      path: ["content"],
      model,
      message: "text-to-audio and multimodal reference-to-audio tasks require a `text` content item.",
      meta: { source: AUDIO_API_SOURCE },
    });
  } else if (tally.text > 1) {
    ctx.report({
      code: "unsupported_capability",
      path: ["content"],
      model,
      message: `"${model}" accepts at most 1 \`text\` prompt; got ${tally.text}.`,
      meta: { count: tally.text, limit: 1, source: AUDIO_API_SOURCE },
    });
  }
  if (tally.referenceAudio > AUDIO_MAX_REFERENCE_AUDIO) {
    ctx.report({
      code: "unsupported_capability",
      path: ["content"],
      model,
      message: `"${model}" accepts at most ${AUDIO_MAX_REFERENCE_AUDIO} reference audio clips; got ${tally.referenceAudio}.`,
      meta: { count: tally.referenceAudio, limit: AUDIO_MAX_REFERENCE_AUDIO, source: AUDIO_API_SOURCE },
    });
  }
  if (tally.referenceImage > 1) {
    ctx.report({
      code: "unsupported_capability",
      path: ["content"],
      model,
      message: `"${model}" accepts at most 1 reference image; got ${tally.referenceImage}.`,
      meta: { count: tally.referenceImage, limit: 1, source: AUDIO_API_SOURCE },
    });
  }
  if (tally.referenceVideo > 1) {
    ctx.report({
      code: "unsupported_capability",
      path: ["content"],
      model,
      message: `"${model}" accepts at most 1 reference video; got ${tally.referenceVideo}.`,
      meta: { count: tally.referenceVideo, limit: 1, source: AUDIO_API_SOURCE },
    });
  }
  if (tally.referenceImage > 0 && (tally.referenceAudio > 0 || tally.referenceVideo > 0)) {
    ctx.report({
      code: "unsupported_capability",
      path: ["content"],
      model,
      message: "reference images (`reference_image`) cannot be combined with reference audio or reference video inputs.",
      meta: { source: AUDIO_API_SOURCE },
    });
  }
  if (record["dubbing_config"] != null) {
    ctx.report({
      code: "unsupported_param",
      path: ["dubbing_config"],
      model,
      message: "`dubbing_config` takes effect only for video translation and dubbing tasks (`dubbing_video`).",
      meta: { source: AUDIO_API_SOURCE },
    });
  }
}

function checkRateFieldsUnsupported(
  record: AnyRecord,
  model: string,
  taskLabel: string,
  ctx: PipelineContext,
): void {
  const audioConfig = record["audio_config"];
  if (audioConfig == null || typeof audioConfig !== "object") return;
  const cfg = audioConfig as AnyRecord;
  for (const field of ["loudness_rate", "pitch_rate", "speech_rate"] as const) {
    if (cfg[field] !== undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["audio_config", field],
        model,
        message: `\`audio_config.${field}\` is not supported for ${taskLabel} tasks.`,
        meta: { source: AUDIO_API_SOURCE },
      });
    }
  }
}

function checkAudioConfig(
  params: AnyContentGenerationsBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const record = params as AnyRecord;
  const audioConfig = record["audio_config"];
  if (audioConfig == null || typeof audioConfig !== "object") return;
  const sampleRate = (audioConfig as AnyRecord)["sample_rate"];
  if (typeof sampleRate !== "number") return;

  const format = typeof record["output_format"] === "string" ? record["output_format"] : "wav";
  if (format === "ogg_opus") {
    if (sampleRate !== 48000) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["audio_config", "sample_rate"],
        model: params.model,
        message: `\`audio_config.sample_rate\` only supports 48000 when \`output_format\` is "ogg_opus"; got ${sampleRate}.`,
        meta: { allowed: [48000], value: sampleRate, source: AUDIO_API_SOURCE },
      });
    }
    return;
  }
  if (!(AUDIO_SAMPLE_RATES as readonly number[]).includes(sampleRate)) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["audio_config", "sample_rate"],
      model: params.model,
      message: `\`audio_config.sample_rate\` must be one of ${AUDIO_SAMPLE_RATES.join(", ")}; got ${sampleRate}.`,
      meta: { allowed: [...AUDIO_SAMPLE_RATES], value: sampleRate, source: AUDIO_API_SOURCE },
    });
  }
}

function checkDubbingConfig(
  params: AnyContentGenerationsBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const dubbing = (params as AnyRecord)["dubbing_config"];
  if (dubbing == null || typeof dubbing !== "object") return;
  const cfg = dubbing as AnyRecord;
  if (cfg["custom_subtitle"] != null && cfg["glossaries"] != null) {
    ctx.report({
      code: "unsupported_capability",
      path: ["dubbing_config", "glossaries"],
      model: params.model,
      message: "`dubbing_config.custom_subtitle` and `dubbing_config.glossaries` are mutually exclusive and cannot be specified together.",
      meta: { source: AUDIO_API_SOURCE },
    });
  }
}

function checkInclude(
  params: AnyContentGenerationsBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const include = (params as AnyRecord)["include"];
  if (!Array.isArray(include)) return;
  const tally = tallyAudioContent(audioContentItems(params));
  const isDubbing = tally.dubbingVideo > 0;
  const hasVideo = tally.dubbingVideo > 0 || tally.referenceVideo > 0;

  include.forEach((entry, index) => {
    if (typeof entry !== "string") return;
    if (!AUDIO_INCLUDE_ARTIFACTS.includes(entry as ArkAudioIncludeArtifact)) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["include", index],
        model: params.model,
        message: `\`include[${index}]\` must be one of ${AUDIO_INCLUDE_ARTIFACTS.map((v) => JSON.stringify(v)).join(", ")}; got ${JSON.stringify(entry)}.`,
        meta: { allowed: [...AUDIO_INCLUDE_ARTIFACTS], value: entry, source: AUDIO_API_SOURCE },
      });
      return;
    }
    if (info === undefined) return;
    if ((entry === "subtitles_source.srt" || entry === "subtitles_source.jsonl") && !isDubbing) {
      ctx.report({
        code: "unsupported_capability",
        path: ["include", index],
        model: params.model,
        message: `\`include\` value "${entry}" applies only to video translation and dubbing tasks (\`dubbing_video\`).`,
        meta: { value: entry, source: AUDIO_API_SOURCE },
      });
    }
    if (entry === "video_url" && !hasVideo) {
      ctx.report({
        code: "unsupported_capability",
        path: ["include", index],
        model: params.model,
        message: '`include` value "video_url" requires a video input (`reference_video` or `dubbing_video`).',
        meta: { value: entry, source: AUDIO_API_SOURCE },
      });
    }
  });
}

type BytedanceSdkTargets<B> = { bytedance: () => B };

function finalize(params: AnyContentGenerationsBody): unknown {
  const body = { ...params };
  return toValidated(
    body,
    {
      url: CONTENT_GENERATIONS_URL,
      method: "POST",
      headers: JSON_HEADERS,
    },
    {
      sdk: { bytedance: () => body },
    },
  );
}

const validator = createValidator<AnyContentGenerationsBody, unknown>({
  endpoint: "bytedance.tts",
  schema: audioSchema,
  modelId: (params) => params.model,
  catalog: audioModels,
  constraints: audioConstraints,
  checks: [checkAudioContent, checkAudioConfig, checkDubbingConfig, checkInclude],
  finalize,
});

/**
 * Validates wire params for BytePlus ModelArk
 * `POST /api/v3/contents/generations` (Seed Audio 1.5).
 *
 * Covers all four documented modes — text-to-audio, multimodal reference-to-audio,
 * audio track separation, and video translation & dubbing — and enforces task
 * exclusivity, `ogg_opus` 48 kHz sample-rate lock, and `dubbing_config` rules.
 */
export const tts = validator as unknown as {
  <M extends AudioModelInput, T extends AudioArm<M>>(
    params: T & AudioArm<M> & { model: M } & ExactKeys<T, AudioArm<M>>,
    options?: ValidateOptions<T>,
  ): Validated<T, BytedanceSdkTargets<T>>;
  safe<M extends AudioModelInput, T extends AudioArm<M>>(
    params: T & AudioArm<M> & { model: M } & ExactKeys<T, AudioArm<M>>,
    options?: ValidateOptions<T>,
  ): ValidateResult<Validated<T, BytedanceSdkTargets<T>>>;
  constraintsFor(modelId: string): EndpointConstraints[];
};

// ---------------------------------------------------------------------------
// Response checker
// ---------------------------------------------------------------------------

export interface SeedAudioTrackLike {
  url?: string | null;
  description?: string | null;
  type?: "speaker" | "sfx" | "bgm" | "composite" | (string & {}) | null;
}

export interface SeedAudioSubtitleLike {
  format?: "srt" | "jsonl" | (string & {}) | null;
  url?: string | null;
}

/** Shape of a synchronous `POST /api/v3/contents/generations` JSON response. */
export interface SeedAudioResponseLike {
  id?: string | null;
  model?: string | null;
  created?: number | null;
  output_format?: string | null;
  content?: {
    audios?: SeedAudioTrackLike[] | null;
    subtitles?: SeedAudioSubtitleLike[] | null;
    subtitles_source?: SeedAudioSubtitleLike[] | null;
    video_url?: string | null;
  } | null;
  usage?: {
    duration_ms?: number | null;
    final_duration_ms?: number | null;
  } | null;
  error?: {
    code?: string | null;
    message?: string | null;
  } | null;
}

export interface CheckTtsOptions {
  /**
   * Which Seed Audio 1.5 task produced this response — determines the per-minute
   * rate when computing `costUSD` from `usage.duration_ms`. Defaults to
   * `"textToAudio"` ($0.15/min).
   */
  task?: SeedAudioTaskKind;
}

/**
 * Inspects a synchronous `POST /api/v3/contents/generations` response: surfaces
 * in-band `error`, missing/empty `content.audios`, zero-length `usage.duration_ms`,
 * and computes `costUSD` from `usage.duration_ms`. Never throws.
 */
export function checkTts(
  res: SeedAudioResponseLike,
  options?: CheckTtsOptions,
): ResponseReport<"ok" | "error"> {
  const warnings: Issue[] = [];
  const hasError = res.error != null && (typeof res.error.code === "string" || typeof res.error.message === "string");

  if (hasError) {
    warnings.push({
      severity: "warning",
      code: "invalid_shape",
      path: ["error"],
      message: `BytePlus returned an in-band error${res.error?.code ? ` (${res.error.code})` : ""}: ${res.error?.message ?? "unknown error"}.`,
      meta: { kind: "api_error", code: res.error?.code, source: AUDIO_API_SOURCE },
    });
  }

  const audios = res.content?.audios;
  if (!hasError && (!Array.isArray(audios) || audios.length === 0 || typeof audios[0]?.url !== "string" || audios[0].url === "")) {
    warnings.push({
      severity: "warning",
      code: "invalid_shape",
      path: ["content", "audios"],
      message: "The response carries no downloadable audio track in `content.audios`.",
      meta: { kind: "empty_audio", source: AUDIO_API_SOURCE },
    });
  }

  const durationMs = res.usage?.duration_ms;
  let costUSD: number | undefined;
  if (!hasError && typeof durationMs === "number") {
    if (durationMs <= 0) {
      warnings.push({
        severity: "warning",
        code: "invalid_shape",
        path: ["usage", "duration_ms"],
        message: `\`usage.duration_ms\` is ${durationMs} — the generated audio is zero-length.`,
        meta: { kind: "zero_length_audio", durationMs, source: AUDIO_API_SOURCE },
      });
    } else {
      costUSD = audioCostUSD(durationMs, options?.task ?? "textToAudio");
    }
  }

  return {
    finishReason: hasError ? "error" : "ok",
    usage: {},
    ...(costUSD !== undefined && { costUSD }),
    warnings,
  };
}
