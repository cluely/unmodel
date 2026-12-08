/**
 * The video adapter's **data**: the model list and the per-model narrowing
 * table.
 *
 * A leaf rather than a section of the adapter beside it, because
 * `unmodel/atlascloud/values` publishes these arrays for client-side pickers
 * while the adapter imports this provider's validator, its zod schema and the
 * compile helpers in `core/unified/derive`. The adapter reads the very same
 * objects, so what is published and what is sent cannot drift.
 */

import { EXTRA } from "../../core/unified/derive";
import type { VideoModelParamTable } from "../../core/unified/vocabulary/video";
import { BITRATE_MODES, OMNI_REFERENCE_TASK_TYPES, VIDEO_OUTPUT_FORMATS } from "./constraints";

/**
 * The twenty-six ids `unmodel/video` reaches — the `atlascloud/…` ref union.
 *
 * These are Atlas's OWN ids, slashes and all, so a unified ref is
 * `"atlascloud/bytedance/seedance-2.5/text-to-video"` and splits on the FIRST
 * slash (the fal / krea / openrouter precedent). The vendor prefix inside the
 * id is Atlas's, not unmodel's: `bytedance/…` here means "the Seedance weights
 * as Atlas serves them", which is a different transport from `bytedance/…` the
 * unmodel provider.
 *
 * Every catalogued id but one: `bytedance/seedance-2.5/draft-complete` is
 * wire-only. Its body is a `draft_id` and delivery options — no prompt, no
 * media, nothing the canonical vocabulary has a word for — so it is reached at
 * `atlascloud.video({ model: "bytedance/seedance-2.5/draft-complete", draft_id })`.
 */
export const MODELS = [
  "bytedance/seedance-2.5/text-to-video",
  "bytedance/seedance-2.5/image-to-video",
  "bytedance/seedance-2.5/reference-to-video",
  "bytedance/seedance-2.5-flash/text-to-video",
  "bytedance/seedance-2.5-flash/image-to-video",
  "bytedance/seedance-2.5-flash/reference-to-video",
  "bytedance/seedance-2.5-us/text-to-video",
  "bytedance/seedance-2.5-us/image-to-video",
  "bytedance/seedance-2.5-us/reference-to-video",
  "bytedance/seedance-2.0/text-to-video",
  "bytedance/seedance-2.0/image-to-video",
  "bytedance/seedance-2.0/reference-to-video",
  "bytedance/seedance-2.0-mini/text-to-video",
  "bytedance/seedance-2.0-mini/image-to-video",
  "bytedance/seedance-2.0-mini/reference-to-video",
  "bytedance/seedance-2.0-fast/text-to-video",
  "bytedance/seedance-2.0-fast/image-to-video",
  "bytedance/seedance-2.0-fast/reference-to-video",
  "bytedance/seedance-2.0-us/text-to-video",
  "bytedance/seedance-2.0-us/image-to-video",
  "bytedance/seedance-2.0-us/reference-to-video",
  "alibaba/wan-3.0-prime/text-to-video",
  "alibaba/wan-3.0-prime/image-to-video",
  "alibaba/wan-3.0/text-to-video",
  "alibaba/wan-3.0/image-to-video",
  "google/veo3.1/text-to-video",
  "google/veo3.1/image-to-video",
  "google/veo3.1/reference-to-video",
  "google/veo3.1-fast/text-to-video",
  "google/veo3.1-fast/image-to-video",
  "google/veo3.1-lite/text-to-video",
  "google/veo3.1-lite/image-to-video",
  "google/veo3.1-lite/start-end-frame-to-video",
  "alibaba/wan-3.0/reference-to-video",
  "alibaba/wan-3.0-prime/reference-to-video",
  "alibaba/happywan/text-to-video",
  "alibaba/happywan/image-to-video",
  "alibaba/happywan/reference-to-video",
  "alibaba/happywan/video-edit",
  "alibaba/happywan/video-extend",
  "alibaba/happywan-prime/text-to-video",
  "alibaba/happywan-prime/image-to-video",
  "alibaba/happywan-prime/reference-to-video",
  "alibaba/happywan-prime/video-edit",
  "alibaba/happywan-prime/video-extend",
] as const;

/**
 * The six shapes on the Seedance 2.x models — {@link VIDEO_RATIOS} minus
 * `adaptive`, which is not a shape but the default "follow the input". They
 * are also HappyWan's `aspect_ratio` enum minus `auto`, its spelling of the
 * same default.
 */
export const RATIOS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"] as const;

/** Wan 3.0 text-to-video: the same list without `21:9`. */
export const WAN_RATIOS_SHAPES = ["16:9", "4:3", "1:1", "3:4", "9:16"] as const;

/** Veo 3.1's two shapes. */
export const VEO_RATIOS_SHAPES = ["16:9", "9:16"] as const;

/** Wan 3.0 and Seedance 2.x reach the same four canonical tiers, differently spelled. */
const NO_RATIOS = [] as const;

/**
 * The `-1` sentinel and why `durations` is absent on eighteen of these rows.
 *
 * Atlas publishes `duration` as an ENUM on every family — and on Seedance 2.x
 * and Wan 3.0 the enums are long: `[-1, 4…30]` on Seedance 2.5, `[-1, 2…30]` on Wan
 * 3.0. Spelling twenty-nine literals into a completion list to describe what is
 * really "any integer in a range, plus a sentinel" is the trade
 * `model-params.ts` documents against, so those rows declare no `durations`,
 * `duration` stays the wide `number`, and `checkDuration` in ./video.ts answers
 * with the model's own enum on the way out.
 *
 * The Veo 3.1 family is the exception worth having: a genuine three-member
 * enum (`8 | 4 | 6` on Veo 3.1 / 3.1 Fast, `4 | 6 | 8` on 3.1 Lite, and `[8]`
 * on the reference arm), short enough to be useful in a picker and closed
 * enough to be true.
 *
 * `duration: -1` ("let the model choose") is NOT in any list here, and cannot
 * be: the canonical `duration` is defined as "a positive number of seconds"
 * (`core/unified/derive.ts`) at every provider in the pack. It is reached
 * through `providerOptions.atlascloud.duration`, which is documented on the
 * adapter beside the reason — and `checkDuration` in ./video.ts still gates it
 * per model, so the sentinel is refused on Veo 3.1 where
 * the schema does not declare it.
 */
const SEEDANCE_2X_EXTRAS = {
  watermark: EXTRA as boolean,
  generate_audio: EXTRA as boolean,
  return_last_frame: EXTRA as boolean,
} as const;

const SEEDANCE_25_EXTRAS = {
  ...SEEDANCE_2X_EXTRAS,
  output_format: EXTRA as (typeof VIDEO_OUTPUT_FORMATS)[number],
  draft: EXTRA as boolean,
} as const;

const SEEDANCE_25_REFERENCE_EXTRAS = {
  ...SEEDANCE_25_EXTRAS,
  omni_reference_task_type: EXTRA as (typeof OMNI_REFERENCE_TASK_TYPES)[number],
} as const;

const SEEDANCE_25_FLASH_EXTRAS = {
  ...SEEDANCE_2X_EXTRAS,
  output_format: EXTRA as (typeof VIDEO_OUTPUT_FORMATS)[number],
} as const;

const SEEDANCE_25_FLASH_REFERENCE_EXTRAS = {
  ...SEEDANCE_25_FLASH_EXTRAS,
  omni_reference_task_type: EXTRA as (typeof OMNI_REFERENCE_TASK_TYPES)[number],
} as const;

const SEEDANCE_25_US_EXTRAS = {
  generate_audio: EXTRA as boolean,
  output_format: EXTRA as (typeof VIDEO_OUTPUT_FORMATS)[number],
} as const;

const SEEDANCE_25_US_REFERENCE_EXTRAS = {
  ...SEEDANCE_25_US_EXTRAS,
  omni_reference_task_type: EXTRA as (typeof OMNI_REFERENCE_TASK_TYPES)[number],
} as const;

const SEEDANCE_20_EXTRAS = {
  ...SEEDANCE_2X_EXTRAS,
  bitrate_mode: EXTRA as (typeof BITRATE_MODES)[number],
} as const;

const SEEDANCE_20_US_EXTRAS = {
  generate_audio: EXTRA as boolean,
  bitrate_mode: EXTRA as (typeof BITRATE_MODES)[number],
} as const;

/** Wan spells the audio toggle `audio`, which is why it is not `generate_audio`. */
const WAN_EXTRAS = {
  audio: EXTRA as boolean,
} as const;

/** The reference routes add document / webpage parsing behind `enable_thinking`. */
const WAN_REFERENCE_EXTRAS = {
  ...WAN_EXTRAS,
  enable_thinking: EXTRA as boolean,
  file: EXTRA as string,
  link: EXTRA as string,
} as const;

const VEO_EXTRAS = {
  generate_audio: EXTRA as boolean,
} as const;

/** HappyWan: the same four delivery fields on all five routes. */
const HAPPYWAN_EXTRAS = {
  generate_audio: EXTRA as boolean,
  watermark: EXTRA as boolean,
  return_last_frame: EXTRA as boolean,
  output_format: EXTRA as (typeof VIDEO_OUTPUT_FORMATS)[number],
} as const;

const SEEDANCE_25_TIERS = ["480p", "720p", "1080p", "1440p", "4k"] as const;
const SEEDANCE_25_FLASH_TIERS = ["480p", "720p", "1080p"] as const;
const SEEDANCE_25_US_TIERS = ["480p", "720p", "1080p"] as const;
const SEEDANCE_20_TIERS = ["480p", "720p", "1080p", "1440p", "4k"] as const;
const SEEDANCE_20_SMALL_TIERS = ["480p", "720p", "1080p", "1440p"] as const;
const SEEDANCE_20_US_TIERS = ["480p", "720p", "1080p", "4k"] as const;
const WAN_TIERS = ["480p", "720p", "1080p", "1440p", "4k"] as const;
const VEO_TIERS = ["720p", "1080p", "4k"] as const;
const VEO_LITE_TIERS = ["720p", "1080p"] as const;
const HAPPYWAN_TIERS = ["480p", "720p", "1080p"] as const;

/** Veo 3.1's `duration` enum, in the schema's own order. */
const VEO_DURATIONS = [8, 4, 6] as const;
/** Veo 3.1 Lite's, in its schemas' order. */
const VEO_LITE_DURATIONS = [4, 6, 8] as const;

/**
 * Atlas's per-model surface.
 *
 * `resolutions` is where this provider is least like its neighbours: Atlas
 * spells the same tier differently across families (`1080p` on Seedance 2.x
 * and Wan 3.0, `1080p-SR` on Seedance 2.0 mini/fast, and on Seedance 2.5 it is
 * reachable three ways — native `1080p`, upscaled `1080p-sr` and enhanced
 * `1080p-esr`, which the schema says "are different products and are priced
 * differently"). The tiers listed here are the CANONICAL ones the adapter can
 * reach, which is always the native spelling; the `-sr`/`-esr` ladder has no
 * canonical word and is reachable through `providerOptions.atlascloud`.
 *
 * `1440p` and `4k` appear on the Seedance rows only via that ladder
 * (`1440p-sr`, `4k-esr`), which is why they are listed: the adapter maps the
 * canonical tier onto the spelling the model's own enum actually has. Seedance
 * 2.5's enum also lists native `4k`; canonical `4k` stays on `4k-esr` there
 * (see the resolution note in ./unified-video.ts).
 */
export const ATLASCLOUD_VIDEO_MODEL_PARAMS = {
  "bytedance/seedance-2.5/text-to-video": {
    resolutions: SEEDANCE_25_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_25_EXTRAS,
  },
  "bytedance/seedance-2.5/image-to-video": {
    resolutions: SEEDANCE_25_TIERS,
    // "…accepts only 'adaptive': the output preserves the source image's
    // aspect ratio." So this route has no shape to offer at all.
    ratios: NO_RATIOS,
    extras: SEEDANCE_25_EXTRAS,
  },
  "bytedance/seedance-2.5/reference-to-video": {
    resolutions: SEEDANCE_25_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_25_REFERENCE_EXTRAS,
  },
  "bytedance/seedance-2.5-flash/text-to-video": {
    resolutions: SEEDANCE_25_FLASH_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_25_FLASH_EXTRAS,
  },
  "bytedance/seedance-2.5-flash/image-to-video": {
    resolutions: SEEDANCE_25_FLASH_TIERS,
    ratios: NO_RATIOS,
    extras: SEEDANCE_25_FLASH_EXTRAS,
  },
  "bytedance/seedance-2.5-flash/reference-to-video": {
    resolutions: SEEDANCE_25_FLASH_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_25_FLASH_REFERENCE_EXTRAS,
  },
  "bytedance/seedance-2.5-us/text-to-video": {
    resolutions: SEEDANCE_25_US_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_25_US_EXTRAS,
  },
  "bytedance/seedance-2.5-us/image-to-video": {
    resolutions: SEEDANCE_25_US_TIERS,
    ratios: NO_RATIOS,
    extras: SEEDANCE_25_US_EXTRAS,
  },
  "bytedance/seedance-2.5-us/reference-to-video": {
    resolutions: SEEDANCE_25_US_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_25_US_REFERENCE_EXTRAS,
  },
  "bytedance/seedance-2.0/text-to-video": {
    resolutions: SEEDANCE_20_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0/image-to-video": {
    resolutions: SEEDANCE_20_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0/reference-to-video": {
    resolutions: SEEDANCE_20_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0-mini/text-to-video": {
    resolutions: SEEDANCE_20_SMALL_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0-mini/image-to-video": {
    resolutions: SEEDANCE_20_SMALL_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0-mini/reference-to-video": {
    resolutions: SEEDANCE_20_SMALL_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0-fast/text-to-video": {
    resolutions: SEEDANCE_20_SMALL_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0-fast/image-to-video": {
    resolutions: SEEDANCE_20_SMALL_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0-fast/reference-to-video": {
    resolutions: SEEDANCE_20_SMALL_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_EXTRAS,
  },
  "bytedance/seedance-2.0-us/text-to-video": {
    resolutions: SEEDANCE_20_US_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_US_EXTRAS,
  },
  "bytedance/seedance-2.0-us/image-to-video": {
    resolutions: SEEDANCE_20_US_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_US_EXTRAS,
  },
  "bytedance/seedance-2.0-us/reference-to-video": {
    resolutions: SEEDANCE_20_US_TIERS,
    ratios: RATIOS,
    extras: SEEDANCE_20_US_EXTRAS,
  },
  "alibaba/wan-3.0-prime/text-to-video": {
    resolutions: WAN_TIERS,
    ratios: WAN_RATIOS_SHAPES,
    extras: WAN_EXTRAS,
  },
  "alibaba/wan-3.0-prime/image-to-video": {
    resolutions: WAN_TIERS,
    // Wan's image-to-video schema has no `ratio` field at all.
    ratios: NO_RATIOS,
    extras: WAN_EXTRAS,
  },
  "alibaba/wan-3.0/text-to-video": {
    resolutions: WAN_TIERS,
    ratios: WAN_RATIOS_SHAPES,
    extras: WAN_EXTRAS,
  },
  "alibaba/wan-3.0/image-to-video": {
    resolutions: WAN_TIERS,
    ratios: NO_RATIOS,
    extras: WAN_EXTRAS,
  },
  "alibaba/wan-3.0/reference-to-video": {
    resolutions: WAN_TIERS,
    ratios: WAN_RATIOS_SHAPES,
    extras: WAN_REFERENCE_EXTRAS,
  },
  "alibaba/wan-3.0-prime/reference-to-video": {
    resolutions: WAN_TIERS,
    ratios: WAN_RATIOS_SHAPES,
    extras: WAN_REFERENCE_EXTRAS,
  },
  "google/veo3.1/text-to-video": {
    durations: VEO_DURATIONS,
    resolutions: VEO_TIERS,
    ratios: VEO_RATIOS_SHAPES,
    extras: VEO_EXTRAS,
  },
  "google/veo3.1/image-to-video": {
    durations: VEO_DURATIONS,
    resolutions: VEO_TIERS,
    ratios: VEO_RATIOS_SHAPES,
    extras: VEO_EXTRAS,
  },
  "google/veo3.1/reference-to-video": {
    // One member, and it is the schema's: `{"enum":[8]}`.
    durations: [8],
    resolutions: VEO_TIERS,
    // The schema declares no `aspect_ratio` property on this route.
    ratios: NO_RATIOS,
    extras: VEO_EXTRAS,
  },
  "google/veo3.1-fast/text-to-video": {
    durations: VEO_DURATIONS,
    resolutions: VEO_TIERS,
    ratios: VEO_RATIOS_SHAPES,
    extras: VEO_EXTRAS,
  },
  "google/veo3.1-fast/image-to-video": {
    durations: VEO_DURATIONS,
    resolutions: VEO_TIERS,
    ratios: VEO_RATIOS_SHAPES,
    extras: VEO_EXTRAS,
  },
  // No extras: the Lite schemas declare no `generate_audio` ("Audio is always
  // generated") and no `negative_prompt`.
  "google/veo3.1-lite/text-to-video": {
    durations: VEO_LITE_DURATIONS,
    resolutions: VEO_LITE_TIERS,
    ratios: VEO_RATIOS_SHAPES,
  },
  "google/veo3.1-lite/image-to-video": {
    durations: VEO_LITE_DURATIONS,
    resolutions: VEO_LITE_TIERS,
    ratios: VEO_RATIOS_SHAPES,
  },
  "google/veo3.1-lite/start-end-frame-to-video": {
    durations: VEO_LITE_DURATIONS,
    resolutions: VEO_LITE_TIERS,
    ratios: VEO_RATIOS_SHAPES,
  },
  // HappyWan's `duration` is 2–45 (or -1): open, so no `durations` on the
  // three generation routes and on extend.
  "alibaba/happywan/text-to-video": {
    resolutions: HAPPYWAN_TIERS,
    ratios: RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan/image-to-video": {
    resolutions: HAPPYWAN_TIERS,
    ratios: RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan/reference-to-video": {
    resolutions: HAPPYWAN_TIERS,
    ratios: RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  // `duration` is `"enum": [-1]` ("the output length follows the input
  // video") and `aspect_ratio` is `["auto"]`: neither has a value to name.
  "alibaba/happywan/video-edit": {
    durations: [],
    resolutions: HAPPYWAN_TIERS,
    ratios: NO_RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan/video-extend": {
    resolutions: HAPPYWAN_TIERS,
    ratios: NO_RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan-prime/text-to-video": {
    resolutions: HAPPYWAN_TIERS,
    ratios: RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan-prime/image-to-video": {
    resolutions: HAPPYWAN_TIERS,
    ratios: RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan-prime/reference-to-video": {
    resolutions: HAPPYWAN_TIERS,
    ratios: RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan-prime/video-edit": {
    durations: [],
    resolutions: HAPPYWAN_TIERS,
    ratios: NO_RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
  "alibaba/happywan-prime/video-extend": {
    resolutions: HAPPYWAN_TIERS,
    ratios: NO_RATIOS,
    extras: HAPPYWAN_EXTRAS,
  },
} as const satisfies VideoModelParamTable;
