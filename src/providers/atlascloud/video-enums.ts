/**
 * Import-free enum and constant leaf for Atlas Cloud's `POST /model/generateVideo`.
 *
 * Kept separate from `./constraints` so `unmodel/atlascloud/values` can publish
 * every enum without dragging the 46-model deny and shape tables (and their
 * top-level `denyTable(...)` calls) into a browser bundle.
 */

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
 * HappyWan and HappyWan Prime `resolution` on all routes — "Output resolution
 * tier.", default `"1080p"`, native tiers only (read 2026-12-08).
 */
export const HAPPYWAN_RESOLUTIONS = ["1080p", "720p", "480p"] as const;

/**
 * HappyWan and HappyWan Prime `aspect_ratio` on text / image /
 * reference-to-video: Veo's field name with Seedance's six shapes and an `auto`
 * member, the default — "'auto' lets the model choose from the prompt" (text),
 * "'auto' (recommended) matches the input frame's aspect ratio" (image). The
 * edit and extend routes narrow it to `["auto"]`: "Fixed to 'auto': the output
 * keeps the input video's aspect ratio." (read 2026-12-08).
 */
export const HAPPYWAN_ASPECT_RATIOS = ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"] as const;

/** `output_format` — Seedance 2.5, HappyWan, and HappyWan Prime. */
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
 * default on every HappyWan / HappyWan Prime route (whose schemas say
 * `minimum: 2` beside `"default": -1` and "Pass -1 for smart duration" — the
 * sentinel is accepted, because the schema's own default is it) and the ONLY
 * member on HappyWan / HappyWan Prime's video-edit route; it is absent from
 * Veo 3.1 (a three-member enum). `unified-video.ts` never invents it: the
 * canonical `duration` is "a positive number of seconds" everywhere in this
 * library, so the sentinel is reached wire-side — `atlascloud.video({ duration: -1 })`
 * — or through `providerOptions.atlascloud.duration` from the unified surface.
 */
export const AUTO_DURATION = -1;
