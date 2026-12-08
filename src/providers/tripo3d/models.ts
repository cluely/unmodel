// Hand-maintained — Tripo is not in models.dev; refresh from
//   https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard  (H-series text wire schema)
//   https://developers.tripo3d.ai/en/docs/generation-text-to-model/p         (P-series text wire schema)
//   https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard (H-series image wire schema)
//   https://developers.tripo3d.ai/en/docs/generation-image-to-model/p        (P-series image wire schema)
//   https://developers.tripo3d.ai/en/docs/models-and-versions                (model roster)
//   https://developers.tripo3d.ai/en/pricing                                 (credit tables + credit price)
//   https://developers.tripo3d.ai/assets/PricingPage-<hash>.js               (P-Series figures; linked from /en/pricing)
//   https://developers.tripo3d.ai/en/docs/billing                            (freeze/deduct/refund model)
//   https://developers.tripo3d.ai/en/docs/changelog                          (P2 roster, limits and credits)
// Verified 2026-08-25; the P2 row, the changelog and the P-Series credit
// figures read 2026-11-12. Every doc route also serves raw Markdown at
// `<route>.md`, which is what was read.
//
// Pricing conversion, documented so the arithmetic never rots unexplained:
// Tripo bills in CREDITS and states the rate on the pricing page as
// "1 credit = $0.01 USD" / "100 credits = $1.00 USD". So USD = credits × 0.01.
//
// Why no row carries a `cost`: `ModelCost` has four media fields — `perImage`,
// `perVideoSecond`, `perMillionCharacters`, `perAudioMinute` — and a mesh is
// none of those. There is no per-generation field, and inventing one for this
// provider would widen a core type on one witness. The credit tables therefore
// live in ./pricing.ts and each endpoint estimates per request, which it can do
// EXACTLY here: unlike an upscaler (billed on the output's pixel count, which a
// URL does not reveal) a Tripo generation's price is a pure function of the
// request body — the base task type plus the add-ons the body switched on.
//
// The pricing page renders its H-Series table server-side and its P-Series
// table only in the browser; the P figures are read from the JS chunk that
// renders it, whose H rows match the server-rendered ones exactly. The one
// estimate that declines is P2 with `quad: true` — see ./pricing.ts.
//
// Model coverage: all five ids the endpoint reference pages publish. Tripo's
// text-to-image / image-to-image routes are deliberately NOT served — they
// resell seedream, gemini and gpt-image, which unmodel already carries natively
// from the vendors themselves, and a `tripo3d.image` would duplicate them under
// a middleman's name.

import type { ModelInfo, ProviderInfo } from "../../core/catalog-types";

export const provider = {
  id: "tripo3d",
  name: "Tripo",
  // `Authorization: Bearer <TRIPO_API_KEY>` —
  // https://developers.tripo3d.ai/en/docs/authentication
  env: ["TRIPO_API_KEY"],
  doc: "https://developers.tripo3d.ai/en/docs/introduction",
} as const satisfies ProviderInfo;

/** USD per Tripo credit — https://developers.tripo3d.ai/en/pricing */
export const CREDIT_USD = 0.01;

/**
 * Both moods on both series: a Tripo model is reached by describing an object
 * or by showing one, and the model id does not change between them — the ROUTE
 * does. That is the opposite of how fal serves the same models, where each
 * mood is its own endpoint id.
 */
const threeDModality = { input: ["text", "image"], output: ["3d"] } as const;

export const models = {
  "v3.5-20261108": {
    // https://developers.tripo3d.ai/en/docs/h35-model.md, read 2026-12-08:
    // "H3.5 (version identifier v3.5-20261108) is the next-generation H-series
    // 3D generation model, offering higher triangle face limits (2M standard,
    // 5M detailed) and a new input upscaling toggle (upscale). ... quad and
    // smart_low_poly are not available in H3.5 Preview right now."
    // Preview pricing: 30 bare / 40 standard / 50 detailed / 60 extreme
    // credits on all generation routes, +15 detailed geometry, +30 parts,
    // +0 upscale (see ./pricing.ts).
    id: "v3.5-20261108",
    name: "Tripo H3.5 (Preview)",
    family: "tripo-v3",
    attachment: false,
    reasoning: false,
    toolCall: false,
    openWeights: false,
    releaseDate: "2026-11-08",
    modalities: threeDModality,
    limit: { context: 0 },
  },
  "v3.1-20260211": {
    id: "v3.1-20260211",
    name: "Tripo v3.1",
    family: "tripo-v3",
    attachment: false,
    reasoning: false,
    toolCall: false,
    openWeights: false,
    releaseDate: "2026-02-11",
    modalities: threeDModality,
    limit: { context: 0 },
    // 10/20 credits text, 20/30 image, plus stacking add-ons. See ./pricing.ts.
  },
  "v3.0-20250812": {
    id: "v3.0-20250812",
    name: "Tripo v3.0",
    family: "tripo-v3",
    attachment: false,
    reasoning: false,
    toolCall: false,
    openWeights: false,
    releaseDate: "2025-08-12",
    modalities: threeDModality,
    limit: { context: 0 },
  },
  "v2.5-20250123": {
    id: "v2.5-20250123",
    name: "Tripo v2.5",
    family: "tripo-v2",
    status: "deprecated",
    attachment: false,
    reasoning: false,
    toolCall: false,
    openWeights: false,
    releaseDate: "2025-01-23",
    modalities: threeDModality,
    limit: { context: 0 },
    // Retired on December 1, 2026 (`HTTP 400 / code=2015`;
    // https://developers.tripo3d.ai/en/docs/changelog.md, read 2026-12-08).
    // Kept as deprecated rather than removed in a minor release; pricing is
    // omitted so retired calls carry no estimate.
  },
  "P1-20260311": {
    id: "P1-20260311",
    name: "Tripo P1",
    family: "tripo-p",
    attachment: false,
    reasoning: false,
    toolCall: false,
    openWeights: false,
    releaseDate: "2026-03-11",
    modalities: threeDModality,
    limit: { context: 0 },
    // The low-poly series: `face_limit` runs 50–20,000 here where the H series
    // takes millions. 30/40 credits text, 40/50 image — see ./pricing.ts.
  },
  "P2-20260801": {
    // https://developers.tripo3d.ai/en/docs/models-and-versions.md, read
    // 2026-11-12: "| `P2-20260801` | P2, native quad topology; 48–50,000
    // triangles or 48–25,000 quads | Game characters and props / Hard-surface
    // assets / Real-time production pipelines |". The release date is the id's
    // date suffix, under the changelog's "(2026-08)" heading. No `status`:
    // Tripo's docs never call P2 a preview (only the SDK README does).
    id: "P2-20260801",
    name: "Tripo P2",
    family: "tripo-p",
    attachment: false,
    reasoning: false,
    toolCall: false,
    openWeights: false,
    releaseDate: "2026-08-01",
    modalities: threeDModality,
    limit: { context: 0 },
    // The P series with quad output: `face_limit` runs 48–50,000 triangles, or
    // 48–25,000 with `quad: true`. 100 credits bare, 110 textured on both
    // routes — see ./pricing.ts.
  },
} as const satisfies Record<string, ModelInfo>;

export type Tripo3dCatalogModelId = keyof typeof models;
