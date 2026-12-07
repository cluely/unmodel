/**
 * Per-model constraint tables for Atlas Cloud's `POST /model/generateVideo`.
 *
 * Atlas publishes ONE OpenAPI 3.0.0 document per model — keyless, at
 * `https://static.atlascloud.ai/model/schema/<model-id-with-dashes>.json` — and
 * every one of them declares its own `components.schemas.Input`. So unlike
 * ModelArk (one route schema narrowed per model in prose) there is no shared
 * body to narrow: **each model's param surface is its own document**, and these
 * tables are those documents transcribed. The committed snapshots are in
 * `data/atlascloud/openapi/`, one file per curated id, and
 * `scripts/atlascloud-audit.ts` is what notices when they drift.
 *
 * Ground truth: the 27 snapshots in `data/atlascloud/openapi/`, one per
 * catalogued id, every one re-fetched and diffed canonically against the live
 * document on 2026-11-12. Route and auth prose: ./urls.ts.
 *
 * ## RESTATED, never imported
 *
 * unmodel already speaks most of this vocabulary — `ratio`, the `duration: -1`
 * sentinel, `watermark`, `omni_reference_task_type`, `output_format` and
 * `asset://` references are all in `src/providers/bytedance/constraints.ts`,
 * because Atlas resells ByteDance's ModelArk models and keeps ModelArk's
 * spelling. Sharing those tables would be the tempting wrong move: Atlas's
 * bounds are Atlas's own, and they differ in ways a shared table could not
 * express —
 *
 * | | ModelArk (`bytedance`) | Atlas (`atlascloud`) |
 * |---|---|---|
 * | Seedance 2.5 `resolution` | 2 values (`480p`, `720p`) | **12** (the `-sr`/`-esr` ladder up to `4k-esr`, and native `4k`) |
 * | Seedance 2.5 i2v `ratio` | the 7-member enum | **`adaptive` only** |
 * | reference input | `content[]` items with a `role` | three flat string arrays |
 * | the route | one url for every model | one url, and `model` is a REAL body field |
 *
 * Two sources of truth about one page is what `docs/decisions.md` §1 forbids;
 * two providers transcribing their own pages is that rule working.
 */

import type { DenyRule, EndpointConstraints } from "../../core/constraint-types";

/** The video API reference — route, auth, polling, the response envelope. */
export const VIDEO_API_SOURCE = "https://www.atlascloud.ai/docs/models/video";

/** Where a model's own request schema lives (`<id>` with `/` → `-`). */
export const VIDEO_SCHEMA_SOURCE = "https://static.atlascloud.ai/model/schema/";

/** The keyless catalog `scripts/atlascloud-audit.ts` diffs the roster against. */
export const VIDEO_MODELS_SOURCE = "https://api.atlascloud.ai/api/v1/models";

/** The date every table in this file was transcribed from those documents. */
export const VIDEO_VERIFIED = "2026-11-12";

function denyTable(
  entries: Readonly<Record<string, string>>,
  source: string,
): Record<string, DenyRule> {
  const out: Record<string, DenyRule> = {};
  for (const [param, reason] of Object.entries(entries)) out[param] = { reason, source };
  return out;
}

// ---------------------------------------------------------------------------
// Enums, as Atlas publishes them
// ---------------------------------------------------------------------------

/**
 * `ratio` on the Seedance 2.x models — "Aspect ratio. 'adaptive' uses primary
 * media aspect ratio."
 *
 * `adaptive` is NOT a shape: it is what an input-driven request follows its
 * input with, and it is the documented default on every model that has the
 * field. `unified-video.ts` filters it out of the candidate list for exactly
 * that reason.
 */
export const VIDEO_RATIOS = ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9", "adaptive"] as const;

/** `ratio` on Wan 3.0 / 3.0-prime text-to-video — the same list without `21:9`. */
export const WAN_RATIOS = ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16"] as const;

/** `aspect_ratio` on Veo 3.1 — two shapes, and the schema says so. */
export const VEO_ASPECT_RATIOS = ["16:9", "9:16"] as const;

/**
 * Seedance 2.5's `resolution` — **twelve** values, and the reason this
 * provider's tables cannot be shared with `bytedance`'s two.
 *
 * "480p, 720p, and 1080p are native Seedance outputs. Every -sr and -esr option
 * first generates the nearest native source, then upscales or enhances it:
 * 720p-sr and 720p-esr from 480p; 1080p-sr, 1080p-esr, and 1080p-esr & 60fps
 * from 720p; 1440p-sr, 1440p-esr, and 4k-esr from 1080p. … Native 1080p,
 * 1080p-sr, and 1080p-esr are different products and are priced differently.
 * 4k-esr delivers a 2160-pixel short edge (3840x2160 at 16:9), not native 4K
 * generation."
 *
 * All three 2.5 schemas also list native `4k` (read 2026-11-12) — after
 * `1080p` on text-to-video, after `4k-esr` on the image and reference routes —
 * with no sentence of its own; the draft-complete schema's "1080p or 4k are
 * native Seedance outputs" is the only prose that names it.
 */
export const SEEDANCE_25_RESOLUTIONS = [
  "480p",
  "720p",
  "720p-sr",
  "720p-esr",
  "1080p",
  "1080p-sr",
  "1080p-esr",
  "1080p-esr & 60fps",
  "1440p-sr",
  "1440p-esr",
  "4k-esr",
  "4k",
] as const;

/**
 * Seedance 2.0's `resolution` — the full 2.0 model is the only 2.0 tier with
 * native `4k`: "\"4k\" is native UHD (3840×2160, 16:9) available on the
 * full Seedance 2.0 models only (not Fast/Mini)".
 *
 * Note the CASING difference from 2.5: the 2.0 series spells its upscaler
 * suffix `-SR` and 2.5 spells it `-sr`. Transcribed, not normalised.
 */
export const SEEDANCE_20_RESOLUTIONS = [
  "480p",
  "720p",
  "720p-SR",
  "1080p",
  "1080p-SR",
  "1440p-SR",
  "4k",
] as const;

/** Seedance 2.0 fast / mini: the same ladder minus native `1080p` and `4k`. */
export const SEEDANCE_20_SMALL_RESOLUTIONS = [
  "480p",
  "720p",
  "720p-SR",
  "1080p-SR",
  "1440p-SR",
] as const;

/**
 * `bytedance/seedance-2.0-fast/image-to-video`: adds `1080p-esr` alongside the
 * `-SR` ladder (schema verified 2026-12-04).
 */
export const SEEDANCE_20_FAST_I2V_RESOLUTIONS = [
  "480p",
  "720p",
  "720p-SR",
  "1080p-SR",
  "1080p-esr",
  "1440p-SR",
] as const;

/** Seedance 2.5 Flash text/reference resolution ladder (verified 2026-12-04). */
export const SEEDANCE_25_FLASH_RESOLUTIONS = [
  "480p",
  "720p",
  "720p-esr",
  "1080p-esr",
] as const;

/** Seedance 2.5 Flash image-to-video adds `1080p-esr & 60fps` (verified 2026-12-04). */
export const SEEDANCE_25_FLASH_I2V_RESOLUTIONS = [
  "480p",
  "720p",
  "720p-esr",
  "1080p-esr",
  "1080p-esr & 60fps",
] as const;

/** US-hosted Seedance 2.5: native resolutions only (no `-sr`/`-esr`, verified 2026-12-04). */
export const SEEDANCE_25_US_RESOLUTIONS = ["480p", "720p", "1080p"] as const;

/** US-hosted Seedance 2.0: native resolutions only (no `-SR`, verified 2026-12-04). */
export const SEEDANCE_20_US_RESOLUTIONS = ["480p", "720p", "1080p", "4k"] as const;

/**
 * Wan 3.0 prime `resolution`: the same lower-case list, `-esr` ladder
 * included, that Wan 3.0 publishes: "Output resolution. Native tiers: 480p,
 * 720p, 1080p. ESR tiers: 720p-esr, 1080p-esr, 1440p-esr, 4k-esr." (both prime
 * documents, re-read 2026-09-30).
 */
export const WAN_PRIME_RESOLUTIONS = [
  "1080p",
  "720p",
  "480p",
  "720p-esr",
  "1080p-esr",
  "1440p-esr",
  "4k-esr",
] as const;

/** Wan 3.0 `resolution` — lower-case, with an `-esr` enhancement ladder. */
export const WAN_RESOLUTIONS = [
  "1080p",
  "720p",
  "480p",
  "720p-esr",
  "1080p-esr",
  "1440p-esr",
  "4k-esr",
] as const;

/** Veo 3.1 `resolution`. */
export const VEO_RESOLUTIONS = ["720p", "1080p", "4k"] as const;

/**
 * Veo 3.1 Lite `resolution` — "Output resolution. 1080p only supports 8s
 * duration. Veo 3.1 Lite does not support 4K." (all three Lite schemas, read
 * 2026-11-12).
 */
export const VEO_LITE_RESOLUTIONS = ["720p", "1080p"] as const;

/**
 * `resolution` on `bytedance/seedance-2.5/draft-complete` — "Video resolution.
 * 1080p or 4k are native Seedance outputs." (its schema, read 2026-11-12).
 *
 * `4k` is contested: the model page's header says "Render the 1080p final of a
 * completed Seedance 2.5 draft" and Atlas's own cost test
 * (https://www.atlascloud.ai/blog/tips/seedance-2-5-draft-mode-cost-test, read
 * 2026-11-12) says "upgrades currently top out at 1080p". It stays accepted
 * because the schema is the wire document, and refusing a value it lists is
 * the one failure this library must not have.
 */
export const DRAFT_COMPLETE_RESOLUTIONS = ["1080p", "4k"] as const;

/**
 * `refers[].type` on the two Wan 3.0 reference routes — "Image:
 * jpeg/jpg/png/bmp/webp; video: mp4/mov; audio: wav/mp3." (read 2026-11-12).
 */
export const REFER_TYPES = ["image", "video", "audio"] as const;

/**
 * HappyWan's `resolution` on all five routes — "Output resolution tier.",
 * default `"1080p"`, native tiers only (read 2026-12-07).
 */
export const HAPPYWAN_RESOLUTIONS = ["1080p", "720p", "480p"] as const;

/**
 * HappyWan's `aspect_ratio` on text / image / reference-to-video: Veo's field
 * name with Seedance's six shapes and an `auto` member, the default — "'auto'
 * lets the model choose from the prompt" (text), "'auto' (recommended) matches
 * the input frame's aspect ratio" (image). The edit and extend routes narrow it
 * to `["auto"]`: "Fixed to 'auto': the output keeps the input video's aspect
 * ratio." (read 2026-12-07).
 */
export const HAPPYWAN_ASPECT_RATIOS = ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"] as const;

/** `output_format` — Seedance 2.5 and HappyWan. */
export const VIDEO_OUTPUT_FORMATS = ["mp4", "mov"] as const;

/** `bitrate_mode` — the Seedance 2.0 series only. "Does not affect token cost." */
export const BITRATE_MODES = ["standard", "high"] as const;

/** `omni_reference_task_type` — Seedance 2.5 reference-to-video only. */
export const OMNI_REFERENCE_TASK_TYPES = ["auto", "reference", "edit", "extend"] as const;

/** "Value range: [-1, 2^32-1]. The default -1 means a random seed is used." */
export const VIDEO_SEED_RANGE = { min: -1, max: 4_294_967_295 } as const;

/**
 * The sentinel every Atlas duration enum that has one spells the same way:
 * `-1` = "let the model choose the length".
 *
 * It is a real enum member on the Seedance 2.x and Wan 3.0 families, the
 * default on every HappyWan route (whose schemas say `minimum: 2` beside
 * `"default": -1` and "Pass -1 for smart duration" — the sentinel is
 * accepted, because the schema's own default is it) and the ONLY member on
 * HappyWan's video-edit route; it is absent from Veo 3.1 (a three-member enum). `unified-video.ts` never invents it: the canonical
 * `duration` is "a positive number of seconds" everywhere in this library, so
 * the sentinel is reached wire-side — `atlascloud.video({ duration: -1 })` — or
 * through `providerOptions.atlascloud.duration` from the unified surface.
 */
export const AUTO_DURATION = -1;

// ---------------------------------------------------------------------------
// Per-model shape rules
// ---------------------------------------------------------------------------

/**
 * The narrowing no `deny` or `enums` entry can express: which fields a model
 * REQUIRES, what its `duration` enum is, and how many reference items each of
 * its three flat arrays takes.
 */
export interface VideoShapeRule {
  /** Body fields the schema's `required` list names, minus `model`. */
  readonly required: readonly string[];
  /**
   * The schema's `allOf: [{ anyOf: [{ required: [a] }, { required: [b] }, …] }]`:
   * at least one of these fields must be present. HappyWan's image route
   * ("Provide image, last_image, or both.") and reference route (any mix of
   * images, clips and audio) are the two that publish one.
   */
  readonly requiredAnyOf?: readonly string[];
  /** Inclusive `duration` bounds in seconds, ignoring the `-1` sentinel. */
  readonly minDuration: number;
  readonly maxDuration: number;
  /**
   * The exact `duration` enum, with `-1` filtered out (it is
   * {@link allowsAutoDuration}'s job).
   *
   * EMPTY with no auto duration means the route has no `duration` field at
   * all — `bytedance/seedance-2.5/draft-complete` inherits it from the draft —
   * so the deny table answers for it and `checkDuration` stays silent. EMPTY
   * WITH auto duration means `-1` is the only member: `alibaba/happywan/video-edit`'s
   * `"enum": [-1]`, "Fixed to -1 for video editing: the output length follows
   * the input video."
   */
  readonly durations: readonly number[];
  /** Whether `duration: -1` ("the model picks") is an enum member. */
  readonly allowsAutoDuration: boolean;
  /** Max `reference_images` / `images` items; 0 when the model has no such field. */
  readonly maxReferenceImages: number;
  /** The schema's `minItems` for the reference-image array. */
  readonly minReferenceImages: number;
  /** Max `reference_videos` items; 0 when the model has no such field. */
  readonly maxReferenceVideos: number;
  /** Max `reference_audios` items; 0 when the model has no such field. */
  readonly maxReferenceAudios: number;
  /** Whether reference audio may be the only non-text input (2.5 only). */
  readonly supportsAudioOnlyReference: boolean;
  /** Whether `ratio`/`aspect_ratio` is restricted to `adaptive` on this model. */
  readonly forcesAdaptiveRatio: boolean;
  /** `resolution ∈ {1080p, 4k}` ⇒ `duration` must be 8 (Veo 3.1's `allOf`). */
  readonly durationLockedAtHighResolution?: readonly number[];
  /**
   * The resolutions that trigger {@link durationLockedAtHighResolution}, as
   * the schema's `allOf` `if` lists them: `1080p` and `4k` on Veo 3.1 / 3.1
   * Fast, `1080p` alone on Veo 3.1 Lite (which has no 4K).
   */
  readonly lockingResolutions?: readonly string[];
  /** The `refers` array — the two Wan 3.0 reference routes only. */
  readonly refers?: RefersRule;
  /**
   * `enable_thinking`'s schema default, on the routes that declare the field:
   * `false` on `alibaba/wan-3.0/reference-to-video`, `true` on the prime one.
   */
  readonly enableThinkingDefault?: boolean;
}

/**
 * Wan 3.0's reference input: ONE array of typed items (`{ url, type }`), where
 * every Seedance reference route takes three flat string arrays.
 */
export interface RefersRule {
  /** The array's `maxItems`. */
  readonly maxItems: number;
  /** Whether `type` is in `items.required` (plain Wan 3.0) or inferred (prime). */
  readonly typeRequired: boolean;
  /** Per-kind caps from the schema's `x-media-limits`, where it publishes them. */
  readonly maxPerType?: Readonly<Record<(typeof REFER_TYPES)[number], number>>;
}

const SEEDANCE_25_DURATIONS = [
  4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
  29, 30,
] as const;

const SEEDANCE_20_DURATIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

const WAN_DURATIONS = [
  2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27,
  28, 29, 30,
] as const;

/** Veo 3.1 text/image: `[8, 4, 6]` as the schema orders it. */
const VEO_DURATIONS = [8, 4, 6] as const;

const NO_REFERENCES = {
  maxReferenceImages: 0,
  minReferenceImages: 0,
  maxReferenceVideos: 0,
  maxReferenceAudios: 0,
  supportsAudioOnlyReference: false,
} as const;

const SEEDANCE_25_BASE = {
  minDuration: 4,
  maxDuration: 30,
  durations: SEEDANCE_25_DURATIONS,
  allowsAutoDuration: true,
} as const;

const SEEDANCE_20_BASE = {
  minDuration: 4,
  maxDuration: 15,
  durations: SEEDANCE_20_DURATIONS,
  allowsAutoDuration: true,
} as const;

/**
 * The 2.0 series' reference caps, which are a THIRD of Seedance 2.5's: "Up to 9
 * images … Up to 3 videos, total duration <= 15s … Up to 3 audios". Note the
 * `minItems: 1` — an empty array is a schema violation here, where 2.5 allows
 * `minItems: 0`.
 */
const SEEDANCE_20_REFERENCES = {
  maxReferenceImages: 9,
  minReferenceImages: 1,
  maxReferenceVideos: 3,
  maxReferenceAudios: 3,
  // "Must include at least 1 reference video or image." — reference_audios
  supportsAudioOnlyReference: false,
} as const;

const WAN_BASE = {
  minDuration: 2,
  maxDuration: 30,
  durations: WAN_DURATIONS,
  allowsAutoDuration: true,
  forcesAdaptiveRatio: false,
  ...NO_REFERENCES,
} as const;

const VEO_BASE = {
  minDuration: 4,
  maxDuration: 8,
  durations: VEO_DURATIONS,
  allowsAutoDuration: false,
  forcesAdaptiveRatio: false,
  durationLockedAtHighResolution: [8],
  // "When resolution is 1080p or 4k, duration must be 8 (seconds)."
  lockingResolutions: ["1080p", "4k"],
} as const;

/**
 * Veo 3.1 Lite: `[4, 6, 8]` as its three schemas order it, and the same
 * `allOf` on one resolution — "When resolution is 1080p, duration must be 8
 * (seconds)." (read 2026-11-12).
 */
const VEO_LITE_BASE = {
  minDuration: 4,
  maxDuration: 8,
  durations: [4, 6, 8],
  allowsAutoDuration: false,
  forcesAdaptiveRatio: false,
  durationLockedAtHighResolution: [8],
  lockingResolutions: ["1080p"],
  ...NO_REFERENCES,
} as const;

/**
 * The Wan 3.0 reference routes' `refers` caps (both schemas, read 2026-11-12):
 * `maxItems: 20` on each; plain Wan 3.0 lists `type` in `items.required`
 * ("Each item requires a public URL and explicit media type."), the prime one
 * does not ("'type' is optional — inferred from the URL when omitted") and
 * publishes per-kind caps — "Any mix of reference images (<=10), reference
 * videos (<=5, total <=15s), and reference audio (<=5, total <=15s)".
 */
const WAN_REFERS: RefersRule = { maxItems: 20, typeRequired: true };
const WAN_PRIME_REFERS: RefersRule = {
  maxItems: 20,
  typeRequired: false,
  maxPerType: { image: 10, video: 5, audio: 5 },
};

/**
 * HappyWan `duration`: "Video length in seconds (2-45). Pass -1 for smart
 * duration" — `"type": "integer"`, `minimum: 2`, `maximum: 45`, `"default": -1`
 * on the text, image, reference and extend routes (read 2026-12-07).
 */
const HAPPYWAN_BASE = {
  minDuration: 2,
  maxDuration: 45,
  durations: Array.from({ length: 44 }, (_, index) => index + 2),
  allowsAutoDuration: true,
  forcesAdaptiveRatio: false,
} as const;

/**
 * HappyWan's flat reference arrays, which carry no `minItems`: "Up to 50
 * images", "Up to 10 clips, combined duration <= 45s" (videos), "Up to 10
 * clips, combined duration <= 45s" (audio). Audio alone satisfies the
 * reference route's `anyOf`, and on edit / extend the source `video` is the
 * primary input, so audio-only referencing is legal on all three.
 */
const HAPPYWAN_REFERENCES = {
  maxReferenceImages: 50,
  minReferenceImages: 0,
  maxReferenceVideos: 10,
  maxReferenceAudios: 10,
  supportsAudioOnlyReference: true,
} as const;

export const videoShapeRules: Readonly<Partial<Record<string, VideoShapeRule>>> = {
  "bytedance/seedance-2.5/text-to-video": {
    ...SEEDANCE_25_BASE,
    ...NO_REFERENCES,
    required: ["prompt"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.5/image-to-video": {
    ...SEEDANCE_25_BASE,
    ...NO_REFERENCES,
    required: ["image"],
    // "Seedance 2.5 image-to-video (first-frame and first+last-frame) accepts
    // only 'adaptive': the output preserves the source image's aspect ratio."
    forcesAdaptiveRatio: true,
  },
  "bytedance/seedance-2.5/reference-to-video": {
    ...SEEDANCE_25_BASE,
    required: [],
    maxReferenceImages: 30,
    minReferenceImages: 0,
    maxReferenceVideos: 10,
    maxReferenceAudios: 10,
    // "Audio-only referencing is supported (unique to Seedance 2.5)."
    supportsAudioOnlyReference: true,
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.5-flash/text-to-video": {
    ...SEEDANCE_25_BASE,
    ...NO_REFERENCES,
    required: ["prompt"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.5-flash/image-to-video": {
    ...SEEDANCE_25_BASE,
    ...NO_REFERENCES,
    required: ["image"],
    forcesAdaptiveRatio: true,
  },
  "bytedance/seedance-2.5-flash/reference-to-video": {
    ...SEEDANCE_25_BASE,
    required: [],
    maxReferenceImages: 10,
    minReferenceImages: 0,
    maxReferenceVideos: 5,
    maxReferenceAudios: 5,
    supportsAudioOnlyReference: true,
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.5-us/text-to-video": {
    ...SEEDANCE_25_BASE,
    ...NO_REFERENCES,
    required: ["prompt"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.5-us/image-to-video": {
    ...SEEDANCE_25_BASE,
    ...NO_REFERENCES,
    required: ["image"],
    forcesAdaptiveRatio: true,
  },
  "bytedance/seedance-2.5-us/reference-to-video": {
    ...SEEDANCE_25_BASE,
    required: [],
    maxReferenceImages: 30,
    minReferenceImages: 0,
    maxReferenceVideos: 10,
    maxReferenceAudios: 10,
    supportsAudioOnlyReference: true,
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0/text-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["prompt"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0/image-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["image"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0/reference-to-video": {
    ...SEEDANCE_20_BASE,
    ...SEEDANCE_20_REFERENCES,
    required: [],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-mini/text-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["prompt"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-mini/image-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["image"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-mini/reference-to-video": {
    ...SEEDANCE_20_BASE,
    ...SEEDANCE_20_REFERENCES,
    required: [],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-fast/text-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["prompt"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-fast/image-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["image"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-fast/reference-to-video": {
    ...SEEDANCE_20_BASE,
    ...SEEDANCE_20_REFERENCES,
    required: [],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-us/text-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["prompt"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-us/image-to-video": {
    ...SEEDANCE_20_BASE,
    ...NO_REFERENCES,
    required: ["image"],
    forcesAdaptiveRatio: false,
  },
  "bytedance/seedance-2.0-us/reference-to-video": {
    ...SEEDANCE_20_BASE,
    ...SEEDANCE_20_REFERENCES,
    required: [],
    forcesAdaptiveRatio: false,
  },
  "alibaba/wan-3.0-prime/text-to-video": { ...WAN_BASE, required: ["prompt"] },
  "alibaba/wan-3.0-prime/image-to-video": { ...WAN_BASE, required: ["prompt", "image"] },
  "alibaba/wan-3.0/text-to-video": { ...WAN_BASE, required: ["prompt"] },
  "alibaba/wan-3.0/image-to-video": { ...WAN_BASE, required: ["prompt", "image"] },

  "alibaba/wan-3.0/reference-to-video": {
    ...WAN_BASE,
    required: ["prompt"],
    refers: WAN_REFERS,
    // "default": false — "Enable deep thinking mode. Required when providing a
    // file or link input (document / webpage parsing)."
    enableThinkingDefault: false,
  },
  "alibaba/wan-3.0-prime/reference-to-video": {
    ...WAN_BASE,
    required: ["prompt"],
    refers: WAN_PRIME_REFERS,
    // The schema says `"default": true`; the same page's vendor table says
    // "false (default)". The schema is the wire document, so a request that
    // omits the field is taken to have thinking on.
    enableThinkingDefault: true,
  },
  "google/veo3.1/text-to-video": { ...VEO_BASE, ...NO_REFERENCES, required: ["prompt"] },
  "google/veo3.1/image-to-video": {
    ...VEO_BASE,
    ...NO_REFERENCES,
    required: ["prompt", "image"],
  },
  "google/veo3.1/reference-to-video": {
    ...VEO_BASE,
    required: ["prompt", "images"],
    // "Accepts 1 to 3 images" — and `duration` narrows to the single value 8.
    durations: [8],
    minDuration: 8,
    maxReferenceImages: 3,
    minReferenceImages: 1,
    maxReferenceVideos: 0,
    maxReferenceAudios: 0,
    supportsAudioOnlyReference: false,
  },

  // Veo 3.1 Fast: each schema is its Veo 3.1 sibling's with only `model`'s
  // default changed (canonical diff, read 2026-11-12).
  "google/veo3.1-fast/text-to-video": { ...VEO_BASE, ...NO_REFERENCES, required: ["prompt"] },
  "google/veo3.1-fast/image-to-video": {
    ...VEO_BASE,
    ...NO_REFERENCES,
    required: ["prompt", "image"],
  },
  "google/veo3.1-lite/text-to-video": { ...VEO_LITE_BASE, required: ["prompt"] },
  "google/veo3.1-lite/image-to-video": { ...VEO_LITE_BASE, required: ["prompt", "image"] },
  // "First frame of the video (instance image). Must be used together with
  // last_image (lastFrame in the API)." — both frames are in `required`.
  "google/veo3.1-lite/start-end-frame-to-video": {
    ...VEO_LITE_BASE,
    required: ["prompt", "image", "last_image"],
  },

  /**
   * The second step of Seedance 2.5's draft mode: no prompt, no media, no
   * `duration` — "The final is rendered at 1080p or 4k from the draft's own
   * prompt, inputs, duration, aspect ratio, seed and audio settings; do not
   * send those fields again." (schema, read 2026-11-12).
   *
   * `required` is `draft_id` alone. The schema's own `required` also lists
   * `resolution`, but gives it a default (`"1080p"`) and the model page names
   * only "draft_id, return_last_frame, output_format and watermark" as the
   * accepted fields, so a request without it is not refused here.
   */
  "bytedance/seedance-2.5/draft-complete": {
    required: ["draft_id"],
    minDuration: 0,
    maxDuration: 0,
    durations: [],
    allowsAutoDuration: false,
    forcesAdaptiveRatio: false,
    ...NO_REFERENCES,
  },

  // HappyWan: one model behind five routes (schemas read 2026-12-07).
  "alibaba/happywan/text-to-video": { ...HAPPYWAN_BASE, ...NO_REFERENCES, required: ["prompt"] },
  // `required: ["model"]` alone — "Optional: the model can animate the
  // frame(s) on its own." — plus `anyOf` over the two frames.
  "alibaba/happywan/image-to-video": {
    ...HAPPYWAN_BASE,
    ...NO_REFERENCES,
    required: [],
    requiredAnyOf: ["image", "last_image"],
  },
  "alibaba/happywan/reference-to-video": {
    ...HAPPYWAN_BASE,
    ...HAPPYWAN_REFERENCES,
    required: ["prompt"],
    requiredAnyOf: ["reference_images", "reference_videos", "reference_audios"],
  },
  // The output follows the input clip: `duration` is `"enum": [-1]` and
  // `aspect_ratio` is `["auto"]`. No `reference_videos` — the clip is `video`.
  "alibaba/happywan/video-edit": {
    ...HAPPYWAN_BASE,
    ...HAPPYWAN_REFERENCES,
    required: ["prompt", "video"],
    minDuration: 0,
    maxDuration: 0,
    durations: [],
    maxReferenceVideos: 0,
  },
  // "One-way extension (forward or backward): the length of the new segment
  // only … Two-way extension: the total length of the output including the
  // input clip" — the same 2–45 (or -1) either way.
  "alibaba/happywan/video-extend": {
    ...HAPPYWAN_BASE,
    ...HAPPYWAN_REFERENCES,
    required: ["prompt", "video"],
    maxReferenceVideos: 0,
  },
};

// ---------------------------------------------------------------------------
// Deny tables — a param that belongs to another family, named
// ---------------------------------------------------------------------------

const SEEDANCE_25_ONLY = {
  output_format:
    "`output_format` (mp4/mov) is a Seedance 2.5 / HappyWan parameter; every other Atlas video model always returns mp4",
  draft: "`draft` (a 480p preview completed later at 1080p) is a Seedance 2.5 parameter on Atlas",
} as const;

/**
 * The one param narrower than a family: it exists on ONE of Seedance 2.5's
 * three routes, so the 2.5 text and image arms deny it too.
 */
const OMNI_ONLY = {
  omni_reference_task_type:
    "`omni_reference_task_type` is a Seedance 2.5 reference-to-video parameter — it validates an omni sub-task, and only that route takes reference media",
} as const;

const SEEDANCE_20_ONLY = {
  bitrate_mode: "`bitrate_mode` is a Seedance 2.0 / 2.0-fast / 2.0-mini parameter",
} as const;

const SEEDANCE_2X_ONLY = {
  watermark: "`watermark` is a Seedance 2.x / HappyWan parameter on Atlas",
  return_last_frame: "`return_last_frame` is a Seedance 2.x / HappyWan parameter on Atlas",
} as const;

const REFERENCE_ONLY = {
  reference_images:
    "`reference_images` exists on the Seedance 2.x and HappyWan `/reference-to-video` routes (and HappyWan's `/video-edit` and `/video-extend`); at Atlas the ROUTE is the model, so pick one of those ids",
  reference_videos:
    "`reference_videos` exists on the Seedance 2.x and HappyWan reference-to-video routes only; at Atlas the ROUTE is the model, so pick the `/reference-to-video` id",
  reference_audios:
    "`reference_audios` exists on the Seedance 2.x and HappyWan `/reference-to-video` routes (and HappyWan's `/video-edit` and `/video-extend`); at Atlas the ROUTE is the model, so pick one of those ids",
} as const;

/** The source clip HappyWan's edit and extend routes rewrite — no other Atlas schema declares `video`. */
const SOURCE_VIDEO_ONLY = {
  video:
    "`video` (the clip to edit or extend) exists on `alibaba/happywan/video-edit` and `alibaba/happywan/video-extend` only; a reference clip is `reference_videos` on the Seedance 2.x / HappyWan reference routes and a `refers` item on Wan 3.0's",
} as const;

const FRAME_ONLY = {
  image:
    "`image` is a first-frame field on the `/image-to-video` routes; at Atlas the ROUTE is the model, so pick the `/image-to-video` id",
  last_image:
    "`last_image` is a last-frame field on the `/image-to-video` routes; at Atlas the ROUTE is the model, so pick the `/image-to-video` id",
} as const;

const SEED_ABSENT = {
  seed: "`seed` is absent from the Seedance 2.5 and Veo 3.1 reference schemas on Atlas",
} as const;

const VEO_ONLY = {
  negative_prompt: "`negative_prompt` is a Veo 3.1 parameter; no Seedance or Wan model on Atlas has one",
} as const;

const RATIO_ABSENT = {
  ratio: "`ratio` is a Seedance 2.x / Wan 3.0 field; Veo 3.1 and HappyWan spell it `aspect_ratio`",
} as const;

const ASPECT_RATIO_ABSENT = {
  aspect_ratio:
    "`aspect_ratio` is a Veo 3.1 / HappyWan field; the Seedance 2.x and Wan 3.0 models spell it `ratio`",
} as const;

const AUDIO_FIELD_ABSENT = {
  audio: "`audio` is the Wan 3.0 spelling of the audio toggle; this model spells it `generate_audio`",
} as const;

const GENERATE_AUDIO_ABSENT = {
  generate_audio: "Wan 3.0 spells its audio toggle `audio`, not `generate_audio`",
} as const;

const IMAGES_ONLY = {
  images:
    "`images` is Veo 3.1 reference-to-video's reference array; the Seedance reference routes spell theirs `reference_images`",
} as const;

/** The Wan 3.0 reference routes' own fields, named on every other arm. */
const WAN_REFERENCE_ONLY = {
  refers:
    "`refers` (typed `{ url, type }` items) exists on the Wan 3.0 reference routes only; at Atlas the ROUTE is the model, so pick `alibaba/wan-3.0/reference-to-video` or `alibaba/wan-3.0-prime/reference-to-video`",
  enable_thinking:
    "`enable_thinking` (deep thinking for `file` / `link` parsing) is a Wan 3.0 reference-to-video parameter",
  file: "`file` (a document to parse) is a Wan 3.0 reference-to-video parameter",
  link: "`link` (a webpage to parse) is a Wan 3.0 reference-to-video parameter",
} as const;

const DRAFT_COMPLETE_ONLY = {
  draft_id:
    "`draft_id` belongs to `bytedance/seedance-2.5/draft-complete`, the route that renders a Seedance 2.5 draft's final",
} as const;

/** The Seedance flat arrays, refused on the route whose references are `refers`. */
const WAN_FLAT_REFERENCES_ABSENT = {
  reference_images:
    "Wan 3.0 reference-to-video takes its references as `refers: [{ url, type: \"image\" }]`, not as Seedance's flat `reference_images`",
  reference_videos:
    "Wan 3.0 reference-to-video takes its references as `refers: [{ url, type: \"video\" }]`, not as Seedance's flat `reference_videos`",
  reference_audios:
    "Wan 3.0 reference-to-video takes its references as `refers: [{ url, type: \"audio\" }]`, not as Seedance's flat `reference_audios`",
} as const;

/**
 * Veo 3.1 Lite's three schemas declare neither audio field nor
 * `negative_prompt`, and the model page says why for the first: "Audio is
 * always generated" (https://www.atlascloud.ai/models/google/veo3.1-lite/text-to-video,
 * read 2026-11-12).
 */
const VEO_LITE_ABSENT = {
  generate_audio: "Veo 3.1 Lite has no audio toggle: \"Audio is always generated\"",
  audio: "Veo 3.1 Lite has no audio toggle: \"Audio is always generated\"",
  negative_prompt:
    "`negative_prompt` is a Veo 3.1 / 3.1 Fast parameter; the Veo 3.1 Lite schemas declare none",
} as const;

const VEO_LITE_NO_LAST_IMAGE = {
  last_image:
    "`google/veo3.1-lite/image-to-video` has no `last_image`; first+last-frame interpolation is `google/veo3.1-lite/start-end-frame-to-video`",
} as const;

/**
 * Everything `bytedance/seedance-2.5/draft-complete` does not take, said once:
 * "only draft_id, return_last_frame, output_format and watermark are accepted"
 * (https://www.atlascloud.ai/models/bytedance/seedance-2.5/draft-complete,
 * read 2026-11-12), plus the `resolution` its schema adds.
 */
const DRAFT_COMPLETE_REASON =
  "this route takes `draft_id`, `resolution`, `output_format`, `watermark` and `return_last_frame` only; the prompt, inputs, duration, ratio, seed and audio come from the draft (\"do not send those fields again\"), so set them on the Seedance 2.5 request that made it";

const DRAFT_COMPLETE_ABSENT = [
  "prompt",
  "image",
  "last_image",
  "images",
  "reference_images",
  "reference_videos",
  "reference_audios",
  "duration",
  "ratio",
  "aspect_ratio",
  "generate_audio",
  "audio",
  "seed",
  "draft",
  "negative_prompt",
  "bitrate_mode",
  "omni_reference_task_type",
  "refers",
  "enable_thinking",
  "file",
  "link",
  "video",
] as const;

/**
 * Two combinators, because at Atlas the ROUTE IS THE MODEL: a family's fields
 * split three ways across its text / image / reference ids, and the two
 * groups a given arm does not own are denied by name so the message can say
 * which id to pick instead.
 */
const denyFrames = (deny: Record<string, DenyRule>): Record<string, DenyRule> => ({
  ...denyTable(FRAME_ONLY, VIDEO_API_SOURCE),
  ...deny,
});

const denyReferences = (deny: Record<string, DenyRule>): Record<string, DenyRule> => ({
  ...denyTable(REFERENCE_ONLY, VIDEO_API_SOURCE),
  ...deny,
});

/** Shared by every Seedance 2.x arm — `ratio` IS theirs, `aspect_ratio` is not. */
const seedance2xDeny: Record<string, DenyRule> = {
  ...denyTable(VEO_ONLY, VIDEO_API_SOURCE),
  ...denyTable(ASPECT_RATIO_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(AUDIO_FIELD_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(IMAGES_ONLY, VIDEO_API_SOURCE),
  ...denyTable(WAN_REFERENCE_ONLY, VIDEO_API_SOURCE),
  ...denyTable(DRAFT_COMPLETE_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SOURCE_VIDEO_ONLY, VIDEO_API_SOURCE),
};

const seedance25Base: Record<string, DenyRule> = {
  ...seedance2xDeny,
  ...denyTable(SEEDANCE_20_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SEED_ABSENT, VIDEO_API_SOURCE),
};

const DRAFT_ONLY = {
  draft: "`draft` (a 480p preview completed later at 1080p) is a Seedance 2.5 parameter on Atlas (not on Flash or US)",
} as const;

const seedance25FlashBase: Record<string, DenyRule> = {
  ...seedance25Base,
  ...denyTable(DRAFT_ONLY, VIDEO_API_SOURCE),
};

const seedance25UsBase: Record<string, DenyRule> = {
  ...seedance25FlashBase,
  ...denyTable(SEEDANCE_2X_ONLY, VIDEO_API_SOURCE),
};

const seedance20Base: Record<string, DenyRule> = {
  ...seedance2xDeny,
  ...denyTable(SEEDANCE_25_ONLY, VIDEO_API_SOURCE),
  ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE),
};

const seedance20UsBase: Record<string, DenyRule> = {
  ...seedance20Base,
  ...denyTable(SEEDANCE_2X_ONLY, VIDEO_API_SOURCE),
};

/** Every Wan 3.0 route's deny, before the `refers` group splits them. */
const wanFamilyDeny: Record<string, DenyRule> = denyReferences({
  ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE),
  ...denyTable(VEO_ONLY, VIDEO_API_SOURCE),
  ...denyTable(ASPECT_RATIO_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(GENERATE_AUDIO_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(SEEDANCE_25_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SEEDANCE_20_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SEEDANCE_2X_ONLY, VIDEO_API_SOURCE),
  ...denyTable(IMAGES_ONLY, VIDEO_API_SOURCE),
  ...denyTable(DRAFT_COMPLETE_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SOURCE_VIDEO_ONLY, VIDEO_API_SOURCE),
});

/** Wan 3.0 text and image routes: `refers` is their reference sibling's. */
const wanDeny: Record<string, DenyRule> = {
  ...wanFamilyDeny,
  ...denyTable(WAN_REFERENCE_ONLY, VIDEO_API_SOURCE),
};

/**
 * Wan 3.0 reference routes: "Reference mode is mutually exclusive with
 * first/last-frame mode", and the references are `refers`, not the flat
 * Seedance arrays.
 */
const wanReferenceDeny: Record<string, DenyRule> = {
  ...denyFrames(wanFamilyDeny),
  ...denyTable(WAN_FLAT_REFERENCES_ABSENT, VIDEO_API_SOURCE),
};

/** Everything Veo 3.1 rejects *except* `images`, which its reference arm owns. */
const veoCommonDeny: Record<string, DenyRule> = denyReferences({
  ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE),
  ...denyTable(RATIO_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(AUDIO_FIELD_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(SEEDANCE_25_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SEEDANCE_20_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SEEDANCE_2X_ONLY, VIDEO_API_SOURCE),
  ...denyTable(WAN_REFERENCE_ONLY, VIDEO_API_SOURCE),
  ...denyTable(DRAFT_COMPLETE_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SOURCE_VIDEO_ONLY, VIDEO_API_SOURCE),
});

const veoDeny: Record<string, DenyRule> = {
  ...veoCommonDeny,
  ...denyTable(IMAGES_ONLY, VIDEO_API_SOURCE),
};

/** Veo 3.1 Lite: Veo's deny plus the audio and negative-prompt fields it lacks. */
const veoLiteDeny: Record<string, DenyRule> = {
  ...veoDeny,
  ...denyTable(VEO_LITE_ABSENT, "https://www.atlascloud.ai/models/google/veo3.1-lite/text-to-video"),
};

const draftCompleteDeny: Record<string, DenyRule> = denyTable(
  Object.fromEntries(DRAFT_COMPLETE_ABSENT.map((param) => [param, DRAFT_COMPLETE_REASON])),
  "https://www.atlascloud.ai/models/bytedance/seedance-2.5/draft-complete",
);

const WAN_NO_RATIO = {
  ratio:
    "Wan 3.0 image-to-video has no `ratio` field: the first frame decides the shape. Use the `/text-to-video` id to name one.",
} as const;

/** What HappyWan's own page says it lacks, beside what its schemas omit. */
const HAPPYWAN_ABSENT = {
  seed: "`seed` is absent from every HappyWan schema (\"Seed Not available\" — its model page)",
  draft:
    "`draft` (a 480p preview completed later) is a Seedance 2.5 parameter; HappyWan has no draft mode",
} as const;

const HAPPYWAN_NO_REFERENCE_VIDEOS = {
  reference_videos:
    "HappyWan's video-edit and video-extend routes take ONE source clip as `video`; reference clips (`reference_videos`) are `alibaba/happywan/reference-to-video`'s",
} as const;

/**
 * Every HappyWan route's deny before the route-group split: the delivery
 * fields (`aspect_ratio`, `generate_audio`, `output_format`, `watermark`,
 * `return_last_frame`) are HappyWan's own, and so is the Seedance-style flat
 * reference vocabulary — the split decides which routes take it.
 */
const happyWanDeny: Record<string, DenyRule> = {
  ...denyTable(VEO_ONLY, VIDEO_API_SOURCE),
  ...denyTable(RATIO_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(AUDIO_FIELD_ABSENT, VIDEO_API_SOURCE),
  ...denyTable(IMAGES_ONLY, VIDEO_API_SOURCE),
  ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE),
  ...denyTable(SEEDANCE_20_ONLY, VIDEO_API_SOURCE),
  ...denyTable(WAN_REFERENCE_ONLY, VIDEO_API_SOURCE),
  ...denyTable(DRAFT_COMPLETE_ONLY, VIDEO_API_SOURCE),
  ...denyTable(HAPPYWAN_ABSENT, "https://www.atlascloud.ai/models/alibaba/happywan/text-to-video"),
};

/** HappyWan's generation routes: no source clip. */
const happyWanGenerateDeny: Record<string, DenyRule> = {
  ...happyWanDeny,
  ...denyTable(SOURCE_VIDEO_ONLY, VIDEO_API_SOURCE),
};

/** HappyWan's edit and extend routes: one source `video`, no frames, no reference clips. */
const happyWanSourceVideoDeny: Record<string, DenyRule> = denyFrames({
  ...happyWanDeny,
  ...denyTable(HAPPYWAN_NO_REFERENCE_VIDEOS, VIDEO_API_SOURCE),
});

const HAPPYWAN_ENUMS = {
  resolution: HAPPYWAN_RESOLUTIONS,
  aspect_ratio: HAPPYWAN_ASPECT_RATIOS,
  output_format: VIDEO_OUTPUT_FORMATS,
} as const;

/** Edit and extend: "Fixed to 'auto': the output keeps the input video's aspect ratio." */
const HAPPYWAN_SOURCE_VIDEO_ENUMS = { ...HAPPYWAN_ENUMS, aspect_ratio: ["auto"] } as const;

export const videoConstraints: Readonly<Partial<Record<string, EndpointConstraints>>> = {
  "bytedance/seedance-2.5/text-to-video": {
    deny: { ...denyFrames(denyReferences(seedance25Base)), ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE) },
    enums: { resolution: SEEDANCE_25_RESOLUTIONS, ratio: VIDEO_RATIOS, output_format: VIDEO_OUTPUT_FORMATS },
  },
  "bytedance/seedance-2.5/image-to-video": {
    deny: { ...denyReferences(seedance25Base), ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE) },
    // The one row in the tree whose `ratio` enum has a single member, and it is
    // the schema's: `{"enum":["adaptive"]}`.
    enums: { resolution: SEEDANCE_25_RESOLUTIONS, ratio: ["adaptive"], output_format: VIDEO_OUTPUT_FORMATS },
  },
  "bytedance/seedance-2.5/reference-to-video": {
    deny: denyFrames(seedance25Base),
    enums: {
      resolution: SEEDANCE_25_RESOLUTIONS,
      ratio: VIDEO_RATIOS,
      output_format: VIDEO_OUTPUT_FORMATS,
      omni_reference_task_type: OMNI_REFERENCE_TASK_TYPES,
    },
  },
  "bytedance/seedance-2.5-flash/text-to-video": {
    deny: { ...denyFrames(denyReferences(seedance25FlashBase)), ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE) },
    enums: { resolution: SEEDANCE_25_FLASH_RESOLUTIONS, ratio: VIDEO_RATIOS, output_format: VIDEO_OUTPUT_FORMATS },
  },
  "bytedance/seedance-2.5-flash/image-to-video": {
    deny: { ...denyReferences(seedance25FlashBase), ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE) },
    enums: { resolution: SEEDANCE_25_FLASH_I2V_RESOLUTIONS, ratio: ["adaptive"], output_format: VIDEO_OUTPUT_FORMATS },
  },
  "bytedance/seedance-2.5-flash/reference-to-video": {
    deny: denyFrames(seedance25FlashBase),
    enums: {
      resolution: SEEDANCE_25_FLASH_RESOLUTIONS,
      ratio: VIDEO_RATIOS,
      output_format: VIDEO_OUTPUT_FORMATS,
      omni_reference_task_type: OMNI_REFERENCE_TASK_TYPES,
    },
  },
  "bytedance/seedance-2.5-us/text-to-video": {
    deny: { ...denyFrames(denyReferences(seedance25UsBase)), ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE) },
    enums: { resolution: SEEDANCE_25_US_RESOLUTIONS, ratio: VIDEO_RATIOS, output_format: VIDEO_OUTPUT_FORMATS },
  },
  "bytedance/seedance-2.5-us/image-to-video": {
    deny: { ...denyReferences(seedance25UsBase), ...denyTable(OMNI_ONLY, VIDEO_API_SOURCE) },
    enums: { resolution: SEEDANCE_25_US_RESOLUTIONS, ratio: ["adaptive"], output_format: VIDEO_OUTPUT_FORMATS },
  },
  "bytedance/seedance-2.5-us/reference-to-video": {
    deny: denyFrames(seedance25UsBase),
    enums: {
      resolution: SEEDANCE_25_US_RESOLUTIONS,
      ratio: VIDEO_RATIOS,
      output_format: VIDEO_OUTPUT_FORMATS,
      omni_reference_task_type: OMNI_REFERENCE_TASK_TYPES,
    },
  },
  "bytedance/seedance-2.0/text-to-video": {
    deny: denyFrames(denyReferences(seedance20Base)),
    enums: { resolution: SEEDANCE_20_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0/image-to-video": {
    deny: denyReferences(seedance20Base),
    enums: { resolution: SEEDANCE_20_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0/reference-to-video": {
    deny: denyFrames(seedance20Base),
    enums: { resolution: SEEDANCE_20_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-mini/text-to-video": {
    deny: denyFrames(denyReferences(seedance20Base)),
    enums: { resolution: SEEDANCE_20_SMALL_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-mini/image-to-video": {
    deny: denyReferences(seedance20Base),
    enums: { resolution: SEEDANCE_20_SMALL_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-mini/reference-to-video": {
    deny: denyFrames(seedance20Base),
    enums: { resolution: SEEDANCE_20_SMALL_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-fast/text-to-video": {
    deny: denyFrames(denyReferences(seedance20Base)),
    enums: { resolution: SEEDANCE_20_SMALL_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-fast/image-to-video": {
    deny: denyReferences(seedance20Base),
    enums: { resolution: SEEDANCE_20_FAST_I2V_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-fast/reference-to-video": {
    deny: denyFrames(seedance20Base),
    enums: { resolution: SEEDANCE_20_SMALL_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-us/text-to-video": {
    deny: denyFrames(denyReferences(seedance20UsBase)),
    enums: { resolution: SEEDANCE_20_US_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-us/image-to-video": {
    deny: denyReferences(seedance20UsBase),
    enums: { resolution: SEEDANCE_20_US_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "bytedance/seedance-2.0-us/reference-to-video": {
    deny: denyFrames(seedance20UsBase),
    enums: { resolution: SEEDANCE_20_US_RESOLUTIONS, ratio: VIDEO_RATIOS, bitrate_mode: BITRATE_MODES },
  },
  "alibaba/wan-3.0-prime/text-to-video": {
    deny: denyFrames(wanDeny),
    enums: { resolution: WAN_PRIME_RESOLUTIONS, ratio: WAN_RATIOS },
  },
  "alibaba/wan-3.0-prime/image-to-video": {
    // Wan's image-to-video schema drops `ratio` entirely — the first frame
    // decides the shape — so it is denied by name rather than silently ignored.
    deny: { ...wanDeny, ...denyTable(WAN_NO_RATIO, VIDEO_API_SOURCE) },
    enums: { resolution: WAN_PRIME_RESOLUTIONS },
  },
  "alibaba/wan-3.0/text-to-video": {
    deny: denyFrames(wanDeny),
    enums: { resolution: WAN_RESOLUTIONS, ratio: WAN_RATIOS },
  },
  "alibaba/wan-3.0/image-to-video": {
    deny: { ...wanDeny, ...denyTable(WAN_NO_RATIO, VIDEO_API_SOURCE) },
    enums: { resolution: WAN_RESOLUTIONS },
  },
  // Both reference schemas publish the lower-case Wan 3.0 ladder and the
  // text route's six ratios (read 2026-11-12).
  "alibaba/wan-3.0/reference-to-video": {
    deny: wanReferenceDeny,
    enums: { resolution: WAN_RESOLUTIONS, ratio: WAN_RATIOS },
  },
  "alibaba/wan-3.0-prime/reference-to-video": {
    deny: wanReferenceDeny,
    enums: { resolution: WAN_RESOLUTIONS, ratio: WAN_RATIOS },
  },
  "google/veo3.1/text-to-video": {
    deny: denyFrames(veoDeny),
    // `duration` is NOT in this table: `checkDuration` in ./video.ts answers for
    // every model uniformly (enum, range and the `-1` sentinel rule in one
    // message), and a second enum here would report the same miss twice.
    enums: { resolution: VEO_RESOLUTIONS, aspect_ratio: VEO_ASPECT_RATIOS },
  },
  "google/veo3.1/image-to-video": {
    deny: veoDeny,
    // `duration` is NOT in this table: `checkDuration` in ./video.ts answers for
    // every model uniformly (enum, range and the `-1` sentinel rule in one
    // message), and a second enum here would report the same miss twice.
    enums: { resolution: VEO_RESOLUTIONS, aspect_ratio: VEO_ASPECT_RATIOS },
  },
  "google/veo3.1/reference-to-video": {
    // Veo 3.1's reference arm takes `images`, not `reference_images`, and its
    // `x-order-properties` lists an `aspect_ratio` its `properties` does not
    // declare — an Atlas schema bug, recorded in ./models.ts. The field is
    // denied by name rather than passed to a wire that has no home for it.
    deny: {
      ...denyFrames(veoCommonDeny),
      ...denyTable(
        {
          aspect_ratio:
            "Veo 3.1 reference-to-video declares no `aspect_ratio` property (its `x-order-properties` lists one, which is an Atlas schema bug); the reference images decide the shape",
        },
        VIDEO_API_SOURCE,
      ),
    },
    enums: { resolution: VEO_RESOLUTIONS },
  },
  "google/veo3.1-fast/text-to-video": {
    deny: denyFrames(veoDeny),
    enums: { resolution: VEO_RESOLUTIONS, aspect_ratio: VEO_ASPECT_RATIOS },
  },
  "google/veo3.1-fast/image-to-video": {
    deny: veoDeny,
    enums: { resolution: VEO_RESOLUTIONS, aspect_ratio: VEO_ASPECT_RATIOS },
  },
  "google/veo3.1-lite/text-to-video": {
    deny: denyFrames(veoLiteDeny),
    enums: { resolution: VEO_LITE_RESOLUTIONS, aspect_ratio: VEO_ASPECT_RATIOS },
  },
  "google/veo3.1-lite/image-to-video": {
    deny: { ...veoLiteDeny, ...denyTable(VEO_LITE_NO_LAST_IMAGE, VIDEO_API_SOURCE) },
    enums: { resolution: VEO_LITE_RESOLUTIONS, aspect_ratio: VEO_ASPECT_RATIOS },
  },
  "google/veo3.1-lite/start-end-frame-to-video": {
    deny: veoLiteDeny,
    enums: { resolution: VEO_LITE_RESOLUTIONS, aspect_ratio: VEO_ASPECT_RATIOS },
  },
  "bytedance/seedance-2.5/draft-complete": {
    deny: draftCompleteDeny,
    enums: { resolution: DRAFT_COMPLETE_RESOLUTIONS, output_format: VIDEO_OUTPUT_FORMATS },
  },
  "alibaba/happywan/text-to-video": {
    deny: denyFrames(denyReferences(happyWanGenerateDeny)),
    enums: HAPPYWAN_ENUMS,
  },
  "alibaba/happywan/image-to-video": {
    deny: denyReferences(happyWanGenerateDeny),
    enums: HAPPYWAN_ENUMS,
  },
  "alibaba/happywan/reference-to-video": {
    deny: denyFrames(happyWanGenerateDeny),
    enums: HAPPYWAN_ENUMS,
  },
  "alibaba/happywan/video-edit": {
    deny: happyWanSourceVideoDeny,
    enums: HAPPYWAN_SOURCE_VIDEO_ENUMS,
  },
  "alibaba/happywan/video-extend": {
    deny: happyWanSourceVideoDeny,
    enums: HAPPYWAN_SOURCE_VIDEO_ENUMS,
  },
};
