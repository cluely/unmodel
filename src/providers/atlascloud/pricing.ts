/**
 * What Atlas Cloud publishes about price, and why none of it reaches
 * `ModelInfo.cost`.
 *
 * # One figure per model, and Atlas's own pages say it is not a rate
 *
 * The model page states ONE figure per model and calls it authoritative. Its
 * markdown form (`https://www.atlascloud.ai/models/<id>/llms.txt`) reads
 * "These are the authoritative Atlas Cloud rates for this model." over
 * "- $0.2 per second of generated video" (google/veo3.1/text-to-video), and
 * the HTML page's meta description agrees: "Starting from $0.134/second"
 * (bytedance/seedance-2.5/reference-to-video). All read 2026-11-12.
 *
 * Three other Atlas sources say that figure cannot be the price of a request:
 *
 * - the billing page — video pricing "Varies by model, duration, and
 *   resolution; some models are billed by output video tokens", and
 *   "Image/Video generation is charged per request; failed tasks are
 *   automatically not charged" (https://www.atlascloud.ai/docs/models/price);
 * - Atlas's own cost test, which prices ONE model on ONE day at two rates — "A
 *   480p draft is ready in about 1 min 40 s at $0.134 per second" and
 *   "Upgrading to 1080p costs $0.592 per second, almost the same as $0.596 for
 *   direct 1080p.", "including that day's 20% discount"
 *   (https://www.atlascloud.ai/blog/tips/seedance-2-5-draft-mode-cost-test).
 *   The page's per-second figure is the floor of a resolution ladder Atlas
 *   does not publish, and a flat `perVideoSecond` would under-state direct
 *   1080p on the flagship row about 4.4×;
 * - the page bundle, which still ships a per-run and a per-1000-token template
 *   (`Your request will cost ${price} per run. For $10 you can run this model
 *   approximately {times} times.`, and `… per 1000 tokens. The number of
 *   tokens is given by (height of output video × width of output video ×
 *   (input duration + output duration) × 24) / 1024 …`). Which one renders
 *   for a given model cannot be read without executing the page.
 *
 * # And the catalog cannot settle it
 *
 * `GET https://api.atlascloud.ai/api/v1/models` (608 rows, read 2026-11-12)
 * returns a `price` object per row, but **none of the 27 curated rows**
 * carries `price.actual.unit`, and 389 of its 470 media rows are a bare
 * `base_price` string with no unit at all. **223 of 608** rows carry a
 * promotional `discount` between 30 and 95, so `price.actual` is not the list
 * price either — it is today's offer.
 *
 * # So: no `cost`, and the caveat instead
 *
 * Under the same rule that governs fal (`data/fal/pricing.json`: a rate needs a
 * source, a date and the quote it was read from, or the row ships no rate),
 * every Atlas row ships **no `cost`** and this module carries what Atlas
 * actually published. {@link ATLASCLOUD_PRICING_CAVEAT} is the sentence to
 * show a caller who asks why an estimate is missing.
 *
 * There is deliberately **no `videoCostUSD`**. A function that always returns
 * `undefined` is a promise that a number is coming; a missing function is the
 * truth. `atlascloud.video` therefore declares no `estimate` at all, and a
 * `Validated` from it carries no `costUSD` — which is what makes
 * `options.maxCostUSD` a no-op here rather than a false pass.
 *
 * What would change this: Atlas publishing the per-resolution ladder its
 * billing page describes, with a `price.actual.unit` on the curated rows. That
 * is a small diff — {@link ATLASCLOUD_LISTED_BASE_PRICE_USD} is already the
 * transcription — and until then the number stays out of the catalog.
 *
 * # HappyWan comes closest, and still ships no `cost`
 *
 * The five `alibaba/happywan/*` rows (read 2026-12-07) are the first curated
 * rows that carry `"unit":"second"`, and their model pages publish the ladder
 * — "sku_480p 480P per second $0.05 per second", "sku_720p … $0.10",
 * "sku_1080p … $0.20", "Billing mode Hold-then-settle, per second by
 * resolution". Three things keep them out of `cost`, each recorded per row in
 * `data/atlascloud/pricing.json`: the ladder is the LIST price while the
 * catalog's `actual` is a launch discount off it ("10% off at launch from
 * $0.045/s") and no page says which one settles; the reference and edit
 * routes bill INPUT clip seconds Atlas measures server-side
 * ("billVideoDurationTotal(45, reference_videos)", and "× 2 covers the input
 * seconds plus the output seconds" on video-edit), which no request-time
 * estimate can see; and smart duration (`-1`, the default) settles on a
 * length the model picks.
 *
 * @see https://www.atlascloud.ai/models — the model pages
 * @see https://api.atlascloud.ai/api/v1/models — the keyless catalog
 */

/** The sentence to show a caller who asks why an Atlas request has no estimate. */
export const ATLASCLOUD_PRICING_CAVEAT =
  "Atlas Cloud publishes no unit-bearing rate for these video models: their catalog rows carry no " +
  "`unit` (HappyWan's say `second`, at a launch-discounted 480p floor, and its edit and reference " +
  "routes also bill input-clip seconds), 223 of its 608 rows carry a 30–95% promotional discount so the listed figure " +
  "is not the list price, and its billing page says video pricing \"Varies by model, duration, and " +
  "resolution; some models are billed by output video tokens\" — Atlas's own cost test prices " +
  "Seedance 2.5 at $0.134/s for a 480p draft and $0.596/s at 1080p. A model page's single " +
  "per-second figure is the floor of that unpublished ladder, so unmodel ships no `cost` for any " +
  "atlascloud model rather than a guess. The listed figures are in " +
  "ATLASCLOUD_LISTED_BASE_PRICE_USD, and they are unit-less on purpose.";

/** Where the caveat was read, and when. */
export const ATLASCLOUD_PRICING_SOURCE = "https://api.atlascloud.ai/api/v1/models";
export const ATLASCLOUD_PRICING_VERIFIED = "2026-11-12";

/**
 * The token formula Atlas's model page states, transcribed verbatim so the one
 * quantitative thing it does say is not lost:
 *
 * > "(height of output video × width of output video × (input duration +
 * > output duration) × 24) / 1024"
 *
 * It is the same shape ByteDance documents for ModelArk
 * (`src/providers/bytedance/pricing.ts`), 24 fps and all — which is evidence
 * that the "/1000 tokens" template is the honest one for the Seedance rows and
 * exactly zero evidence about what unit the *catalog's* `base_price` is in.
 * That is why it is documentation here and not arithmetic.
 */
export const ATLASCLOUD_VIDEO_TOKEN_FORMULA =
  "(height of output video × width of output video × (input duration + output duration) × 24) / 1024";

/** One row's price, exactly as `GET /api/v1/models` returns it. */
export interface AtlascloudListedPrice {
  /** `price.actual.base_price`, parsed. **The unit is unknown** — see the caveat. */
  readonly actual: number;
  /** `price.origin.base_price` — the pre-discount figure, same unknown unit. */
  readonly origin: number;
  /**
   * `price.discount`, as Atlas returns it: a number between 30 and 100 where
   * **100 means no discount** (`actual === origin`) and 70 means the row is
   * currently discounted. It is a percentage OF the list price, not off it.
   */
  readonly discount: number;
}

/**
 * The figures Atlas listed for the 27 curated ids, read from the keyless
 * catalog 2026-11-12 — e.g. `"price":{"discount":"80","actual":{"base_price":
 * "0.134"},"origin":{"base_price":"0.167"}}` on each Seedance 2.5 generation
 * route, and `"price":{"discount":"80","actual":{"base_price":"0.263"},
 * "origin":{"base_price":"0.329"}}` on bytedance/seedance-2.5/draft-complete.
 * No curated row carries a `unit` except HappyWan's five, read 2026-12-07:
 * `"price":{"discount":"90","actual":{"base_price":"0.045","unit":"second"},
 * "origin":{"base_price":"0.05","unit":"second"}}` — the 480p rung of a
 * ladder, not a flat rate.
 *
 * Transcribed rather than derived, and carried as data rather than as `cost`,
 * for the reason in this module's docstring: these are numbers without units.
 * `scripts/atlascloud-audit.ts` reports when a live figure stops matching one
 * of these, which is the only thing that can be checked about them.
 */
export const ATLASCLOUD_LISTED_BASE_PRICE_USD: Readonly<
  Record<string, AtlascloudListedPrice>
> = {
  "alibaba/wan-3.0-prime/text-to-video": { actual: 0.061, origin: 0.068, discount: 90 },
  "alibaba/wan-3.0-prime/image-to-video": { actual: 0.061, origin: 0.068, discount: 90 },
  "alibaba/wan-3.0/text-to-video": { actual: 0.04, origin: 0.05, discount: 80 },
  "alibaba/wan-3.0/image-to-video": { actual: 0.04, origin: 0.05, discount: 80 },
  "bytedance/seedance-2.5/text-to-video": { actual: 0.112, origin: 0.167, discount: 67 },
  "bytedance/seedance-2.5/image-to-video": { actual: 0.112, origin: 0.167, discount: 67 },
  "bytedance/seedance-2.5/reference-to-video": { actual: 0.112, origin: 0.167, discount: 67 },
  "bytedance/seedance-2.0/text-to-video": { actual: 0.076, origin: 0.112, discount: 68 },
  "bytedance/seedance-2.0/image-to-video": { actual: 0.076, origin: 0.112, discount: 68 },
  "bytedance/seedance-2.0/reference-to-video": { actual: 0.076, origin: 0.112, discount: 68 },
  "bytedance/seedance-2.0-mini/text-to-video": { actual: 0.045, origin: 0.056, discount: 80 },
  "bytedance/seedance-2.0-mini/image-to-video": { actual: 0.045, origin: 0.056, discount: 80 },
  "bytedance/seedance-2.0-mini/reference-to-video": { actual: 0.045, origin: 0.056, discount: 80 },
  "bytedance/seedance-2.0-fast/text-to-video": { actual: 0.072, origin: 0.09, discount: 80 },
  "bytedance/seedance-2.0-fast/image-to-video": { actual: 0.072, origin: 0.09, discount: 80 },
  "bytedance/seedance-2.0-fast/reference-to-video": { actual: 0.072, origin: 0.09, discount: 80 },
  "google/veo3.1/text-to-video": { actual: 0.2, origin: 0.2, discount: 100 },
  "google/veo3.1/image-to-video": { actual: 0.2, origin: 0.2, discount: 100 },
  "google/veo3.1/reference-to-video": { actual: 0.2, origin: 0.2, discount: 100 },
  "google/veo3.1-fast/text-to-video": { actual: 0.08, origin: 0.08, discount: 100 },
  "google/veo3.1-fast/image-to-video": { actual: 0.08, origin: 0.08, discount: 100 },
  "google/veo3.1-lite/text-to-video": { actual: 0.05, origin: 0.05, discount: 100 },
  "google/veo3.1-lite/image-to-video": { actual: 0.05, origin: 0.05, discount: 100 },
  "google/veo3.1-lite/start-end-frame-to-video": { actual: 0.05, origin: 0.05, discount: 100 },
  "bytedance/seedance-2.5/draft-complete": { actual: 0.22, origin: 0.329, discount: 67 },
  "bytedance/seedance-2.5-flash/text-to-video": { actual: 0.117, origin: 0.167, discount: 70 },
  "bytedance/seedance-2.5-flash/image-to-video": { actual: 0.117, origin: 0.167, discount: 70 },
  "bytedance/seedance-2.5-flash/reference-to-video": { actual: 0.117, origin: 0.167, discount: 70 },
  "bytedance/seedance-2.5-us/text-to-video": { actual: 0.14, origin: 0.2, discount: 70 },
  "bytedance/seedance-2.5-us/image-to-video": { actual: 0.14, origin: 0.2, discount: 70 },
  "bytedance/seedance-2.5-us/reference-to-video": { actual: 0.14, origin: 0.2, discount: 70 },
  "bytedance/seedance-2.0-us/text-to-video": { actual: 0.094, origin: 0.135, discount: 70 },
  "bytedance/seedance-2.0-us/image-to-video": { actual: 0.094, origin: 0.135, discount: 70 },
  "bytedance/seedance-2.0-us/reference-to-video": { actual: 0.094, origin: 0.135, discount: 70 },
  "alibaba/wan-3.0/reference-to-video": { actual: 0.04, origin: 0.05, discount: 80 },
  "alibaba/wan-3.0-prime/reference-to-video": { actual: 0.061, origin: 0.068, discount: 90 },
  "alibaba/happywan/text-to-video": { actual: 0.045, origin: 0.05, discount: 90 },
  "alibaba/happywan/image-to-video": { actual: 0.045, origin: 0.05, discount: 90 },
  "alibaba/happywan/reference-to-video": { actual: 0.045, origin: 0.05, discount: 90 },
  "alibaba/happywan/video-edit": { actual: 0.045, origin: 0.05, discount: 90 },
  "alibaba/happywan/video-extend": { actual: 0.045, origin: 0.05, discount: 90 },
  "alibaba/happywan-prime/text-to-video": { actual: 0.065, origin: 0.068, discount: 95 },
  "alibaba/happywan-prime/image-to-video": { actual: 0.065, origin: 0.068, discount: 95 },
  "alibaba/happywan-prime/reference-to-video": { actual: 0.065, origin: 0.068, discount: 95 },
  "alibaba/happywan-prime/video-edit": { actual: 0.065, origin: 0.068, discount: 95 },
  "alibaba/happywan-prime/video-extend": { actual: 0.065, origin: 0.068, discount: 95 },
};

/**
 * The listed figure for a model, or `undefined`.
 *
 * Read the return type: it is `AtlascloudListedPrice`, **not** a USD amount,
 * because a number whose unit is unknown is not a price. Anything that wants
 * to display it has to acknowledge the caveat to get at the field.
 */
export function listedPrice(model: string): AtlascloudListedPrice | undefined {
  return ATLASCLOUD_LISTED_BASE_PRICE_USD[model];
}
