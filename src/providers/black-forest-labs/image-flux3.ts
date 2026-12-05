/**
 * Black Forest Labs FLUX 3 / 3.1 image generation & editing —
 * POST https://api.bfl.ai/v1/{model} for
 * `flux-3.1-image`, `flux-3-image`, and `flux-3-image-klein`.
 *
 * Wire notes (verified against https://api.bfl.ai/openapi.json and
 * https://bfl.ai/pricing on 2026-12-05):
 * - Same route-is-the-model shape as image()/imageFlux1(): `model` is a
 *   pseudo-param, STRIPPED from the wire body and interpolated into
 *   `.request.url`.
 * - Each of the three routes has its own closed Pydantic schema
 *   (`additionalProperties: false`), expressed here as Tier-A typed arms
 *   plus per-route deny constraints:
 *     Flux31ImageInputs     (flux-3.1-image)       images (≤10, ≤9 with mask),
 *                                                  mask, bounding_boxes (≤32),
 *                                                  grounding "auto"|"force"|"off",
 *                                                  mode "fast"|"quality",
 *                                                  output_format "jpeg"|"png",
 *                                                  webhooks, NO seed/steps.
 *     Flux3ImageInputs      (flux-3-image)         images (≤10), grounding bool,
 *                                                  version "latest", NO seed,
 *                                                  NO output_format, NO webhooks.
 *     Flux3ImageKleinInputs (flux-3-image-klein)   images (≤10), seed, steps 1–16,
 *                                                  output_format "jpeg"|"png",
 *                                                  NO grounding, NO version,
 *                                                  NO webhooks.
 * - `width` and `height` must always be set together and override `resolution`
 *   and `aspect_ratio`. Pixel bounds differ per route:
 *     - flux-3.1-image: width × height in [250_000, 16_822_272], ratio ≤ 8:1
 *     - flux-3-image: each side in [256, 6256], area ≤ 16_822_272 (≤ 4_194_304
 *       with reference images)
 *     - flux-3-image-klein: each side in [64, 6256], area ≤ 16_822_272
 * - `safety_tolerance` is 0–6 on all three routes.
 * - ASYNC-JOB API: the POST returns `{ id, polling_url }`; polling
 *   `GET https://api.bfl.ai/v1/get_result?id=…` is transport — out of scope.
 * - Auth is an `x-key` header — unmodel never touches keys.
 */

import { z } from "zod";
import { createValidator, type PipelineContext } from "../../core/pipeline";
import { toValidated, JSON_HEADERS, type Validated, type ExactKeys } from "../../core/request";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";
import type { FutureModelId, ModelInfo } from "../../core/catalog-types";
import type { EndpointConstraints } from "../../core/constraint-types";
import { flux3ImageModels } from "./models";
import { bflModelUrl, bflUserField, type BflSdkTargets } from "./image";
import { imageFlux3Constraints } from "./constraints";
import { flux3ImageCostUSD, type Flux31ImageMode } from "./pricing";

const OPENAPI_URL = "https://api.bfl.ai/openapi.json";

/** Named aspect ratio presets shared by all three FLUX 3 image routes. */
export const FLUX3_IMAGE_ASPECT_RATIOS = [
  "21:9",
  "2:1",
  "16:9",
  "3:2",
  "7:5",
  "4:3",
  "5:4",
  "1:1",
  "4:5",
  "3:4",
  "5:7",
  "2:3",
  "9:16",
  "1:2",
  "9:21",
] as const;
export type Flux3ImageAspectRatio = (typeof FLUX3_IMAGE_ASPECT_RATIOS)[number];

/** `aspect_ratio` enum on `flux-3.1-image` (`Flux31ImageInputs`). */
export const FLUX31_IMAGE_ASPECT_RATIOS = [
  ...FLUX3_IMAGE_ASPECT_RATIOS,
  "match_first_image",
  "auto",
] as const;
export type Flux31ImageAspectRatio = (typeof FLUX31_IMAGE_ASPECT_RATIOS)[number];

/** `aspect_ratio` options on `flux-3-image` and `flux-3-image-klein`. */
export const FLUX3_IMAGE_ASPECT_RATIO_OPTIONS = [...FLUX3_IMAGE_ASPECT_RATIOS, "auto"] as const;
export type Flux3ImageAspectRatioOption = (typeof FLUX3_IMAGE_ASPECT_RATIO_OPTIONS)[number];

/** `resolution` enum on `flux-3.1-image` (`Flux31ImageInputs`). */
export const FLUX31_IMAGE_RESOLUTIONS = [
  "1MP",
  "2MP",
  "4MP",
  "8MP",
  "12MP",
  "16MP",
  "1k",
  "2k",
  "4k",
  "hd",
  "fhd",
  "qhd",
  "uhd",
  "match_first_image",
  "auto",
] as const;
export type Flux31ImageResolution = (typeof FLUX31_IMAGE_RESOLUTIONS)[number];

/** `resolution` enum on `flux-3-image` (`Flux3ImageInputs`). */
export const FLUX3_IMAGE_RESOLUTIONS = [
  "768sq",
  "1k",
  "1.5k",
  "2k",
  "4k",
  "match_input",
] as const;
export type Flux3ImageResolution = (typeof FLUX3_IMAGE_RESOLUTIONS)[number];

/** `resolution` enum on `flux-3-image-klein` (`Flux3ImageKleinInputs`). */
export const FLUX3_KLEIN_RESOLUTIONS = ["768sq", "1k", "1.5k", "2k", "4k"] as const;
export type Flux3KleinResolution = (typeof FLUX3_KLEIN_RESOLUTIONS)[number];

/** `output_format` enum on `flux-3.1-image` and `flux-3-image-klein` (no webp). */
export const FLUX3_OUTPUT_FORMATS = ["jpeg", "png"] as const;
export type Flux3OutputFormat = (typeof FLUX3_OUTPUT_FORMATS)[number];

/** `grounding` enum on `flux-3.1-image` (`Flux31ImageInputs`). */
export const FLUX31_GROUNDING_MODES = ["auto", "force", "off"] as const;
export type Flux31GroundingMode = (typeof FLUX31_GROUNDING_MODES)[number];

/** `mode` enum on `flux-3.1-image` (`Flux31ImageInputs`). */
export const FLUX31_IMAGE_MODES = ["fast", "quality"] as const;

export const FLUX3_MAX_PIXELS = 16_822_272;
export const FLUX31_MIN_PIXELS = 250_000;
export const FLUX31_MAX_ASPECT_RATIO = 8;
export const FLUX3_IMAGE_MIN_DIMENSION = 256;
export const FLUX3_IMAGE_MAX_DIMENSION = 6256;
export const FLUX3_IMAGE_EDIT_MAX_PIXELS = 4_194_304;
export const FLUX3_KLEIN_MIN_DIMENSION = 64;
export const FLUX3_KLEIN_MAX_DIMENSION = 6256;
export const FLUX3_MAX_IMAGES = 10;
export const FLUX31_MAX_IMAGES_WITH_MASK = 9;
export const FLUX31_MAX_BOUNDING_BOXES = 32;
export const FLUX3_KLEIN_MAX_STEPS = 16;
export const FLUX3_KLEIN_MAX_SEED = 4_294_967_295;

// ---------------------------------------------------------------------------
// Wire types — mirror Flux31ImageInputs / Flux3ImageInputs / Flux3ImageKleinInputs
// from https://api.bfl.ai/openapi.json (verified 2026-12-05) exactly.
// ---------------------------------------------------------------------------

/** Where one object goes in a FLUX 3.1 output (`Flux31BoundingBox`). */
export interface Flux31BoundingBox {
  /** Name of the object. Default: `obj_N`. Max 64 chars. */
  id?: string | null;
  /** Description of the object. Max 1000 chars. */
  desc?: string | null;
  /** Box in the output: `[y_min, x_min, y_max, x_max]`, 0–1 from top-left. */
  bbox?: readonly number[] | null;
  /** Edits: `ref_image_N` for an object from input image N, or `target`. */
  from?: string | null;
  /** Edits: box of the object in its input image, same format as `bbox`. */
  src_bbox?: readonly number[] | null;
  /** Edits: box of the object in the output, same format as `bbox`. */
  tgt_bbox?: readonly number[] | null;
}

interface Flux3ImageCoreFields {
  /** Free-form prompt describing the image. REQUIRED. */
  prompt: string;
  /** Input/reference image(s), up to 10 (9 with `mask` on flux-3.1-image): URL or base64. */
  images?: string | readonly string[] | null;
  /** Exact output width in pixels; set together with `height`. */
  width?: number | null;
  /** Exact output height in pixels; set together with `width`. */
  height?: number | null;
  /** Harm moderation tolerance from 0 (strictest) to 6. Default 2. */
  safety_tolerance?: number;
  /** Opaque end-user identifier from the calling platform: 1–256 chars, no NUL. */
  user?: string | null;
}

/** `POST /v1/flux-3.1-image` (`Flux31ImageInputs`). */
export interface Flux31ImageBody extends Flux3ImageCoreFields {
  model: "flux-3.1-image";
  /** Mask for a local edit targeting image 1 (white changes, black kept). */
  mask?: string | null;
  /** Output aspect ratio. Default `"auto"`. Ignored when `width`/`height` are set. */
  aspect_ratio?: Flux31ImageAspectRatio;
  /** Output size. Default `"auto"`. Ignored when `width`/`height` are set. */
  resolution?: Flux31ImageResolution;
  /** Web lookups for reference images and facts. Default `"off"`. */
  grounding?: Flux31GroundingMode;
  /** Where objects go in the output, at most 32 boxes. */
  bounding_boxes?: readonly Flux31BoundingBox[] | null;
  /** Version of the endpoint's behavior. Default `"latest"`. */
  version?: "latest";
  /** Speed and quality trade-off. Default `"quality"`. */
  mode?: Flux31ImageMode;
  /** Output image format. Default `"jpeg"`. */
  output_format?: Flux3OutputFormat;
  /** URL (1–2083 chars) to receive webhook notifications. */
  webhook_url?: string | null;
  /** Optional secret for webhook signature verification. */
  webhook_secret?: string | null;
  /** flux-3-image-klein only. */
  seed?: never;
  /** flux-3-image-klein only. */
  steps?: never;
}

/** `POST /v1/flux-3-image` (`Flux3ImageInputs`). */
export interface Flux3ImageBody extends Flux3ImageCoreFields {
  model: "flux-3-image";
  /** Output aspect ratio. Default `"auto"`. */
  aspect_ratio?: Flux3ImageAspectRatioOption;
  /** Equal-pixel-area tier (`768sq`, `1k`, `1.5k`, `2k`, `4k`, `match_input`). Default `"1k"`. */
  resolution?: Flux3ImageResolution;
  /** Web/image search grounding. Default `true`. */
  grounding?: boolean;
  /** Endpoint version. Default `"latest"`. */
  version?: "latest";
  /** flux-3.1-image only. */
  mask?: never;
  /** flux-3.1-image only. */
  bounding_boxes?: never;
  /** flux-3.1-image only. */
  mode?: never;
  /** flux-3.1-image only. */
  webhook_url?: never;
  /** flux-3.1-image only. */
  webhook_secret?: never;
  /** flux-3-image-klein only. */
  seed?: never;
  /** flux-3-image-klein only. */
  steps?: never;
  /** flux-3.1-image and flux-3-image-klein only. */
  output_format?: never;
}

/** `POST /v1/flux-3-image-klein` (`Flux3ImageKleinInputs`). */
export interface Flux3ImageKleinBody extends Flux3ImageCoreFields {
  model: "flux-3-image-klein";
  /** Output aspect ratio. Default `"auto"`. */
  aspect_ratio?: Flux3ImageAspectRatioOption;
  /** Equal-area size tier (`768sq`, `1k`, `1.5k`, `2k`, `4k`). */
  resolution?: Flux3KleinResolution | null;
  /** Seed for reproducibility (0–4,294,967,295); random when omitted. */
  seed?: number | null;
  /** Output image format (`"jpeg"` default, or `"png"`). */
  output_format?: Flux3OutputFormat;
  /** Denoising steps (1–16, default 16). */
  steps?: number | null;
  /** flux-3.1-image only. */
  mask?: never;
  /** flux-3.1-image only. */
  bounding_boxes?: never;
  /** flux-3.1-image only. */
  mode?: never;
  /** flux-3.1-image only. */
  webhook_url?: never;
  /** flux-3.1-image only. */
  webhook_secret?: never;
  /** flux-3.1-image and flux-3-image only. */
  grounding?: never;
  /** flux-3.1-image and flux-3-image only. */
  version?: never;
}

/** Escape hatch for future FLUX 3 image routes (unknown_model warning). */
export interface UnknownFlux3ImageModelBody<Model extends string> {
  model: FutureModelId<Model, keyof Flux3ImageBodyByModel>;
  [key: string]: unknown;
}

export type Flux3ImageBodyUnion<FutureModel extends string = never> =
  | Flux31ImageBody
  | Flux3ImageBody
  | Flux3ImageKleinBody
  | UnknownFlux3ImageModelBody<FutureModel>;

export interface Flux3ImageBodyByModel {
  "flux-3.1-image": Flux31ImageBody;
  "flux-3-image": Flux3ImageBody;
  "flux-3-image-klein": Flux3ImageKleinBody;
}

/** Resolves a FLUX 3 image model literal to its exact Tier-A arm. */
export type Flux3ImageArm<M extends string> = M extends keyof Flux3ImageBodyByModel
  ? Flux3ImageBodyByModel[M]
  : UnknownFlux3ImageModelBody<M>;

type AnyFlux3ImageBody = Flux3ImageBodyUnion<string>;
export type Flux3ImageModelInput = keyof Flux3ImageBodyByModel | (string & {});

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const boundingBoxSchema = z.object({
  id: z.string().max(64).nullable().optional(),
  desc: z.string().max(1000).nullable().optional(),
  bbox: z.array(z.number()).nullable().optional(),
  from: z.string().nullable().optional(),
  src_bbox: z.array(z.number()).nullable().optional(),
  tgt_bbox: z.array(z.number()).nullable().optional(),
});

const flux3ImageSchema = z.looseObject({
  model: z.string(),
  prompt: z.string(),
  images: z.union([z.string().min(1), z.array(z.string().min(1))]).nullable().optional(),
  mask: z.string().min(1).nullable().optional(),
  aspect_ratio: z.string().optional(),
  resolution: z.string().nullable().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  safety_tolerance: z.number().int().min(0).max(6).optional(),
  grounding: z.union([z.enum(FLUX31_GROUNDING_MODES), z.boolean()]).optional(),
  bounding_boxes: z.array(boundingBoxSchema).nullable().optional(),
  version: z.literal("latest").optional(),
  mode: z.enum(FLUX31_IMAGE_MODES).optional(),
  output_format: z.enum(FLUX3_OUTPUT_FORMATS).optional(),
  seed: z.number().int().min(0).max(FLUX3_KLEIN_MAX_SEED).nullable().optional(),
  steps: z.number().int().min(1).max(FLUX3_KLEIN_MAX_STEPS).nullable().optional(),
  webhook_url: z.string().min(1).max(2083).nullable().optional(),
  webhook_secret: z.string().nullable().optional(),
  user: bflUserField,
});

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

const FLUX31_ASPECT_SET: ReadonlySet<string> = new Set(FLUX31_IMAGE_ASPECT_RATIOS);
const FLUX3_ASPECT_SET: ReadonlySet<string> = new Set(FLUX3_IMAGE_ASPECT_RATIO_OPTIONS);
const FLUX31_RES_SET: ReadonlySet<string> = new Set(FLUX31_IMAGE_RESOLUTIONS);
const FLUX3_RES_SET: ReadonlySet<string> = new Set(FLUX3_IMAGE_RESOLUTIONS);
const FLUX3_KLEIN_RES_SET: ReadonlySet<string> = new Set(FLUX3_KLEIN_RESOLUTIONS);

function schemaUrlFor(model: string): string {
  if (model === "flux-3.1-image") return `${OPENAPI_URL}#/components/schemas/Flux31ImageInputs`;
  if (model === "flux-3-image") return `${OPENAPI_URL}#/components/schemas/Flux3ImageInputs`;
  if (model === "flux-3-image-klein") {
    return `${OPENAPI_URL}#/components/schemas/Flux3ImageKleinInputs`;
  }
  return OPENAPI_URL;
}

function checkPerModelEnums(
  params: AnyFlux3ImageBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const model = params.model;
  const source = schemaUrlFor(model);
  const raw = params as Record<string, unknown>;

  if (typeof raw.aspect_ratio === "string") {
    const allowed =
      model === "flux-3.1-image"
        ? FLUX31_ASPECT_SET
        : model === "flux-3-image" || model === "flux-3-image-klein"
          ? FLUX3_ASPECT_SET
          : undefined;
    if (allowed !== undefined && !allowed.has(raw.aspect_ratio)) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["aspect_ratio"],
        model,
        message: `\`aspect_ratio\` "${raw.aspect_ratio}" is not accepted by "${model}"; expected one of: ${[...allowed].join(", ")}.`,
        meta: { value: raw.aspect_ratio, allowed: [...allowed], source },
      });
    }
  }

  if (raw.resolution !== undefined) {
    if (raw.resolution === null && (model === "flux-3.1-image" || model === "flux-3-image")) {
      ctx.report({
        code: "invalid_shape",
        path: ["resolution"],
        model,
        message: `\`resolution\` cannot be null on "${model}"; omit it to use the default.`,
        meta: { value: null, source },
      });
    } else if (typeof raw.resolution === "string") {
      const allowed =
        model === "flux-3.1-image"
          ? FLUX31_RES_SET
          : model === "flux-3-image"
            ? FLUX3_RES_SET
            : model === "flux-3-image-klein"
              ? FLUX3_KLEIN_RES_SET
              : undefined;
      if (allowed !== undefined && !allowed.has(raw.resolution)) {
        ctx.report({
          code: "invalid_enum_value",
          path: ["resolution"],
          model,
          message: `\`resolution\` "${raw.resolution}" is not accepted by "${model}"; expected one of: ${[...allowed].join(", ")}.`,
          meta: { value: raw.resolution, allowed: [...allowed], source },
        });
      }
    }
  }

  if (raw.grounding !== undefined) {
    if (model === "flux-3.1-image" && typeof raw.grounding !== "string") {
      ctx.report({
        code: "invalid_shape",
        path: ["grounding"],
        model,
        message: `\`grounding\` on "flux-3.1-image" must be "auto", "force", or "off" (not boolean).`,
        meta: { value: raw.grounding, allowed: [...FLUX31_GROUNDING_MODES], source },
      });
    } else if (model === "flux-3-image" && typeof raw.grounding !== "boolean") {
      ctx.report({
        code: "invalid_shape",
        path: ["grounding"],
        model,
        message: `\`grounding\` on "flux-3-image" must be a boolean (true or false).`,
        meta: { value: raw.grounding, source },
      });
    }
  }
}

function checkDimensions(
  params: AnyFlux3ImageBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const raw = params as Record<string, unknown>;
  const width = typeof raw.width === "number" ? raw.width : undefined;
  const height = typeof raw.height === "number" ? raw.height : undefined;
  const model = params.model;
  const source = schemaUrlFor(model);

  if ((width !== undefined) !== (height !== undefined)) {
    const missing = width === undefined ? "width" : "height";
    ctx.report({
      code: "invalid_shape",
      path: [missing],
      model,
      message: `\`width\` and \`height\` must be set together on "${model}"; \`${missing}\` is missing.`,
      meta: { source },
    });
    return;
  }
  if (width === undefined || height === undefined) return;

  const area = width * height;
  if (model === "flux-3.1-image") {
    if (area < FLUX31_MIN_PIXELS || area > FLUX3_MAX_PIXELS) {
      ctx.report({
        code: "invalid_shape",
        path: ["width"],
        model,
        message: `\`width × height\` (${width}×${height} = ${area} px) must be between ${FLUX31_MIN_PIXELS} and ${FLUX3_MAX_PIXELS} pixels on "flux-3.1-image".`,
        meta: { width, height, area, min: FLUX31_MIN_PIXELS, max: FLUX3_MAX_PIXELS, source },
      });
    }
    const ratio = Math.max(width / height, height / width);
    if (ratio > FLUX31_MAX_ASPECT_RATIO) {
      ctx.report({
        code: "invalid_shape",
        path: ["width"],
        model,
        message: `\`width\`/\`height\` aspect ratio (${ratio.toFixed(2)}:1) exceeds the ${FLUX31_MAX_ASPECT_RATIO}:1 limit on "flux-3.1-image".`,
        meta: { width, height, maxRatio: FLUX31_MAX_ASPECT_RATIO, source },
      });
    }
    return;
  }

  if (model === "flux-3-image" || model === "flux-3-image-klein") {
    const minSide =
      model === "flux-3-image" ? FLUX3_IMAGE_MIN_DIMENSION : FLUX3_KLEIN_MIN_DIMENSION;
    const maxSide =
      model === "flux-3-image" ? FLUX3_IMAGE_MAX_DIMENSION : FLUX3_KLEIN_MAX_DIMENSION;
    for (const [field, value] of [
      ["width", width],
      ["height", height],
    ] as const) {
      if (value < minSide || value > maxSide) {
        ctx.report({
          code: "invalid_shape",
          path: [field],
          model,
          message: `\`${field}\` (${value}) must be between ${minSide} and ${maxSide} pixels on "${model}".`,
          meta: { value, min: minSide, max: maxSide, source },
        });
      }
    }
    const hasImages =
      typeof raw.images === "string" || (Array.isArray(raw.images) && raw.images.length > 0);
    const maxPixels =
      model === "flux-3-image" && hasImages ? FLUX3_IMAGE_EDIT_MAX_PIXELS : FLUX3_MAX_PIXELS;
    if (area > maxPixels) {
      ctx.report({
        code: "invalid_shape",
        path: ["width"],
        model,
        message: `\`width × height\` (${width}×${height} = ${area} px) exceeds the ${maxPixels}-pixel ceiling on "${model}"${model === "flux-3-image" && hasImages ? " with reference images" : ""}.`,
        meta: { width, height, area, max: maxPixels, source },
      });
    }
  }
}

function checkImagesAndBoxes(
  params: AnyFlux3ImageBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const raw = params as Record<string, unknown>;
  const model = params.model;
  const source = schemaUrlFor(model);

  if (Array.isArray(raw.images)) {
    const hasMask = model === "flux-3.1-image" && typeof raw.mask === "string";
    const maxImages = hasMask ? FLUX31_MAX_IMAGES_WITH_MASK : FLUX3_MAX_IMAGES;
    if (raw.images.length === 0) {
      ctx.report({
        code: "invalid_shape",
        path: ["images"],
        model,
        message: `\`images\` cannot be an empty array on "${model}"; omit it for text-to-image.`,
        meta: { source },
      });
    } else if (raw.images.length > maxImages) {
      ctx.report({
        code: "invalid_shape",
        path: ["images"],
        model,
        message: `\`images\` accepts at most ${maxImages} images on "${model}"${hasMask ? " when `mask` is set" : ""}; got ${raw.images.length}.`,
        meta: { count: raw.images.length, max: maxImages, source },
      });
    }
  }

  if (Array.isArray(raw.bounding_boxes) && raw.bounding_boxes.length > FLUX31_MAX_BOUNDING_BOXES) {
    ctx.report({
      code: "invalid_shape",
      path: ["bounding_boxes"],
      model,
      message: `\`bounding_boxes\` accepts at most ${FLUX31_MAX_BOUNDING_BOXES} boxes on "flux-3.1-image"; got ${raw.bounding_boxes.length}.`,
      meta: { count: raw.bounding_boxes.length, max: FLUX31_MAX_BOUNDING_BOXES, source },
    });
  }
}

// ---------------------------------------------------------------------------
// Estimation & finalize
// ---------------------------------------------------------------------------

function estimate(params: AnyFlux3ImageBody) {
  const raw = params as Record<string, unknown>;
  const hasImages =
    typeof raw.images === "string" || (Array.isArray(raw.images) && raw.images.length > 0);
  const costUSD = flux3ImageCostUSD({
    model: params.model,
    resolution: typeof raw.resolution === "string" ? raw.resolution : undefined,
    mode: typeof raw.mode === "string" ? raw.mode : undefined,
    width: typeof raw.width === "number" ? raw.width : undefined,
    height: typeof raw.height === "number" ? raw.height : undefined,
    hasImages,
  });
  return costUSD === undefined ? {} : { costUSD };
}

function finalize(params: AnyFlux3ImageBody): unknown {
  const { model, ...body } = params;
  return toValidated(
    body,
    {
      url: bflModelUrl(model),
      method: "POST",
      headers: JSON_HEADERS,
    },
    {
      sdk: { "black-forest-labs": () => body },
    },
  );
}

const validator = createValidator<AnyFlux3ImageBody, unknown>({
  endpoint: "black-forest-labs.imageFlux3",
  schema: flux3ImageSchema,
  modelId: (params) => params.model,
  catalog: flux3ImageModels,
  constraints: imageFlux3Constraints,
  checks: [checkPerModelEnums, checkDimensions, checkImagesAndBoxes],
  estimate,
  finalize,
});

/**
 * Validates submit params for the FLUX 3 / 3.1 image generation and editing
 * routes (`POST https://api.bfl.ai/v1/flux-3.1-image`, `/flux-3-image`,
 * `/flux-3-image-klein`).
 *
 * `model` is a pseudo-param stripped from the wire body and interpolated into
 * `.request.url`. Known models receive their exact per-route schema at compile
 * time and per-route deny checks at runtime.
 */
export const imageFlux3 = validator as unknown as {
  <M extends Flux3ImageModelInput, T extends Flux3ImageArm<M>>(
    params: T & Flux3ImageArm<M> & { model: M } & ExactKeys<T, Flux3ImageArm<M>>,
    options?: ValidateOptions<T>,
  ): Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>;
  safe<M extends Flux3ImageModelInput, T extends Flux3ImageArm<M>>(
    params: T & Flux3ImageArm<M> & { model: M } & ExactKeys<T, Flux3ImageArm<M>>,
    options?: ValidateOptions<T>,
  ): ValidateResult<Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>>>;
  constraintsFor(modelId: string): EndpointConstraints[];
};
