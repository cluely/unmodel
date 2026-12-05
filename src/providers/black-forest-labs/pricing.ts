/**
 * Black Forest Labs per-megapixel rates for the FLUX tools routes — the
 * prices one `cost.perImage` cannot carry.
 *
 * Transcribed from https://bfl.ai/pricing (verified 2026-11-12); the docs
 * pricing page (https://docs.bfl.ml/quick_start/pricing) has no row for these
 * routes. The billing rules, quoted from that page's Image Tools FAQ:
 *
 * - "One megapixel equals 1024 × 1024 pixels (1,048,576 pixels)."
 * - "Resolution is rounded up to the next MP, separately for each reference
 *   image and the generated output."
 * - "Pricing is per megapixel (MP) of image processed: input pricing per MP
 *   for each reference image provided for image editing operations, plus
 *   output pricing per MP of output resolution."
 *
 * So a request costs `firstMp + (outputMp − 1) × additionalMp`, plus
 * `referenceMp` per megapixel of each reference image.
 *
 * ## Where the arithmetic is exact, and where it stops
 *
 * Outpainting's output is the `width × height` canvas the request names, and
 * its reference image is free ("Ref img Free"), so {@link outpaintingCostUSD}
 * is exact for every canvas the route accepts (≤ 4 MP,
 * `FLUX_OUTPAINTING_MAX_PIXELS`; larger ones are refused) and
 * `imageEditOutpainting` estimates with it.
 *
 * Erase and deblur return an image the size of their input, which a URL or a
 * base64 string does not reveal. The page also does not say whether that one
 * input is billed as a reference ("Ref img $0.004 /MP"), so a 1 MP request
 * costs $0.03 or $0.034. Their rates are published here and their endpoints
 * estimate nothing.
 *
 * VTO has one "FLUX VTO" row for two routes (vto-v1, vto-v2), and no page
 * says both bill at it, so it is not transcribed.
 */

import type { FluxOutpaintingMode } from "./image-edit-tools";

/** One billed megapixel: "One megapixel equals 1024 × 1024 pixels (1,048,576 pixels)." */
export const BFL_MEGAPIXEL = 1_048_576;

/** One bfl.ai/pricing row, in USD. */
export interface BflMegapixelRate {
  /** The first output megapixel. */
  readonly firstMp: number;
  /** Each further output megapixel. */
  readonly additionalMp: number;
  /** Each megapixel of each reference image; 0 where the row says "Free". */
  readonly referenceMp: number;
}

/** `flux-tools/outpainting-v1`, by `mode` (default `"high"`). */
export const FLUX_OUTPAINTING_RATES: Readonly<Record<FluxOutpaintingMode, BflMegapixelRate>> = {
  // "FLUX Outpainting [high] 1st MP $0.10 Add'l MP $0.10 Ref img Free"
  high: { firstMp: 0.1, additionalMp: 0.1, referenceMp: 0 },
  // "FLUX Outpainting [fast] 1st MP $0.045 Add'l MP $0.006 Ref img Free"
  fast: { firstMp: 0.045, additionalMp: 0.006, referenceMp: 0 },
};

/** `flux-tools/erase-v1` — "FLUX Erase 1st MP $0.03 Add'l MP $0.004 Ref img $0.004 /MP". */
export const FLUX_ERASE_RATE: BflMegapixelRate = {
  firstMp: 0.03,
  additionalMp: 0.004,
  referenceMp: 0.004,
};

/** `flux-tools/deblur-v1` — "FLUX Deblur 1st MP $0.03 Add'l MP $0.004 Ref img $0.004 /MP". */
export const FLUX_DEBLUR_RATE: BflMegapixelRate = {
  firstMp: 0.03,
  additionalMp: 0.004,
  referenceMp: 0.004,
};

/**
 * USD for one `flux-tools/outpainting-v1` request — exact, because the
 * canvas is the output and the reference image is free.
 *
 * ```ts
 * outpaintingCostUSD({ width: 2048, height: 2048 }); // 4 MP at [high] → $0.40
 * ```
 */
export function outpaintingCostUSD(inputs: {
  width: number;
  height: number;
  mode?: FluxOutpaintingMode;
}): number {
  const rate = FLUX_OUTPAINTING_RATES[inputs.mode ?? "high"];
  const megapixels = billedMegapixels(inputs.width, inputs.height);
  return rate.firstMp + (megapixels - 1) * rate.additionalMp;
}

/** "Resolution is rounded up to the next MP." */
function billedMegapixels(width: number, height: number): number {
  return Math.ceil((width * height) / BFL_MEGAPIXEL);
}

// ---------------------------------------------------------------------------
// FLUX 3 / 3.1 image, video and video upscale (https://bfl.ai/pricing,
// verified 2026-12-05).
// ---------------------------------------------------------------------------

/** FLUX 3.1 Image mode (`mode` field on Flux31ImageInputs). */
export type Flux31ImageMode = "quality" | "fast";

/**
 * FLUX 3.1 Image list prices by tier and `mode` (USD per image).
 * Source: https://bfl.ai/pricing (verified 2026-12-05; list prices — BFL
 * advertised a temporary 50% promo until Dec 17, 2026).
 */
export const FLUX_31_IMAGE_RATES: Readonly<
  Record<Flux31ImageMode, Readonly<Record<"1k" | "1.5k" | "2k" | "2.5k" | "3.5k" | "4k", number>>>
> = {
  quality: { "1k": 0.03, "1.5k": 0.042, "2k": 0.06, "2.5k": 0.13, "3.5k": 0.203, "4k": 0.28 },
  fast: { "1k": 0.015, "1.5k": 0.024, "2k": 0.04, "2.5k": 0.066, "3.5k": 0.089, "4k": 0.11 },
};

/**
 * FLUX 3 Image list prices by `resolution` tier (USD per image).
 * Source: https://bfl.ai/pricing (verified 2026-12-05).
 */
export const FLUX_3_IMAGE_RATES: Readonly<
  Record<"768sq" | "1k" | "1.5k" | "2k" | "4k", number>
> = {
  "768sq": 0.041,
  "1k": 0.048,
  "1.5k": 0.07,
  "2k": 0.1,
  "4k": 0.607,
};

/**
 * FLUX 3 Image Klein list prices by `resolution` tier (USD per image).
 * Source: https://bfl.ai/pricing (verified 2026-12-05).
 */
export const FLUX_3_IMAGE_KLEIN_RATES: Readonly<
  Record<"768sq" | "1k" | "1.5k" | "2k" | "4k", number>
> = {
  "768sq": 0.008,
  "1k": 0.009,
  "1.5k": 0.011,
  "2k": 0.014,
  "4k": 0.036,
};

/**
 * Exact USD cost for a FLUX 3 / 3.1 image request when the billed tier is
 * known from the request alone; `undefined` when resolution is `"auto"`,
 * `"match_first_image"`, `"match_input"`, custom `width`/`height`, or a
 * megapixel/video-canvas alias whose tier mapping is not stated on the page.
 */
export function flux3ImageCostUSD(inputs: {
  model: string;
  resolution?: string | null;
  mode?: string;
  width?: number | null;
  height?: number | null;
  hasImages?: boolean;
}): number | undefined {
  if (inputs.width != null || inputs.height != null) return undefined;
  if (inputs.model === "flux-3.1-image") {
    const mode: Flux31ImageMode = inputs.mode === "fast" ? "fast" : "quality";
    const table = FLUX_31_IMAGE_RATES[mode];
    if (inputs.resolution === "1k" || inputs.resolution === "2k" || inputs.resolution === "4k") {
      return table[inputs.resolution];
    }
    return undefined;
  }
  if (inputs.model === "flux-3-image") {
    const tier = inputs.resolution ?? "1k";
    return FLUX_3_IMAGE_RATES[tier as keyof typeof FLUX_3_IMAGE_RATES];
  }
  if (inputs.model === "flux-3-image-klein") {
    if (inputs.resolution != null) {
      return FLUX_3_IMAGE_KLEIN_RATES[inputs.resolution as keyof typeof FLUX_3_IMAGE_KLEIN_RATES];
    }
    return inputs.hasImages ? undefined : FLUX_3_IMAGE_KLEIN_RATES["1k"];
  }
  return undefined;
}

/** FLUX 3 Video resolution tier (`resolution` on Flux3Video*Inputs). */
export type Flux3VideoResolution = "hd" | "fhd" | "qhd" | "uhd";

/**
 * FLUX 3 Video per-second rates (USD/s, audio included).
 * Source: https://bfl.ai/pricing (verified 2026-12-05).
 */
export const FLUX_3_VIDEO_RATES_PER_SECOND = {
  /** Text-to-video and image-to-video (`mode: "t2v" | "i2v"`). */
  generate: { hd: 0.15, fhd: 0.24, qhd: 0.28, uhd: 0.41 } as Readonly<
    Record<Flux3VideoResolution, number>
  >,
  /** Video continuation (`mode: "v2v"`). */
  v2v: { hd: 0.21, fhd: 0.27, qhd: 0.31, uhd: 0.45 } as Readonly<
    Record<Flux3VideoResolution, number>
  >,
  /** Draft preview mode (`draft: true`, HD only). */
  draft: 0.06,
} as const;

/**
 * Exact USD cost for a `flux-3-video` request when `duration` is a concrete
 * number of seconds and `mode` is `"t2v"`, `"i2v"`, or `"v2v"`. Returns
 * `undefined` for `duration: "auto"`, omitted duration, or `draft_enhance`
 * (where duration is embedded in `draft_cache`).
 */
export function flux3VideoCostUSD(inputs: {
  mode: string;
  duration?: number | "auto";
  resolution?: Flux3VideoResolution;
  draft?: boolean;
}): number | undefined {
  if (typeof inputs.duration !== "number") return undefined;
  if (inputs.mode === "draft_enhance") return undefined;
  if (inputs.draft === true) {
    // https://bfl.ai/pricing (2026-12-05): "FLUX 3 Video Draft" publishes $0.06/s
    // for Text / Image -> Video HD only; FHD/QHD/UHD and all V2V rows show "—".
    if (inputs.mode === "v2v") return undefined;
    if (inputs.resolution !== undefined && inputs.resolution !== "hd") return undefined;
    return FLUX_3_VIDEO_RATES_PER_SECOND.draft * inputs.duration;
  }
  const resolution: Flux3VideoResolution = inputs.resolution ?? "hd";
  const table =
    inputs.mode === "v2v"
      ? FLUX_3_VIDEO_RATES_PER_SECOND.v2v
      : FLUX_3_VIDEO_RATES_PER_SECOND.generate;
  const rate = table[resolution];
  return rate === undefined ? undefined : rate * inputs.duration;
}

/**
 * `flux-tools/video-upscale-v1` rates per megapixel-second, keyed by
 * `creativity` (`0` = Precise, `1` = Creative). Source: https://bfl.ai/pricing
 * (verified 2026-12-05). Not used for pre-flight estimation because input frame
 * dimensions and clip duration are unknown from a URL or base64 payload.
 */
export const FLUX_VIDEO_UPSCALE_RATES_PER_MP_SECOND: Readonly<Record<0 | 1, number>> = {
  0: 0.035,
  1: 0.05,
};
