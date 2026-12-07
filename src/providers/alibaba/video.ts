/**
 * Alibaba Cloud Model Studio (DashScope) video generation —
 * POST {base}/api/v1/services/aigc/video-generation/video-synthesis
 *
 * Wire notes (transcribed from the international API references on
 * 2026-08-24 — the wan3 / text-to-video / image-to-video-general /
 * happyhorse-* pages listed in ./models.ts; the happywan page 2026-12-07):
 * - ASYNC ONLY: the `X-DashScope-Async: enable` header is mandatory (its
 *   absence returns "current user api does not support synchronous calls"),
 *   so it ships as a static header on `.request.headers`. The response is
 *   `{output: {task_id, task_status}}`; poll `GET {base}/api/v1/tasks/{task_id}`
 *   (videoTaskUrl) at ~15s intervals until `task_status` is "SUCCEEDED", then
 *   read `output.video_url`. Task ids and video URLs expire after 24 hours.
 * - BASE URL: the legacy international domain
 *   `https://dashscope-intl.aliyuncs.com` (still functional) is the default
 *   here; Alibaba's docs now recommend workspace-scoped hosts —
 *   `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` (Singapore) and
 *   regional variants (`eu-central-1`, `us-east-1`/`dashscope-us.aliyuncs.com`,
 *   `ap-northeast-1`, `cn-hongkong`) — so both URL helpers take an optional
 *   base, and `core/request.ts`'s `reroute()` re-targets a validated request.
 *   Model, endpoint region and API key must match.
 * - ONE ROUTE, SEVERAL PROTOCOLS, and `model` picks one (VIDEO_MODEL_RULES):
 *   wan3.0 (a typed `media` array + `resolution`/`ratio`/`duration`/`audio`),
 *   wan2.7 t2v (`resolution` + `ratio`), wan2.7 i2v (a `media` array of
 *   first_frame/last_frame/driving_audio/first_clip), wan2.7 r2v (a `media`
 *   array of reference_image/reference_video/first_frame + `resolution` +
 *   `ratio`), the legacy wan2.6-and-earlier protocol (`size` strings like
 *   "1920*1080"), HappyHorse (`resolution` + `ratio`, `media` on the
 *   i2v/r2v/edit routes), and HappyWan (the wan3 shape plus
 *   `reference_task_type` / `return_last_frame` / `output_format`).
 * - PRICING: USD per second of output video, per resolution tier, from the
 *   Singapore tables of the model-pricing page (VIDEO_PRICE_PER_SECOND_USD).
 *   happyhorse-1.0-video-edit bills input+output duration the request does
 *   not carry, so it produces no estimate; HappyWan bills an input
 *   `reference_video` the same way, and defaults to smart duration (-1).
 * - Auth is `Authorization: Bearer <DASHSCOPE_API_KEY>` — unmodel never
 *   touches keys; add the header yourself when fetching.
 */

import { z } from "zod";
import { createValidator, type PipelineContext } from "../../core/pipeline";
import { JSON_HEADERS, toValidated, type ExactKeys, type Validated } from "../../core/request";
import type { ValidateOptions } from "../../core/options";
import type { ValidateEstimate, ValidateResult } from "../../core/result";
import type { ModelInfo } from "../../core/catalog-types";
import type { EndpointConstraints } from "../../core/constraint-types";
import { videoModels, VIDEO_MODEL_IDS, type AlibabaVideoGenerationModelId } from "./models";

/**
 * Legacy international domain — the documented default before the
 * workspace-host migration, and still functional. Override per workspace via
 * the `baseUrl` argument of {@link videoSynthesisUrl} / {@link videoTaskUrl},
 * or `reroute()` from `unmodel` on a validated request.
 */
export const DEFAULT_BASE_URL = "https://dashscope-intl.aliyuncs.com";

/** Route path shared by every video model. */
export const VIDEO_SYNTHESIS_PATH = "/api/v1/services/aigc/video-generation/video-synthesis";

/** POST target on the default (legacy intl) base. */
export const VIDEO_SYNTHESIS_URL = `${DEFAULT_BASE_URL}${VIDEO_SYNTHESIS_PATH}`;

/** POST target for a caller-chosen base (workspace-scoped host, region, …). */
export function videoSynthesisUrl(baseUrl: string = DEFAULT_BASE_URL): string {
  return `${baseUrl.replace(/\/$/, "")}${VIDEO_SYNTHESIS_PATH}`;
}

/** Polling URL for a submitted task id (same base as the submit call). */
export function videoTaskUrl(taskId: string, baseUrl: string = DEFAULT_BASE_URL): string {
  return `${baseUrl.replace(/\/$/, "")}/api/v1/tasks/${encodeURIComponent(taskId)}`;
}

/** The mandatory async header + JSON content type. */
export const VIDEO_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  ...JSON_HEADERS,
  "x-dashscope-async": "enable",
});

const T2V_DOCS = "https://www.alibabacloud.com/help/en/model-studio/text-to-video-api-reference";
const I2V_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/image-to-video-general-api-reference";
const R2V_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/wan-video-to-video-api-reference";
const WAN3_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference";
const HH_T2V_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/happyhorse-text-to-video-api-reference";
const HH_I2V_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/happyhorse-image-to-video-api-reference";
const HH_R2V_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/happyhorse-reference-to-video-api-reference";
const HH_EDIT_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/happyhorse-video-edit-api-reference";
const HAPPY_WAN_DOCS =
  "https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference";
const PRICING_DOCS = "https://www.alibabacloud.com/help/en/model-studio/model-pricing";

// ---------------------------------------------------------------------------
// Documented enums
// ---------------------------------------------------------------------------

/** `parameters.resolution` values across the resolution-tier protocols. */
export const VIDEO_RESOLUTIONS = ["480P", "720P", "1080P"] as const;
export type AlibabaVideoResolution = (typeof VIDEO_RESOLUTIONS)[number];

/** Legacy `parameters.size` values, by tier (the docs' own lists). */
export const SIZES_480P = ["832*480", "480*832", "624*624"] as const;
export const SIZES_720P = ["1280*720", "720*1280", "960*960", "1088*832", "832*1088"] as const;
export const SIZES_1080P = [
  "1920*1080",
  "1080*1920",
  "1440*1440",
  "1632*1248",
  "1248*1632",
] as const;

/** Every legacy size → its billing tier. */
export const SIZE_TIER: Readonly<Record<string, AlibabaVideoResolution>> = Object.freeze({
  ...Object.fromEntries(SIZES_480P.map((s) => [s, "480P"])),
  ...Object.fromEntries(SIZES_720P.map((s) => [s, "720P"])),
  ...Object.fromEntries(SIZES_1080P.map((s) => [s, "1080P"])),
} as Record<string, AlibabaVideoResolution>);

/** `input.media[].type` values across all protocols. */
export const VIDEO_MEDIA_TYPES = [
  "first_frame",
  "last_frame",
  "reference_image",
  "reference_video",
  "reference_audio",
  "driving_audio",
  "first_clip",
  "video",
  "file",
  "link",
] as const;
export type AlibabaVideoMediaType = (typeof VIDEO_MEDIA_TYPES)[number];

/** "Elements to exclude", max 500 characters (wan protocols). */
export const NEGATIVE_PROMPT_MAX_CHARACTERS = 500;

/** Server default when `parameters.duration` is omitted (every priced model). */
export const DEFAULT_VIDEO_DURATION = 5;

const range = (from: number, to: number): readonly number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** wan3.0's `duration` range, plus `-1` ("Smart duration mode"). */
export const WAN3_DURATIONS = range(2, 30);
export const WAN27_DURATIONS = range(2, 15);
/**
 * wan2.7-r2v's `duration` when `input.media` carries a reference video ("2–10
 * if the references include a video; 2–15 otherwise" — WAN27_DURATIONS).
 */
export const WAN27_R2V_VIDEO_DURATIONS = range(2, 10);
/** wan2.7-r2v: "Reference images + Reference videos ≤ 5." */
export const WAN27_R2V_MAX_REFERENCES = 5;
export const HAPPYHORSE_DURATIONS = range(3, 15);
/**
 * HappyWan's `duration`: "When you specify a duration, use an integer within
 * [2, 45]", plus `-1` (the default, "intelligent duration mode").
 */
export const HAPPY_WAN_DURATIONS = range(2, 45);

/**
 * HappyWan `parameters.reference_task_type` (default "auto"). Each value's
 * documented constraints live in REFERENCE_TASK_TYPE_RULES.
 */
export const VIDEO_REFERENCE_TASK_TYPES = ["auto", "reference", "edit", "extend"] as const;
export type AlibabaVideoReferenceTaskType = (typeof VIDEO_REFERENCE_TASK_TYPES)[number];

/**
 * HappyWan's reference media: mutually exclusive with `first_frame` /
 * `last_frame`, and what any non-"auto" `reference_task_type` needs.
 */
const REFERENCE_MEDIA_TYPES = ["reference_image", "reference_video", "reference_audio"] as const;

// ---------------------------------------------------------------------------
// Per-model rules — transcribed from each model's own doc page.
// ---------------------------------------------------------------------------

export interface AlibabaVideoModelRule {
  /** Docs page this row was transcribed from. */
  docs: string;
  /** `input.prompt` cap, in characters (Chinese text halves the cap — see checkInput). */
  promptMaxCharacters: number;
  /** Over-cap prompts are truncated server-side rather than refused (a warning). */
  promptTruncated?: boolean;
  /** The route has no visual input, so a prompt is the whole request. */
  promptRequired: boolean;
  /** Accepts `input.negative_prompt` (≤500 chars). */
  negativePrompt: boolean;
  /** Accepts `input.audio_url` (custom soundtrack; wan2.7/2.6/2.5 t2v). */
  audioUrl: boolean;
  /** Allowed `input.media` types → max count. Absent: the model takes no media. */
  media?: Readonly<Partial<Record<AlibabaVideoMediaType, number>>>;
  /** `input.media` must be present (i2v / r2v / edit routes). */
  mediaRequired?: boolean;
  /** `first_frame`/`last_frame` and the `reference_*` types never share a request. */
  exclusiveFrameAndReference?: boolean;
  /** An input `reference_video` is billed by its duration, which the request does not carry. */
  billsInputVideo?: boolean;
  /** `parameters.resolution` enum + default (tier protocols). */
  resolutions?: readonly AlibabaVideoResolution[];
  defaultResolution?: AlibabaVideoResolution;
  /** `parameters.size` enum + default (legacy protocol). */
  sizes?: readonly string[];
  defaultSize?: string;
  /** `parameters.ratio` enum + default. */
  ratios?: readonly string[];
  defaultRatio?: string;
  /** `parameters.duration` allowed values; absent → the model has no duration param. */
  durations?: readonly number[];
  defaultDuration?: number;
  /** wan3 / HappyWan: `duration: -1` selects "Smart duration mode". */
  smartDuration?: boolean;
  /** Accepts `parameters.prompt_extend` (wan protocols). */
  promptExtend: boolean;
  /** Accepts `parameters.shot_type` (wan2.6-t2v only). */
  shotType?: boolean;
  /** Accepts `parameters.audio` (wan3 / HappyWan: soundtrack on/off, default true). */
  audioFlag?: boolean;
  /** Accepts `parameters.audio_setting` (video-edit only: "auto" | "origin"). */
  audioSetting?: boolean;
  /** Accepts `parameters.reference_task_type` (HappyWan only). */
  referenceTaskType?: boolean;
  /** Accepts `parameters.return_last_frame` (HappyWan only). */
  returnLastFrame?: boolean;
  /** Accepts `parameters.output_format` (HappyWan only: "mp4" | "mov"). */
  outputFormat?: boolean;
}

/**
 * wan3.0-video and wan3.0-video-prime share one request surface — the wan3
 * reference lists both ids under one `model` field ("High-speed version with
 * capabilities aligned to the standard version", checked 2026-11-12).
 */
const WAN3_RULE: AlibabaVideoModelRule = {
  docs: WAN3_DOCS,
  promptMaxCharacters: 20000,
  // "either `prompt` OR `media` required" — checkInput enforces the pair.
  promptRequired: false,
  negativePrompt: false,
  audioUrl: false,
  media: {
    first_frame: 1,
    last_frame: 1,
    reference_image: 10,
    reference_video: 5,
    reference_audio: 5,
    file: 1,
    link: 1,
  },
  resolutions: ["480P", "720P", "1080P"],
  defaultResolution: "1080P",
  // "adaptive (Default value) … 21:9 | 16:9 | 4:3 | 1:1 | 3:4 | 9:16"
  // (reference last updated Oct 15, 2026, checked 2026-11-12); "adaptive"
  // follows the input media.
  ratios: ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
  defaultRatio: "adaptive",
  durations: WAN3_DURATIONS,
  defaultDuration: 5,
  smartDuration: true,
  promptExtend: false,
  audioFlag: true,
};

/**
 * happywan and happywan-prime share one request surface: "`happywan-prime`:
 * The fast version, which completes tasks faster and has the same
 * capabilities as the standard version" (HAPPY_WAN_DOCS, checked 2026-12-07).
 * Transcribed from the same page: prompt "The maximum length is 25,000
 * characters … Any excess characters are automatically truncated"; "At least
 * one of `prompt` or `media` is required"; media "`first_frame` … At most one
 * image", "`last_frame` … At most one image", "`reference_image` … Up to 50
 * images", "`reference_video` … Up to 10 clips", "`reference_audio` … Up to
 * 10 clips"; "`first_frame`/`last_frame` are mutually exclusive with
 * `reference_image`/`reference_video`/`reference_audio`"; resolution
 * 480P/720P/1080P "Defaults to `1080P`"; ratio adaptive (default) / 21:9 /
 * 16:9 / 4:3 / 1:1 / 3:4 / 9:16; duration [2, 45] or -1 "Defaults to `-1`";
 * audio "Defaults to `true`"; watermark "Defaults to `false`". The page
 * documents no negative_prompt, audio_url or prompt_extend; `seed` is left
 * ungated as on every other row.
 */
const HAPPY_WAN_RULE: AlibabaVideoModelRule = {
  docs: HAPPY_WAN_DOCS,
  promptMaxCharacters: 25000,
  promptTruncated: true,
  promptRequired: false,
  negativePrompt: false,
  audioUrl: false,
  media: {
    first_frame: 1,
    last_frame: 1,
    reference_image: 50,
    reference_video: 10,
    reference_audio: 10,
  },
  exclusiveFrameAndReference: true,
  // "Fee = input video duration × input unit price + output video duration ×
  // output unit price" (PRICING_DOCS, 2026-12-07).
  billsInputVideo: true,
  resolutions: ["480P", "720P", "1080P"],
  defaultResolution: "1080P",
  ratios: ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
  defaultRatio: "adaptive",
  durations: HAPPY_WAN_DURATIONS,
  defaultDuration: -1,
  smartDuration: true,
  promptExtend: false,
  audioFlag: true,
  referenceTaskType: true,
  returnLastFrame: true,
  outputFormat: true,
};

/**
 * What each `reference_task_type` demands, from HAPPY_WAN_DOCS (checked
 * 2026-12-07): "For text-to-video and image-to-video tasks,
 * `reference_task_type` must be `auto`" (so every other value needs a
 * reference); "`edit`: … `ratio` must be `adaptive`, and `duration` must be
 * `-1`"; "`extend`: … `ratio` must be `adaptive`, and `media.type` must be
 * `reference_video`". Extend still accepts reference images and audio beside
 * the clip: the page's own media-combinations table pairs them ("Must include
 * reference_video; can be combined with reference_image/reference_audio").
 */
interface ReferenceTaskTypeRule {
  /** Media the task needs: any `reference_*` entry, or a `reference_video`. */
  needs?: "reference" | "reference_video";
  /** `ratio`, when sent, must be "adaptive". */
  adaptiveRatio?: boolean;
  /** `duration`, when sent, must be -1. */
  smartDurationOnly?: boolean;
}

const REFERENCE_TASK_TYPE_RULES = {
  auto: {},
  reference: { needs: "reference" },
  edit: { needs: "reference_video", adaptiveRatio: true, smartDurationOnly: true },
  extend: { needs: "reference_video", adaptiveRatio: true },
} as const satisfies Record<AlibabaVideoReferenceTaskType, ReferenceTaskTypeRule>;

const WAN27_T2V_RULE: AlibabaVideoModelRule = {
  docs: T2V_DOCS,
  promptMaxCharacters: 5000,
  promptRequired: true,
  negativePrompt: true,
  audioUrl: true,
  resolutions: ["720P", "1080P"],
  defaultResolution: "1080P",
  ratios: ["16:9", "9:16", "1:1", "4:3", "3:4"],
  defaultRatio: "16:9",
  durations: WAN27_DURATIONS,
  defaultDuration: 5,
  promptExtend: true,
};

const WAN27_I2V_RULE: AlibabaVideoModelRule = {
  docs: I2V_DOCS,
  promptMaxCharacters: 5000,
  promptRequired: false,
  negativePrompt: true,
  audioUrl: false,
  media: { first_frame: 1, last_frame: 1, driving_audio: 1, first_clip: 1 },
  mediaRequired: true,
  resolutions: ["720P", "1080P"],
  defaultResolution: "1080P",
  durations: WAN27_DURATIONS,
  defaultDuration: 5,
  promptExtend: true,
};

/**
 * wan2.7-r2v, transcribed from R2V_DOCS (checked 2026-11-12): `media[].type`
 * "reference_image, reference_video, first_frame"; "first_frame: maximum of 1
 * image"; "At least 1 reference image or reference video" and "Reference
 * images + Reference videos ≤ 5" (both checkInput route pairings); resolution
 * "720P, 1080P; default 1080P"; ratio "16:9 (default), 9:16, 1:1, 4:3, 3:4";
 * duration "2–10 if the references include a video; 2–15 otherwise"
 * (checkParameters); prompt required, "Up to 5,000 characters";
 * negative_prompt "Up to 500 characters"; prompt_extend, watermark and seed
 * documented. `reference_voice` is an optional audio-URL field on a media
 * entry, not a media type.
 */
const WAN27_R2V_RULE: AlibabaVideoModelRule = {
  docs: R2V_DOCS,
  promptMaxCharacters: 5000,
  promptRequired: true,
  negativePrompt: true,
  audioUrl: false,
  media: {
    reference_image: WAN27_R2V_MAX_REFERENCES,
    reference_video: WAN27_R2V_MAX_REFERENCES,
    first_frame: 1,
  },
  mediaRequired: true,
  resolutions: ["720P", "1080P"],
  defaultResolution: "1080P",
  ratios: ["16:9", "9:16", "1:1", "4:3", "3:4"],
  defaultRatio: "16:9",
  durations: WAN27_DURATIONS,
  defaultDuration: 5,
  promptExtend: true,
};

const WAN26_T2V_RULE: AlibabaVideoModelRule = {
  docs: T2V_DOCS,
  promptMaxCharacters: 1500,
  promptRequired: true,
  negativePrompt: true,
  audioUrl: true,
  sizes: [...SIZES_720P, ...SIZES_1080P],
  defaultSize: "1920*1080",
  durations: range(2, 15),
  defaultDuration: 5,
  promptExtend: true,
  shotType: true,
};

/**
 * HappyHorse 1.0 stays at 720P/1080P: the references list "480P, 720P, and
 * 1080P" without splitting by generation, but the pricing page has a 480P row
 * for the 1.1 generation only, so 1.0's 480P is unconfirmed. The 1.1 rules
 * below add it.
 */
const HH_T2V_RULE: AlibabaVideoModelRule = {
  docs: HH_T2V_DOCS,
  promptMaxCharacters: 5000,
  promptRequired: true,
  negativePrompt: false,
  audioUrl: false,
  resolutions: ["720P", "1080P"],
  defaultResolution: "1080P",
  ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "4:5", "5:4", "9:21", "21:9"],
  defaultRatio: "16:9",
  durations: HAPPYHORSE_DURATIONS,
  defaultDuration: 5,
  promptExtend: false,
};

const HH_I2V_RULE: AlibabaVideoModelRule = {
  docs: HH_I2V_DOCS,
  promptMaxCharacters: 5000,
  promptRequired: false,
  negativePrompt: false,
  audioUrl: false,
  media: { first_frame: 1 },
  mediaRequired: true,
  resolutions: ["720P", "1080P"],
  defaultResolution: "1080P",
  durations: HAPPYHORSE_DURATIONS,
  defaultDuration: 5,
  promptExtend: false,
};

const HH_R2V_RULE: AlibabaVideoModelRule = {
  docs: HH_R2V_DOCS,
  promptMaxCharacters: 5000,
  promptRequired: true,
  negativePrompt: false,
  audioUrl: false,
  media: { reference_image: 9 },
  mediaRequired: true,
  resolutions: ["720P", "1080P"],
  defaultResolution: "1080P",
  ratios: ["16:9", "9:16", "1:1", "4:3", "3:4", "4:5", "5:4", "9:21", "21:9"],
  defaultRatio: "16:9",
  durations: HAPPYHORSE_DURATIONS,
  defaultDuration: 5,
  promptExtend: false,
};

/**
 * The HappyHorse 1.1 tiers (checked 2026-11-12): t2v "The valid values are
 * 480P, 720P, and 1080P. The default is 1080P", i2v "Allowed values: `480P`,
 * `720P`, `1080P`; Default: `1080P`", r2v "Valid values: "480P", "720P",
 * "1080P"; Default: "1080P"" — each priced at 480P on the pricing page.
 */
const HH_11_RESOLUTIONS: readonly AlibabaVideoResolution[] = ["480P", "720P", "1080P"];
const HH_11_T2V_RULE: AlibabaVideoModelRule = { ...HH_T2V_RULE, resolutions: HH_11_RESOLUTIONS };
const HH_11_I2V_RULE: AlibabaVideoModelRule = { ...HH_I2V_RULE, resolutions: HH_11_RESOLUTIONS };
const HH_11_R2V_RULE: AlibabaVideoModelRule = { ...HH_R2V_RULE, resolutions: HH_11_RESOLUTIONS };

/**
 * Every video model's protocol surface, from its own doc page. Missing key =
 * the model does not take that field, and the checks below say so.
 */
export const VIDEO_MODEL_RULES: Readonly<Record<string, AlibabaVideoModelRule>> = {
  "wan3.0-video": WAN3_RULE,
  "wan3.0-video-prime": WAN3_RULE,
  "happywan": HAPPY_WAN_RULE,
  "happywan-prime": HAPPY_WAN_RULE,
  "wan2.7-t2v": WAN27_T2V_RULE,
  "wan2.7-t2v-2026-06-12": WAN27_T2V_RULE,
  "wan2.7-t2v-2026-04-25": WAN27_T2V_RULE,
  "wan2.7-i2v-2026-04-25": WAN27_I2V_RULE,
  "wan2.7-i2v": WAN27_I2V_RULE,
  "wan2.7-r2v": WAN27_R2V_RULE,
  "wan2.7-r2v-2026-06-12": WAN27_R2V_RULE,
  "wan2.6-t2v": WAN26_T2V_RULE,
  // Same wan2.6 protocol; only 5s/10s durations ("Only values 5 and 10").
  // `shot_type` stays allowed: the docs gate it to "the wan2.6 series".
  "wan2.6-t2v-us": {
    ...WAN26_T2V_RULE,
    durations: [5, 10],
  },
  "wan2.5-t2v-preview": {
    ...WAN26_T2V_RULE,
    sizes: [...SIZES_480P, ...SIZES_720P, ...SIZES_1080P],
    durations: [5, 10],
    shotType: false,
  },
  "wan2.2-t2v-plus": {
    ...WAN26_T2V_RULE,
    promptMaxCharacters: 800,
    audioUrl: false,
    sizes: [...SIZES_480P, ...SIZES_1080P],
    durations: [5],
    shotType: false,
  },
  "wan2.1-t2v-turbo": {
    ...WAN26_T2V_RULE,
    promptMaxCharacters: 800,
    audioUrl: false,
    sizes: [...SIZES_480P, ...SIZES_720P],
    defaultSize: "1280*720",
    durations: [5],
    shotType: false,
  },
  "wan2.1-t2v-plus": {
    ...WAN26_T2V_RULE,
    promptMaxCharacters: 800,
    audioUrl: false,
    sizes: [...SIZES_720P],
    defaultSize: "1280*720",
    durations: [5],
    shotType: false,
  },
  "happyhorse-1.1-t2v": HH_11_T2V_RULE,
  "happyhorse-1.0-t2v": HH_T2V_RULE,
  "happyhorse-1.1-i2v": HH_11_I2V_RULE,
  "happyhorse-1.0-i2v": HH_I2V_RULE,
  "happyhorse-1.1-r2v": HH_11_R2V_RULE,
  "happyhorse-1.0-r2v": HH_R2V_RULE,
  "happyhorse-1.0-video-edit": {
    docs: HH_EDIT_DOCS,
    promptMaxCharacters: 5000,
    promptRequired: true,
    negativePrompt: false,
    audioUrl: false,
    media: { video: 1, reference_image: 5 },
    mediaRequired: true,
    resolutions: ["720P", "1080P"],
    defaultResolution: "1080P",
    // No duration param: the output length follows the input clip (3–15s out).
    promptExtend: false,
    audioSetting: true,
  },
};

// ---------------------------------------------------------------------------
// Pricing — USD per second of output video, Singapore tables of the pricing
// page (2026-08-24; the wan3.0 pair, wan2.7-r2v and HappyHorse 1.1 480P rows
// 2026-11-12; the HappyWan pair 2026-12-07).
// ---------------------------------------------------------------------------

const WAN27_PRICE = { "720P": 0.1, "1080P": 0.15 } as const;
// "happyhorse-1.1-t2v | International | 480P | $0.07/second | 10 seconds |
// 720P | $0.14/second | 1080P | $0.18/second" — the same rows for -i2v / -r2v.
const HH_11_PRICE = { "480P": 0.07, "720P": 0.14, "1080P": 0.18 } as const;
const HH_10_PRICE = { "720P": 0.14, "1080P": 0.24 } as const;

export const VIDEO_PRICE_PER_SECOND_USD: Readonly<
  Record<string, Readonly<Partial<Record<AlibabaVideoResolution, number>>>>
> = {
  // "wan3.0-video | International | 480P | List price $0.05/second | … | 720P
  // | List price $0.1/second | … | 1080P | List price $0.2/second" — list
  // prices; the "(Limited-time 30% off)" promotion is not a catalog number.
  "wan3.0-video": { "480P": 0.05, "720P": 0.1, "1080P": 0.2 },
  // "wan3.0-video-prime | International | 480P | $0.068/second | No free quota
  // | 720P | $0.14/second | 1080P | $0.28/second"
  "wan3.0-video-prime": { "480P": 0.068, "720P": 0.14, "1080P": 0.28 },
  // "happywan | 480P | $0.05/ s | $0.05/ s | None | 720P | $0.1/ s | $0.1/ s
  // | None | 1080P | $0.2/ s | $0.2/ s | None" (input | output | free quota).
  "happywan": { "480P": 0.05, "720P": 0.1, "1080P": 0.2 },
  // "happywan-prime | 480P | $0.0408/ s | $0.068/ s | None | 720P | $0.084/ s
  // | $0.14/ s | None | 1080P | $0.168/ s | $0.28/ s | None" — output rates
  // here; the input rates only bill alongside an input video, and a request
  // with one produces no estimate (billsInputVideo).
  "happywan-prime": { "480P": 0.068, "720P": 0.14, "1080P": 0.28 },
  "wan2.7-t2v": WAN27_PRICE,
  "wan2.7-t2v-2026-06-12": WAN27_PRICE,
  "wan2.7-t2v-2026-04-25": WAN27_PRICE,
  "wan2.7-i2v-2026-04-25": WAN27_PRICE,
  "wan2.7-i2v": WAN27_PRICE,
  // "wan2.7-r2v | International | Audio video | 720P | $0.10/second | No free
  // quota | 1080P | $0.15/second" — the same rows for the dated snapshot.
  "wan2.7-r2v": WAN27_PRICE,
  "wan2.7-r2v-2026-06-12": WAN27_PRICE,
  "wan2.6-t2v": WAN27_PRICE,
  "wan2.6-t2v-us": WAN27_PRICE,
  "wan2.5-t2v-preview": { "480P": 0.05, "720P": 0.1, "1080P": 0.15 },
  "wan2.2-t2v-plus": { "480P": 0.02, "1080P": 0.1 },
  "wan2.1-t2v-turbo": { "480P": 0.036, "720P": 0.036 },
  "wan2.1-t2v-plus": { "720P": 0.1 },
  "happyhorse-1.1-t2v": HH_11_PRICE,
  "happyhorse-1.0-t2v": HH_10_PRICE,
  "happyhorse-1.1-i2v": HH_11_PRICE,
  "happyhorse-1.0-i2v": HH_10_PRICE,
  "happyhorse-1.1-r2v": HH_11_PRICE,
  "happyhorse-1.0-r2v": HH_10_PRICE,
  // Output rate only; the edit route also bills the INPUT clip's duration,
  // which the request does not carry — so estimates stay absent for it.
  "happyhorse-1.0-video-edit": HH_10_PRICE,
};

// ---------------------------------------------------------------------------
// Wire types — mirror the raw JSON body exactly (snake_case).
// ---------------------------------------------------------------------------

/** One `input.media` entry: a typed public URL or Base64 data URI. */
export interface AlibabaVideoMedia {
  type: AlibabaVideoMediaType | (string & {});
  /** Public URL or `data:{MIME};base64,{data}`. */
  url: string;
  /**
   * wan2.7-r2v only, beside a `reference_image` / `reference_video` entry: a
   * WAV/MP3 URL (1–10 s, ≤15 MB) used as the voice reference; it "takes
   * precedence" over a reference video's own audio.
   */
  reference_voice?: string;
}

export interface AlibabaVideoInput {
  /** Text description. Caps vary per model (VIDEO_MODEL_RULES). */
  prompt?: string;
  /** Elements to exclude; ≤500 characters (wan protocols only). */
  negative_prompt?: string;
  /** Custom soundtrack URL, WAV/MP3 (wan2.7/2.6/2.5 t2v only). */
  audio_url?: string;
  /** Typed media inputs (wan3 / HappyWan / wan2.7 i2v-r2v / happyhorse i2v-r2v-edit). */
  media?: AlibabaVideoMedia[];
}

export interface AlibabaVideoParameters {
  /** Resolution tier (tier protocols); affects the per-second price. */
  resolution?: AlibabaVideoResolution;
  /** Exact frame size like "1920*1080" (legacy wan2.6-and-earlier protocol). */
  size?: string;
  /** Aspect ratio (wan3 / HappyWan / wan2.7 t2v / happyhorse t2v & r2v). */
  ratio?: string;
  /** Output length in seconds; wan3 and HappyWan also take -1 (smart duration). */
  duration?: number;
  /** LLM prompt rewriting; default true (wan protocols). */
  prompt_extend?: boolean;
  /** "single" | "multi" storyboard mode (wan2.6-t2v, with prompt_extend). */
  shot_type?: "single" | "multi";
  /** Soundtrack on/off; default true (wan3.0 and HappyWan only). */
  audio?: boolean;
  /** "auto" (generate) | "origin" (keep source audio) — video-edit only. */
  audio_setting?: "auto" | "origin";
  /**
   * HappyWan only; default "auto". "edit" and "extend" need a
   * `reference_video` and an "adaptive" ratio; "edit" also needs duration -1.
   */
  reference_task_type?: AlibabaVideoReferenceTaskType;
  /** HappyWan only; default false. True adds `last_frame_url` (JPEG) to the task output. */
  return_last_frame?: boolean;
  /** HappyWan only; default "mp4". */
  output_format?: "mp4" | "mov";
  /** Adds the provider watermark. Default false on wan, TRUE on HappyHorse. */
  watermark?: boolean;
  /** [0, 2147483647]; improves reproducibility. */
  seed?: number;
}

export interface VideoSynthesisParams {
  /** Model id. Required. */
  model: AlibabaVideoGenerationModelId | (string & {});
  input: AlibabaVideoInput;
  parameters?: AlibabaVideoParameters;
}

// ---------------------------------------------------------------------------
// Schema (loose: unknown keys pass through with a warning).
// ---------------------------------------------------------------------------

const videoSchema = z.looseObject({
  model: z.string().min(1, "model is required"),
  input: z.looseObject({
    prompt: z.string().optional(),
    negative_prompt: z
      .string()
      .max(
        NEGATIVE_PROMPT_MAX_CHARACTERS,
        `negative_prompt allows at most ${NEGATIVE_PROMPT_MAX_CHARACTERS} characters`,
      )
      .optional(),
    audio_url: z.string().optional(),
    media: z
      .array(
        z.looseObject({
          type: z.string(),
          url: z.string(),
          reference_voice: z.string().optional(),
        }),
      )
      .optional(),
  }),
  parameters: z
    .looseObject({
      resolution: z.enum(VIDEO_RESOLUTIONS).optional(),
      size: z.string().optional(),
      ratio: z.string().optional(),
      duration: z.number().int().optional(),
      prompt_extend: z.boolean().optional(),
      shot_type: z.enum(["single", "multi"]).optional(),
      audio: z.boolean().optional(),
      audio_setting: z.enum(["auto", "origin"]).optional(),
      reference_task_type: z.enum(VIDEO_REFERENCE_TASK_TYPES).optional(),
      return_last_frame: z.boolean().optional(),
      output_format: z.enum(["mp4", "mov"]).optional(),
      watermark: z.boolean().optional(),
      seed: z.number().int().min(0).max(2147483647).optional(),
    })
    .optional(),
});

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

const VIDEO_MODEL_ID_SET = new Set<string>(VIDEO_MODEL_IDS);

function checkModelEnum(
  params: VideoSynthesisParams,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  if (VIDEO_MODEL_ID_SET.has(params.model)) return;
  ctx.report({
    code: "invalid_enum_value",
    path: ["model"],
    model: params.model,
    message: `\`model\` must be one of ${VIDEO_MODEL_IDS.map((v) => JSON.stringify(v)).join(", ")}; got ${JSON.stringify(params.model)}.`,
    meta: { allowed: [...VIDEO_MODEL_IDS], value: params.model, source: T2V_DOCS },
  });
}

/** `input`: prompt presence/length, negative prompt, audio_url, media table. */
function checkInput(
  params: VideoSynthesisParams,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const rule = VIDEO_MODEL_RULES[params.model];
  if (rule === undefined) return; // unknown model: already reported
  const model = params.model;
  const input = params.input ?? {};

  const prompt = input.prompt ?? "";
  if (prompt.length > rule.promptMaxCharacters) {
    // A truncated prompt still yields a video, so refusing it would be a
    // false refusal; the warning says what the model will not read.
    const truncated = rule.promptTruncated === true;
    ctx.report({
      code: "over_output_limit",
      ...(truncated && { severity: "warning" as const }),
      path: ["input", "prompt"],
      model,
      message: truncated
        ? `\`input.prompt\` is ${prompt.length} characters; "${model}" reads the first ${rule.promptMaxCharacters} and truncates the rest ("Any excess characters are automatically truncated").`
        : `\`input.prompt\` is ${prompt.length} characters, over the ${rule.promptMaxCharacters}-character cap "${model}" documents (Chinese text halves the cap on the HappyHorse routes).`,
      meta: {
        limitCharacters: rule.promptMaxCharacters,
        actualCharacters: prompt.length,
        ...(truncated && { truncated: true }),
        source: rule.docs,
      },
    });
  }

  const media = input.media;
  if (rule.media === undefined) {
    if (media !== undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["input", "media"],
        model,
        message: `"${model}" is a text-to-video model and takes no \`input.media\`; the wan3.0/HappyWan/i2v/r2v/edit routes do.`,
        meta: { source: rule.docs },
      });
    }
  } else {
    const counts = new Map<string, number>();
    for (const [index, entry] of (media ?? []).entries()) {
      const type = entry?.type;
      counts.set(type, (counts.get(type) ?? 0) + 1);
      if (!Object.hasOwn(rule.media, type)) {
        ctx.report({
          code: "invalid_enum_value",
          path: ["input", "media", index, "type"],
          model,
          message: `\`input.media[${index}].type\` must be one of ${Object.keys(rule.media)
            .map((v) => JSON.stringify(v))
            .join(", ")} for "${model}"; got ${JSON.stringify(type)}.`,
          meta: { allowed: Object.keys(rule.media), value: type, source: rule.docs },
        });
      }
      // R2V_DOCS (checked 2026-11-12): reference_voice "specifying the voice
      // for the main character in the reference asset (image or video). Use
      // this parameter with reference_image or reference_video." and "Only
      // wan2.7 supports voice reference." No other route's page mentions it.
      const voiceOk =
        model.startsWith("wan2.7-r2v") &&
        (type === "reference_image" || type === "reference_video");
      if (entry?.reference_voice !== undefined && !voiceOk) {
        ctx.report({
          code: "unsupported_param",
          path: ["input", "media", index, "reference_voice"],
          model,
          message: model.startsWith("wan2.7-r2v")
            ? "`reference_voice` goes on a `reference_image` or `reference_video` entry only (it voices that reference's main character)."
            : `\`reference_voice\` is a wan2.7-r2v media field; "${model}" does not document it.`,
          meta: { source: R2V_DOCS },
        });
      }
    }
    for (const [type, max] of Object.entries(rule.media)) {
      const count = counts.get(type) ?? 0;
      if (max !== undefined && count > max) {
        ctx.report({
          code: "invalid_shape",
          path: ["input", "media"],
          model,
          message: `"${model}" accepts at most ${max} ${JSON.stringify(type)} media ${max === 1 ? "entry" : "entries"}; got ${count}.`,
          meta: { type, max, count, source: rule.docs },
        });
      }
    }
    if (rule.mediaRequired === true && (media === undefined || media.length === 0)) {
      ctx.report({
        code: "invalid_shape",
        path: ["input", "media"],
        model,
        message: `"${model}" requires \`input.media\` (${Object.keys(rule.media)
          .map((v) => JSON.stringify(v))
          .join(", ")}).`,
        meta: { source: rule.docs },
      });
    }
    // Route-specific pairings.
    if (rule.exclusiveFrameAndReference === true) {
      const frames = (counts.get("first_frame") ?? 0) + (counts.get("last_frame") ?? 0);
      if (frames > 0 && referenceCount(counts) > 0) {
        ctx.report({
          code: "invalid_shape",
          path: ["input", "media"],
          model,
          message: `"${model}" takes \`first_frame\`/\`last_frame\` OR \`reference_image\`/\`reference_video\`/\`reference_audio\`, never both: "The two modes are mutually exclusive. Do not pass reference_xx and first_frame/last_frame at the same time."`,
          meta: { source: rule.docs },
        });
      }
    }
    if (model === "happyhorse-1.0-video-edit" && media !== undefined && media.length > 0) {
      if ((counts.get("video") ?? 0) !== 1) {
        ctx.report({
          code: "invalid_shape",
          path: ["input", "media"],
          model,
          message: `The video-edit route takes exactly one \`type: "video"\` entry (plus 0–5 reference images); got ${counts.get("video") ?? 0}.`,
          meta: { source: rule.docs },
        });
      }
    }
    if (model.startsWith("wan2.7-r2v") && media !== undefined && media.length > 0) {
      const references =
        (counts.get("reference_image") ?? 0) + (counts.get("reference_video") ?? 0);
      if (references === 0) {
        ctx.report({
          code: "invalid_shape",
          path: ["input", "media"],
          model,
          message: `"${model}" needs at least 1 \`reference_image\` or \`reference_video\` media entry; a \`first_frame\` alone is not a reference.`,
          meta: { source: rule.docs },
        });
      } else if (references > WAN27_R2V_MAX_REFERENCES) {
        ctx.report({
          code: "invalid_shape",
          path: ["input", "media"],
          model,
          message: `"${model}" accepts at most ${WAN27_R2V_MAX_REFERENCES} reference images and reference videos combined; got ${references}.`,
          meta: { max: WAN27_R2V_MAX_REFERENCES, count: references, source: rule.docs },
        });
      }
    }
    if (model.startsWith("wan2.7-i2v") && media !== undefined && media.length > 0) {
      const hasFirst = (counts.get("first_frame") ?? 0) > 0;
      const hasClip = (counts.get("first_clip") ?? 0) > 0;
      if (!hasFirst && !hasClip) {
        ctx.report({
          code: "invalid_shape",
          path: ["input", "media"],
          model,
          message: `"${model}" requires a \`first_frame\` or \`first_clip\` media entry (the documented combinations all start from one).`,
          meta: { source: rule.docs },
        });
      }
      if ((counts.get("driving_audio") ?? 0) > 0 && !hasFirst) {
        ctx.report({
          code: "invalid_shape",
          path: ["input", "media"],
          model,
          message: "`driving_audio` is only documented alongside `first_frame` (with or without `last_frame`), not with `first_clip`.",
          meta: { source: rule.docs },
        });
      }
    }
  }

  // wan3: "either `prompt` OR `media` required"; every promptRequired model
  // needs a non-empty prompt outright.
  const hasMedia = (media?.length ?? 0) > 0;
  if (rule.promptRequired && prompt === "") {
    ctx.report({
      code: "invalid_shape",
      path: ["input", "prompt"],
      model,
      message: `\`input.prompt\` is required for "${model}".`,
      meta: { source: rule.docs },
    });
  } else if (!rule.promptRequired && prompt === "" && !hasMedia && rule.media !== undefined) {
    ctx.report({
      code: "invalid_shape",
      path: ["input"],
      model,
      message: `"${model}" requires \`input.prompt\` or \`input.media\` (or both).`,
      meta: { source: rule.docs },
    });
  }

  if (input.negative_prompt !== undefined && !rule.negativePrompt) {
    ctx.report({
      code: "unsupported_param",
      path: ["input", "negative_prompt"],
      model,
      message: `\`input.negative_prompt\` is a wan2.x t2v/i2v/r2v field; "${model}" does not document it.`,
      meta: { source: rule.docs },
    });
  }
  if (input.audio_url !== undefined && !rule.audioUrl) {
    ctx.report({
      code: "unsupported_param",
      path: ["input", "audio_url"],
      model,
      message: `\`input.audio_url\` is supported by the wan2.7/wan2.6/wan2.5 t2v models only; "${model}" does not accept it.`,
      meta: { source: rule.docs },
    });
  }
}

/** `parameters`: resolution/size/ratio/duration enums, per-protocol fields. */
function checkParameters(
  params: VideoSynthesisParams,
  _info: ModelInfo | undefined,
  ctx: PipelineContext,
): void {
  const rule = VIDEO_MODEL_RULES[params.model];
  if (rule === undefined) return;
  const model = params.model;
  const p = params.parameters ?? {};

  if (p.resolution !== undefined) {
    if (rule.resolutions === undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["parameters", "resolution"],
        model,
        message: `"${model}" uses the legacy \`size\` protocol ("1920*1080"-style strings), not \`resolution\`.`,
        meta: { source: rule.docs },
      });
    } else if (!rule.resolutions.includes(p.resolution)) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["parameters", "resolution"],
        model,
        message: `\`parameters.resolution\` must be one of ${rule.resolutions.map((v) => JSON.stringify(v)).join(", ")} for "${model}"; got ${JSON.stringify(p.resolution)}.`,
        meta: { allowed: [...rule.resolutions], value: p.resolution, source: rule.docs },
      });
    }
  }

  if (p.size !== undefined) {
    if (rule.sizes === undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["parameters", "size"],
        model,
        message: `"${model}" takes \`resolution\` (a tier), not the legacy \`size\` strings.`,
        meta: { source: rule.docs },
      });
    } else if (!rule.sizes.includes(p.size)) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["parameters", "size"],
        model,
        message: `\`parameters.size\` must be one of ${rule.sizes.map((v) => JSON.stringify(v)).join(", ")} for "${model}"; got ${JSON.stringify(p.size)}.`,
        meta: { allowed: [...rule.sizes], value: p.size, source: rule.docs },
      });
    }
  }

  if (p.ratio !== undefined) {
    if (rule.ratios === undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["parameters", "ratio"],
        model,
        message: `"${model}" has no \`ratio\` param — the frame follows the input media${rule.sizes !== undefined ? " or the `size` string" : ""}.`,
        meta: { source: rule.docs },
      });
    } else if (!rule.ratios.includes(p.ratio)) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["parameters", "ratio"],
        model,
        message: `\`parameters.ratio\` must be one of ${rule.ratios.map((v) => JSON.stringify(v)).join(", ")} for "${model}"; got ${JSON.stringify(p.ratio)}.`,
        meta: { allowed: [...rule.ratios], value: p.ratio, source: rule.docs },
      });
    }
  }

  if (p.duration !== undefined) {
    if (rule.durations === undefined) {
      ctx.report({
        code: "unsupported_param",
        path: ["parameters", "duration"],
        model,
        message: `"${model}" has no \`duration\` param — the output length follows the input clip.`,
        meta: { source: rule.docs },
      });
    } else if (
      model.startsWith("wan2.7-r2v") &&
      params.input?.media?.some((entry) => entry?.type === "reference_video") === true &&
      !WAN27_R2V_VIDEO_DURATIONS.includes(p.duration)
    ) {
      ctx.report({
        code: "invalid_enum_value",
        path: ["parameters", "duration"],
        model,
        message: `\`parameters.duration\` must be 2–10 seconds for "${model}" when \`input.media\` includes a \`reference_video\` (2–15 without one); got ${p.duration}.`,
        meta: { allowed: [...WAN27_R2V_VIDEO_DURATIONS], value: p.duration, source: rule.docs },
      });
    } else if (
      !rule.durations.includes(p.duration) &&
      !(rule.smartDuration === true && p.duration === -1)
    ) {
      const [min, max] = [rule.durations[0], rule.durations[rule.durations.length - 1]];
      ctx.report({
        code: "invalid_enum_value",
        path: ["parameters", "duration"],
        model,
        message:
          rule.durations.length > 2
            ? `\`parameters.duration\` must be ${min}–${max} seconds for "${model}"${rule.smartDuration === true ? " (or -1 for smart duration)" : ""}; got ${p.duration}.`
            : `\`parameters.duration\` must be ${rule.durations.join(" or ")} seconds for "${model}"; got ${p.duration}.`,
        meta: { allowed: [...rule.durations], value: p.duration, source: rule.docs },
      });
    }
  }

  const happyWan = '"happywan" and "happywan-prime"';
  const gates: ReadonlyArray<[keyof AlibabaVideoParameters, boolean, string]> = [
    ["prompt_extend", rule.promptExtend, "the wan2.x t2v/i2v/r2v models"],
    ["shot_type", rule.shotType === true, '"wan2.6-t2v" (with `prompt_extend: true`)'],
    ["audio", rule.audioFlag === true, "the wan3.0 and HappyWan models"],
    ["audio_setting", rule.audioSetting === true, '"happyhorse-1.0-video-edit"'],
    ["reference_task_type", rule.referenceTaskType === true, happyWan],
    ["return_last_frame", rule.returnLastFrame === true, happyWan],
    ["output_format", rule.outputFormat === true, happyWan],
  ];
  for (const [field, allowed, takers] of gates) {
    if (p[field] !== undefined && !allowed) {
      ctx.report({
        code: "unsupported_param",
        path: ["parameters", field],
        model,
        message: `\`parameters.${field}\` is only documented for ${takers}; "${model}" does not accept it.`,
        meta: { source: rule.docs },
      });
    }
  }

  if (rule.referenceTaskType === true && p.reference_task_type !== undefined) {
    checkReferenceTaskType(params, p.reference_task_type, rule.docs, ctx);
  }
}

/** One `reference_task_type` value against REFERENCE_TASK_TYPE_RULES. */
function checkReferenceTaskType(
  params: VideoSynthesisParams,
  taskType: AlibabaVideoReferenceTaskType,
  source: string,
  ctx: PipelineContext,
): void {
  const task: ReferenceTaskTypeRule = REFERENCE_TASK_TYPE_RULES[taskType];
  const model = params.model;
  const p = params.parameters ?? {};
  const counts = new Map<string, number>();
  for (const entry of params.input?.media ?? []) {
    counts.set(entry?.type, (counts.get(entry?.type) ?? 0) + 1);
  }

  const missing =
    task.needs === "reference_video"
      ? (counts.get("reference_video") ?? 0) === 0
      : task.needs === "reference" && referenceCount(counts) === 0;
  if (missing) {
    ctx.report({
      code: "invalid_shape",
      path: ["parameters", "reference_task_type"],
      model,
      message:
        task.needs === "reference_video"
          ? `\`reference_task_type: "${taskType}"\` needs a \`reference_video\` entry in \`input.media\` (the clip to ${taskType}).`
          : `\`reference_task_type: "${taskType}"\` needs a \`reference_image\`, \`reference_video\` or \`reference_audio\` entry; text-to-video and image-to-video requests must use "auto".`,
      meta: { value: taskType, source },
    });
  }
  if (task.adaptiveRatio === true && p.ratio !== undefined && p.ratio !== "adaptive") {
    ctx.report({
      code: "invalid_enum_value",
      path: ["parameters", "ratio"],
      model,
      message: `\`parameters.ratio\` must be "adaptive" with \`reference_task_type: "${taskType}"\` ("For video editing and extension tasks, \`ratio\` must be \`adaptive\`"); got ${JSON.stringify(p.ratio)}.`,
      meta: { allowed: ["adaptive"], value: p.ratio, source },
    });
  }
  if (task.smartDurationOnly === true && p.duration !== undefined && p.duration !== -1) {
    ctx.report({
      code: "invalid_enum_value",
      path: ["parameters", "duration"],
      model,
      message: `\`parameters.duration\` must be -1 with \`reference_task_type: "${taskType}"\` ("For video editing tasks, \`duration\` must be \`-1\`"); got ${p.duration}.`,
      meta: { allowed: [-1], value: p.duration, source },
    });
  }
}

/** `reference_image` + `reference_video` + `reference_audio` entries in a media tally. */
function referenceCount(counts: ReadonlyMap<string, number>): number {
  return REFERENCE_MEDIA_TYPES.reduce((sum, type) => sum + (counts.get(type) ?? 0), 0);
}

// ---------------------------------------------------------------------------
// Estimation — USD/second × requested (or default) duration, at the requested
// (or default) resolution tier. Exact for every priced model; absent for
// video-edit and HappyWan with an input video (input duration unknown) and for
// smart duration (-1, HappyWan's default).
// ---------------------------------------------------------------------------

/** The billing tier a request resolves to, or undefined off-protocol. */
export function videoBillingTier(
  model: string,
  parameters?: Pick<AlibabaVideoParameters, "resolution" | "size">,
): AlibabaVideoResolution | undefined {
  const rule = VIDEO_MODEL_RULES[model];
  if (rule === undefined) return undefined;
  if (rule.sizes !== undefined) {
    const size = parameters?.size ?? rule.defaultSize;
    return size === undefined ? undefined : SIZE_TIER[size];
  }
  return parameters?.resolution ?? rule.defaultResolution;
}

/**
 * USD estimate for one request, or undefined when Alibaba publishes no rate
 * or the bill depends on something the request does not carry. Pass `input`
 * for HappyWan: an input `reference_video` is billed by its own duration, so
 * the estimate is withheld rather than undercounted.
 */
export function videoPriceUSD(
  model: string,
  parameters?: Pick<AlibabaVideoParameters, "resolution" | "size" | "duration">,
  input?: Pick<AlibabaVideoInput, "media">,
): number | undefined {
  const rule = VIDEO_MODEL_RULES[model];
  if (rule === undefined) return undefined;
  // The edit route bills input+output duration and the request carries
  // neither; a number here would be a guess.
  if (rule.durations === undefined) return undefined;
  if (
    rule.billsInputVideo === true &&
    input?.media?.some((entry) => entry?.type === "reference_video") === true
  ) {
    return undefined;
  }
  const tier = videoBillingTier(model, parameters);
  if (tier === undefined) return undefined;
  const rate = VIDEO_PRICE_PER_SECOND_USD[model]?.[tier];
  if (rate === undefined) return undefined;
  const duration = parameters?.duration ?? rule.defaultDuration ?? DEFAULT_VIDEO_DURATION;
  if (duration <= 0) return undefined; // -1 (smart duration) prices at run time
  return rate * duration;
}

function estimate(
  params: VideoSynthesisParams,
  _info: ModelInfo | undefined,
  _ctx: PipelineContext,
): ValidateEstimate {
  const costUSD = videoPriceUSD(params.model, params.parameters, params.input);
  return costUSD === undefined ? {} : { costUSD };
}

// ---------------------------------------------------------------------------
// Finalize — the whole params object is the wire body.
// ---------------------------------------------------------------------------

/**
 * Written as a `type` kept in lockstep with the object literal in `finalize`:
 * an `interface extends Record<string, …>` would inherit a string index
 * signature and collapse `keyof` to `string`. See `SdkFormatters` in
 * core/request.ts.
 */
type AlibabaSdkTargets<B> = { alibaba: () => B };

function finalize(params: VideoSynthesisParams): unknown {
  const body = { ...params };
  return toValidated(
    body,
    { url: VIDEO_SYNTHESIS_URL, method: "POST", headers: { ...VIDEO_HEADERS } },
    { sdk: { alibaba: () => body } },
  );
}

const validator = createValidator<VideoSynthesisParams, unknown>({
  endpoint: "alibaba.video",
  schema: videoSchema,
  modelId: (params) => params.model,
  catalog: videoModels,
  checks: [checkModelEnum, checkInput, checkParameters],
  estimate,
  finalize,
});

/**
 * Validates raw wire params for DashScope
 * `POST /api/v1/services/aigc/video-generation/video-synthesis` — the Wan
 * (3.0 / 3.0-prime / 2.7 / 2.6 / 2.5 / 2.2 / 2.1), HappyWan and HappyHorse
 * video models on the international platform.
 *
 * The returned object's enumerable props are the exact fetch JSON body;
 * Alibaba ships no official JS SDK for DashScope, so `.toSdk("alibaba")`
 * returns it unchanged. The call is asynchronous: `.request.headers` carries
 * the mandatory `x-dashscope-async: enable`, the response is
 * `{output: {task_id}}`, and you poll `videoTaskUrl(taskId)` until
 * `task_status` is "SUCCEEDED". Auth is your job: add
 * `authorization: Bearer <DASHSCOPE_API_KEY>` when fetching. The default URL
 * is the legacy intl domain; use `reroute(params, videoSynthesisUrl(base))`
 * for a workspace-scoped host.
 *
 * Cost is USD/second × duration at the requested resolution tier (e.g.
 * happyhorse-1.1-t2v at 1080P/5s = $0.90); the video-edit route, and HappyWan
 * with a `reference_video`, bill an input duration the request does not
 * carry, and smart duration (-1) is decided at run time, so those produce no
 * estimate.
 *
 * ```ts
 * const params = alibaba.video({
 *   model: "wan2.7-t2v",
 *   input: { prompt: "A corgi runs on a beach at sunset" },
 *   parameters: { resolution: "1080P", duration: 5 },
 * });
 * const res = await fetch(params.request.url, {
 *   method: params.request.method,
 *   headers: {
 *     ...params.request.headers,
 *     authorization: `Bearer ${process.env.DASHSCOPE_API_KEY}`,
 *   },
 *   body: JSON.stringify(params),
 * });
 * const { output } = await res.json(); // { task_id, task_status: "PENDING" }
 * ```
 */
export const video = validator as unknown as {
  <T extends VideoSynthesisParams>(
    params: T & ExactKeys<T, VideoSynthesisParams>,
    options?: ValidateOptions<T>,
  ): Validated<T, AlibabaSdkTargets<T>>;
  safe<T extends VideoSynthesisParams>(
    params: T & ExactKeys<T, VideoSynthesisParams>,
    options?: ValidateOptions<T>,
  ): ValidateResult<Validated<T, AlibabaSdkTargets<T>>>;
  constraintsFor(modelId: string): EndpointConstraints[];
};
