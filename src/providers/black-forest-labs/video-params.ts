/**
 * The video adapter's **data**: the model list and the per-model narrowing
 * table. Zero-dependency leaf so `unmodel/black-forest-labs/values` stays free
 * of zod and validators.
 */

import { EXTRA } from "../../core/unified/derive";
import type { VideoModelParamTable } from "../../core/unified/vocabulary/video";

/** Every BFL video-generation route in the catalog. */
export const MODELS = ["flux-3-video"] as const;

/** Named aspect ratios on `flux-3-video` (`Flux3Video*Inputs`). */
export const FLUX3_VIDEO_RATIOS = [
  "21:9",
  "2:1",
  "16:9",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
  "9:21",
] as const;

/**
 * Per-model narrowing for `black-forest-labs/flux-3-video`.
 *
 * `duration` is a range (5–20 s on t2v/i2v, 5–15 s on v2v), so no closed
 * `durations` enum is declared and the endpoint's own bounds check answers.
 */
export const BFL_VIDEO_MODEL_PARAMS = {
  "flux-3-video": {
    resolutions: ["720p", "1080p", "1440p", "4k"],
    ratios: FLUX3_VIDEO_RATIOS,
    extras: {
      generate_audio: EXTRA as boolean,
      draft: EXTRA as boolean,
      safety_tolerance: EXTRA as number,
      version: EXTRA as "latest",
    },
  },
} as const satisfies VideoModelParamTable;
