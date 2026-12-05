/**
 * Per-route constraint tables for the FLUX.2 endpoint. The BFL API is one
 * route per model, and the routes take different Pydantic input schemas
 * (Flux2Inputs for pro/max, Flux2FlexInputs for flex, Flux2KleinInputs for
 * klein). These deny rules encode which schema each route uses, so a param
 * that only exists on a sibling route fails loudly instead of being silently
 * ignored server-side. Ground truth: https://api.bfl.ai/openapi.json
 * (verified 2026-08-13).
 */

import type { DenyRule, EndpointConstraints } from "../../core/constraint-types";

const OPENAPI_URL = "https://api.bfl.ai/openapi.json";

/**
 * Params only the klein `-finetuned` LoRA routes declare
 * (https://docs.bfl.ml/flux_2/flux2_lora_inference, verified 2026-11-12):
 * Flux2Inputs, Flux2FlexInputs and Flux2KleinInputs carry neither.
 */
const FLUX2_LORA_ONLY =
  "LoRA params only exist on the FLUX.2 [klein] `-finetuned` routes (flux-2-klein-4b-finetuned, flux-2-klein-9b-finetuned, flux-2-klein-9b-kv-finetuned, flux-2-klein-9b-kv-bf16-finetuned, plus the uncatalogued flux-2-klein-base-{4b,9b}-finetuned)";

const FLUX2_FINETUNE_ONLY = {
  finetune_id: FLUX2_LORA_ONLY,
  finetune_strength: FLUX2_LORA_ONLY,
} as const;

/** Deny rules for the pro/max routes (Flux2Inputs schema). */
const flux2ProMaxDeny: Record<string, DenyRule> = {
  ...denyTable(FLUX2_FINETUNE_ONLY, "Flux2Inputs"),
  prompt_upsampling: {
    reason:
      "the pro/max routes upsample prompts by default and expose `disable_pup` to turn it off; `prompt_upsampling` only exists on flux-2-flex and the kontext routes",
    source: `${OPENAPI_URL}#/components/schemas/Flux2Inputs`,
  },
  guidance: {
    reason: "only flux-2-flex exposes a guidance control (Flux2FlexInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2Inputs`,
  },
  steps: {
    reason: "only flux-2-flex exposes a steps control (Flux2FlexInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2Inputs`,
  },
  input_image_blob_path: {
    reason: "only flux-2-flex documents `input_image_blob_path` (Flux2FlexInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2Inputs`,
  },
};

/** Deny rules for the flex route (Flux2FlexInputs schema). */
const flux2FlexDeny: Record<string, DenyRule> = {
  ...denyTable(FLUX2_FINETUNE_ONLY, "Flux2FlexInputs"),
  disable_pup: {
    reason:
      "flux-2-flex controls prompt upsampling via `prompt_upsampling` (default true); `disable_pup` only exists on the flux-2-pro/max routes",
    source: `${OPENAPI_URL}#/components/schemas/Flux2FlexInputs`,
  },
};

/**
 * Deny rules for the klein routes (Flux2KleinInputs schema) — shared by the
 * klein `-finetuned` LoRA routes, whose "request schema matches the
 * underlying base endpoint".
 */
const flux2KleinSchemaDeny: Record<string, DenyRule> = {
  disable_pup: {
    reason: "the klein routes have no prompt-upsampling control (Flux2KleinInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  prompt_upsampling: {
    reason: "the klein routes have no prompt-upsampling control (Flux2KleinInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  guidance: {
    reason: "only flux-2-flex exposes a guidance control (Flux2FlexInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  steps: {
    reason: "only flux-2-flex exposes a steps control (Flux2FlexInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  input_image_blob_path: {
    reason: "only flux-2-flex documents `input_image_blob_path` (Flux2FlexInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  input_image_5: {
    reason: "the klein routes accept at most 4 input images (Flux2KleinInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  input_image_6: {
    reason: "the klein routes accept at most 4 input images (Flux2KleinInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  input_image_7: {
    reason: "the klein routes accept at most 4 input images (Flux2KleinInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
  input_image_8: {
    reason: "the klein routes accept at most 4 input images (Flux2KleinInputs)",
    source: `${OPENAPI_URL}#/components/schemas/Flux2KleinInputs`,
  },
};

/** The non-LoRA klein routes: Flux2KleinInputs, no finetune fields. */
const flux2KleinDeny: Record<string, DenyRule> = {
  ...flux2KleinSchemaDeny,
  ...denyTable(FLUX2_FINETUNE_ONLY, "Flux2KleinInputs"),
};

export const imageConstraints: Readonly<Partial<Record<string, EndpointConstraints>>> = {
  "flux-2-pro": { deny: flux2ProMaxDeny },
  "flux-2-max": { deny: flux2ProMaxDeny },
  "flux-2-pro-preview": { deny: flux2ProMaxDeny },
  "flux-2-flex": { deny: flux2FlexDeny },
  "flux-2-klein-9b": { deny: flux2KleinDeny },
  "flux-2-klein-9b-preview": { deny: flux2KleinDeny },
  "flux-2-klein-4b": { deny: flux2KleinDeny },
  "flux-2-klein-4b-finetuned": { deny: flux2KleinSchemaDeny },
  "flux-2-klein-9b-finetuned": { deny: flux2KleinSchemaDeny },
  "flux-2-klein-9b-kv-finetuned": { deny: flux2KleinSchemaDeny },
  "flux-2-klein-9b-kv-bf16-finetuned": { deny: flux2KleinSchemaDeny },
};

// ---------------------------------------------------------------------------
// FLUX.1 (previous generation) — three schemas across four routes.
// ---------------------------------------------------------------------------

/** Params only the ultra routes (FluxUltraInput) declare. */
const ULTRA_ONLY = {
  aspect_ratio: "only the flux-pro-1.1-ultra routes size by aspect ratio (FluxUltraInput); the width/height routes take pixel dimensions",
  raw: "`raw` (candid-photography mode) only exists on the flux-pro-1.1-ultra route (FluxUltraInput)",
  image_prompt_strength:
    "`image_prompt_strength` only exists on the flux-pro-1.1-ultra routes (FluxUltraInput)",
} as const;

/** Params only the `-finetuned` routes declare. */
const FINETUNE_ONLY = {
  finetune_id: "LoRA params only exist on the `-finetuned` routes (FinetuneFluxUltraInput)",
  finetune_strength: "LoRA params only exist on the `-finetuned` routes (FinetuneFluxUltraInput)",
} as const;

function denyTable(
  entries: Readonly<Record<string, string>>,
  schema: string,
): Record<string, DenyRule> {
  const out: Record<string, DenyRule> = {};
  for (const [param, reason] of Object.entries(entries)) {
    out[param] = { reason, source: `${OPENAPI_URL}#/components/schemas/${schema}` };
  }
  return out;
}

/** flux-pro-1.1 (FluxPro11Inputs): width/height only — no steps, no guidance. */
const fluxPro11Deny: Record<string, DenyRule> = {
  ...denyTable(ULTRA_ONLY, "FluxPro11Inputs"),
  ...denyTable(FINETUNE_ONLY, "FluxPro11Inputs"),
  steps: {
    reason: "FLUX1.1 [pro] exposes no steps control (FluxPro11Inputs); use flux-dev for step control",
    source: `${OPENAPI_URL}#/components/schemas/FluxPro11Inputs`,
  },
  guidance: {
    reason:
      "FLUX1.1 [pro] exposes no guidance control (FluxPro11Inputs); use flux-dev for guidance control",
    source: `${OPENAPI_URL}#/components/schemas/FluxPro11Inputs`,
  },
};

/** flux-dev (FluxDevInputs): width/height + steps + guidance (1.5–5). */
const fluxDevDeny: Record<string, DenyRule> = {
  ...denyTable(ULTRA_ONLY, "FluxDevInputs"),
  ...denyTable(FINETUNE_ONLY, "FluxDevInputs"),
};

/** flux-pro-1.1-ultra (FluxUltraInput): aspect_ratio sizing — no pixels. */
const fluxUltraDeny: Record<string, DenyRule> = {
  ...denyTable(FINETUNE_ONLY, "FluxUltraInput"),
  width: {
    reason:
      "the ultra routes size by `aspect_ratio` (FluxUltraInput) and declare no width/height fields",
    source: `${OPENAPI_URL}#/components/schemas/FluxUltraInput`,
  },
  height: {
    reason:
      "the ultra routes size by `aspect_ratio` (FluxUltraInput) and declare no width/height fields",
    source: `${OPENAPI_URL}#/components/schemas/FluxUltraInput`,
  },
  steps: {
    reason: "the ultra routes expose no steps control (FluxUltraInput)",
    source: `${OPENAPI_URL}#/components/schemas/FluxUltraInput`,
  },
  guidance: {
    reason: "the ultra routes expose no guidance control (FluxUltraInput)",
    source: `${OPENAPI_URL}#/components/schemas/FluxUltraInput`,
  },
};

/**
 * The finetuned ultra route is FluxUltraInput minus `raw`, plus
 * finetune_id/strength (FinetuneFluxUltraInput, verified 2026-11-12). Its
 * schema is open, so an undeclared `raw` would be silently dropped.
 */
const fluxUltraFinetunedDeny: Record<string, DenyRule> = {
  width: fluxUltraDeny.width as DenyRule,
  height: fluxUltraDeny.height as DenyRule,
  steps: fluxUltraDeny.steps as DenyRule,
  guidance: fluxUltraDeny.guidance as DenyRule,
  raw: {
    reason:
      "the finetuned ultra route (FinetuneFluxUltraInput) declares no `raw`; candid-photography mode only exists on flux-pro-1.1-ultra (FluxUltraInput)",
    source: `${OPENAPI_URL}#/components/schemas/FinetuneFluxUltraInput`,
  },
};

export const imageFlux1Constraints: Readonly<Partial<Record<string, EndpointConstraints>>> = {
  "flux-pro-1.1": { deny: fluxPro11Deny },
  "flux-dev": { deny: fluxDevDeny },
  "flux-pro-1.1-ultra": { deny: fluxUltraDeny },
  "flux-pro-1.1-ultra-finetuned": { deny: fluxUltraFinetunedDeny },
};

// ---------------------------------------------------------------------------
// FLUX 3 / 3.1 Image — three closed schemas across three routes
// (https://api.bfl.ai/openapi.json, verified 2026-12-05).
// ---------------------------------------------------------------------------

const FLUX31_ONLY = {
  mask: "local edit `mask` only exists on flux-3.1-image (Flux31ImageInputs)",
  bounding_boxes: "`bounding_boxes` layout control only exists on flux-3.1-image (Flux31ImageInputs)",
  mode: "`mode` (\"fast\" | \"quality\") only exists on flux-3.1-image (Flux31ImageInputs)",
  webhook_url: "only flux-3.1-image declares `webhook_url` among the FLUX 3 image routes (Flux31ImageInputs)",
  webhook_secret:
    "only flux-3.1-image declares `webhook_secret` among the FLUX 3 image routes (Flux31ImageInputs)",
} as const;

const FLUX3_KLEIN_ONLY = {
  seed: "only flux-3-image-klein declares `seed` among the FLUX 3 image routes (Flux3ImageKleinInputs)",
  steps: "only flux-3-image-klein declares `steps` (1–16) among the FLUX 3 image routes (Flux3ImageKleinInputs)",
} as const;

const flux31ImageDeny: Record<string, DenyRule> = {
  ...denyTable(FLUX3_KLEIN_ONLY, "Flux31ImageInputs"),
};

const flux3ImageDeny: Record<string, DenyRule> = {
  ...denyTable(FLUX31_ONLY, "Flux3ImageInputs"),
  ...denyTable(FLUX3_KLEIN_ONLY, "Flux3ImageInputs"),
  output_format: {
    reason:
      "flux-3-image (Flux3ImageInputs) declares no `output_format` field; only flux-3.1-image and flux-3-image-klein accept `output_format`",
    source: `${OPENAPI_URL}#/components/schemas/Flux3ImageInputs`,
  },
};

const flux3ImageKleinDeny: Record<string, DenyRule> = {
  ...denyTable(FLUX31_ONLY, "Flux3ImageKleinInputs"),
  grounding: {
    reason:
      "flux-3-image-klein (Flux3ImageKleinInputs) has no `grounding` control; only flux-3.1-image and flux-3-image declare `grounding`",
    source: `${OPENAPI_URL}#/components/schemas/Flux3ImageKleinInputs`,
  },
  version: {
    reason:
      "flux-3-image-klein (Flux3ImageKleinInputs) declares no `version` field; only flux-3.1-image and flux-3-image declare `version`",
    source: `${OPENAPI_URL}#/components/schemas/Flux3ImageKleinInputs`,
  },
};

export const imageFlux3Constraints: Readonly<Partial<Record<string, EndpointConstraints>>> = {
  "flux-3.1-image": { deny: flux31ImageDeny },
  "flux-3-image": { deny: flux3ImageDeny },
  "flux-3-image-klein": { deny: flux3ImageKleinDeny },
};
