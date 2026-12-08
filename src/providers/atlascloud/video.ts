/**
 * Atlas Cloud video generation — `POST https://api.atlascloud.ai/api/v1/model/generateVideo`.
 *
 * # This is ModelArk's vocabulary with `content[]` flattened
 *
 * Read this before "unifying" it with `bytedance.video`, because the two look
 * alike and are not the same wire. Atlas resells ByteDance's Seedance models
 * (plus Alibaba's Wan 3.0 and Google's Veo 3.1) and keeps ModelArk's *words* —
 * `ratio`, the `duration: -1` sentinel, `watermark`, `output_format`,
 * `omni_reference_task_type`, `asset://<ASSET_ID>` references — while changing
 * the two things that decide how a request is built:
 *
 * | | `bytedance` (ModelArk) | `atlascloud` |
 * |---|---|---|
 * | reference input | one chat-style `content[]` array whose items carry a `role` | three FLAT string arrays: `reference_images` / `reference_videos` / `reference_audios` |
 * | route selection | one url, `model` names the model | one url, `model` names the model **and the route**: `bytedance/seedance-2.5/text-to-video` |
 * | Seedance 2.5 `resolution` | 2 values | **12** — the `-sr`/`-esr` upscale ladder up to `4k-esr`, and native `4k` |
 * | Seedance 2.5 i2v `ratio` | the 7-member enum | `adaptive` only |
 *
 * `src/providers/bytedance/video.ts` is the same weights through ByteDance's own
 * API and `fal.video` is the same weights through fal's queue; feeding one
 * provider's body to another's validator fails, which is the point of having
 * three (`docs/decisions.md` §1).
 *
 * # `model` is a REAL required field, not a pseudo-param
 *
 * fal routes by putting the endpoint id in the URL path, so `fal.video` takes an
 * `endpoint` pseudo-param that never reaches the wire. Atlas is simpler and
 * blunter: there is ONE url for every video model, `model` is a declared,
 * `required` property of every Input schema, and it is what selects both the
 * model and the task. So `model` here is an ordinary body field — it appears in
 * the JSON exactly as written — and no `endpoint` machinery exists.
 *
 * # Async job
 *
 * The POST creates a prediction and answers
 * `{ code, message, data: { id, status, outputs } }`. Poll
 * `predictionUrl(id)` (see ./urls.ts, which also records the second spelling
 * five of these schemas use) until `status` leaves `processing`. Polling is
 * transport and stays out of unmodel's scope.
 *
 * Auth is `Authorization: Bearer <ATLASCLOUD_API_KEY>` — unmodel never touches
 * keys; add the header yourself when fetching.
 *
 * Wire facts transcribed from the 27 committed snapshots in
 * `data/atlascloud/openapi/` (each diffed canonically against its live
 * document 2026-11-12) and from https://www.atlascloud.ai/docs/models/video.
 */

import { z } from "zod";
import { createValidator, type PipelineContext } from "../../core/pipeline";
import { toValidated, JSON_HEADERS, type Validated, type ExactKeys } from "../../core/request";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";
import type { FutureModelId, ModelInfo } from "../../core/catalog-types";
import type { EndpointConstraints } from "../../core/constraint-types";
import { videoModels } from "./models";
import {
  AUTO_DURATION,
  BITRATE_MODES,
  DRAFT_COMPLETE_RESOLUTIONS,
  HAPPYWAN_ASPECT_RATIOS,
  HAPPYWAN_RESOLUTIONS,
  OMNI_REFERENCE_TASK_TYPES,
  REFER_TYPES,
  SEEDANCE_20_FAST_I2V_RESOLUTIONS,
  SEEDANCE_20_RESOLUTIONS,
  SEEDANCE_20_SMALL_RESOLUTIONS,
  SEEDANCE_20_US_RESOLUTIONS,
  SEEDANCE_25_FLASH_I2V_RESOLUTIONS,
  SEEDANCE_25_FLASH_RESOLUTIONS,
  SEEDANCE_25_RESOLUTIONS,
  SEEDANCE_25_US_RESOLUTIONS,
  VEO_ASPECT_RATIOS,
  VEO_LITE_RESOLUTIONS,
  VEO_RESOLUTIONS,
  VIDEO_API_SOURCE,
  VIDEO_OUTPUT_FORMATS,
  VIDEO_RATIOS,
  VIDEO_SEED_RANGE,
  WAN_PRIME_RESOLUTIONS,
  WAN_RATIOS,
  WAN_RESOLUTIONS,
  videoConstraints,
  videoShapeRules,
} from "./constraints";
import { GENERATE_VIDEO_URL } from "./urls";

// ---------------------------------------------------------------------------
// Media references — the three forms Atlas documents, typed
// ---------------------------------------------------------------------------

/**
 * A media reference, in each of the three forms Atlas's schemas name:
 *
 * > "Reference image URLs, Base64, or asset references (asset://<ASSET_ID>)."
 *
 * The three template literals are what autocomplete shows; the open tail is
 * what keeps a **bare** Base64 payload (the second documented form, which
 * carries no prefix of any kind) from being a compile error. Losing the tail
 * would make the type a lie in the other direction.
 */
export type AtlasMediaUrl = `https://${string}` | `http://${string}`;

/** A `data:` URL — the prefixed spelling of the Base64 form. */
export type AtlasMediaDataUrl = `data:${string}`;

/**
 * `asset://<atlas_asset_id>` — an id from Atlas's Asset Library
 * (`POST https://console.atlascloud.ai/api/v1/sd/assets`, the console host,
 * not api.atlascloud.ai), usable once the asset is `Active`. `uploadMedia`
 * answers a temporary URL, not an asset id.
 *
 * > "Asset Library endpoints live on the console host, NOT on the inference
 * > host where generation endpoints live." … "Once an asset reaches Active
 * > status, it can be reused across many generation calls."
 * — https://www.atlascloud.ai/models/bytedance/seedance-2.5/reference-to-video, read 2026-11-12
 */
export type AtlasAssetRef = `asset://${string}`;

/** URL | Base64 | `asset://<ASSET_ID>`. */
export type AtlasMediaRef = AtlasMediaUrl | AtlasMediaDataUrl | AtlasAssetRef | (string & {});

// ---------------------------------------------------------------------------
// Wire types — one arm per curated model id, because at Atlas the ROUTE IS
// THE MODEL and the three routes of a family declare three different schemas.
// ---------------------------------------------------------------------------

/** `ratio` on the Seedance 2.x models; `adaptive` follows the primary input. */
export type AtlasVideoRatio = (typeof VIDEO_RATIOS)[number];
/** `ratio` on Wan 3.0 text-to-video — no `21:9`. */
export type AtlasWanRatio = (typeof WAN_RATIOS)[number];
/** `aspect_ratio` on Veo 3.1. */
export type AtlasVeoAspectRatio = (typeof VEO_ASPECT_RATIOS)[number];
/** `aspect_ratio` on HappyWan — `auto` plus six shapes; edit and extend take `auto` only. */
export type AtlasHappyWanAspectRatio = (typeof HAPPYWAN_ASPECT_RATIOS)[number];
/** `resolution` on every HappyWan route — native tiers only. */
export type AtlasHappyWanResolution = (typeof HAPPYWAN_RESOLUTIONS)[number];
/** `output_format` — Seedance 2.5 and HappyWan. */
export type AtlasOutputFormat = (typeof VIDEO_OUTPUT_FORMATS)[number];
/** `bitrate_mode` — the Seedance 2.0 series only. */
export type AtlasBitrateMode = (typeof BITRATE_MODES)[number];
/** `omni_reference_task_type` — Seedance 2.5 reference-to-video only. */
export type AtlasOmniReferenceTaskType = (typeof OMNI_REFERENCE_TASK_TYPES)[number];

export type AtlasSeedance25Resolution = (typeof SEEDANCE_25_RESOLUTIONS)[number];
export type AtlasSeedance25FlashResolution = (typeof SEEDANCE_25_FLASH_RESOLUTIONS)[number];
export type AtlasSeedance25FlashI2vResolution = (typeof SEEDANCE_25_FLASH_I2V_RESOLUTIONS)[number];
export type AtlasSeedance25UsResolution = (typeof SEEDANCE_25_US_RESOLUTIONS)[number];
export type AtlasSeedance20Resolution = (typeof SEEDANCE_20_RESOLUTIONS)[number];
export type AtlasSeedance20SmallResolution = (typeof SEEDANCE_20_SMALL_RESOLUTIONS)[number];
export type AtlasSeedance20FastI2vResolution = (typeof SEEDANCE_20_FAST_I2V_RESOLUTIONS)[number];
export type AtlasSeedance20UsResolution = (typeof SEEDANCE_20_US_RESOLUTIONS)[number];
export type AtlasWanPrimeResolution = (typeof WAN_PRIME_RESOLUTIONS)[number];
export type AtlasWanResolution = (typeof WAN_RESOLUTIONS)[number];
export type AtlasVeoResolution = (typeof VEO_RESOLUTIONS)[number];
/** Veo 3.1 Lite — "Veo 3.1 Lite does not support 4K." */
export type AtlasVeoLiteResolution = (typeof VEO_LITE_RESOLUTIONS)[number];
/** `bytedance/seedance-2.5/draft-complete` — "1080p or 4k are native Seedance outputs." */
export type AtlasDraftCompleteResolution = (typeof DRAFT_COMPLETE_RESOLUTIONS)[number];
/** `refers[].type` on the Wan 3.0 reference routes. */
export type AtlasReferType = (typeof REFER_TYPES)[number];

/**
 * One `refers` item on `alibaba/wan-3.0/reference-to-video`: "Each item
 * requires a public URL and explicit media type."
 */
export interface AtlasWanRefer {
  url: AtlasMediaRef;
  type: AtlasReferType;
}

/**
 * One `refers` item on `alibaba/wan-3.0-prime/reference-to-video`: "'type' is
 * optional — inferred from the URL when omitted."
 */
export interface AtlasWanPrimeRefer {
  url: AtlasMediaRef;
  type?: AtlasReferType;
}

/** The frame fields — `/image-to-video` routes only. */
interface NoFrames {
  /** `/image-to-video` routes only — at Atlas the route IS the model. */
  image?: never;
  /** `/image-to-video` routes only. */
  last_image?: never;
}

/** The Seedance reference arrays — `/reference-to-video` routes only. */
interface NoReferenceArrays {
  /** Seedance `/reference-to-video` routes only. */
  reference_images?: never;
  /** Seedance `/reference-to-video` routes only. */
  reference_videos?: never;
  /** Seedance `/reference-to-video` routes only. */
  reference_audios?: never;
}

/** Fields that belong to some other family on this route. */
interface NotVeo {
  /** Veo 3.1 only. */
  negative_prompt?: never;
  /** Veo 3.1 reference-to-video only. */
  images?: never;
}

interface NotWan {
  /** Wan 3.0 spells its audio toggle `audio`. */
  audio?: never;
}

interface NotSeedance25 {
  /** Seedance 2.5 only. */
  output_format?: never;
  /** Seedance 2.5 only. */
  draft?: never;
  /** Seedance 2.5 reference-to-video only. */
  omni_reference_task_type?: never;
}

interface NotSeedance20 {
  /** The Seedance 2.0 / 2.0-fast / 2.0-mini series only. */
  bitrate_mode?: never;
}

interface NotSeedance2x {
  /** Seedance 2.x only on Atlas. */
  watermark?: never;
  /** Seedance 2.x only on Atlas. */
  return_last_frame?: never;
}

/** `aspect_ratio` is the Veo 3.1 spelling. */
interface NoAspectRatio {
  /** Veo 3.1 spells it `aspect_ratio`; this route has `ratio`. */
  aspect_ratio?: never;
}

/** `ratio` is the Seedance 2.x / Wan 3.0 spelling. */
interface NoRatio {
  /** The Seedance 2.x and Wan 3.0 routes spell it `ratio`; this route has `aspect_ratio`. */
  ratio?: never;
}

/** The Wan 3.0 reference routes' own fields. */
interface NotWanReference {
  /** Wan 3.0 reference-to-video only — the typed `{ url, type }` reference list. */
  refers?: never;
  /** Wan 3.0 reference-to-video only. */
  enable_thinking?: never;
  /** Wan 3.0 reference-to-video only. */
  file?: never;
  /** Wan 3.0 reference-to-video only. */
  link?: never;
}

interface NotDraftComplete {
  /** `bytedance/seedance-2.5/draft-complete` only. */
  draft_id?: never;
}

// --- Seedance 2.5 ----------------------------------------------------------

interface Seedance25Shared
  extends NotVeo,
    NotWan,
    NotSeedance20,
    NotWanReference,
    NotDraftComplete,
    NoAspectRatio {
  /** Text prompt. Cite references in submission order with `@Image1`, `@Video1`, `@Audio1`. */
  prompt?: string;
  /** 4–30 seconds, or `-1` for the model to choose. Default 5. */
  duration?: number;
  /** Default `"720p"`. `-sr`/`-esr` tiers upscale a smaller native render. */
  resolution?: AtlasSeedance25Resolution;
  /** Synchronized audio in the output. Default true. */
  generate_audio?: boolean;
  /** "AI generated" watermark. Default false. */
  watermark?: boolean;
  /** Also return the clip's last frame as a separate image. Default false. */
  return_last_frame?: boolean;
  /** `"mov"` encodes yuv444p for multi-round editing pipelines. Default `"mp4"`. */
  output_format?: AtlasOutputFormat;
  /**
   * "Generate a draft preview at 480p, overriding resolution. The response
   * carries a draft_id for completing the draft at 1080p with
   * bytedance/seedance-2.5/draft-complete within seven days." Default false.
   */
  draft?: boolean;
  /** Seedance 2.5's schemas declare no `seed`. */
  seed?: never;
}

export interface Seedance25TextToVideoBody extends Seedance25Shared, NoFrames, NoReferenceArrays {
  model: "bytedance/seedance-2.5/text-to-video";
  prompt: string;
  ratio?: AtlasVideoRatio;
  omni_reference_task_type?: never;
}

export interface Seedance25ImageToVideoBody extends Seedance25Shared, NoReferenceArrays {
  model: "bytedance/seedance-2.5/image-to-video";
  /** First frame: URL, Base64, or `asset://<ASSET_ID>`. */
  image: AtlasMediaRef;
  /** Last frame; the model interpolates from `image` to this one. */
  last_image?: AtlasMediaRef;
  /**
   * "Seedance 2.5 image-to-video (first-frame and first+last-frame) accepts
   * only 'adaptive': the output preserves the source image's aspect ratio."
   */
  ratio?: "adaptive";
  omni_reference_task_type?: never;
}

export interface Seedance25ReferenceToVideoBody extends Seedance25Shared, NoFrames {
  model: "bytedance/seedance-2.5/reference-to-video";
  /** Up to 30 reference images. */
  reference_images?: AtlasMediaRef[];
  /** Up to 10 reference videos; combined duration ≤ 30s. */
  reference_videos?: AtlasMediaRef[];
  /** Up to 10 reference audios; audio-only referencing is unique to 2.5. */
  reference_audios?: AtlasMediaRef[];
  ratio?: AtlasVideoRatio;
  /**
   * Validates the omni sub-task's constraints at submit time instead of
   * failing the job asynchronously. `"edit"` requires exactly one
   * `reference_videos` entry, `ratio: "adaptive"` and `duration: -1`.
   */
  omni_reference_task_type?: AtlasOmniReferenceTaskType;
}

// --- Seedance 2.5 Flash & US -----------------------------------------------

interface Seedance25FlashShared extends Omit<Seedance25Shared, "resolution" | "draft"> {
  draft?: never;
}

export interface Seedance25FlashTextToVideoBody extends Seedance25FlashShared, NoFrames, NoReferenceArrays {
  model: "bytedance/seedance-2.5-flash/text-to-video";
  prompt: string;
  resolution?: AtlasSeedance25FlashResolution;
  ratio?: AtlasVideoRatio;
  omni_reference_task_type?: never;
}

export interface Seedance25FlashImageToVideoBody extends Seedance25FlashShared, NoReferenceArrays {
  model: "bytedance/seedance-2.5-flash/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  resolution?: AtlasSeedance25FlashI2vResolution;
  ratio?: "adaptive";
  omni_reference_task_type?: never;
}

export interface Seedance25FlashReferenceToVideoBody extends Seedance25FlashShared, NoFrames {
  model: "bytedance/seedance-2.5-flash/reference-to-video";
  /** Up to 10 reference images. */
  reference_images?: AtlasMediaRef[];
  /** Up to 5 reference videos. */
  reference_videos?: AtlasMediaRef[];
  /** Up to 5 reference audios. */
  reference_audios?: AtlasMediaRef[];
  resolution?: AtlasSeedance25FlashResolution;
  ratio?: AtlasVideoRatio;
  omni_reference_task_type?: AtlasOmniReferenceTaskType;
}

interface Seedance25UsShared extends Omit<Seedance25FlashShared, "watermark" | "return_last_frame"> {
  resolution?: AtlasSeedance25UsResolution;
  watermark?: never;
  return_last_frame?: never;
}

export interface Seedance25UsTextToVideoBody extends Seedance25UsShared, NoFrames, NoReferenceArrays {
  model: "bytedance/seedance-2.5-us/text-to-video";
  prompt: string;
  ratio?: AtlasVideoRatio;
  omni_reference_task_type?: never;
}

export interface Seedance25UsImageToVideoBody extends Seedance25UsShared, NoReferenceArrays {
  model: "bytedance/seedance-2.5-us/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  ratio?: "adaptive";
  omni_reference_task_type?: never;
}

export interface Seedance25UsReferenceToVideoBody extends Seedance25UsShared, NoFrames {
  model: "bytedance/seedance-2.5-us/reference-to-video";
  reference_images?: AtlasMediaRef[];
  reference_videos?: AtlasMediaRef[];
  reference_audios?: AtlasMediaRef[];
  ratio?: AtlasVideoRatio;
  omni_reference_task_type?: AtlasOmniReferenceTaskType;
}

// --- Seedance 2.0 / 2.0-mini / 2.0-fast ------------------------------------

interface Seedance20Shared
  extends NotVeo,
    NotWan,
    NotSeedance25,
    NotWanReference,
    NotDraftComplete,
    NoAspectRatio {
  /** Text prompt. "References like 'image 1', 'video 1' refer to inputs in order." */
  prompt?: string;
  /** 4–15 seconds, or `-1` for the model to choose. Default 5. */
  duration?: number;
  /** Aspect ratio; `adaptive` uses the primary media's. Default `"adaptive"`. */
  ratio?: AtlasVideoRatio;
  /** `"high"` encodes at a higher bitrate. "Does not affect token cost." */
  bitrate_mode?: AtlasBitrateMode;
  /** Synchronized audio in the output. Default true. */
  generate_audio?: boolean;
  /** "Value range: [-1, 2^32-1]. The default -1 means a random seed is used." */
  seed?: number;
  /** "AI generated" watermark. Default false. */
  watermark?: boolean;
  /** Also return the clip's last frame as a separate image. Default false. */
  return_last_frame?: boolean;
}

/** The full 2.0 model is the only 2.0 tier with native `4k` (Seedance 2.5 has it too). */
export interface Seedance20TextToVideoBody extends Seedance20Shared, NoFrames, NoReferenceArrays {
  model: "bytedance/seedance-2.0/text-to-video";
  prompt: string;
  resolution?: AtlasSeedance20Resolution;
}

export interface Seedance20ImageToVideoBody extends Seedance20Shared, NoReferenceArrays {
  model: "bytedance/seedance-2.0/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  resolution?: AtlasSeedance20Resolution;
}

export interface Seedance20ReferenceToVideoBody extends Seedance20Shared, NoFrames {
  model: "bytedance/seedance-2.0/reference-to-video";
  /** Up to 9 reference images. */
  reference_images?: AtlasMediaRef[];
  /** Up to 3 reference videos; total duration ≤ 15s. */
  reference_videos?: AtlasMediaRef[];
  /** Up to 3 reference audios. "Must include at least 1 reference video or image." */
  reference_audios?: AtlasMediaRef[];
  resolution?: AtlasSeedance20Resolution;
}

export interface Seedance20MiniTextToVideoBody
  extends Seedance20Shared,
    NoFrames,
    NoReferenceArrays {
  model: "bytedance/seedance-2.0-mini/text-to-video";
  prompt: string;
  resolution?: AtlasSeedance20SmallResolution;
}

export interface Seedance20MiniImageToVideoBody extends Seedance20Shared, NoReferenceArrays {
  model: "bytedance/seedance-2.0-mini/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  resolution?: AtlasSeedance20SmallResolution;
}

export interface Seedance20MiniReferenceToVideoBody extends Seedance20Shared, NoFrames {
  model: "bytedance/seedance-2.0-mini/reference-to-video";
  reference_images?: AtlasMediaRef[];
  reference_videos?: AtlasMediaRef[];
  reference_audios?: AtlasMediaRef[];
  resolution?: AtlasSeedance20SmallResolution;
}

export interface Seedance20FastTextToVideoBody
  extends Seedance20Shared,
    NoFrames,
    NoReferenceArrays {
  model: "bytedance/seedance-2.0-fast/text-to-video";
  prompt: string;
  resolution?: AtlasSeedance20SmallResolution;
}

export interface Seedance20FastImageToVideoBody extends Seedance20Shared, NoReferenceArrays {
  model: "bytedance/seedance-2.0-fast/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  resolution?: AtlasSeedance20FastI2vResolution;
}

export interface Seedance20FastReferenceToVideoBody extends Seedance20Shared, NoFrames {
  model: "bytedance/seedance-2.0-fast/reference-to-video";
  reference_images?: AtlasMediaRef[];
  reference_videos?: AtlasMediaRef[];
  reference_audios?: AtlasMediaRef[];
  resolution?: AtlasSeedance20SmallResolution;
}

interface Seedance20UsShared extends Omit<Seedance20Shared, "watermark" | "return_last_frame"> {
  resolution?: AtlasSeedance20UsResolution;
  watermark?: never;
  return_last_frame?: never;
}

export interface Seedance20UsTextToVideoBody extends Seedance20UsShared, NoFrames, NoReferenceArrays {
  model: "bytedance/seedance-2.0-us/text-to-video";
  prompt: string;
}

export interface Seedance20UsImageToVideoBody extends Seedance20UsShared, NoReferenceArrays {
  model: "bytedance/seedance-2.0-us/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
}

export interface Seedance20UsReferenceToVideoBody extends Seedance20UsShared, NoFrames {
  model: "bytedance/seedance-2.0-us/reference-to-video";
  reference_images?: AtlasMediaRef[];
  reference_videos?: AtlasMediaRef[];
  reference_audios?: AtlasMediaRef[];
}

// --- Alibaba Wan 3.0 -------------------------------------------------------

/** Wan spells the audio toggle `audio` and requires `prompt` on every route. */
interface WanShared
  extends NotVeo,
    NotSeedance25,
    NotSeedance20,
    NotSeedance2x,
    NotDraftComplete,
    NoAspectRatio,
    NoReferenceArrays {
  /** Required on every Wan route. "up to 20000 characters". */
  prompt: string;
  /** 2–30 seconds, or `-1` for "smart-duration". Default 5. */
  duration?: number;
  /** "Whether the output video includes an audio track. Same price either way." */
  audio?: boolean;
  /** "-1 means a random seed will be used." */
  seed?: number;
  /** Wan's schemas declare no `generate_audio`; the toggle is `audio`. */
  generate_audio?: never;
}

export interface Wan30PrimeTextToVideoBody extends WanShared, NoFrames, NotWanReference {
  model: "alibaba/wan-3.0-prime/text-to-video";
  /** The same lower-case `-esr` ladder Wan 3.0 publishes. */
  resolution?: AtlasWanPrimeResolution;
  ratio?: AtlasWanRatio;
}

export interface Wan30PrimeImageToVideoBody extends WanShared, NotWanReference {
  model: "alibaba/wan-3.0-prime/image-to-video";
  /** "First frame of the video (strict first-frame mode). Public URL." */
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  resolution?: AtlasWanPrimeResolution;
  /** Wan's image-to-video schema has no `ratio`: the first frame decides it. */
  ratio?: never;
}

export interface Wan30TextToVideoBody extends WanShared, NoFrames, NotWanReference {
  model: "alibaba/wan-3.0/text-to-video";
  /** Lower-case, with an `-esr` enhancement ladder. */
  resolution?: AtlasWanResolution;
  ratio?: AtlasWanRatio;
}

export interface Wan30ImageToVideoBody extends WanShared, NotWanReference {
  model: "alibaba/wan-3.0/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  resolution?: AtlasWanResolution;
  ratio?: never;
}

/**
 * The two Wan 3.0 reference routes: references are ONE typed list, and "Reference
 * mode is mutually exclusive with first/last-frame mode".
 */
interface WanReferenceShared extends WanShared, NoFrames {
  /** Lower-case, with the `-esr` ladder — on the prime route too. */
  resolution?: AtlasWanResolution;
  /** `adaptive` lets "the model choose from the references". Default `"adaptive"`. */
  ratio?: AtlasWanRatio;
  /**
   * A document to parse — "docx, doc, xlsx, xls, pptx, ppt, pdf, txt, key,
   * pages, numbers, md; <= 100MB, <= 50 pages". Public URL; requires
   * `enable_thinking`; mutually exclusive with `link`.
   */
  file?: string;
  /** A public webpage to parse ("Only pages that need no login"); requires `enable_thinking`; mutually exclusive with `file`. */
  link?: string;
}

export interface Wan30ReferenceToVideoBody extends WanReferenceShared {
  model: "alibaba/wan-3.0/reference-to-video";
  /** Up to 20 items, each `{ url, type }` — `type` is required on this route. */
  refers?: AtlasWanRefer[];
  /**
   * "Enable deep thinking mode. Required when providing a file or link input
   * (document / webpage parsing)." Default false.
   */
  enable_thinking?: boolean;
}

export interface Wan30PrimeReferenceToVideoBody extends WanReferenceShared {
  model: "alibaba/wan-3.0-prime/reference-to-video";
  /** Up to 20 items: ≤ 10 images, ≤ 5 videos (total ≤ 15 s), ≤ 5 audios (total ≤ 15 s). */
  refers?: AtlasWanPrimeRefer[];
  /**
   * "Enable deep thinking mode. Required when providing a file or link input
   * (document / webpage parsing)." Default true in the schema (the page's
   * vendor table says false).
   */
  enable_thinking?: boolean;
}

// --- Google Veo 3.1 --------------------------------------------------------

interface VeoShared
  extends NotWan,
    NotSeedance25,
    NotSeedance20,
    NotSeedance2x,
    NotWanReference,
    NotDraftComplete,
    NoRatio,
    NoReferenceArrays {
  /** Required on every Veo route. */
  prompt: string;
  /** 8, 4 or 6 seconds. Default 8. `1080p`/`4k` lock it to 8. */
  duration?: number;
  /** Default **false** here — the opposite of Seedance's default. */
  generate_audio?: boolean;
  negative_prompt?: string;
  resolution?: AtlasVeoResolution;
  seed?: number;
}

export interface Veo31TextToVideoBody extends VeoShared, NoFrames {
  model: "google/veo3.1/text-to-video";
  aspect_ratio?: AtlasVeoAspectRatio;
  images?: never;
}

export interface Veo31ImageToVideoBody extends VeoShared {
  model: "google/veo3.1/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  aspect_ratio?: AtlasVeoAspectRatio;
  images?: never;
}

export interface Veo31ReferenceToVideoBody extends VeoShared, NoFrames {
  model: "google/veo3.1/reference-to-video";
  /** "Accepts 1 to 3 images" — URL or Base64, ≤ 50MB each. */
  images: AtlasMediaRef[];
  /** Fixed at 8: this route's `duration` enum has one member. */
  duration?: 8;
  /**
   * Absent from the schema's `properties`, even though its
   * `x-order-properties` lists it — an Atlas schema bug, recorded in
   * ./models.ts. The reference images decide the shape.
   */
  aspect_ratio?: never;
}

/** Veo 3.1 Fast: each schema is its Veo 3.1 sibling's, `model` aside. */
export interface Veo31FastTextToVideoBody extends VeoShared, NoFrames {
  model: "google/veo3.1-fast/text-to-video";
  aspect_ratio?: AtlasVeoAspectRatio;
  images?: never;
}

export interface Veo31FastImageToVideoBody extends VeoShared {
  model: "google/veo3.1-fast/image-to-video";
  image: AtlasMediaRef;
  last_image?: AtlasMediaRef;
  aspect_ratio?: AtlasVeoAspectRatio;
  images?: never;
}

/** Veo 3.1 Lite: no 4K, no audio toggle, no `negative_prompt`. */
interface VeoLiteShared extends VeoShared {
  /** 4, 6 or 8 seconds. Default 8. `1080p` locks it to 8. */
  duration?: number;
  /** Default `"720p"`. "Veo 3.1 Lite does not support 4K." */
  resolution?: AtlasVeoLiteResolution;
  /** No toggle: "Audio is always generated". */
  generate_audio?: never;
  /** The Lite schemas declare no `negative_prompt`. */
  negative_prompt?: never;
  aspect_ratio?: AtlasVeoAspectRatio;
  images?: never;
}

export interface Veo31LiteTextToVideoBody extends VeoLiteShared, NoFrames {
  model: "google/veo3.1-lite/text-to-video";
}

export interface Veo31LiteImageToVideoBody extends VeoLiteShared {
  model: "google/veo3.1-lite/image-to-video";
  /** "Input image up to 8MB per Veo 3.1 Lite limits." URL, data URL or raw Base64. */
  image: AtlasMediaRef;
  /** No last frame here — `google/veo3.1-lite/start-end-frame-to-video` takes one. */
  last_image?: never;
}

export interface Veo31LiteStartEndFrameToVideoBody extends VeoLiteShared {
  model: "google/veo3.1-lite/start-end-frame-to-video";
  /** "Must be used together with last_image (lastFrame in the API)." ≤ 8 MB. */
  image: AtlasMediaRef;
  /** "Final frame for interpolation … Must be used together with image." ≤ 8 MB. */
  last_image: AtlasMediaRef;
}

// --- Seedance 2.5 draft completion ------------------------------------------

/**
 * The second step of Seedance 2.5's draft mode: render the final of a draft
 * made with `draft: true` on one of the three 2.5 routes. "The final is
 * rendered at 1080p or 4k from the draft's own prompt, inputs, duration,
 * aspect ratio, seed and audio settings; do not send those fields again. A
 * draft can be completed any number of times within 7 days of its creation;
 * each completion is a separate task."
 */
export interface Seedance25DraftCompleteBody
  extends NoFrames,
    NoReferenceArrays,
    NotVeo,
    NotWan,
    NotSeedance20,
    NotWanReference,
    NoAspectRatio {
  model: "bytedance/seedance-2.5/draft-complete";
  /** The draft's prediction id, returned as `draft_id` when the draft was generated. */
  draft_id: string;
  /** Default `"1080p"`. `4k` is in the schema; the model page says 1080p. */
  resolution?: AtlasDraftCompleteResolution;
  /** `"mov"` encodes yuv444p for multi-round editing pipelines. Default `"mp4"`. */
  output_format?: AtlasOutputFormat;
  /** Default false. */
  watermark?: boolean;
  /** Also return the clip's last frame as a separate image. Default false. */
  return_last_frame?: boolean;
  /** Inherited from the draft. */
  prompt?: never;
  /** Inherited from the draft. */
  duration?: never;
  /** Inherited from the draft. */
  ratio?: never;
  /** Inherited from the draft. */
  generate_audio?: never;
  /** Inherited from the draft. */
  seed?: never;
  /** This route completes a draft; the 2.5 generation routes make one. */
  draft?: never;
  /** Seedance 2.5 reference-to-video only. */
  omni_reference_task_type?: never;
}

// --- Alibaba HappyWan --------------------------------------------------------

/**
 * One HappyWan model behind five routes, sharing one delivery surface: Veo's
 * `aspect_ratio` spelling with an `auto` member, Seedance's `generate_audio`,
 * `output_format`, `watermark` and `return_last_frame` — and no `seed`.
 */
interface HappyWanShared
  extends NotVeo,
    NotWan,
    NotSeedance20,
    NotWanReference,
    NotDraftComplete,
    NoRatio {
  /** "Chinese or English, up to 20000 characters (longer input is truncated)." */
  prompt?: string;
  /** 2–45 seconds, or `-1` (the default) for "smart duration: the model picks the length". */
  duration?: number;
  /** Default `"1080p"`. */
  resolution?: AtlasHappyWanResolution;
  /** Default `"auto"`. */
  aspect_ratio?: AtlasHappyWanAspectRatio;
  /** An audio track (dialogue, music, effects). Default true. "Same price either way." */
  generate_audio?: boolean;
  /** Default `"mp4"`. */
  output_format?: AtlasOutputFormat;
  /** Also return the last frame as a JPEG (same size as the video, no watermark). Default false. */
  return_last_frame?: boolean;
  /** Default false. */
  watermark?: boolean;
  /** "Seed Not available" — HappyWan's model page. */
  seed?: never;
  /** Seedance 2.5 only. */
  draft?: never;
  /** Seedance 2.5 reference-to-video only. */
  omni_reference_task_type?: never;
}

export interface HappyWanTextToVideoBody extends HappyWanShared, NoFrames, NoReferenceArrays {
  model: "alibaba/happywan/text-to-video";
  prompt: string;
}

/**
 * "Provide image, last_image, or both" — the schema's `anyOf`, checked at
 * run time. `prompt` is optional here: "the model can animate the frame(s)
 * on its own."
 */
export interface HappyWanImageToVideoBody extends HappyWanShared, NoReferenceArrays {
  model: "alibaba/happywan/image-to-video";
  /** First frame — "used strictly as the first frame". URL or Base64 data URI, ≤ 30MB. */
  image?: AtlasMediaRef;
  /** Last frame. "Alone it generates the video leading up to this frame." */
  last_image?: AtlasMediaRef;
}

/**
 * "Any mix of up to 50 images, 10 videos and 10 audio clips" — at least one,
 * the schema's `anyOf`. Cite them in `prompt` as "图1", "视频1", "音频1".
 */
export interface HappyWanReferenceToVideoBody extends HappyWanShared, NoFrames {
  model: "alibaba/happywan/reference-to-video";
  prompt: string;
  /** Up to 50. URL or Base64 data URI. */
  reference_images?: AtlasMediaRef[];
  /** Up to 10, combined ≤ 45s. "Public URL only (Base64 is not supported)." Billed at the output rate. */
  reference_videos?: AtlasMediaRef[];
  /** Up to 10, combined ≤ 45s. wav / mp3. */
  reference_audios?: AtlasMediaRef[];
}

/** Edit and extend: a source clip, optional image and audio references. */
interface HappyWanSourceVideoShared extends HappyWanShared, NoFrames {
  prompt: string;
  /** The source clip: 2–45s, mp4 / mov. "Public URL only (Base64 is not supported)." */
  video: AtlasMediaRef;
  /** Up to 50. */
  reference_images?: AtlasMediaRef[];
  /** Up to 10, combined ≤ 45s. */
  reference_audios?: AtlasMediaRef[];
  /** The clip is `video`; reference clips are `alibaba/happywan/reference-to-video`'s. */
  reference_videos?: never;
  /** "Fixed to 'auto': the output keeps the input video's aspect ratio." */
  aspect_ratio?: "auto";
}

export interface HappyWanVideoEditBody extends HappyWanSourceVideoShared {
  model: "alibaba/happywan/video-edit";
  /** "Fixed to -1 for video editing: the output length follows the input video." */
  duration?: -1;
}

export interface HappyWanVideoExtendBody extends HappyWanSourceVideoShared {
  model: "alibaba/happywan/video-extend";
  /**
   * 2–45 seconds, or `-1`. "One-way extension (forward or backward): the
   * length of the new segment only … Two-way extension: the total length of
   * the output including the input clip". The prompt names the direction.
   */
  duration?: number;
}

export interface HappyWanPrimeTextToVideoBody extends Omit<HappyWanTextToVideoBody, "model"> {
  model: "alibaba/happywan-prime/text-to-video";
}
export interface HappyWanPrimeImageToVideoBody extends Omit<HappyWanImageToVideoBody, "model"> {
  model: "alibaba/happywan-prime/image-to-video";
}
export interface HappyWanPrimeReferenceToVideoBody
  extends Omit<HappyWanReferenceToVideoBody, "model"> {
  model: "alibaba/happywan-prime/reference-to-video";
}
export interface HappyWanPrimeVideoEditBody extends Omit<HappyWanVideoEditBody, "model"> {
  model: "alibaba/happywan-prime/video-edit";
}
export interface HappyWanPrimeVideoExtendBody extends Omit<HappyWanVideoExtendBody, "model"> {
  model: "alibaba/happywan-prime/video-extend";
}

// --- The union -------------------------------------------------------------

/** Escape hatch for ids unmodel has no arm for (new Atlas models). */
export interface UnknownVideoModelBody<Model extends string> {
  model: FutureModelId<Model, keyof VideoBodyByModel>;
  [key: string]: unknown;
}

/**
 * Closed over the curated models by default. Supply a future id to opt into the
 * loose arm: `GenerateVideoBody<"kwaivgi/kling-v3.0-pro/text-to-video">`.
 */
export type GenerateVideoBody<FutureModel extends string = never> =
  | Seedance25TextToVideoBody
  | Seedance25ImageToVideoBody
  | Seedance25ReferenceToVideoBody
  | Seedance25FlashTextToVideoBody
  | Seedance25FlashImageToVideoBody
  | Seedance25FlashReferenceToVideoBody
  | Seedance25UsTextToVideoBody
  | Seedance25UsImageToVideoBody
  | Seedance25UsReferenceToVideoBody
  | Seedance20TextToVideoBody
  | Seedance20ImageToVideoBody
  | Seedance20ReferenceToVideoBody
  | Seedance20MiniTextToVideoBody
  | Seedance20MiniImageToVideoBody
  | Seedance20MiniReferenceToVideoBody
  | Seedance20FastTextToVideoBody
  | Seedance20FastImageToVideoBody
  | Seedance20FastReferenceToVideoBody
  | Seedance20UsTextToVideoBody
  | Seedance20UsImageToVideoBody
  | Seedance20UsReferenceToVideoBody
  | Wan30PrimeTextToVideoBody
  | Wan30PrimeImageToVideoBody
  | Wan30TextToVideoBody
  | Wan30ImageToVideoBody
  | Veo31TextToVideoBody
  | Veo31ImageToVideoBody
  | Veo31ReferenceToVideoBody
  | Veo31FastTextToVideoBody
  | Veo31FastImageToVideoBody
  | Veo31LiteTextToVideoBody
  | Veo31LiteImageToVideoBody
  | Veo31LiteStartEndFrameToVideoBody
  | Seedance25DraftCompleteBody
  | Wan30ReferenceToVideoBody
  | Wan30PrimeReferenceToVideoBody
  | HappyWanTextToVideoBody
  | HappyWanImageToVideoBody
  | HappyWanReferenceToVideoBody
  | HappyWanVideoEditBody
  | HappyWanVideoExtendBody
  | UnknownVideoModelBody<FutureModel>;

interface VideoBodyByModel {
  "bytedance/seedance-2.5/text-to-video": Seedance25TextToVideoBody;
  "bytedance/seedance-2.5/image-to-video": Seedance25ImageToVideoBody;
  "bytedance/seedance-2.5/reference-to-video": Seedance25ReferenceToVideoBody;
  "bytedance/seedance-2.5-flash/text-to-video": Seedance25FlashTextToVideoBody;
  "bytedance/seedance-2.5-flash/image-to-video": Seedance25FlashImageToVideoBody;
  "bytedance/seedance-2.5-flash/reference-to-video": Seedance25FlashReferenceToVideoBody;
  "bytedance/seedance-2.5-us/text-to-video": Seedance25UsTextToVideoBody;
  "bytedance/seedance-2.5-us/image-to-video": Seedance25UsImageToVideoBody;
  "bytedance/seedance-2.5-us/reference-to-video": Seedance25UsReferenceToVideoBody;
  "bytedance/seedance-2.0/text-to-video": Seedance20TextToVideoBody;
  "bytedance/seedance-2.0/image-to-video": Seedance20ImageToVideoBody;
  "bytedance/seedance-2.0/reference-to-video": Seedance20ReferenceToVideoBody;
  "bytedance/seedance-2.0-mini/text-to-video": Seedance20MiniTextToVideoBody;
  "bytedance/seedance-2.0-mini/image-to-video": Seedance20MiniImageToVideoBody;
  "bytedance/seedance-2.0-mini/reference-to-video": Seedance20MiniReferenceToVideoBody;
  "bytedance/seedance-2.0-fast/text-to-video": Seedance20FastTextToVideoBody;
  "bytedance/seedance-2.0-fast/image-to-video": Seedance20FastImageToVideoBody;
  "bytedance/seedance-2.0-fast/reference-to-video": Seedance20FastReferenceToVideoBody;
  "bytedance/seedance-2.0-us/text-to-video": Seedance20UsTextToVideoBody;
  "bytedance/seedance-2.0-us/image-to-video": Seedance20UsImageToVideoBody;
  "bytedance/seedance-2.0-us/reference-to-video": Seedance20UsReferenceToVideoBody;
  "alibaba/wan-3.0-prime/text-to-video": Wan30PrimeTextToVideoBody;
  "alibaba/wan-3.0-prime/image-to-video": Wan30PrimeImageToVideoBody;
  "alibaba/wan-3.0/text-to-video": Wan30TextToVideoBody;
  "alibaba/wan-3.0/image-to-video": Wan30ImageToVideoBody;
  "google/veo3.1/text-to-video": Veo31TextToVideoBody;
  "google/veo3.1/image-to-video": Veo31ImageToVideoBody;
  "google/veo3.1/reference-to-video": Veo31ReferenceToVideoBody;
  "google/veo3.1-fast/text-to-video": Veo31FastTextToVideoBody;
  "google/veo3.1-fast/image-to-video": Veo31FastImageToVideoBody;
  "google/veo3.1-lite/text-to-video": Veo31LiteTextToVideoBody;
  "google/veo3.1-lite/image-to-video": Veo31LiteImageToVideoBody;
  "google/veo3.1-lite/start-end-frame-to-video": Veo31LiteStartEndFrameToVideoBody;
  "bytedance/seedance-2.5/draft-complete": Seedance25DraftCompleteBody;
  "alibaba/wan-3.0/reference-to-video": Wan30ReferenceToVideoBody;
  "alibaba/wan-3.0-prime/reference-to-video": Wan30PrimeReferenceToVideoBody;
  "alibaba/happywan/text-to-video": HappyWanTextToVideoBody;
  "alibaba/happywan/image-to-video": HappyWanImageToVideoBody;
  "alibaba/happywan/reference-to-video": HappyWanReferenceToVideoBody;
  "alibaba/happywan/video-edit": HappyWanVideoEditBody;
  "alibaba/happywan/video-extend": HappyWanVideoExtendBody;
  "alibaba/happywan-prime/text-to-video": HappyWanPrimeTextToVideoBody;
  "alibaba/happywan-prime/image-to-video": HappyWanPrimeImageToVideoBody;
  "alibaba/happywan-prime/reference-to-video": HappyWanPrimeReferenceToVideoBody;
  "alibaba/happywan-prime/video-edit": HappyWanPrimeVideoEditBody;
  "alibaba/happywan-prime/video-extend": HappyWanPrimeVideoExtendBody;
}

/** Resolves a model id literal to its exact Tier-A arm. */
type VideoArm<M extends string> = M extends keyof VideoBodyByModel
  ? VideoBodyByModel[M]
  : UnknownVideoModelBody<M>;

/** Runtime implementation type; the public alias stays closed by default. */
type AnyGenerateVideoBody = GenerateVideoBody<string>;
type VideoModelInput = keyof VideoBodyByModel | (string & {});

// ---------------------------------------------------------------------------
// Schema — the UNION of every curated model's fields, deliberately loose.
//
// Atlas publishes one Input schema per model, so no single zod object is any
// model's schema. What this one is for is layer 1: shapes and types, plus the
// `unknown_param` sweep over keys no Atlas video model declares. Which fields a
// given model actually has is `videoConstraints`' `deny` table, and which of
// them it REQUIRES is `videoShapeRules[model].required` (checkRequired below).
// ---------------------------------------------------------------------------

const mediaArraySchema = z.array(z.string().min(1));

const videoSchema = z.looseObject({
  model: z.string().min(1),
  prompt: z.string().optional(),
  image: z.string().min(1).optional(),
  last_image: z.string().min(1).optional(),
  video: z.string().min(1).optional(),
  images: mediaArraySchema.optional(),
  reference_images: mediaArraySchema.optional(),
  reference_videos: mediaArraySchema.optional(),
  reference_audios: mediaArraySchema.optional(),
  duration: z.number().int().optional(),
  resolution: z.string().optional(),
  ratio: z.string().optional(),
  aspect_ratio: z.string().optional(),
  generate_audio: z.boolean().optional(),
  audio: z.boolean().optional(),
  negative_prompt: z.string().optional(),
  watermark: z.boolean().optional(),
  return_last_frame: z.boolean().optional(),
  output_format: z.enum(VIDEO_OUTPUT_FORMATS).optional(),
  draft: z.boolean().optional(),
  omni_reference_task_type: z.enum(OMNI_REFERENCE_TASK_TYPES).optional(),
  bitrate_mode: z.enum(BITRATE_MODES).optional(),
  seed: z.number().int().min(VIDEO_SEED_RANGE.min).max(VIDEO_SEED_RANGE.max).optional(),
  refers: z
    .array(z.object({ url: z.string().min(1), type: z.enum(REFER_TYPES).optional() }))
    .optional(),
  enable_thinking: z.boolean().optional(),
  file: z.string().min(1).optional(),
  link: z.string().min(1).optional(),
  draft_id: z.string().min(1).optional(),
});

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

type AnyRecord = Record<string, unknown>;

/**
 * The fields a model's own schema lists as `required`, minus `model` (which the
 * zod schema already demands).
 *
 * This is per-model rather than per-schema because Atlas's documents
 * disagree: `prompt` is required on every text route and on every Wan route,
 * optional on the Seedance image routes ("Optional but recommended"), absent
 * from the required list on the Seedance reference routes — where the
 * *references* are the input — and absent altogether from Seedance 2.5
 * draft-complete, which requires `draft_id` instead.
 *
 * HappyWan's image and reference routes add an `anyOf` over their media
 * fields (`requiredAnyOf`): none of them is required, one of them is.
 */
function checkRequired(
  params: AnyGenerateVideoBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (info === undefined) return;
  const rule = videoShapeRules[params.model];
  if (rule === undefined) return;
  const record = params as AnyRecord;
  const present = (field: string): boolean => {
    const value = record[field];
    return value !== undefined && !(Array.isArray(value) && value.length === 0);
  };
  for (const field of rule.required) {
    if (present(field)) continue;
    ctx.report({
      code: "invalid_shape",
      path: [field],
      model: params.model,
      message: `\`${field}\` is required by "${params.model}" (its Input schema lists it in \`required\`).`,
      meta: { source: VIDEO_API_SOURCE },
    });
  }
  const anyOf = rule.requiredAnyOf;
  if (anyOf === undefined || anyOf.some(present)) return;
  ctx.report({
    code: "invalid_shape",
    path: [anyOf[0]!],
    model: params.model,
    message: `"${params.model}" requires at least one of ${anyOf.map((field) => `\`${field}\``).join(", ")} (its Input schema's \`anyOf\`).`,
    meta: { fields: [...anyOf], source: VIDEO_API_SOURCE },
  });
}

/**
 * `duration` — the enum the schema publishes, and the `-1` sentinel where it
 * is a member.
 */
function checkDuration(
  params: AnyGenerateVideoBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const duration = (params as AnyRecord)["duration"];
  if (typeof duration !== "number" || info === undefined) return;
  const rule = videoShapeRules[params.model];
  if (rule === undefined) return;
  // A route with no `duration` field at all: its deny rule already said so.
  if (rule.durations.length === 0 && !rule.allowsAutoDuration) return;

  if (duration === AUTO_DURATION) {
    if (rule.allowsAutoDuration) return;
    ctx.report({
      code: "invalid_enum_value",
      path: ["duration"],
      model: params.model,
      message: `\`duration: -1\` (model-selected length) is an enum member on the Seedance 2.x, Wan 3.0 and HappyWan models; "${params.model}" takes ${rule.minDuration}–${rule.maxDuration} seconds.`,
      meta: { min: rule.minDuration, max: rule.maxDuration, source: VIDEO_API_SOURCE },
    });
    return;
  }

  const allowed = rule.durations;
  if (allowed.length === 0) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["duration"],
      model: params.model,
      message: `\`duration\` is fixed to -1 on "${params.model}" (its schema's enum has that one member: the output length follows the input video); got ${duration}.`,
      meta: { allowed: [AUTO_DURATION], value: duration, source: VIDEO_API_SOURCE },
    });
    return;
  }
  if (!allowed.includes(duration)) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["duration"],
      model: params.model,
      message: `\`duration\` must be one of ${allowed.join(", ")}${rule.allowsAutoDuration ? " (or -1)" : ""} for "${params.model}"; got ${duration}.`,
      meta: { allowed: [...allowed], value: duration, source: VIDEO_API_SOURCE },
    });
    return;
  }
}

/**
 * Veo's `allOf` conditional, which is the one cross-field rule Atlas
 * expresses in JSON Schema rather than in prose — quoted per model, because
 * the families state it differently:
 *
 * > "When resolution is 1080p or 4k, duration must be 8 (seconds)." (Veo 3.1, 3.1 Fast)
 * > "When resolution is 1080p, duration must be 8 (seconds)." (Veo 3.1 Lite)
 */
function checkResolutionDuration(
  params: AnyGenerateVideoBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (info === undefined) return;
  const rule = videoShapeRules[params.model];
  const locked = rule?.durationLockedAtHighResolution;
  const locking = rule?.lockingResolutions;
  if (locked === undefined || locking === undefined) return;
  const record = params as AnyRecord;
  const resolution = record["resolution"];
  const duration = record["duration"];
  if (typeof resolution !== "string" || !locking.includes(resolution)) return;
  if (typeof duration !== "number" || locked.includes(duration)) return;
  ctx.report({
    code: "invalid_enum_value",
    path: ["duration"],
    model: params.model,
    message: `"When resolution is ${locking.join(" or ")}, duration must be ${locked.join(" or ")} (seconds)." — got ${duration} at \`resolution: ${JSON.stringify(resolution)}\`.`,
    meta: { allowed: [...locked], value: duration, source: VIDEO_API_SOURCE },
  });
}

interface ReferenceCounts {
  images: number;
  videos: number;
  audios: number;
}

function referenceCounts(params: AnyGenerateVideoBody): ReferenceCounts {
  const record = params as AnyRecord;
  const count = (key: string): number => {
    const value = record[key];
    return Array.isArray(value) ? value.length : 0;
  };
  return {
    // Veo 3.1 spells its reference array `images`; Seedance spells it
    // `reference_images`. One counter, because both are capped the same way.
    images: count("reference_images") + count("images"),
    videos: count("reference_videos"),
    audios: count("reference_audios"),
  };
}

/** The `minItems`/`maxItems` bounds, and the audio-only rule the 2.0 series has. */
function checkReferences(
  params: AnyGenerateVideoBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (info === undefined) return;
  const rule = videoShapeRules[params.model];
  if (rule === undefined) return;
  const counts = referenceCounts(params);
  const record = params as AnyRecord;

  const cap = (count: number, max: number, min: number, key: string, label: string): void => {
    if (record[key] === undefined) return;
    // A field this model does not have at all is `videoConstraints`' business:
    // its deny rule names the id to pick instead, which is the better message.
    if (max === 0) return;
    // …and a REQUIRED array that arrived empty is `checkRequired`'s, so the
    // caller reads one issue rather than two spellings of it.
    if (count === 0 && rule.required.includes(key)) return;
    if (count > max) {
      ctx.report({
        code: "unsupported_capability",
        path: [key],
        model: params.model,
        message: `"${params.model}" accepts at most ${max} ${label}; got ${count}.`,
        meta: { count, limit: max, source: VIDEO_API_SOURCE },
      });
      return;
    }
    if (count < min) {
      ctx.report({
        code: "invalid_shape",
        path: [key],
        model: params.model,
        message: `\`${key}\` must contain at least ${min} ${label} for "${params.model}"; got ${count}.`,
        meta: { count, min, source: VIDEO_API_SOURCE },
      });
    }
  };

  cap(counts.images, rule.maxReferenceImages, rule.minReferenceImages, "reference_images", "reference images");
  cap(counts.images, rule.maxReferenceImages, rule.minReferenceImages, "images", "reference images");
  cap(counts.videos, rule.maxReferenceVideos, rule.minReferenceImages, "reference_videos", "reference videos");
  cap(counts.audios, rule.maxReferenceAudios, rule.minReferenceImages, "reference_audios", "reference audio clips");

  if (
    !rule.supportsAudioOnlyReference &&
    counts.audios > 0 &&
    counts.images === 0 &&
    counts.videos === 0
  ) {
    ctx.report({
      code: "unsupported_capability",
      path: ["reference_audios"],
      model: params.model,
      message: `"${params.model}" does not support audio-only input: "Must include at least 1 reference video or image."`,
      meta: { source: VIDEO_API_SOURCE },
    });
  }
}

/**
 * `omni_reference_task_type` — Seedance 2.5's submit-time sub-task validation.
 *
 * "'edit' edits an existing video and requires exactly one reference_videos
 * entry of 4-30s, ratio 'adaptive', and duration -1. 'extend' extends an
 * existing video and requires exactly one reference_videos entry and ratio
 * 'adaptive'."
 */
function checkOmniTaskType(
  params: AnyGenerateVideoBody,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const taskType = (params as AnyRecord)["omni_reference_task_type"];
  if (taskType !== "edit" && taskType !== "extend") return;
  const record = params as AnyRecord;
  const videos = referenceCounts(params).videos;
  if (videos !== 1) {
    ctx.report({
      code: "invalid_shape",
      path: ["reference_videos"],
      model: params.model,
      message: `\`omni_reference_task_type: "${taskType}"\` requires exactly one \`reference_videos\` entry; got ${videos}.`,
      meta: { count: videos, source: VIDEO_API_SOURCE },
    });
  }
  const ratio = record["ratio"];
  if (typeof ratio === "string" && ratio !== "adaptive") {
    ctx.report({
      code: "invalid_enum_value",
      path: ["ratio"],
      model: params.model,
      message: `\`omni_reference_task_type: "${taskType}"\` requires \`ratio: "adaptive"\` (the source video's ratio is preserved); got ${JSON.stringify(ratio)}.`,
      meta: { value: ratio, source: VIDEO_API_SOURCE },
    });
  }
  const duration = record["duration"];
  if (taskType === "edit" && typeof duration === "number" && duration !== AUTO_DURATION) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["duration"],
      model: params.model,
      message: `\`omni_reference_task_type: "edit"\` keeps the input clip's length: \`duration\` must be -1, got ${duration}.`,
      meta: { value: duration, source: VIDEO_API_SOURCE },
    });
  }
}

/**
 * The two models whose shape field is pinned to `adaptive` by the schema, said
 * with the schema's own sentence rather than as a bare enum miss.
 *
 * `videoConstraints` already narrows `ratio` to `["adaptive"]` on Seedance 2.5
 * image-to-video, so this check exists for the message: the reason is a
 * property of the ROUTE ("the output preserves the source image's aspect
 * ratio"), and an `invalid_enum_value` listing one member does not say it.
 */
function checkAdaptiveRatio(
  params: AnyGenerateVideoBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (info === undefined) return;
  const rule = videoShapeRules[params.model];
  if (rule?.forcesAdaptiveRatio !== true) return;
  const ratio = (params as AnyRecord)["ratio"];
  if (typeof ratio !== "string" || ratio === "adaptive") return;
  ctx.report({
    code: "unsupported_capability",
    path: ["ratio"],
    model: params.model,
    message: `"Seedance 2.5 image-to-video (first-frame and first+last-frame) accepts only 'adaptive': the output preserves the source image's aspect ratio." — got ${JSON.stringify(ratio)}.`,
    meta: { value: ratio, source: VIDEO_API_SOURCE },
  });
}

/**
 * `refers` on the Wan 3.0 reference routes: the array's `maxItems`, the
 * per-item `type` plain Wan 3.0 requires, and the per-kind caps the prime
 * route publishes in `x-media-limits`. An item without `type` on the prime
 * route is "inferred from the URL", so it counts toward the total only — this
 * check will not guess its kind.
 */
function checkRefers(
  params: AnyGenerateVideoBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (info === undefined) return;
  const refers = (params as AnyRecord)["refers"];
  const rule = videoShapeRules[params.model]?.refers;
  if (!Array.isArray(refers) || rule === undefined) return;

  if (refers.length > rule.maxItems) {
    ctx.report({
      code: "unsupported_capability",
      path: ["refers"],
      model: params.model,
      message: `"${params.model}" accepts at most ${rule.maxItems} \`refers\` items; got ${refers.length}.`,
      meta: { count: refers.length, limit: rule.maxItems, source: VIDEO_API_SOURCE },
    });
  }

  const perType = new Map<string, number>();
  for (const [index, item] of refers.entries()) {
    const type = (item as { type?: unknown }).type;
    if (typeof type === "string") {
      perType.set(type, (perType.get(type) ?? 0) + 1);
      continue;
    }
    if (!rule.typeRequired) continue;
    ctx.report({
      code: "invalid_shape",
      path: ["refers", index, "type"],
      model: params.model,
      message: `"${params.model}" requires \`type\` ("image", "video" or "audio") on every \`refers\` item: "Each item requires a public URL and explicit media type." The prime route, \`alibaba/wan-3.0-prime/reference-to-video\`, infers it from the URL.`,
      meta: { source: VIDEO_API_SOURCE },
    });
  }

  for (const [type, limit] of Object.entries(rule.maxPerType ?? {})) {
    const count = perType.get(type) ?? 0;
    if (count <= limit) continue;
    ctx.report({
      code: "unsupported_capability",
      path: ["refers"],
      model: params.model,
      message: `"${params.model}" accepts at most ${limit} \`refers\` items of type "${type}"; got ${count}.`,
      meta: { type, count, limit, source: VIDEO_API_SOURCE },
    });
  }
}

/**
 * `file` and `link` on the Wan 3.0 reference routes, transcribed from their
 * descriptions — the schema's `allOf` expresses them only as UI-hiding rules:
 *
 * > "Optional document input to parse (requires enable_thinking). … Mutually
 * > exclusive with 'link'."
 *
 * An omitted `enable_thinking` takes the route's schema default
 * (`enableThinkingDefault`), which is what the API applies.
 */
function checkThinkingInputs(
  params: AnyGenerateVideoBody,
  info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (info === undefined) return;
  const rule = videoShapeRules[params.model];
  if (rule?.enableThinkingDefault === undefined) return;
  const record = params as AnyRecord;
  const inputs = (["file", "link"] as const).filter((key) => record[key] !== undefined);
  if (inputs.length === 0) return;

  if (inputs.length > 1) {
    ctx.report({
      code: "invalid_shape",
      path: ["link"],
      model: params.model,
      message: `\`file\` and \`link\` are mutually exclusive on "${params.model}": send a document or a webpage, not both.`,
      meta: { source: VIDEO_API_SOURCE },
    });
  }

  const thinking = record["enable_thinking"];
  const enabled = typeof thinking === "boolean" ? thinking : rule.enableThinkingDefault;
  if (enabled) return;
  ctx.report({
    code: "invalid_shape",
    path: ["enable_thinking"],
    model: params.model,
    message: `\`${inputs[0]}\` requires \`enable_thinking: true\` on "${params.model}" ("Required when providing a file or link input"); ${typeof thinking === "boolean" ? "got false" : "its default is false"}.`,
    meta: { source: VIDEO_API_SOURCE },
  });
}

/**
 * The one `.toSdk("atlascloud")` target — Atlas ships no typed client SDK (its
 * GitHub org publishes an MCP server, a CLI and a ComfyUI node), so the target
 * is the wire body unchanged. Derived from the `sdk` literal in `finalize`.
 */
type AtlascloudSdkTargets<B> = { atlascloud: () => B };

function finalize(params: AnyGenerateVideoBody): unknown {
  const body = { ...params };
  return toValidated(
    body,
    { url: GENERATE_VIDEO_URL, method: "POST", headers: JSON_HEADERS },
    { sdk: { atlascloud: () => body } },
  );
}

const validator = createValidator<AnyGenerateVideoBody, unknown>({
  endpoint: "atlascloud.video",
  schema: videoSchema,
  modelId: (params) => params.model,
  catalog: videoModels,
  constraints: videoConstraints,
  checks: [
    checkRequired,
    checkDuration,
    checkResolutionDuration,
    checkReferences,
    checkOmniTaskType,
    checkAdaptiveRatio,
    checkRefers,
    checkThinkingInputs,
  ],
  finalize,
});

/**
 * Validates wire params for Atlas Cloud
 * `POST /api/v1/model/generateVideo`.
 *
 * `model` is a REAL body field here and it names the route as well as the
 * model, so a known id gets that route's exact param surface at compile time
 * (`reference_images` is an error on a `/text-to-video` id, `ratio` on a Wan
 * `/image-to-video` id, `seed` on any Seedance 2.5 id); an unknown id falls
 * back to a loose arm with a runtime `unknown_model` warning.
 *
 * The returned object's enumerable props are the exact fetch JSON body. Atlas
 * ships no JS SDK, so `.toSdk("atlascloud")` returns it unchanged. The POST
 * only creates a prediction — poll `predictionUrl(id)`. Auth is your job: add
 * `authorization: Bearer <ATLASCLOUD_API_KEY>` when fetching.
 *
 * ```ts
 * const params = atlascloud.video({
 *   model: "bytedance/seedance-2.5/reference-to-video",
 *   prompt: "@Image1 walks into the snowfield at dusk",
 *   reference_images: ["https://example.com/fox.png"],
 *   ratio: "adaptive",
 *   duration: -1,
 * });
 * const res = await fetch(params.request.url, {
 *   method: params.request.method,
 *   headers: {
 *     ...params.request.headers,
 *     authorization: `Bearer ${process.env.ATLASCLOUD_API_KEY}`,
 *   },
 *   body: JSON.stringify(params),
 * });
 * const { data } = await res.json(); // then poll predictionUrl(data.id)
 * ```
 */
export const video = validator as unknown as {
  <M extends VideoModelInput, T extends VideoArm<M>>(
    params: T & VideoArm<M> & { model: M } & ExactKeys<T, VideoArm<M>>,
    options?: ValidateOptions<T>,
  ): Validated<T, AtlascloudSdkTargets<T>>;
  safe<M extends VideoModelInput, T extends VideoArm<M>>(
    params: T & VideoArm<M> & { model: M } & ExactKeys<T, VideoArm<M>>,
    options?: ValidateOptions<T>,
  ): ValidateResult<Validated<T, AtlascloudSdkTargets<T>>>;
  constraintsFor(modelId: string): EndpointConstraints[];
};
