/**
 * The upscale adapter's **data**: the model list and the per-model narrowing
 * table. Zero-dependency leaf so `unmodel/black-forest-labs/values` stays free
 * of zod and validators.
 */

import { EXTRA } from "../../core/unified/derive";
import type { UpscaleModelParamTable } from "../../core/unified/vocabulary/upscale";

/** Every BFL upscale route in the catalog. */
export const MODELS = ["flux-tools/video-upscale-v1"] as const;

/**
 * Per-model narrowing for `black-forest-labs/flux-tools/video-upscale-v1`.
 *
 * `upscale_factor` is a continuous range (1.5–3), so `factors` is omitted and
 * the endpoint's own bounds check answers.
 */
export const BFL_UPSCALE_MODEL_PARAMS = {
  "flux-tools/video-upscale-v1": {
    sources: ["video"],
    extras: {
      creativity: EXTRA as 0 | 1,
      safety_tolerance: EXTRA as number,
    },
  },
} as const satisfies UpscaleModelParamTable;
