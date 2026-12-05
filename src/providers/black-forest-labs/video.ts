/**
 * Black Forest Labs FLUX 3 video endpoints:
 * - `video`        — POST https://api.bfl.ai/v1/flux-3-video (T2V, I2V, V2V, Draft Enhance)
 * - `videoEdit`    — POST https://api.bfl.ai/v1/flux-tools/video-edit-v1
 * - `videoUpscale` — POST https://api.bfl.ai/v1/flux-tools/video-upscale-v1
 *
 * Wire notes (verified against https://api.bfl.ai/openapi.json and
 * https://bfl.ai/pricing on 2026-12-05):
 * - `flux-3-video` is a discriminated union on `mode`: `"t2v"`, `"i2v"`,
 *   `"v2v"`, `"draft_enhance"` (`Flux3VideoInputsBody`, `additionalProperties:
 *   false` on every arm). `duration` is integer 5–20 (5–15 on `v2v`) or
 *   `"auto"`. `i2v` takes `keyframes`: one URL/base64, `[seconds, image]`, or
 *   an array of 1–10 images or `[seconds, image]` pairs (3+ plain images
 *   require a concrete integer `duration`).
 * - `flux-tools/video-edit-v1` (`Flux3VideoVE2VNamedInputs`) takes a source
 *   `video` and a `prompt` (1–4096 chars), optional `safety_tolerance` (0–6)
 *   and `user`. Every other control is server-pinned.
 * - `flux-tools/video-upscale-v1` (`Flux3VideoUpscaleInputs`) takes
 *   `input_video`, optional `prompt`, `creativity` (`0` = precise, `1` =
 *   creative, default 1), `upscale_factor` (1.5–3, default 2),
 *   `safety_tolerance` (0–6), `webhook_url`, `webhook_secret`, `user`.
 * - ASYNC-JOB API: every POST returns `{ id, polling_url }`; polling
 *   `GET https://api.bfl.ai/v1/get_result?id=…` is transport — out of scope.
 * - Auth is an `x-key` header — unmodel never touches keys.
 */

import { z } from "zod";
import { createValidator, type PipelineContext } from "../../core/pipeline";
import { toValidated, JSON_HEADERS, type Validated, type ExactKeys } from "../../core/request";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";
import type { ModelInfo } from "../../core/catalog-types";
import type { EndpointConstraints } from "../../core/constraint-types";
import { flux3VideoModels } from "./models";
import { bflModelUrl, bflUserField, type BflSdkTargets } from "./image";
import { flux3VideoCostUSD, type Flux3VideoResolution } from "./pricing";

const OPENAPI_URL = "https://api.bfl.ai/openapi.json";
const VIDEO_SCHEMA_URL = `${OPENAPI_URL}#/components/schemas/Flux3VideoInputsBody`;

export const FLUX_3_VIDEO_MODEL_ID = "flux-3-video";
export const FLUX_VIDEO_EDIT_MODEL_ID = "flux-tools/video-edit-v1";
export const FLUX_VIDEO_UPSCALE_MODEL_ID = "flux-tools/video-upscale-v1";

export const FLUX_3_VIDEO_URL = bflModelUrl(FLUX_3_VIDEO_MODEL_ID);
export const FLUX_VIDEO_EDIT_URL = bflModelUrl(FLUX_VIDEO_EDIT_MODEL_ID);
export const FLUX_VIDEO_UPSCALE_URL = bflModelUrl(FLUX_VIDEO_UPSCALE_MODEL_ID);

/** Named aspect ratios on `flux-3-video` (excluding `"auto"`). */
export const FLUX3_VIDEO_ASPECT_RATIOS = [
  "21:9",
  "2:1",
  "16:9",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
  "9:21",
] as const;
export type Flux3VideoAspectRatio = (typeof FLUX3_VIDEO_ASPECT_RATIOS)[number];
export type Flux3VideoAspectRatioOption = Flux3VideoAspectRatio | "auto";

export const FLUX3_VIDEO_RESOLUTIONS = ["hd", "fhd", "qhd", "uhd"] as const;
export const FLUX3_VIDEO_MODES = ["t2v", "i2v", "v2v", "draft_enhance"] as const;
export type Flux3VideoMode = (typeof FLUX3_VIDEO_MODES)[number];

export const FLUX3_VIDEO_MIN_DURATION = 5;
export const FLUX3_VIDEO_MAX_DURATION = 20;
export const FLUX3_VIDEO_V2V_MAX_DURATION = 15;
export const FLUX3_VIDEO_MAX_KEYFRAMES = 10;

export const FLUX_VIDEO_EDIT_MAX_PROMPT_LENGTH = 4096;
export const FLUX_VIDEO_UPSCALE_MIN_FACTOR = 1.5;
export const FLUX_VIDEO_UPSCALE_MAX_FACTOR = 3;
export const FLUX_VIDEO_UPSCALE_CREATIVITIES = [0, 1] as const;
export type FluxVideoUpscaleCreativity = (typeof FLUX_VIDEO_UPSCALE_CREATIVITIES)[number];

// ---------------------------------------------------------------------------
// FLUX 3 Video (`POST /v1/flux-3-video`)
// ---------------------------------------------------------------------------

/** Timed keyframe pair `[seconds, image]` (URL or base64). */
export type Flux3VideoTimedKeyframe = readonly [number, string];

/** Keyframes input on `mode: "i2v"` (`Flux3VideoI2VInputs`). */
export type Flux3VideoKeyframes =
  | string
  | Flux3VideoTimedKeyframe
  | readonly string[]
  | readonly Flux3VideoTimedKeyframe[];

interface Flux3VideoCommonFields {
  /**
   * Optional route selector — stripped from the wire body. Defaults to
   * `"flux-3-video"`.
   */
  model?: "flux-3-video" | (string & {});
  /** Opaque end-user identifier from the calling platform: 1–256 chars, no NUL. */
  user?: string | null;
  /** Video resolution class (`hd` default; `fhd` default on `draft_enhance`). */
  resolution?: Flux3VideoResolution;
  /** Harm moderation tolerance from 0 (strictest) to 6. Default 2. */
  safety_tolerance?: number;
}

interface Flux3VideoGenerateFields extends Flux3VideoCommonFields {
  /** Free-form prompt describing the video. REQUIRED. */
  prompt: string;
  /** Output aspect ratio, or `"auto"` (default). */
  aspect_ratio?: Flux3VideoAspectRatioOption;
  /** Endpoint version. Default `"latest"`. */
  version?: "latest";
  /** Generate synchronized audio alongside the video. Default `true`. */
  generate_audio?: boolean;
  /** Generate a fast draft preview and return a `draft_cache` URL. Default `false`. */
  draft?: boolean;
}

/** Text-to-video (`Flux3VideoT2VInputs`). */
export interface Flux3VideoT2VParams extends Flux3VideoGenerateFields {
  mode: "t2v";
  /** Whole seconds 5–20, or `"auto"` (default). */
  duration?: number | "auto";
  keyframes?: never;
  start_video?: never;
  draft_cache?: never;
}

/** Image-to-video (`Flux3VideoI2VInputs`). */
export interface Flux3VideoI2VParams extends Flux3VideoGenerateFields {
  mode: "i2v";
  /** One to ten images (URL or base64) or `[seconds, image]` pairs. REQUIRED. */
  keyframes: Flux3VideoKeyframes;
  /** Whole seconds 5–20, or `"auto"` (default; required as int when ≥3 plain keyframes). */
  duration?: number | "auto";
  start_video?: never;
  draft_cache?: never;
}

/** Video continuation (`Flux3VideoV2VInputs`). */
export interface Flux3VideoV2VParams extends Flux3VideoGenerateFields {
  mode: "v2v";
  /** The video to continue (http(s) URL or base64 mp4). REQUIRED. */
  start_video: string;
  /** Whole seconds 5–15, or `"auto"` (default). */
  duration?: number | "auto";
  keyframes?: never;
  draft_cache?: never;
}

/** Draft enhance (`Flux3VideoDraftEnhanceInputs`). */
export interface Flux3VideoDraftEnhanceParams extends Flux3VideoCommonFields {
  mode: "draft_enhance";
  /** Encrypted draft-cache bundle (base64 `.bin` or http(s) URL). REQUIRED. */
  draft_cache: string;
  prompt?: never;
  aspect_ratio?: never;
  duration?: never;
  version?: never;
  generate_audio?: never;
  draft?: never;
  keyframes?: never;
  start_video?: never;
}

export type Flux3VideoParams =
  | Flux3VideoT2VParams
  | Flux3VideoI2VParams
  | Flux3VideoV2VParams
  | Flux3VideoDraftEnhanceParams;

const timedKeyframeSchema = z.tuple([z.number().min(0), z.string().min(1)]);

const flux3VideoSchema = z.looseObject({
  model: z.string().optional(),
  mode: z.enum(FLUX3_VIDEO_MODES),
  user: bflUserField,
  prompt: z.string().optional(),
  aspect_ratio: z.enum([...FLUX3_VIDEO_ASPECT_RATIOS, "auto"] as const).optional(),
  duration: z
    .union([
      z.number().int().min(FLUX3_VIDEO_MIN_DURATION).max(FLUX3_VIDEO_MAX_DURATION),
      z.literal("auto"),
    ])
    .optional(),
  resolution: z.enum(FLUX3_VIDEO_RESOLUTIONS).optional(),
  version: z.literal("latest").optional(),
  generate_audio: z.boolean().optional(),
  safety_tolerance: z.number().int().min(0).max(6).optional(),
  draft: z.boolean().optional(),
  keyframes: z
    .union([
      z.string().min(1),
      timedKeyframeSchema,
      z.array(z.string().min(1)),
      z.array(timedKeyframeSchema),
    ])
    .optional(),
  start_video: z.string().min(1).optional(),
  draft_cache: z.string().min(1).optional(),
});

const DRAFT_ENHANCE_FORBIDDEN = [
  "prompt",
  "aspect_ratio",
  "duration",
  "version",
  "generate_audio",
  "draft",
  "keyframes",
  "start_video",
] as const;

function checkFlux3VideoMode(
  params: Flux3VideoParams,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const model = params.model ?? FLUX_3_VIDEO_MODEL_ID;
  const raw = params as unknown as Record<string, unknown>;
  const mode = params.mode;

  if (mode === "draft_enhance") {
    if (typeof raw.draft_cache !== "string" || raw.draft_cache.length === 0) {
      ctx.report({
        code: "invalid_shape",
        path: ["draft_cache"],
        model,
        message: '`draft_cache` is required when `mode` is "draft_enhance".',
        meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoDraftEnhanceInputs` },
      });
    }
    for (const field of DRAFT_ENHANCE_FORBIDDEN) {
      if (raw[field] !== undefined) {
        ctx.report({
          code: "unsupported_param",
          path: [field],
          model,
          message: `\`${field}\` is not accepted when \`mode\` is "draft_enhance" (Flux3VideoDraftEnhanceInputs only takes draft_cache, resolution, safety_tolerance, user).`,
          meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoDraftEnhanceInputs` },
        });
      }
    }
    return;
  }

  // t2v, i2v, v2v all require `prompt` and forbid `draft_cache`.
  if (typeof raw.prompt !== "string") {
    ctx.report({
      code: "invalid_shape",
      path: ["prompt"],
      model,
      message: `\`prompt\` is required when \`mode\` is "${mode}".`,
      meta: { source: VIDEO_SCHEMA_URL },
    });
  }
  if (raw.draft_cache !== undefined) {
    ctx.report({
      code: "unsupported_param",
      path: ["draft_cache"],
      model,
      message: '`draft_cache` is only accepted when `mode` is "draft_enhance".',
      meta: { source: VIDEO_SCHEMA_URL },
    });
  }

  if (mode === "t2v") {
    if (raw.keyframes !== undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["keyframes"],
        model,
        message: '`keyframes` is only accepted when `mode` is "i2v".',
        meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoT2VInputs` },
      });
    }
    if (raw.start_video !== undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["start_video"],
        model,
        message: '`start_video` is only accepted when `mode` is "v2v".',
        meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoT2VInputs` },
      });
    }
  } else if (mode === "i2v") {
    if (raw.start_video !== undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["start_video"],
        model,
        message: '`start_video` is only accepted when `mode` is "v2v".',
        meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoI2VInputs` },
      });
    }
    if (raw.keyframes === undefined) {
      ctx.report({
        code: "invalid_shape",
        path: ["keyframes"],
        model,
        message: '`keyframes` is required when `mode` is "i2v".',
        meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoI2VInputs` },
      });
    } else if (Array.isArray(raw.keyframes)) {
      const isSingleTimedPair =
        raw.keyframes.length === 2 &&
        typeof raw.keyframes[0] === "number" &&
        typeof raw.keyframes[1] === "string";
      if (!isSingleTimedPair) {
        if (raw.keyframes.length === 0) {
          ctx.report({
            code: "invalid_shape",
            path: ["keyframes"],
            model,
            message: "`keyframes` must contain between 1 and 10 items.",
            meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoI2VInputs` },
          });
        } else if (raw.keyframes.length > FLUX3_VIDEO_MAX_KEYFRAMES) {
          ctx.report({
            code: "invalid_shape",
            path: ["keyframes"],
            model,
            message: `\`keyframes\` accepts at most ${FLUX3_VIDEO_MAX_KEYFRAMES} items; got ${raw.keyframes.length}.`,
            meta: {
              count: raw.keyframes.length,
              max: FLUX3_VIDEO_MAX_KEYFRAMES,
              source: `${OPENAPI_URL}#/components/schemas/Flux3VideoI2VInputs`,
            },
          });
        } else if (
          raw.keyframes.length >= 3 &&
          typeof raw.keyframes[0] === "string" &&
          typeof raw.duration !== "number"
        ) {
          ctx.report({
            code: "invalid_shape",
            path: ["duration"],
            model,
            message:
              '3 or more plain image `keyframes` require a concrete integer `duration` (5–20 seconds, not omitted or "auto").',
            meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoI2VInputs` },
          });
        }
      }
    }
  } else if (mode === "v2v") {
    if (raw.keyframes !== undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["keyframes"],
        model,
        message: '`keyframes` is only accepted when `mode` is "i2v".',
        meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoV2VInputs` },
      });
    }
    if (typeof raw.start_video !== "string" || raw.start_video.length === 0) {
      ctx.report({
        code: "invalid_shape",
        path: ["start_video"],
        model,
        message: '`start_video` is required when `mode` is "v2v".',
        meta: { source: `${OPENAPI_URL}#/components/schemas/Flux3VideoV2VInputs` },
      });
    }
    if (typeof raw.duration === "number" && raw.duration > FLUX3_VIDEO_V2V_MAX_DURATION) {
      ctx.report({
        code: "invalid_shape",
        path: ["duration"],
        model,
        message: `\`duration\` in "v2v" mode must be between ${FLUX3_VIDEO_MIN_DURATION} and ${FLUX3_VIDEO_V2V_MAX_DURATION} seconds; got ${raw.duration}.`,
        meta: {
          value: raw.duration,
          min: FLUX3_VIDEO_MIN_DURATION,
          max: FLUX3_VIDEO_V2V_MAX_DURATION,
          source: `${OPENAPI_URL}#/components/schemas/Flux3VideoV2VInputs`,
        },
      });
    }
  }

  if (raw.draft === true && raw.resolution !== undefined && raw.resolution !== "hd") {
    ctx.report({
      code: "invalid_shape",
      path: ["resolution"],
      model,
      message:
        '`draft: true` always renders at `"hd"`; combining `draft: true` with ' +
        `\`resolution: ${JSON.stringify(raw.resolution)}\` is rejected by BFL.`,
      meta: {
        value: raw.resolution,
        allowed: ["hd"],
        source: "https://docs.bfl.ml/flux_3/flux3_video.md",
      },
    });
  }
}

function estimateFlux3Video(params: Flux3VideoParams) {
  const raw = params as unknown as {
    mode: string;
    duration?: number | "auto";
    resolution?: Flux3VideoResolution;
    draft?: boolean;
  };
  const costUSD = flux3VideoCostUSD({
    mode: raw.mode,
    duration: raw.duration,
    resolution: raw.resolution,
    draft: raw.draft,
  });
  return costUSD === undefined ? {} : { costUSD };
}

function finalizeFlux3Video(params: Flux3VideoParams): unknown {
  const { model, ...body } = params;
  return toValidated(
    body,
    {
      url: bflModelUrl(model ?? FLUX_3_VIDEO_MODEL_ID),
      method: "POST",
      headers: JSON_HEADERS,
    },
    {
      sdk: { "black-forest-labs": () => body },
    },
  );
}

const FLUX_3_VIDEO_CATALOG = {
  "flux-3-video": flux3VideoModels["flux-3-video"],
} as const;

const videoValidator = createValidator<Flux3VideoParams, unknown>({
  endpoint: "black-forest-labs.video",
  schema: flux3VideoSchema,
  modelId: (params) => params.model ?? FLUX_3_VIDEO_MODEL_ID,
  catalog: FLUX_3_VIDEO_CATALOG,
  checks: [checkFlux3VideoMode],
  estimate: estimateFlux3Video,
  finalize: finalizeFlux3Video,
});

/**
 * Validates submit params for FLUX 3 Video (`POST https://api.bfl.ai/v1/flux-3-video`).
 * Supports all four `mode` arms: `"t2v"`, `"i2v"`, `"v2v"`, and `"draft_enhance"`.
 */
export const video = videoValidator as unknown as {
  <T extends Flux3VideoParams>(
    params: T & ExactKeys<T, Flux3VideoParams>,
    options?: ValidateOptions<T>,
  ): Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>;
  safe<T extends Flux3VideoParams>(
    params: T & ExactKeys<T, Flux3VideoParams>,
    options?: ValidateOptions<T>,
  ): ValidateResult<Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>>;
  constraintsFor(modelId: string): EndpointConstraints[];
};

// ---------------------------------------------------------------------------
// FLUX Video Edit (`POST /v1/flux-tools/video-edit-v1`)
// ---------------------------------------------------------------------------

/** `POST /v1/flux-tools/video-edit-v1` (`Flux3VideoVE2VNamedInputs`). */
export interface Flux3VideoEditParams {
  /**
   * Optional route selector — stripped from the wire body. Defaults to
   * `"flux-tools/video-edit-v1"`.
   */
  model?: "flux-tools/video-edit-v1" | (string & {});
  /** The video to edit, an http(s) URL or base64-encoded mp4. REQUIRED. */
  video: string;
  /** Edit instruction (1–4096 chars). REQUIRED. */
  prompt: string;
  /** Harm moderation tolerance from 0 (strictest) to 6. Default 2. */
  safety_tolerance?: number;
  /** Opaque end-user identifier from the calling platform: 1–256 chars, no NUL. */
  user?: string | null;
}

const videoEditSchema = z.looseObject({
  model: z.string().optional(),
  video: z.string().min(1, "video is required"),
  prompt: z
    .string()
    .min(1, "prompt must be 1–4096 characters")
    .max(FLUX_VIDEO_EDIT_MAX_PROMPT_LENGTH, "prompt must be 1–4096 characters"),
  safety_tolerance: z.number().int().min(0).max(6).optional(),
  user: bflUserField,
});

function finalizeVideoEdit(params: Flux3VideoEditParams): unknown {
  const { model, ...body } = params;
  return toValidated(
    body,
    {
      url: bflModelUrl(model ?? FLUX_VIDEO_EDIT_MODEL_ID),
      method: "POST",
      headers: JSON_HEADERS,
    },
    {
      sdk: { "black-forest-labs": () => body },
    },
  );
}

const FLUX_VIDEO_EDIT_CATALOG = {
  "flux-tools/video-edit-v1": flux3VideoModels["flux-tools/video-edit-v1"],
} as const;

const videoEditValidator = createValidator<Flux3VideoEditParams, unknown>({
  endpoint: "black-forest-labs.videoEdit",
  schema: videoEditSchema,
  modelId: (params) => params.model ?? FLUX_VIDEO_EDIT_MODEL_ID,
  catalog: FLUX_VIDEO_EDIT_CATALOG,
  // Output clip duration is not present in the request (URL/base64), so no
  // pre-flight cost estimate is fabricated.
  estimate: () => ({}),
  finalize: finalizeVideoEdit,
});

/**
 * Validates submit params for FLUX Video Edit
 * (`POST https://api.bfl.ai/v1/flux-tools/video-edit-v1`).
 */
export const videoEdit = videoEditValidator as unknown as {
  <T extends Flux3VideoEditParams>(
    params: T & ExactKeys<T, Flux3VideoEditParams>,
    options?: ValidateOptions<T>,
  ): Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>;
  safe<T extends Flux3VideoEditParams>(
    params: T & ExactKeys<T, Flux3VideoEditParams>,
    options?: ValidateOptions<T>,
  ): ValidateResult<Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>>;
  constraintsFor(modelId: string): EndpointConstraints[];
};

// ---------------------------------------------------------------------------
// FLUX Video Upscale (`POST /v1/flux-tools/video-upscale-v1`)
// ---------------------------------------------------------------------------

/** `POST /v1/flux-tools/video-upscale-v1` (`Flux3VideoUpscaleInputs`). */
export interface Flux3VideoUpscaleParams {
  /**
   * Optional route selector — stripped from the wire body. Defaults to
   * `"flux-tools/video-upscale-v1"`.
   */
  model?: "flux-tools/video-upscale-v1" | (string & {});
  /** Clip to upscale: base64-encoded mp4 (max 50 MB) or http(s) URL. REQUIRED. */
  input_video: string;
  /** Optional description steering enhanced detail. Default `""`. */
  prompt?: string;
  /** `0` preserves source precisely; `1` allows creative detail enhancement (default). */
  creativity?: FluxVideoUpscaleCreativity;
  /** Output scaling relative to source resolution, 1.5–3 (default 2). */
  upscale_factor?: number;
  /** Harm moderation tolerance from 0 (strictest) to 6. Default 2. */
  safety_tolerance?: number;
  /** URL (1–2083 chars) to receive the result callback. */
  webhook_url?: string | null;
  /** Secret echoed in the webhook signature header. */
  webhook_secret?: string | null;
  /** Opaque end-user identifier from the calling platform: 1–256 chars, no NUL. */
  user?: string | null;
}

const videoUpscaleSchema = z.looseObject({
  model: z.string().optional(),
  input_video: z.string().min(1, "input_video is required"),
  prompt: z.string().optional(),
  creativity: z.union([z.literal(0), z.literal(1)]).optional(),
  upscale_factor: z
    .number()
    .min(
      FLUX_VIDEO_UPSCALE_MIN_FACTOR,
      `upscale_factor must be between ${FLUX_VIDEO_UPSCALE_MIN_FACTOR} and ${FLUX_VIDEO_UPSCALE_MAX_FACTOR}`,
    )
    .max(
      FLUX_VIDEO_UPSCALE_MAX_FACTOR,
      `upscale_factor must be between ${FLUX_VIDEO_UPSCALE_MIN_FACTOR} and ${FLUX_VIDEO_UPSCALE_MAX_FACTOR}`,
    )
    .optional(),
  safety_tolerance: z.number().int().min(0).max(6).optional(),
  webhook_url: z.string().min(1).max(2083).nullable().optional(),
  webhook_secret: z.string().nullable().optional(),
  user: bflUserField,
});

function finalizeVideoUpscale(params: Flux3VideoUpscaleParams): unknown {
  const { model, ...body } = params;
  return toValidated(
    body,
    {
      url: bflModelUrl(model ?? FLUX_VIDEO_UPSCALE_MODEL_ID),
      method: "POST",
      headers: JSON_HEADERS,
    },
    {
      sdk: { "black-forest-labs": () => body },
    },
  );
}

const FLUX_VIDEO_UPSCALE_CATALOG = {
  "flux-tools/video-upscale-v1": flux3VideoModels["flux-tools/video-upscale-v1"],
} as const;

const videoUpscaleValidator = createValidator<Flux3VideoUpscaleParams, unknown>({
  endpoint: "black-forest-labs.videoUpscale",
  schema: videoUpscaleSchema,
  modelId: (params) => params.model ?? FLUX_VIDEO_UPSCALE_MODEL_ID,
  catalog: FLUX_VIDEO_UPSCALE_CATALOG,
  // Billed per megapixel-second; input dimensions and duration are unknown
  // from a URL or base64 payload, so no pre-flight estimate is emitted.
  estimate: () => ({}),
  finalize: finalizeVideoUpscale,
});

/**
 * Validates submit params for FLUX Video Upscale
 * (`POST https://api.bfl.ai/v1/flux-tools/video-upscale-v1`).
 */
export const videoUpscale = videoUpscaleValidator as unknown as {
  <T extends Flux3VideoUpscaleParams>(
    params: T & ExactKeys<T, Flux3VideoUpscaleParams>,
    options?: ValidateOptions<T>,
  ): Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>;
  safe<T extends Flux3VideoUpscaleParams>(
    params: T & ExactKeys<T, Flux3VideoUpscaleParams>,
    options?: ValidateOptions<T>,
  ): ValidateResult<Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>>;
  constraintsFor(modelId: string): EndpointConstraints[];
};
