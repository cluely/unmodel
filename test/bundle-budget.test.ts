/**
 * Per-entry byte budgets, asserted against a **real build**.
 *
 * `test/import-graph.test.ts` proves *what* each entry imports; this proves the
 * *consequence*. The design names it the real backstop for the import-graph
 * rules, because those are enforced by a regex over import statements and are
 * therefore defeatable by a re-export or a barrel added later — whereas a
 * transitive byte count is not defeatable by anything except actually shipping
 * less code.
 *
 * **On bumping these numbers.** The budgets have ~10% headroom over what the
 * tree measures today, so a failure means a real, large addition to an entry's
 * graph, not drift. The design flags in as many words that "someone will be
 * tempted to bump rather than investigate": before you raise a number, find
 * out *which module* joined the graph and whether that entry should be paying
 * for it. Codegen growth from a models.dev refresh is the one routine reason a
 * budget legitimately moves, and it moves the catalog-heavy entries
 * (openrouter, vercel) first.
 *
 * The measurement walks `dist/`'s static import graph rather than stat-ing one
 * file, because tsdown splits shared code into chunks — `providers/anthropic/index.js`
 * on its own is a few hundred bytes and would assert nothing.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { $ } from "bun";

const ROOT = resolve(import.meta.dir, "..");
const DIST = join(ROOT, "dist");

/**
 * Providers whose adapters are SPLIT one file per category, derived from disk.
 *
 * Derived rather than enumerated, and that is the whole point of the change:
 * a hand-written list has one failure mode nothing else here catches. Add a
 * second category to a provider that already had one, forget to add it to the
 * list, and every assertion below quietly checks the WRONG file — it looks for
 * `unified.ts`, finds it (the barrel is still there), and passes while the
 * pack silently ships the other category's validators. Green build, and the
 * exact regression these budgets exist to prevent.
 *
 * A provider with more than one `unified-<category>.ts` on disk is split, by
 * definition. There is nothing to keep in step, so nothing can fall out of it.
 */
function splitProviders(): ReadonlySet<string> {
  const split = new Set<string>();
  const providers = join(ROOT, "src", "providers");
  for (const provider of readdirSync(providers)) {
    const dir = join(providers, provider);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
    const leaves = readdirSync(dir).filter((file) => /^unified-.+\.ts$/.test(file) && !file.endsWith(".test.ts"));
    if (leaves.length > 1) split.add(provider);
  }
  return split;
}


/**
 * Committed budgets, in KiB of unminified ESM (chunk graph, `zod` excluded —
 * it is a real dependency, not part of unmodel's own weight).
 *
 * | entry | why it is pinned |
 * |---|---|
 * | anthropic | the flagship cross-dialect path: encoder + the openai-chat codec |
 * | groq | the leanest chat overlay — the floor everything else is measured against |
 * | google | gemini codec + the largest hand-written constraint tables |
 * | deepinfra | a fleet overlay that pays for two codecs (`.toApi("google")`, `.toApi("anthropic")`) |
 * | openrouter | the ceiling: 2 codecs + the largest generated catalog and table |
 * | vercel | same shape as openrouter, second-largest catalog |
 *
 * **google, 235 → 310.** The investigation this header demands was run rather
 * than skipped, and it names six modules — all of them google's own, none of
 * them a catalog, and all of them new *code* rather than a graph that leaked:
 * `unmodel/google` grew two endpoints. Measured at 286.3 KiB, up 55 from 231,
 * and the 55 is accounted for module by module (unminified ESM, so the prose
 * ships too):
 *
 * | module | KiB | what it is |
 * |---|---|---|
 * | `google/stt.ts` | 14.3 | the `google.stt` validator: part union, typed `audioTranscriptionConfig`, T1–T9, the audio-token estimate |
 * | `google/tts.ts` | 12.4 | the `google.tts` validator: the XOR speech arms, the audio-format union, S6/S12/S13 |
 * | `google/tts-checks.ts` | 9.7 | the speech battery `chat.ts` now CALLS instead of owning — a move, not an addition, plus the five new S7–S11 rules both surfaces gained |
 * | `google/tts-constraints.ts` | 6.3 | the 78-language table and the audio-format maps; import-free so `unmodel/tts` can reach them without a catalog |
 * | `google/audio-constraints.ts` | 5.2 | the audio input formats, caps, token rate and the 13+6 STT curation lists; likewise import-free |
 * | `google/tts-check.ts` | 4.8 | `checkTts`, priced off the three hand rows rather than the generated catalog |
 * | `google/tts-models.ts` | 2.0 | those three hand rows |
 *
 * Two of those seven are not really growth at all: `tts-checks.ts` and both
 * constraint leaves were already in this entry as bytes inside `chat.ts` and
 * `constraints.ts`, and the module boundary is what lets `google.tts` run the
 * identical rules without dragging the generated catalog. The genuinely new
 * weight is the two validators and their response checker, which is what two
 * endpoints cost. 310 restores the ~8% headroom the 235 had.
 */
const BUDGET_KIB: Readonly<Record<string, number>> = {
  /**
   * **Bumped 150 → 165** by the canonical `detail` promotion (150.6 measured,
   * up 2.2 from 148.4). The same +2.2 to +5.0 KiB lands on every entry that
   * carries a chat codec, so it is described once here and referenced from
   * `deepinfra` and `openrouter` below rather than repeated.
   *
   * `ChatFilePart.detail` became vocabulary rather than a one-dialect concept,
   * which turned three warnings into three mappings — and a mapping is code
   * where a warning was a string. Measured module by module (unminified ESM,
   * so the prose ships too):
   *
   * | module | what it gained |
   * |---|---|
   * | `openai-compatible/interop.ts` | `imageDetailFor` (the `medium` → `high` narrowing) + `warnNonImageDetail`, and `detail` threaded through both media branches |
   * | `google/interop.ts` | the two level ⇄ detail tables and `detailFromLevel`, plus `mediaResolution` on three decode branches |
   * | `anthropic/interop.ts` | the one `dropped_param` this dialect genuinely owes |
   * | `chat/encode.ts` + `chat/schema.ts` | carrying the field, and one `z.enum` |
   * | `openai-compatible/chat-completions.ts` | `estimateChatTokens`' per-part image-token resolver |
   *
   * anthropic is the smallest of the three bumps (+2.2) because it pays only
   * for its own decoder plus the openai-chat codec it already carried; the
   * openai-dialect fleet pays ~+2.9, and the two-codec entries ~+4.5.
   *
   * 165 → 185: 169.9 measured (macOS, 2026-11-12) for the Claude 5.5 /
   * Fable 5.2 wave — the per-model id lists in `constraints.ts` and the
   * between_tools / speed / prefill / computer-use / prompt-length-tier checks
   * they drive in `chat.ts` and `check.ts`.
   */
  anthropic: 185,
  /**
   * Bumped 125 → 138 (125.9 measured) when `core/standard-schema.ts` joined
   * the four-layer engine: the pipeline's layer 1 now consumes any Standard
   * Schema validator instead of naming zod, and the vendored interface plus
   * the one adapter ride in every pipeline-bearing graph (~1 KiB). groq was
   * already within a kilobyte of its pin, so the seam is what tipped it, not
   * what filled it.
   *
   * Bumped 138 → 152 at the 2026-11-12 model wave (138.5 measured): the shared
   * Chat Completions battery every overlay carries grew (the sampling and
   * image-locator slots, the role schemas, the per-model effort ladders) and
   * groq added its Whisper route signpost on `groq.chat`. No module joined.
   */
  groq: 152,
  /**
   * Bumped 345 → 385 (348.0 measured, macOS, 2026-11-13). The tree was
   * already at 343.5 after the 2026-11-12 wave — the Gemini 4 rules and the
   * 3.8 TTS / 3.5 Transcribe / Lyria 3.5 / Nano Banana 2.1 hand rows — and
   * the review fixes on top add `google.stt`'s gemini-3.5-transcribe duration
   * warning, the `tools` gate in `google.chat` (SUPPORTED_BUILTIN_TOOLS where a page documents the built-ins, functionDeclarations elsewhere),
   * and their quoted provenance (comments ship in the unminified chunks). No
   * new module joined the graph. (313.8 after the Lyria music surface,
   * 2026-08-24.)
   */
  google: 385,
  /**
   * Bumped 210 → 255 at the 2026-11-12 refresh: 232.1 measured. 211.9 of it is
   * the old graph plus catalog growth; the other +20.2 is the anthropic codec,
   * which the entry now owes because DeepInfra started serving
   * `anthropic/claude-fable-5` and the generated availability table promises
   * `.toApi("anthropic")` for it — the same codec openrouter and vercel carry.
   * Earlier: 190 → 210, +4.4 for the `detail` mappings (see `anthropic`).
   */
  deepinfra: 255,
  /**
   * Bumped 400 → 440: 401.9 measured, +4.8 for the `detail` mappings (see `anthropic`).
   *
   * 440 → 480 (2026-11-13): 428.2 → 436.4 measured, +8.2 from the anthropic
   * codec this entry carries for `.toApi("anthropic")` spelling reasoning per
   * target model (see `CHAT_FACTORY_BUDGET_KIB` for the module breakdown).
   * It still fit, by 0.8% — a tripwire rather than a budget, for the reason
   * the `vercel` note gives. 480 is 436.4 × 1.1.
   */
  openrouter: 480,
  /**
   * Bumped 390 → 450 at the 2026-11-12 refresh: 409.5 measured, all of it the
   * gateway's own catalog and availability rows (+110 models, −54); no module
   * joined the graph.
   *
   * Earlier: 355 → 390, 354.8 measured, +4.8 for the same `detail` mappings.
   * That one did not fail — it landed 0.2 KiB under its pin — and was moved
   * anyway, because a budget with 0.06% headroom is a tripwire rather than a
   * budget and the next entry to touch a codec would trip it for a reason that
   * has nothing to do with that entry.
   */
  vercel: 450,
  /**
   * fal at 474.9 KiB measured, pinned at 525.
   *
   * The only entry here whose weight is GENERATED rather than transcribed, and
   * the shape of it is worth stating because it will grow in a way the others
   * do not: fal serves 140 endpoints across nine categories, and each one ships
   * four rows — a wire interface (type-only, free at run time), an IR row the
   * check battery reads, a unified row a picker renders, and a catalog row.
   * Only the last three are bytes.
   *
   * **Bumped 370 → 525 by wave 1d** (336.2 → 474.9 KiB): +45 endpoints and the
   * last four categories, which also completed `./models.ts` — it merges all
   * nine verbs' catalog slices now rather than the two it had. That merge cost
   * 0.8 KiB, measured, because the slices were already reachable through the
   * validators this entry re-exports; the other ~138 are the roster.
   *
   * This entry is the ONE place in the library that legitimately carries all of
   * fal at once — `unmodel/fal` is the hand surface — so it is also the entry
   * where the per-category split cannot help. That is why the packs are
   * measured separately below: a caller who wants upscale pays 265 KiB, not
   * this.
   *
   * So this number tracks the ROSTER, not the code: `src/providers/fal/*.ts` is
   * ~1,500 hand-written lines and will stay about there, while `gen/` scales
   * with `data/fal/curation.json`. A jump here after a wave is expected; a jump
   * here WITHOUT a roster change is a barrel leak, and `models.ts` — the merged
   * catalog every category's slice would flow through — is the first place to
   * look (see A12 in test/import-graph.test.ts).
   *
   * **Bumped 525 → 620 by wave 3** (474.9 → 561.8 KiB): +19 endpoints and the
   * `threeD` category, the tenth verb this entry carries. The roster grew 12%
   * and this number grew 18%, and the gap is accounted for: `fal-ai/trellis-2`
   * alone publishes thirty sampler and UV-unwrap parameters and `meshy/v7/*`
   * twenty, so the 3D IR rows are the longest per endpoint in the provider.
   */
  // Seven new MAI Image and Seedance Flash schemas measure 637.6 KiB on Linux before their custom size check.
  // December 2026 wave: 207 curated fal endpoints (+21 new, +3 refreshed Seedance 2.5); 721.8 KiB measured, ~10% headroom.
  fal: 795,
  /**
   * The native Tripo provider: two validators, one shared module of enums and
   * cross-field checks, a four-row hand catalog and a credit table. 46.4 KiB
   * measured — comparable to pixverse and vidu, and for the same reason: a
   * hand-written provider's weight is its prose and its checks, not a roster.
   * 56.7 measured, 2026-11-12: P2, the texture-version check and its params.
   */
  tripo3d: 62,
  /**
   * The native sync. provider: two validators on ONE url, a shared module of
   * enums, cross-field checks and two long hand catalogs (62 error codes, 93
   * dubbing languages), and a five-row model table. 62.0 KiB measured at
   * landing, and the two catalogs are most of the difference from tripo3d's
   * 46.4.
   *
   * 78.9 measured, 2026-11-12: the error catalog grew to 135 codes and the
   * dubbing enum to 110, and the segments/outputAudio/dialogueEdit checks and
   * nine more typed options landed — data and checks, no new module.
   *
   * 86.4 measured, 2026-11-13 (macOS; the JS walk is platform-stable): the
   * 101-input / 100-segment ceilings, react-1's speaker-selection and segments
   * warnings with their two model lists, and the `Idempotency-Key` constants —
   * checks and their quoted provenance, no new module.
   */
  sync: 95,
  /**
   * The native Topaz provider: two validators across two routes, a fifteen-row
   * per-model SETTINGS table that Topaz's own OpenAPI document does not
   * contain, a fifteen-row hand catalog and the credit arithmetic. 61.3 KiB
   * measured.
   */
  topaz: 70,
  /**
   * The native Photoroom provider: two validators on two hosts. 91.6 KiB
   * measured, 2026-11-24, identical on macOS and linux/amd64 Docker
   * (oven/bun:1.3.14), and almost all of it is ONE route. `POST /v2/edit` has
   * 90 fixed form fields and 30 open-keyed family members, and each ships twice
   * by design: once as a row of `PHOTOROOM_EDIT_FIELDS` /
   * `PHOTOROOM_EDIT_FAMILIES` (the data a caller can read, 12.6 KiB) and once
   * as a zod leaf (what validates it, 12.7 KiB). The rest is `image-edit.ts` —
   * the cross-field checks, whose messages quote the sentence each one enforces
   * (25.0 KiB) — and the two shared chunks every validator pays for. 101 is
   * 91.6 × 1.1.
   *
   * No models.dev catalog, no codec and no second provider is in this graph
   * (the three-row hand table `models` is). If it grows, the cause is the field
   * table: check `data/photoroom/openapi.json`'s diff before raising the
   * number.
   */
  photoroom: 101,
  /**
   * Atlas Cloud: ONE validator on ONE url, and 72.2 KiB measured at landing —
   * as much as a hand provider with two validators and two long catalogs
   * (sync.) weighs, from a single endpoint.
   *
   * The reason is the thing that makes this provider interesting rather than a
   * regression: Atlas publishes one OpenAPI 3.0.0 document PER MODEL, so its 23
   * curated ids are 23 independent param surfaces rather than one narrowed 23
   * ways. Every table here is therefore per-id — the deny rows, the enum rows,
   * the shape rules, the unified rows and the adapter's field-name table are
   * five tables of twenty-three, and four dialect families inside them disagree
   * about field names, casing and which route owns which field. `bytedance`
   * (4,646 LoC across two categories) is pinned at no entry here because it has
   * no barrel budget; the comparable figure is its 23-model equivalent, which
   * does not exist.
   *
   * NO pricing weight, and that is deliberate: Atlas ships no usable price unit,
   * so `./pricing.ts` is a caveat plus a transcription table and no row carries
   * a `cost` — which also keeps `pricing.ts` out of the video PACK entirely
   * (asserted below), since the validator declares no `estimate` to reach it.
   *
   * 89.0 measured, 2026-11-12: eight more per-model surfaces (Veo 3.1 Fast /
   * Lite, Seedance 2.5 draft-complete, the Wan 3.0 reference routes); 98 is
   * 89.0 × 1.1, the same multiple as every row above.
   *
   * 104.8 measured, 2026-12-07 (macOS; confirm on Linux CI): five HappyWan
   * routes (`alibaba/happywan/*`) plus the `video` field and `requiredAnyOf`
   * checks; 116 is 104.8 × 1.1.
   */
  atlascloud: 116,
  /**
   * `unmodel/revana` — 312.5 KiB measured at landing (macOS; an entry's
   * transitive bytes, which has matched the Linux figure on every row above —
   * re-pin from CI's number if it does not here).
   *
   * Large for one provider, and the reason is that it is one provider serving
   * 237 models: every byte past the shared engine and the OpenAI-compatible
   * chat validator is GENERATED data from Revana's own catalog —
   *
   * | what | roughly |
   * |---|---|
   * | five catalog slices (99 chat rows, 74 video, 59 image, 4 speech, 1 music) | 75 KiB |
   * | four shape tables (what each model takes) | 35 KiB |
   * | four listed-price tables | 15 KiB |
   * | the voices, with names and descriptions | 6 KiB |
   * | the check battery, the wire schema, the id lists, eight addresses | 50 KiB |
   *
   * — and all of it is here because this is the barrel. A caller who wants one
   * address pays for one: each validator imports only its own slice, which is
   * what the per-address split in `scripts/codegen-revana.ts` is for.
   *
   * It grows with Revana's roster, by design: the weekly refresh adds rows.
   *
   * 351.0 KiB with the second route and the response side on the barrel, and
   * every byte of the difference is hand-written: the four `*Queue` addresses
   * and their factory (11.0), the battery's growth to 34.2 (the queue's two
   * fields, the second names, three rules the oracle added), `admitted.ts`
   * (2.9), the two response checkers (3.5) and `verifyWebhook` (4.8). None of
   * it reaches a single address's graph except `admitted.ts` and the battery.
   *
   * 386 is 351.0 × 1.1, the same multiple as every row above.
   */
  revana: 386,
  /**
   * `unmodel/higgsfield` — 341.1 KiB measured at landing, 2026-11-25, on
   * linux/amd64 (oven/bun:1.3.14 in Docker) and on macOS alike.
   *
   * Large for one provider for revana's reason: it is one provider serving 111
   * generation routes, and nearly every byte past the shared engine is
   * GENERATED data from Higgsfield's own per-route documents —
   *
   * | what | KiB |
   * |---|---|
   * | two catalog slices (87 video rows, 24 image), each row under its price quote | 94.4 |
   * | two shape tables: what each route declares, bounds, enumerates and demands across fields | 85.3 |
   * | the rate table, one row per route with its `unpriced` reason or `undefinedWhen` arms | 45.1 |
   * | the id lists, the 111 documentation URLs, the excluded paths | 22.9 |
   * | the one pipeline schema: `endpoint`, `hf_webhook`, and every route's keys, named and untyped | 5.0 |
   * | hand code: the check battery (25.5), urls (9.1), pricing (5.8), the four addresses and their factory (16.0), the response checker (4.7), statuses, models | 63.9 |
   * | the shared engine (pipeline, request, media-declaration lookup, issues) | 20.8 |
   *
   * — and all of it is here because this is the barrel. Unlike revana's, the
   * split a single address buys is only by output type: `higgsfield.image`
   * does not carry the 87 video rows, but both carry the whole rate table and
   * the id lists, which the battery reads to tell a foreign id from an unknown
   * one.
   *
   * The catalog slices are the heaviest block because rolldown keeps the JSDoc
   * above each row: the price quote, its source and date. That is the
   * provenance HAND_CATALOGS.md asks for, shipped as comments.
   *
   * It grows with Higgsfield's roster, by design: the weekly refresh adds rows.
   *
   * 376 is 341.1 × 1.1, the same multiple as every row above.
   *
   * 344.7 once the three unified packs reach the same modules (2026-11-25,
   * linux/amd64 and macOS alike): no module joined this entry — `values` and
   * `unified` are their own entries and the barrel imports neither — but
   * rolldown now emits the validators' tables as chunks the packs share, and
   * each chunk boundary costs its import and export lines. The pin stands.
   */
  higgsfield: 376,

  /**
   * The six entries that carry the **media retarget seam** — `.toApi("fal")`.
   *
   * These are pinned as a group because they are the only entries whose weight
   * now includes something a *pack* deliberately does not: the engine
   * (`core/translate/media-retarget.ts`), the target table
   * (`core/translate/media-endpoints.ts`) and the family's own
   * `fal-target.ts`. The seam lives in `src/providers/<p>/index.ts` for exactly
   * that reason — every media pack reaches these providers through their
   * `unified-<category>.ts` adapter leaves, which import `./video` / `./tts` /
   * `./image` directly and never the barrel, so the pack graphs are unchanged
   * (asserted below in "the media retarget seam").
   *
   * Measured after the seam landed, pinned at ~×1.1:
   *
   * | entry | measured | pinned | what the seam cost it |
   * |---|---|---|---|
   * | pixverse | 57.3 | 64 | one endpoint, one model, three refusals |
   * | lightricks | 60.5 | 68 | one endpoint, one model, the WxH → tier+ratio split |
   * | black-forest-labs | 89.5 | 100 | five models across two endpoints |
   * | kling | 122.1 | 135 | six fal endpoints across two source routes |
   * | elevenlabs | 210.7 | 222 | three models, the widest refusal battery, plus DUBBING, SFX and STS |
   * | minimax | 209.1 | 227 | three models, plus chat/video/clone/design |
   *
   * The engine and the target table are ~9 KiB of the total, shared as one
   * chunk between all six; the rest is each family's own mapping prose. A
   * seventh family joining moves only its own row.
   *
   * **elevenlabs 162 → 202 (measured 146.9 → 183.0), and the seam did not do
   * it.** `elevenlabs.dub` + `elevenlabs.dubLanguage` landed — two wire
   * validators with their zod schemas, two response checkers, and
   * `dubbing-languages.ts`, which is ~194 BCP-47 string literals across two
   * hand-transcribed tables (94 Dubbing v2 base tags + 14 dialects, 86 Dubbing
   * v1 tags). The language tables are the bulk of the +36 KiB and they are data
   * that cannot be generated: ElevenLabs types `target_language` as a bare
   * `string` and publishes the enumeration only as prose. Pinned at ~×1.10,
   * the same multiple as every other row in this group.
   *
   * **elevenlabs 202 → 222 (measured 196.1 → 210.7), and again the seam did not
   * do it.** `elevenlabs.sts` landed: one multipart validator with its zod
   * schema, three checks and a `stsToFormData`. The +14.6 KiB is unusually
   * small for a new endpoint here because the module reuses `./tts`'s 27-value
   * `output_format` enum and its `ElevenlabsVoiceSettings` rather than
   * declaring its own — both were already in this barrel's graph. Pinned at
   * ~×1.05, which is the slack `VOICE_CLONE_PACK_BUDGET_KIB` carries for the
   * same reason: this is the tightest row in the group and the code is right.
   *
   * **minimax's measured figure moved 205.9 → 209.1 and its pin did not**, which
   * is the point of the `./models`-not-`./tts` import rule recorded below at
   * the voice-clone pack: `minimax/tts-check.ts` costs ~3 KiB because it reads
   * the catalog rates and never the validator's zod schema. Importing `./tts`
   * there would have dragged that schema into every graph reaching this barrel.
   *
   * **minimax 227 → 250 at the 2026-11-12 model wave (227.0 measured).** The
   * barrel's own growth: the MiniMax-M3 / M3.1-Flash deny and enum tables and
   * the three H3 rows on `minimax.videoV2` left it at the edge. The upstage
   * slice then pushed it over by +0.6 KiB (226.5 → 227.0): the new JSDoc on
   * `upstage/constraints.ts`, which `retarget/target-constraints.ts` inlines
   * into the shared target-constraints chunk (unminified ESM ships the prose).
   * No module joined the graph, and the generated chat-refs table is not in it.
   */
  pixverse: 71, // 64.4 measured, 2026-11-12: v6-max, webhook_id and the image-to-video template arm; ~10% headroom.
  lightricks: 68,
  "black-forest-labs": 155, // 138.4 measured, 2026-12-05: native FLUX 3/3.1 image (`imageFlux3`), FLUX 3 Video (`video`), `videoEdit`, and `videoUpscale`; ~12% headroom. macOS figure, flagged for CI confirmation.
  kling: 135,
  // The shared token cost tier check takes the Linux graph to 222.1 KiB.
  elevenlabs: 223,
  minimax: 250,
};

/**
 * The provider entries that carry `.toApi("fal")`, and the source modules that
 * prove it. Read by the seam tests below in both directions.
 */
const MEDIA_RETARGET_ENTRIES: Array<{ provider: string; falTarget: string }> = [
  { provider: "kling", falTarget: "src/providers/kling/fal-target.ts" },
  { provider: "pixverse", falTarget: "src/providers/pixverse/fal-target.ts" },
  { provider: "lightricks", falTarget: "src/providers/lightricks/fal-target.ts" },
  { provider: "elevenlabs", falTarget: "src/providers/elevenlabs/fal-target.ts" },
  { provider: "minimax", falTarget: "src/providers/minimax/fal-target.ts" },
  {
    provider: "black-forest-labs",
    falTarget: "src/providers/black-forest-labs/fal-target.ts",
  },
];

/** The modules a media pack must never reach, because `.toApi` is not on its results. */
const MEDIA_RETARGET_MODULES = [
  "src/core/translate/media-retarget.ts",
  "src/core/translate/media-endpoints.ts",
];

/**
 * `unmodel/chat` is the ready-made 33-provider pack. It carries every concrete
 * provider validator, its catalog and (where offered) availability table so
 * provider `.toApi` survives the unified call — asserted for real, across a
 * dialect boundary, in `test/chat/compile.test.ts`. It also retains the public
 * slim profile export for discovery, which is ~379 KiB (22%) of the number
 * below for data no validation path reads.
 *
 * 1853.4 KiB measured; 2040 restores the ~10% headroom every other row uses.
 * Bumped 1800 → 2040 by a models.dev refresh: the snapshot gained 28 providers
 * and the 3.7/3.8-flash, qwen3.8, fable-5.1, glm-5.3 and v4 generations, and
 * this entry carries a catalog per provider. No module joined the graph — the
 * import-graph test and the composition tests below still pin the shape, and
 * the 4.5% the old number left was consumed by data, not by code. Measured
 * identically on macOS and on a linux/amd64 build, so this row is not one of
 * the platform-sensitive chunk pins (see the lipsync note below).
 *
 * **Bumped 2040 → 2250 at the 2026-11-12 model wave**: 2043.4 KiB measured once
 * the review fixes landed on the wave's catalogs — the per-model chat rules
 * (GPT-6, Claude 5.5 / Fable 5.2, Gemini 4, Kimi K3/K3.1, GLM 5.3, Mistral
 * Large 4, MiniMax M3.1, Muse), deepseek's and minimax's own wire leaves, and
 * the per-target effort ladders `encodeChat` now reads. The catalogs and
 * availability tables carry the rest. The chat graph's module enumeration
 * names every module that joined.
 *
 * Applications that need a narrow graph use `unmodel/chat/factory` below.
 */
const CHAT_BUDGET_KIB = 2250;

/**
 * Provider-free compiler/factory entry; 150.2 KiB measured, pinned at 158.
 * Bumped 150 → 158 when `core/standard-schema.ts` joined the engine (the
 * Standard Schema seam — see the groq note in BUDGET_KIB above); the entry
 * was at ~144 with ~4% headroom before the wave-1c growth plus the seam.
 *
 * **158 → 181** (2026-11-13): 155.7 → 164.2 KiB measured (macOS; JS chunks,
 * not the platform-sensitive declaration ones), when the anthropic codec
 * started spelling reasoning per target model. Module by module: +3.3
 * `anthropic/model-ids.ts` (the Claude 4.7+ and Sonnet 5.5 id lists with
 * their provenance, moved out of `constraints.ts`), +3.9 `anthropic/interop.ts`
 * (budget → adaptive + effort, "off" → `between_tools`, mid-conversation
 * system text hoisted rather than dropped), +0.9 `core/translate/ir.ts` (the
 * shared budget → effort table both codecs now call), +0.3 `chat/encode.ts`.
 * 181 is 164.2 × 1.1.
 */
const CHAT_FACTORY_BUDGET_KIB = 181;

/**
 * `dist/chat/index.d.ts` on its own — declarations, not chunks.
 *
 * A separate number because a `.d.ts` regression is invisible to every other
 * gate: types erase, so no JS budget moves, `tsc` stays clean and every test
 * passes. This entry shipped at 891.9 KiB until `chat` was annotated with
 * `ChatValidator<ChatProviderValidatorRegistry>` — without the annotation
 * `const`-inference emits the whole 33-provider registry expansion twice, and
 * the second copy was 48% of the file. 455.0 KiB measured.
 *
 * 500.7 KiB measured, 2026-11-12: the google-vertex slice of that day's
 * snapshot adds a google-vertex target to rows other providers' availability
 * types carry inline here (glm-5.2, gemma-4-26b, gemini-4-*, grok-4.x); data,
 * not code.
 */
const CHAT_DECLARATION_BUDGET_KIB = 550;

/**
 * `dist/catalog/index.d.ts` on its own, for the reason above and one specific
 * to this entry.
 *
 * `unmodel/catalog` is where the `ProviderId` type lives, so a project that
 * only wants to name a provider resolves this file. Its `catalog` export is
 * annotated `Record<ProviderId, ProviderCatalog>`, which erases all 184 `.gen`
 * namespaces from the declaration — dropping that annotation in favour of
 * `satisfies` (which is what keeps the literals, and is exactly what
 * `unmodel/catalog/typed` does) takes this file from ~4 KiB to ~3.6 MB: a
 * ~900x regression on the obvious specifier, invisible to `tsc`, invisible to
 * every JS budget, and paid by every downstream project. That is the same
 * trade docs/decisions.md §3 settled for `unmodel/chat`, and this number is
 * what makes "the cheap path is the only path" checkable. 4.3 KiB measured.
 */
const CATALOG_DECLARATION_BUDGET_KIB = 8;

/**
 * …and the opt-in entry's own ceiling, so the heavy half cannot grow unnoticed
 * either. 5650.5 KiB measured; 6200 leaves ~10% for catalog growth (the
 * snapshot gains providers between releases, and each one lands here — the
 * refresh that took this past 4200 added 28 of them at once, and the
 * 2026-11-12 one that took it past 4950 added another 28 while dropping 5).
 * Measured identically on macOS and on a linux/amd64 build.
 */
const TYPED_CATALOG_DECLARATION_BUDGET_KIB = 6750;

/**
 * Every category entry. All six ship a ready-made pack now, so each has its own
 * budget and its own composition test below rather than a shared kernel-only
 * one.
 *
 * **The kernel-only budget is retired, not lost.** Until this wave there was a
 * `UNIFIED_BUDGET_KIB = 18` that `image-edit` — the last entry with no pack —
 * was measured against, plus a "carries the kernel and nothing else" test over
 * the same list. Both now cover nothing: a list that is empty is a test that
 * passes by saying nothing, which is worse than no test. What they were
 * protecting has not gone away, and is asserted twice over instead:
 *
 * - the *rule* they encoded is in `test/import-graph.test.ts` (amendments
 *   A5–A7), which is where "a category entry sees only the kernel, itself and
 *   adapter leaves" belongs — it holds for entries with a pack too;
 * - the *bytes* are still pinned, per pack, by the six budgets below, each with
 *   a composition test that is strictly stricter than the retired one (exactly
 *   these providers, exactly these catalogs, no availability data, no retarget
 *   layer).
 *
 * A caller who wants the kernel-only weight builds their own pack with
 * `createImageEdit([…])`, and what that costs is a function of the adapters they
 * name — which is the proposition, and is not a number this file can pin.
 */
const ALL_UNIFIED_ENTRIES: string[] = [
  "image",
  "image-edit",
  "video",
  "lipsync",
  "avatar",
  "upscale",
  "3d",
  "tts",
  "stt",
  "music",
  "sfx",
  "sts",
  "voice-clone",
  "voice-design",
];

/**
 * `unmodel/voice-clone`'s budget: the kernel plus six clone providers'
 * wire validators, adapters and hand catalogs. Measured 208.7 KiB at landing;
 * the headroom is one small provider. Two accounting notes from the landing
 * measurement, both cuts rather than additions:
 *
 * - `inworld/audio-bytes.ts` exists because this pack's per-sample byte cap
 *   check (`VOICE_CLONE_MAX_SAMPLE_BYTES`) needs `decodedBase64Bytes`, which
 *   lived inside `inworld/stt.ts` — a ~30 KiB transcription validator this
 *   pack has no other reason to carry.
 *   The helper moved to an import-free leaf; measured, the move took the pack
 *   240.9 → 208.7.
 * - `minimax/tts.ts` was in this graph for one array (`T2A_LANGUAGE_BOOSTS`,
 *   the clone preview's language hint). The array moved to `minimax/models.ts`
 *   — the cartesia-languages precedent: the hand catalog already rides in the
 *   pack for the synthetic rows and the preview pricing.
 *
 * What legitimately stays: each provider's `models.ts` (the synthetic
 * voice-clone rows live there, and MiniMax's speech rows price the preview
 * synthesis), and the six `voice-clone.ts` wire validators with their zod
 * schemas.
 *
 * Bumped 220 → 232 by the container-drop fix: `resolveAudioFormat` gained the
 * branch that warns when an endpoint declares no container list and the caller
 * asked for one anyway, and `core/unified/derive.ts` is in every media pack's
 * graph. 220.9 measured, which is the tightest headroom in this file and the
 * reason the pin moves rather than the code; 232 is measured x 1.05.
 *
 * Bumped 232 → 244 by the fish-audio visibility fix: `fish-audio/voice-clone.ts`
 * gained the check that warns an explicit `visibility: "public"` is downgraded
 * to private, and its cover-image check became a warning whose message says
 * why. 230.7 → 232.4 measured, most of it the provenance those checks carry
 * (JSDoc survives into dist). Measured on macOS; the JS figures in this file
 * have proven platform-stable, so confirm against the Linux run. 244 is
 * measured x 1.05.
 */
const VOICE_CLONE_PACK_BUDGET_KIB = 244;

/**
 * `unmodel/voice-design`'s budget: the kernel plus four design providers.
 * Measured 179.1 KiB at landing. `inworld/audio-bytes.ts` rides in through
 * `inworld/voice-clone.ts` (the design adapter shares its language checks
 * and lang-code enum) — a leaf, not the STT validator it replaced; see the
 * voice-clone accounting above.
 *
 * Bumped 190 → 200 by the `sts` category: `core/unified/canonical-keys.ts`
 * gained a fifth-and-a-half list and `core/unified/kernel.ts` a fourteenth
 * `Set`, and both are in EVERY media pack's graph. This pack had 0.4 KiB of
 * headroom before that (189.6 measured at cb314cb, 190.4 after) — the tightest
 * in the file, and the reason the pin moves rather than the code. 200 is
 * measured x 1.05, the same slack `VOICE_CLONE_PACK_BUDGET_KIB` carries.
 */
const VOICE_DESIGN_PACK_BUDGET_KIB = 200;

/**
 * `unmodel/tts`'s budget: the kernel plus fourteen TTS providers — each
 * one's validator, zod schema, constraint table and hand-written catalog.
 *
 * 371 KiB measured, pinned at 400 with the same ~10% headroom as everything
 * above. It is roughly twice what a "150–200 KiB" back-of-envelope suggested,
 * and the reason is worth writing down rather than rounding away: the fourteen
 * speech endpoints are validator-heavy rather than catalog-heavy (Deepgram
 * alone carries 102 Aura voices as catalog rows, and OpenAI's speech
 * constraints ride in the same 617-line table as its images and chat ones), so
 * the weight is code, not data. A caller who wants two providers builds their
 * own pack with `createTts([…])` and pays 40–60 KiB.
 *
 * **Why it moved from 360.** Nothing joined this graph: `core/unified/derive.ts`
 * grew by ~9 KiB when the transcribe wave added `resolveAudioInput`,
 * `resolveDiarization`, `toTimestampGranularity` and `toMilliseconds`, and every
 * pack pays for that module whole because it is emitted as one shared chunk.
 * Splitting `derive.ts` per category would buy those 9 KiB back and cost the
 * property its own header argues for — one file, one set of rules for what
 * "approximately" means, one test suite over all of them — so the number moves
 * instead. Every other pack moved by the same ~9 KiB and stayed inside its
 * headroom; this one was already at 98% of its budget.
 *
 * **Why it moved from 400.** The per-model wave: fourteen `modelParams` tables
 * joined this graph — 403 KiB measured, up 27 from 377. About a third of that
 * is the tables themselves (codec sets, language lists and ~110 `EXTRA`
 * witnesses, each of which is one object key holding `undefined` at run time)
 * and the rest is the prose that argues for them, which these bundles are
 * measured *unminified* and therefore pay for. Both halves are load-bearing:
 * the tables are read by the caller's types, by `applyExtras` and by
 * `test/unified/tts-presets.test.ts`, and a table whose per-model
 * distinctions are not explained is a table nobody can audit against the wire.
 * Pinned at 430, which keeps the ~6% headroom the 400 had.
 *
 * **Bumped 430 → 500 when Gemini joined**, and the investigation this file's
 * header demands was run rather than skipped: 467.4 KiB measured, up 55 from
 * 412, and every one of those KiB is named below. Seven modules joined this
 * graph, all of them google's own, **none of them a catalog** — the zero-catalog
 * assertion below still holds, which is the thing that would actually have been
 * expensive:
 *
 * | module | what it is |
 * |---|---|
 * | `google/unified-tts.ts` | the adapter: the FORMAT spec, the 30-voice / 78-language rows, the speed gap |
 * | `google/tts.ts` | the `google.tts` validator this pack now ends in |
 * | `google/tts-checks.ts` | the shared speech battery it calls |
 * | `google/tts-constraints.ts` | the 78-language table and the audio-format maps — import-free, which is *why* no catalog came with them |
 * | `google/tts-models.ts` | the three hand rows (a generated catalog here would have cost ~90 KiB) |
 * | `google/wire.ts` | reached for `GEMINI_TTS_VOICES`, which is where `voiceName` is typed from |
 * | `google/model-path.ts` | six lines: `models/{id}:{method}` |
 *
 * `wire.ts` is the one that looks like a leak and is not: a wire leaf may not
 * import a constraints module, so the 30 preset voice names live there and both
 * the wire check and this adapter read the same array. Its zod schema constants
 * are dead code in this entry and stay as a ~1.6 KiB remnant, which was the
 * accepted price of not declaring the voices twice.
 *
 * **Bumped 500 → 515 by the values entries**, and the investigation this
 * file's header demands was run rather than skipped: **no module joined this
 * graph that was not already in it as bytes**. 467.4 → 481.3 KiB, +13.9 across 15 adapter leaves.
 * `unmodel/<provider>/values` publishes the per-model tables, so those tables
 * moved out of the adapters into import-free `<category>-params.ts` leaves —
 * without that split, importing one voice list cost 30–82 KiB of validator
 * (measured; see `test/values-entries.test.ts`). Splitting a module is not free
 * in an unminified ESM build: each leaf costs its own doc header and the
 * export/import plumbing rolldown emits for a const that now crosses a module
 * boundary instead of being inlined. Measured at **~0.65 KiB per leaf**, in the
 * one pack small enough to account for line by line: music's
 * `elevenlabs/unified-music.ts` went 4.2 → 2.6 KiB with a 2.3 KiB
 * `music-params.ts` beside it (+0.7), stability's 3.4 → 2.4 with 1.6 (+0.6),
 * and `core/unified/canonical-keys.ts` — the params vocabulary, moved out of
 * `kernel.ts` so `unmodel/values` could publish it without the kernel's chunk —
 * is +0.1 net against the kernel's own shrink.
 *
 * **Bumped 850 → 940 at the 2026-11-12 model wave**: 852.2 KiB measured when
 * breezeblue's multilingual arm landed on top of the wave's other TTS rows
 * (stepfun StepAudio 3, the Gemini 3.8 TTS hand rows, alibaba's retirements
 * and re-routing). Rows and their per-model gates, no new edge into the pack.
 * **Bumped 850 → 980 by revana**, measured 889.0 KiB (macOS), up from 825.0, of
 * which the new provider is 62.1 — read off the `//#region
 * src/providers/revana/*` blocks in this pack's own chunks. Four models, and
 * the speech slice itself is small: the adapter (3.5), its generated rows with
 * each model's voice ids and languages (3.5), and the speech catalog, shape
 * and price tables (5.6 together). The rest is what every revana address
 * carries because all of them are ONE route: the shared check battery
 * (`checks.ts`, 27.1), the id lists (6.5), and 15.0 of estimate, schema, route
 * and address derivations.
 *
 * The pin had 3% of headroom left before this wave (825.0 against 850), so 980
 * is the measurement x 1.1 restored rather than the delta added on.
 *
 * **Bumped to 1115 where the two land together** (2026-11-13 merge): 1014.2 KiB
 * measured on macOS with revana's speech slice on top of the model wave's rows
 * — both causes above, in one tree. 1115 is that × 1.1.
 */
const TTS_PACK_BUDGET_KIB = 1250;

/**
 * `unmodel/image`'s budget: the kernel plus fifteen text-to-image providers —
 * each one's validator, zod schema, constraint table and catalog.
 *
 * 747 KiB measured, pinned at 790. It is twice the speech pack, and the reason
 * is structural rather than careless: the image providers carry *size* tables
 * (per-model pixel grids, resolution enums, 69-value size lists, style
 * vocabularies) on top of the usual deny rules, several of them serve two
 * generation routes from one adapter, and two of them key off a generated
 * catalog rather than a hand-written one (see `IMAGE_PACK_CATALOGS`). A caller
 * who wants two providers builds their own pack with `createImage([…])` and pays
 * 40–80 KiB.
 *
 * **Bumped 740 → 790 for the per-model tables.** The measurement moved 697 →
 * 747 when every adapter gained a `modelParams` table: the `size` preset lists
 * are real strings and have to exist at run time, because the same array that
 * types `size` is the one `test/unified/image-presets.test.ts` compiles
 * exhaustively — a preset an editor suggests is only worth suggesting if it is
 * provably one the provider accepts, and a type alone cannot be swept. The
 * extras cost almost nothing beside them: each is one key whose value is a
 * `never` witness that minifies to a shared identifier.
 *
 * The headroom is the tightest in this file — ~6% rather than ~10% — and the
 * reason is worth writing down rather than fixing with a bigger number: the
 * measurement rose from 670 to 697 across the transcribe and image-edit waves
 * without a single module joining this graph, because `core/unified/derive.ts`
 * is one shared chunk that every pack pays for whole and it grew by ~14 KiB of
 * new derivations. Splitting it per category would buy those back and cost the
 * property its own header argues for — one file, one set of rules for what
 * "approximately" means, one test suite over all of them. If this one fails,
 * check `sourceModulesOf` for a *new provider* before touching the number.
 *
 * **Bumped 790 → 820 by the values entries**, and the investigation this
 * file's header demands was run rather than skipped: **no module joined this
 * graph that was not already in it as bytes**. 765.4 → 780.5 KiB, +15.1 across 21 adapter leaves.
 * `unmodel/<provider>/values` publishes the per-model tables, so those tables
 * moved out of the adapters into import-free `<category>-params.ts` leaves —
 * without that split, importing one voice list cost 30–82 KiB of validator
 * (measured; see `test/values-entries.test.ts`). Splitting a module is not free
 * in an unminified ESM build: each leaf costs its own doc header and the
 * export/import plumbing rolldown emits for a const that now crosses a module
 * boundary instead of being inlined. Measured at **~0.65 KiB per leaf**, in the
 * one pack small enough to account for line by line: music's
 * `elevenlabs/unified-music.ts` went 4.2 → 2.6 KiB with a 2.3 KiB
 * `music-params.ts` beside it (+0.7), stability's 3.4 → 2.4 with 1.6 (+0.6),
 * and `core/unified/canonical-keys.ts` — the params vocabulary, moved out of
 * `kernel.ts` so `unmodel/values` could publish it without the kernel's chunk —
 * is +0.1 net against the kernel's own shrink.
 *
 * **Bumped 820 → 1050 by fal**, and this one IS a real, large addition to the
 * graph rather than drift — exactly the case this file's header says to
 * investigate rather than wave through. 780.5 → 952.5 KiB, +172 from one
 * provider, and the investigation is short because the bytes are all one kind
 * of thing: fal serves 28 text-to-image endpoints behind a single address, and
 * every one of them ships a generated narrowing row. `image-narrow.gen.ts`
 * (the per-endpoint IR the check battery reads) and `image-params.gen.ts` (the
 * per-endpoint unified row a picker renders) are ~600 and ~550 lines of pure
 * data between them, and `models-image.gen.ts` is 28 catalog rows with their
 * pricing provenance.
 *
 * That is the cost of the thing being bought, not overhead around it: fal
 * roughly doubles this pack's model count on its own. It is also why
 * `createImage([…])` matters more than it did — a caller who wants two
 * providers should not pay for a queue in front of a thousand models. Pinned
 * at 1050, the usual ~10% over the measurement.
 *
 * **Bumped 1160 → 1280 at the 2026-11-12 model wave**: 1163.9 KiB measured
 * when recraft's sixteen rows landed on the wave's other image rows (OpenAI
 * GPT-Image-2.5/2.6, the FLUX.2 [klein] `-finetuned` routes, Seedream 5.5 /
 * 5.0 flash, Leonardo's Elements models). Catalog rows and their per-model
 * gates; no module joined the pack.
 *
 * Runway's text_to_image arms then grew from 9 to 23 (their ratio enums, deny
 * lists and rule tables): 1242.0 measured with everything, under the 1280 pin.
 * **Bumped 1160 → 1305 by revana**, measured 1185.0 KiB (macOS), up from 1087.6,
 * of which the new provider is 95.2 — read off the `//#region
 * src/providers/revana/*` blocks in this pack's own chunks. Thirteen modules,
 * and the split is the video pack's with the picture slice in place of the
 * video one: the shared check battery (`checks.ts`, 27.1 — the SAME module the
 * video pack carries, because every `revana.*` media address is one route), the
 * 59 picture catalog rows (`gen/models-image.gen.ts`, 15.1), their shape rows
 * (12.4) and listed prices (5.5), the 56 unified rows (6.9), the id lists
 * (6.5), and 21.6 across the adapter, the estimate, the shared schema and
 * factory, the route and the adapters' shared derivations.
 *
 * Fifty-six refs for 95 KiB against fal's twenty-eight for 172: Revana's rows
 * narrow one body rather than each carrying a wire interface. 1305 is the
 * measurement x 1.1.
 *
 * **Bumped to 1520 where the two land together** (2026-11-13 merge): 1383.3 KiB
 * measured on macOS with revana's picture slice on top of the model wave's
 * rows and runway's grown arms — both causes above, in one tree. 1520 is
 * that × 1.1.
 *
 * **Bumped 1520 → 1750 by higgsfield**, measured 1587.1 KiB on linux/amd64
 * (oven/bun:1.3.14 in Docker, 2026-11-25; macOS agrees), up from 1400.2, of
 * which the new provider is 182.7 — read off the `//#region
 * src/providers/higgsfield/*` blocks in this pack's own chunks:
 *
 * | module | KiB | what it is |
 * |---|---|---|
 * | `gen/pricing.gen.ts` | 45.1 | the rate table, ALL 111 routes: the estimate reads it by id |
 * | `checks.ts` | 25.5 | the one check battery every `higgsfield.*` address shares (decisions.md §4) |
 * | `gen/endpoints.gen.ts` | 22.9 | every address's id list and documentation URL — the signpost a foreign id gets |
 * | `gen/image-narrow.gen.ts` | 21.0 | what each of the 24 image routes declares |
 * | `gen/models-image.gen.ts` | 20.9 | their catalog rows, reached through the validator's `catalog:` |
 * | `urls.ts` | 9.1 | the submit URL and the upload hint |
 * | `gen/image-params.gen.ts` | 7.4 | the 18 unified rows |
 * | `compile-input.ts` | 7.6 | the three adapters' shared derivations |
 * | `unified-image.ts` | 4.7 | the adapter |
 * | `pricing.ts`, `gen/input-schema.gen.ts`, `submit.ts`, `image.ts`, `addresses.ts`, `character-train-models.ts` | 18.6 | the estimate, the one pipeline schema, the factory, the address |
 *
 * None of the video half is here (asserted below). What IS here beyond the
 * image routes' own rows is the two tables keyed by every route id — the rates
 * and the id lists, 68 KiB between them — because `higgsfield.image` reads
 * both to price a request and to tell a video route's id from an unknown one.
 * 1750 is the measurement × 1.1.
 */
const IMAGE_PACK_BUDGET_KIB = 1750;

/**
 * The two generated catalogs this pack legitimately reaches, and nothing else.
 *
 * Both are load-bearing rather than leaked: `openai/images-models.ts` builds
 * the image catalog by supplementing `src/catalog/openai.gen.ts` (models.dev no
 * longer tracks dall-e), and `google/constraints.ts` — which `google/image.ts`
 * has always imported — reads `src/catalog/google.gen.ts`. A *third* entry here
 * means a provider barrel leaked in, which is the failure this pins.
 */
const IMAGE_PACK_CATALOGS: string[] = ["src/catalog/google.gen.ts", "src/catalog/openai.gen.ts"];

/**
 * `unmodel/video`'s budget: the kernel plus eleven video providers —
 * twenty-two endpoint modules between them, because six of them serve more than
 * one route and Kling alone contributes five.
 *
 * 606 KiB measured, pinned at 670 with the same ~10% headroom as everything
 * above. It sits between the speech and image packs and for the same structural
 * reason the image one is large: video providers carry *size* tables (per-model
 * ratio enums with 30 pixel-pair members, resolution casings, duration × tier
 * matrices) on top of the usual deny rules, and this pack pays for every route
 * of every provider rather than one route each. `createVideo([…])` is the way
 * to pay for two providers instead of ten.
 *
 * **Bumped 610 → 670 with the per-model tables**, and the 35 KiB it cost is the
 * same trade the image pack made: the arrays that *type* `duration`,
 * `resolution` and `aspectRatio` are the arrays
 * `test/unified/video-presets.test.ts` sweeps, so they have to exist at run
 * time. Ten adapters × ~80 models is where it goes, and Runway's 13 shape lists
 * (with their 13-member pixel-pair reductions) and Kling's 15 rows across three
 * route families are the two biggest contributors. The `extras` objects are
 * `undefined`s and cost about what a name list would.
 *
 * **Bumped 670 → 930 by fal**, which is the largest single-provider jump this
 * table has recorded: 646.9 → 844.4 KiB, +198 from ONE adapter. The shape of
 * the spend is the opposite of the other ten providers': fal contributes one
 * adapter, one validator and one union schema, and then thirty endpoints' worth
 * of GENERATED data — the IR the check battery narrows with, the unified rows
 * (each carrying its own duration list, tier map, ratio enum and role→wire
 * map), thirty catalog rows, thirty wire interfaces, and the shared 95-row rate
 * table. This pack roughly doubles its model count to get them.
 *
 * It is also the pack where `createVideo([…])` earns its keep hardest: a caller
 * who wants Sora and Veo now skips 198 KiB of fal by naming two adapters.
 *
 * **Bumped 1040 → 1170 by atlascloud**, measured 1061.7 KiB, of which the new
 * provider is 65.8 — read off the `//#region src/providers/atlascloud/*` blocks
 * in this pack's own chunks rather than estimated. Six modules arrive, and the
 * split is worth recording because it is the opposite shape from fal's:
 *
 * | module | what it is |
 * |---|---|
 * | `constraints.ts` | 23 per-MODEL deny tables and enum rows — Atlas publishes one OpenAPI document per model, so there is no shared body to narrow and no row is shared |
 * | `video.ts` | one validator, one union zod schema over 22 fields, six checks |
 * | `video-params.ts` | 23 unified rows (tiers, shapes, extras) |
 * | `unified-video.ts` | the adapter, plus its 23-row field-name table |
 * | `models.ts` | 23 catalog rows, reached through the validator's `catalog:` |
 * | `urls.ts` | four strings and three functions |
 *
 * fal's +198 was thirty endpoints of GENERATED data behind one adapter and one
 * schema. This +66 is 23 HAND rows across four dialect families that disagree
 * about field names (`ratio` vs `aspect_ratio`, `audio` vs `generate_audio`),
 * about casing (`-SR` at Seedance 2.0, `-sr` at 2.5) and about which of the
 * three routes a family's fields live on. That disagreement IS the weight: it is what the deny tables spell out, and
 * spelling it out is what makes a param from a sibling route an error naming the
 * id to pick instead of a 400 from Atlas.
 *
 * 1170 restores ~10% headroom, the same multiple every row in this file uses.
 *
 * **Bumped 1170 → 1335 at the 2026-11-12 model wave**: 1212.6 KiB measured
 * once runway's 29 models landed (Kling 2.5–4.0, WAN 3.0, H3 Max, Gemini Omni
 * and Grok Imagine Lite arms across `video` / `videoFromImage` /
 * `videoFromVideo`, with their duration/ratio tables) on top of Kling 4.0,
 * MiniMax H3, Vidu Q4, PixVerse v6-max and Atlas's Veo 3.1 rows. Hand rows
 * and their gates; no module joined the pack.
 * **Bumped 1170 → 1305 by revana**, measured 1186.0 KiB (macOS), up from 1066.1,
 * of which the new provider is 117.9 — read off the `//#region
 * src/providers/revana/*` blocks in this pack's own chunks, as above. Thirteen
 * modules arrive, and all but two of them are the WIRE layer the adapter ends
 * in rather than the adapter:
 *
 * | module | KiB | what it is |
 * |---|---|---|
 * | `checks.ts` | 27.1 | the one check battery every `revana.*` media address shares (decisions.md §4) |
 * | `gen/shapes-video.gen.ts` | 19.4 | what each of the 74 video models takes |
 * | `gen/models-video.gen.ts` | 19.0 | their catalog rows, reached through the validator's `catalog:` |
 * | `gen/video-params.gen.ts` | 11.0 | the 69 unified rows |
 * | `gen/prices-video.gen.ts` | 8.2 | the listed rates the estimate reads |
 * | `unified-video.ts` | 7.8 | the adapter |
 * | `gen/ids.gen.ts` | 6.5 | every address's id list — the signpost a foreign id gets |
 * | `pricing.ts`, `generation.ts`, `urls.ts`, `compile-input.ts`, `video.ts`, `addresses.ts` | 19.0 | the estimate, the shared schema and factory, the route, the adapters' shared derivations |
 *
 * The shape is fal's rather than Atlas's — one adapter, one schema, GENERATED
 * rows — at a third of fal's cost per model, because Revana has one body for
 * every model and its rows narrow that body instead of each carrying a wire
 * interface. 1305 is the measurement × 1.1.
 *
 * **Bumped to 1525 where the two land together** (2026-11-13 merge): 1387.4 KiB
 * measured on macOS with revana's video slice on top of the model wave's rows
 * — both causes above, in one tree. 1525 is that × 1.1.
 *
 * **Bumped 1525 → 1890 by higgsfield**, measured 1715.4 KiB on linux/amd64
 * (oven/bun:1.3.14 in Docker, 2026-11-25; macOS agrees), up from 1403.5, of
 * which the new provider is 308.1 — the largest single addition this pack has
 * taken, for the largest roster in it: 86 refs, more than twice fal's.
 *
 * | module | KiB | what it is |
 * |---|---|---|
 * | `gen/models-video.gen.ts` | 73.5 | the 87 catalog rows, each under its price quote |
 * | `gen/video-narrow.gen.ts` | 64.3 | what each of the 87 video routes declares, bounds and demands across fields |
 * | `gen/pricing.gen.ts` | 45.1 | the rate table, all 111 routes |
 * | `gen/video-params.gen.ts` | 32.4 | the 86 unified rows, 65 distinct, their lists hoisted and shared |
 * | `checks.ts` | 25.5 | the shared check battery |
 * | `gen/endpoints.gen.ts` | 22.9 | every address's id list and documentation URL |
 * | `unified-video.ts`, `compile-input.ts` | 16.7 | the adapter and the adapters' shared derivations |
 * | `urls.ts`, `pricing.ts`, `gen/input-schema.gen.ts`, `submit.ts`, `video.ts`, `addresses.ts`, `character-train-models.ts` | 27.7 | the route, the estimate, the one pipeline schema, the factory |
 *
 * 3.6 KiB a ref. The cost is the roster's, and it grows with the weekly
 * refresh by design. None of the image half is here (asserted below). 1890 is
 * the measurement × 1.1.
 *
 * 1911.9 measured, 2026-12-07 (macOS; confirm on Linux CI): native Alibaba
 * HappyWan / HappyWan Prime, ten fal HappyWan routes, five AtlasCloud HappyWan
 * routes, and Revana `wan-4-preview`; 2105 is 1911.9 × 1.1.
 */
const VIDEO_PACK_BUDGET_KIB = 2105;

/**
 * The two generated catalogs this pack legitimately reaches.
 *
 * Both are load-bearing rather than leaked, and both for the same reason as in
 * the image pack: `google/veo-models.ts` supplements `src/catalog/google.gen.ts`
 * (models.dev carries only the veo-3.1 family) and `openai/videos-models.ts`
 * merges the hand-written Sora rows over `src/catalog/openai.gen.ts`. A *third*
 * entry here means a provider barrel leaked in.
 */
const VIDEO_PACK_CATALOGS: string[] = ["src/catalog/google.gen.ts", "src/catalog/openai.gen.ts"];

/** The seventeen providers `unmodel/video`'s ready-made pack is allowed to reach. */
const VIDEO_PACK_PROVIDERS: string[] = [
  "alibaba",
  "atlascloud",
  "black-forest-labs",
  "bytedance",
  "fal",
  "google",
  "higgsfield",
  "kling",
  "lightricks",
  "luma",
  "minimax",
  "openai",
  "pixverse",
  "revana",
  "runway",
  "vidu",
  "xai",
];

/**
 * The sixteen providers `unmodel/image`'s ready-made pack is allowed to reach.
 *
 * google is on this list for its Imagen adapter only: `google/unified.ts`
 * imports `./image` and `./constraints`, never `.`, so the gemini chat codec
 * and the translate layer stay out — which the composition test below is what
 * actually holds down.
 *
 * fal is the sixteenth and the one that moved the budget: it is a queue in
 * front of many vendors rather than a vendor, so it brings 28 endpoints and
 * their generated narrowing rows on its own.
 *
 * revana is the second router, reached through `revana/unified-image.ts` and
 * the picture slice of its generated tables — never the video, speech or music
 * ones the same route also serves (asserted below).
 *
 * higgsfield is the third, reached through `higgsfield/unified-image.ts` and
 * the image half of its generated tables — never the video half, which is
 * several times larger (asserted below).
 */
const IMAGE_PACK_PROVIDERS: string[] = [
  "black-forest-labs",
  "bria",
  "bytedance",
  "fal",
  "google",
  "higgsfield",
  "ideogram",
  "kling",
  "krea",
  "leonardo",
  "luma",
  "openai",
  "recraft",
  "revana",
  "reve",
  "runway",
  "stability",
  "vidu",
  "xai",
];

/**
 * `unmodel/stt`'s budget: the kernel plus eleven STT providers.
 *
 * 360 KiB measured, pinned at 390 with the same ~10% headroom as everything
 * above — within a few KiB of the speech pack, and for the same reason: these
 * are eleven long, check-heavy validators (AssemblyAI's `/v2/transcript` alone
 * carries fifty wire fields and thirteen cross-field rules) over small
 * hand-written catalogs. `createStt([…])` is the way to pay for two
 * providers instead of eleven.
 *
 * **Why it moved from 390.** The per-model wave, and this is the pack it cost
 * the most: 395 KiB measured, up 29 from 366. The reason is the same fact the
 * paragraph above gives — these are the widest wire surfaces in the library, so
 * they are also the widest *extras* tables. AssemblyAI declares 34 keys,
 * Deepgram 29 across 38 generated rows, Speechmatics 19 with per-key nesting;
 * each is one `EXTRA` witness at run time plus the sentence that says which
 * models take it and why. Pinned at 420, keeping the ~6% headroom the 390 had.
 *
 * **Bumped 420 → 520 when Gemini joined**, and this is the one pack where the
 * bump is mostly *data* rather than code: 482.8 KiB measured, up 78 from 404.7.
 * Six google modules joined — `unified-stt.ts`, `stt.ts`, `audio-constraints.ts`,
 * `tts-checks.ts` (for the shared capability triple), `tts-constraints.ts` and
 * `wire.ts` — and with them **`src/catalog/google.gen.ts`**, which is ~55 of the
 * 78 KiB on its own and is now the second entry in {@link STT_PACK_CATALOGS}.
 *
 * That catalog is load-bearing rather than leaked, and the choice behind it was
 * made deliberately: `google.stt`'s Tier-A arms key off the generated flags
 * (`ModelsWhereFalse<GoogleCatalog, …>`), and the thirteen curated ids need no
 * doc correction to any field — so hand rows here would be a *second opinion on
 * generated data*, which is exactly what `google.tts`'s three rows are allowed
 * to be only because they carry a documented correction (32k context against
 * models.dev's 8192). `mistral.gen.ts` is here for the mirror-image reason: it
 * is supplemented, not replaced.
 *
 * **Bumped 715 → 790 at the 2026-11-12 model wave**: 722.4 KiB measured once
 * google's slice landed. google.gen.ts itself shrank (22.4 → 22.1 KB); the
 * growth is code — the import-free `google/thinking-constraints.ts` leaf the
 * shared battery now enforces on `google.stt`, the Gemini 4 rules, and the
 * `gemini-3.5-transcribe` curation.
 */
// The Neon catalog row and shared constraints put the Linux graph above 792 KiB.
const STT_PACK_BUDGET_KIB = 885;

/**
 * The two generated catalogs this pack legitimately reaches, and nothing else.
 *
 * Both are load-bearing rather than leaked:
 *
 * - `mistral/audio-models.ts` supplements `src/catalog/mistral.gen.ts`, which
 *   carries the `voxtral-*-latest` aliases and `voxtral-small-2507` but none of
 *   the transcribe-only dated ids or the per-minute rates;
 * - `google/stt.ts` reads `src/catalog/google.gen.ts` **directly** — the one
 *   endpoint in the audio packs that does. It is the choice the STT budget's
 *   note above argues: thirteen curated ids with nothing to doc-correct, whose
 *   Tier-A arms are keyed off the generated capability flags, so hand rows would
 *   be a second opinion on generated data rather than a correction to it.
 *
 * A *third* entry here means a provider barrel leaked in.
 */
const STT_PACK_CATALOGS: string[] = [
  "src/catalog/google.gen.ts",
  "src/catalog/mistral.gen.ts",
];

/** The thirteen providers `unmodel/stt`'s ready-made pack is allowed to reach. */
const STT_PACK_PROVIDERS: string[] = [
  "assemblyai",
  "cartesia",
  "deepgram",
  "elevenlabs",
  "fal",
  "gladia",
  "google",
  "inworld",
  "mistral",
  "openai",
  "revai",
  "soniox",
  "speechmatics",
];

/**
 * `unmodel/music`'s budget: the kernel plus two providers.
 *
 * 141 KiB measured, pinned at 150 with the same ~10% headroom. The smallest
 * pack in the library by a wide margin — two providers, one route each — and
 * the number is dominated by Stability's shared image/audio module graph and
 * ElevenLabs' 673-line composition-plan schema rather than by catalogs.
 *
 * **Bumped 140 → 150 with the per-model tables**, and not because this pack
 * gained anything of its own: `core/unified/derive.ts` is one shared chunk that
 * every pack pays for whole, and it grew by `parseSizeString`, `applyExtras`
 * and the size-arm of `resolveSizing`. The same ~1 KiB landed on all six packs;
 * this is the only one that was already inside a rounding error of its number.
 *
 * **Bumped 150 → 160 with the type-tightening wave**, and the investigation
 * this file's header demands was run rather than skipped: the pack's module
 * graph is byte-for-byte the same **13 files** it was before (no module joined,
 * nothing re-exported), and the growth is +0.8 KiB inside `core/cost.ts` — the
 * `Minutes` unit brand's three one-line constructors and the paragraph
 * explaining why a bare `number` there was one omitted `/ 60` from a 60x
 * overcharge. Comments ship in an unminified ESM build, so documentation is
 * real bytes here. The same increment landed on the other five packs (image
 * 755.7 → 757.1, video 614.4 → 616.4, speech 409.8 → 412.2, transcribe 401.7 →
 * 404.7 KiB), all of which absorbed it inside their headroom.
 *
 * The reason it failed *here* is that the previous bump's own note was already
 * true again: measured at HEAD, this pack stood at **149.8 KiB against a 150
 * budget** — 99.9% consumed, so any addition to any shared chunk would have
 * tripped it. Restoring ~10% headroom is what a budget with none left needs;
 * the alternative on offer was deleting documentation to buy 0.2 KiB, which
 * would have made the number pass without making the bundle meaningfully
 * smaller.
 *
 * **Bumped 160 → 168 by the values entries**, and the investigation this
 * file's header demands was run rather than skipped: **no module joined this
 * graph that was not already in it as bytes**. 155.1 → 156.8 KiB, +1.7 across 2 adapter leaves.
 * `unmodel/<provider>/values` publishes the per-model tables, so those tables
 * moved out of the adapters into import-free `<category>-params.ts` leaves —
 * without that split, importing one voice list cost 30–82 KiB of validator
 * (measured; see `test/values-entries.test.ts`). Splitting a module is not free
 * in an unminified ESM build: each leaf costs its own doc header and the
 * export/import plumbing rolldown emits for a const that now crosses a module
 * boundary instead of being inlined. Measured at **~0.65 KiB per leaf**, in the
 * one pack small enough to account for line by line: music's
 * `elevenlabs/unified-music.ts` went 4.2 → 2.6 KiB with a 2.3 KiB
 * `music-params.ts` beside it (+0.7), stability's 3.4 → 2.4 with 1.6 (+0.6),
 * and `core/unified/canonical-keys.ts` — the params vocabulary, moved out of
 * `kernel.ts` so `unmodel/values` could publish it without the kernel's chunk —
 * is +0.1 net against the kernel's own shrink.
 *
 * **Bumped 400 → 440 by the v0.3.x fal wave**, and the investigation this
 * file's header demands was run rather than skipped — in isolation, against a
 * scratch build of HEAD with ONLY the fal changes applied, so the number is
 * this workstream's and nobody else's: **376.9 → 401.8 KiB, +24.9**. No module
 * joined the graph. Two causes, both prose rather than logic:
 *
 * - **~16 KiB of it is `FAL_EXCLUDED`**, the `excluded.endpoints` block of
 *   `data/fal/curation.json` emitted into `gen/endpoints.gen.ts` and read by
 *   `checks.ts`, which every fal verb already imports. It grew from 9 recorded
 *   ids to 66 in this wave (the background-removal, `image-editing/*` and
 *   ffmpeg/workflow families, plus the delisted Topaz pair), and the reasons
 *   ARE the feature: an adopter who names a deliberately-unserved id used to
 *   get a bare `unknown_model` that reads as catalog lag. Comments and prose
 *   ship as real bytes in an unminified ESM build, which is the same accounting
 *   the type-tightening bump above did.
 * - **the rest is the six curated endpoints** landing in the shared fal chunks
 *   this pack pays for whole — `endpoints.gen.ts`'s id lists and doc URLs,
 *   `pricing.gen.ts`'s six new rate tables, `shared.gen.ts`'s new $ref
 *   components. `unmodel/music` reaches none of those endpoints; it pays for
 *   them because they are in modules its own fal half imports.
 *
 * It failed here and nowhere else for the reason the 150 → 160 bump records:
 * this pack had 5.8% headroom where the other five fal packs had ten or more,
 * so a shared-chunk increment landed on all of them and only this one noticed.
 * Restoring the ~10% (401.8 × 1.1 ≈ 442, pinned at 440) is what the convention
 * asks; the alternative was deleting recorded reasons to buy bytes, which is
 * the thing this wave exists to stop doing.
 *
 * **Bumped 440 → 525 by revana**, measured 477.5 KiB (macOS), up from 423.0, of
 * which the new provider is 52.5 — read off the `//#region
 * src/providers/revana/*` blocks in this pack's own chunks. ONE model
 * (`suno-v6`), and its own slice is 5.7: the adapter (2.4), the address (1.2),
 * its generated row (0.9) and the music catalog, shape and price tables (1.2
 * together). The other 46.8 is what every revana address carries because all
 * of them are ONE route: the shared check battery (`checks.ts`, 27.1), the id
 * lists for every kind (6.5), and 13.1 of estimate, schema, route and address
 * derivations. That floor is the number to weigh at revana, not this pack's
 * share of it: it is paid once per pack however many models the pack reaches.
 * 525 is the measurement x 1.1.
 */
const MUSIC_PACK_BUDGET_KIB = 580;

/**
 * `unmodel/sfx`'s budget: the kernel plus two providers, one route each.
 *
 * **327.6 KiB measured on macOS at landing, pinned at 360** — the ~10%
 * convention this file uses everywhere. It is the SMALLEST ready-made pack in
 * the library, below `unmodel/3d` (378.5) and `unmodel/upscale` (368.7), and
 * the reason is structural rather than lucky: four canonical words, one
 * narrowed field, no sizing arms, no voice catalogs and no language tables. The
 * number is dominated by the shared kernel, `core/unified/derive.ts` and the
 * fal chunks (`endpoints.gen.ts`, `pricing.gen.ts`, `shared.gen.ts`) that every
 * fal-touching pack pays for whole.
 *
 * The ElevenLabs half is unusually cheap for this provider — `sound-effects.ts`
 * is a five-field body against `music.ts`'s 673-line composition-plan schema —
 * which is most of why this pack lands 85 KiB under its music sibling while
 * reaching the same two of that pack's five providers.
 *
 * **Flagged for CI confirmation.** JS budgets in this file have proven
 * platform-stable (upscale and 3d both run ~1.7% under their pins on Linux and
 * macOS alike), so 360 should hold; the declaration budget below is the one
 * with a recorded platform artefact.
 *
 * 364.9 measured, 2026-12-07 (macOS; confirm on Linux CI): fal's shared
 * endpoint and pricing tables grew by ten HappyWan rows (+7.5 KiB across fal
 * media packs); 402 is 364.9 × 1.1.
 */
const SFX_PACK_BUDGET_KIB = 402;

/** The two providers `unmodel/sfx`'s ready-made pack is allowed to reach. */
const SFX_PACK_PROVIDERS: string[] = ["elevenlabs", "fal"];

/**
 * `unmodel/sts`'s budget: the kernel plus two providers, one route each — and
 * the SMALLEST ready-made pack in the library.
 *
 * **184.8 KiB measured on macOS at landing, pinned at 205** — the ~10%
 * convention this file uses everywhere, rounded up. It lands below
 * `unmodel/voice-design` (190.4) and well below the previous floor,
 * `unmodel/sfx` (328.4), and the reason is structural rather than lucky: five
 * canonical words, one narrowed field, no fal graph at all (fal has no
 * voice-conversion endpoint, so this is the only audio pack that pays nothing
 * for `endpoints.gen.ts`, `pricing.gen.ts` and `shared.gen.ts`), and two wire
 * validators that are a six-field body and a six-field form between them.
 *
 * The ElevenLabs half is unusually cheap for this provider: `sts.ts` reuses
 * `tts.ts`'s 27-value `output_format` enum and its `ElevenlabsVoiceSettings`
 * rather than declaring its own, so the pack carries `tts.ts` — which is most
 * of the 184.8 — and nothing else of the provider's five other routes.
 *
 * **Flagged for CI confirmation.** JS budgets in this file have proven
 * platform-stable (upscale and 3d both run ~1.7% under their pins on Linux and
 * macOS alike), so 205 should hold; if the Linux figure comes in above it,
 * re-pin from that number and say so here, per the Linux-figure rule in
 * CLAUDE.md.
 */
const STS_PACK_BUDGET_KIB = 205;

/** The two providers `unmodel/sts`'s ready-made pack is allowed to reach. */
const STS_PACK_PROVIDERS: string[] = ["elevenlabs", "hume"];

/** The six providers `unmodel/music`'s ready-made pack is allowed to reach. */
const MUSIC_PACK_PROVIDERS: string[] = [
  "elevenlabs",
  "fal",
  "google",
  "mureka",
  "revana",
  "stability",
];

/** The twenty-one providers `unmodel/tts`'s ready-made pack is allowed to reach. */
const TTS_PACK_PROVIDERS: string[] = [
  "alibaba",
  "breezeblue",
  "bytedance",
  "cartesia",
  "deepgram",
  "elevenlabs",
  "fal",
  "fish-audio",
  "google",
  "hume",
  "inworld",
  "lmnt",
  "minimax",
  "murf",
  "openai",
  "resemble",
  "revana",
  "rime",
  "smallest-ai",
  "speechify",
  "stepfun",
];

/**
 * `unmodel/image-edit`'s budget: the kernel plus four image-to-image providers.
 *
 * 267 KiB measured, pinned at 295 with the same ~10% headroom as everything
 * above. Larger than the music pack and smaller than every other one, which is
 * what four providers should cost — and the number is dominated by three
 * providers' *editing* modules being long, check-heavy validators that also
 * carry their generation neighbours' vocabularies (Recraft's 900-line style
 * tables, Ideogram's 69-value resolution list, OpenAI's per-model media rules).
 * `createImageEdit([…])` is the way to pay for two providers instead of four.
 *
 * **Bumped 275 → 295 for the per-model tables**, the same ~17 KiB of `size`
 * preset lists the image pack pays for and for the same reason: the array that
 * types `size` is the array `test/unified/image-presets.test.ts` sweeps, so it
 * has to exist at run time. OpenAI's lists are shared with the generations
 * route through `openai/images-shared.ts` — deliberately, and pinned by the
 * composition assertion below: reaching them through `openai/image.ts` instead
 * would drag that endpoint's validator, schema and catalog into this pack.
 *
 * **Bumped 295 → 310 by the values entries**, and the investigation this
 * file's header demands was run rather than skipped: **no module joined this
 * graph that was not already in it as bytes**. 281.4 → 287.2 KiB, +5.8 across 8 adapter leaves.
 * `unmodel/<provider>/values` publishes the per-model tables, so those tables
 * moved out of the adapters into import-free `<category>-params.ts` leaves —
 * without that split, importing one voice list cost 30–82 KiB of validator
 * (measured; see `test/values-entries.test.ts`). Splitting a module is not free
 * in an unminified ESM build: each leaf costs its own doc header and the
 * export/import plumbing rolldown emits for a const that now crosses a module
 * boundary instead of being inlined. Measured at **~0.65 KiB per leaf**, in the
 * one pack small enough to account for line by line: music's
 * `elevenlabs/unified-music.ts` went 4.2 → 2.6 KiB with a 2.3 KiB
 * `music-params.ts` beside it (+0.7), stability's 3.4 → 2.4 with 1.6 (+0.6),
 * and `core/unified/canonical-keys.ts` — the params vocabulary, moved out of
 * `kernel.ts` so `unmodel/values` could publish it without the kernel's chunk —
 * is +0.1 net against the kernel's own shrink.
 *
 * **Bumped 310 → 470 by fal**, for the same reason and in the same shape as
 * the image pack: 287.2 → 425.9 KiB, +139 from one provider serving 17 editing
 * endpoints behind a single address. The bytes are the generated per-endpoint
 * rows — the IR the check battery narrows with, the unified rows a picker
 * renders, and 17 catalog rows — and this pack more than triples its model
 * count to get them. Pinned at 470, the usual ~10% over the measurement.
 *
 * 546.7 measured, 2026-11-12: six GPT-Image-2.5 / 2.6 Sunburst-Flare arms,
 * constraint rows, hand catalog rows and the gif/svg/markup pairing checks on
 * `openai.imageEdit`. Pinned at 600, ~10% over.
 *
 * Then the black-forest-labs FLUX.2 [klein] `-finetuned` catalog rows and deny
 * entries, reached through the shared BFL models/image chunk: 551.5 measured
 * with both, still under the 600 pin.
 *
 * Recraft's 16 new catalog rows (V4.1 Flash, V4 Styles, the `_raster`
 * aliases) and 7 alias edit rows add to it, still under the 600 pin.
 * **Bumped 530 → 685 by revana**, measured 621.1 KiB (macOS), up from 526.5,
 * of which the new provider is 92.0 — read off the `//#region
 * src/providers/revana/*` blocks in this pack's own chunks. It is very nearly
 * the image pack's addition (95.2), and for a reason that is a property of the
 * WIRE rather than of this adapter: `revana.imageEdit` is a narrower VIEW of
 * `revana.image` over the same route (decisions.md §4), so it carries the same
 * check battery (27.1) and the same picture slice — all 59 catalog rows
 * (15.1), their shape rows (12.4) and listed prices (5.5) — to serve the 46 of
 * them that edit. What is this pack's own is the 46 unified rows (4.4) and the
 * adapter (3.0).
 *
 * Forty-six refs join for those 92 KiB, more than the other five providers
 * serve between them. 685 is the measurement x 1.1.
 *
 * **Bumped to 755 where the two land together** (2026-11-13 merge): 684.3 KiB
 * measured on macOS — revana's picture slice on top of the wave's GPT-Image,
 * FLUX.2 and Recraft rows, 0.7 KiB under revana's own pin. 755 is that × 1.1.
 *
 * **Bumped 755 → 850 by photoroom**: 771.3 KiB measured, 2026-11-25, identical
 * on macOS and on linux/amd64 Docker (oven/bun:1.3.14), up from
 * 700.8. The new provider is 68.1 of it, read off the `//#region
 * src/providers/photoroom/*` blocks in this pack's own chunks, and one ref
 * joins for them — the most expensive ref in the pack, for a reason that is a
 * property of the ROUTE: `photoroom/edit-with-ai` is one mode of a
 * forty-feature form, and the adapter ends in that route's whole validator.
 * So the pack carries `image-edit.ts` with its eleven cross-field checks
 * (25.0), the generated field table as data (12.6) and as zod leaves (12.6),
 * the non-`ZodObject` wrapper that routes a key to its leaf (5.1), the feature
 * headers and limits (5.1), the three-row catalog (1.8) — and, of its own, the
 * adapter (5.5) and its params leaf (0.4). No generation module and no second
 * catalog joined; the composition assertions below still hold. 850 is the
 * measurement × 1.1.
 *
 * **Bumped 850 → 900 for `operation: "removeBackground"`**: 814.6 KiB measured,
 * 2026-11-25, identical on macOS and on linux/amd64 Docker builds
 * (oven/bun:1.3.14), up 43.3 from 771.3. Read off the `//#region` blocks:
 * Stability is 23.8 of it — `image-edit.ts` (10.5: one module holds all six
 * edit validators, and the pack calls one), its hand catalog (7.3), the adapter
 * (4.2), the shared enums on `constraints.ts` (1.1) and the params leaf (0.7).
 * Photoroom's second route is 12.4 — `/v1/segment`'s validator (5.1), its
 * generated zod leaves (1.0), and the adapter and params leaf growing to serve
 * two operations (4.2 + 2.1). The rest is `core/unified/image-edit-
 * operations.ts` (2.2, in this pack's graph and no other's), the pack module's
 * own header (1.3), and 1.2 of reworded exclusion reasons and notes at fal and
 * recraft. No generation module and no second catalog joined: Stability's
 * `image.ts` stays out, which the composition test below pins. 900 is the
 * measurement × 1.1.
 *
 * **Bumped 900 → 1100 by higgsfield**, measured 997.7 KiB on linux/amd64
 * (oven/bun:1.3.14 in Docker, 2026-11-25; macOS agrees), up from 814.6, of
 * which the new provider is 179.0. It is the image pack's addition (182.7)
 * less 3.7, and for revana's reason: `higgsfield.imageEdit` is a narrower VIEW
 * of `higgsfield.image` over the same routes (decisions.md §4), so it carries
 * the same check battery, the same two all-route tables and all 24 image
 * routes' catalog and shape rows to serve the 10 of them that edit. What is
 * this pack's own is the 10 unified rows (4.7), the adapter (3.9) and the view
 * (1.7). A private copy of ten routes' rows would be about 24 KiB smaller and
 * would be a second set of tables for one set of routes. 1100 is the
 * measurement × 1.1.
 */
const IMAGE_EDIT_PACK_BUDGET_KIB = 1100;

/**
 * The one generated catalog this pack legitimately reaches.
 *
 * Load-bearing rather than leaked, and for the same reason as in the image
 * pack: `openai/images-models.ts` builds the image catalog by supplementing
 * `src/catalog/openai.gen.ts`. A *second* entry here means a provider barrel
 * leaked in.
 */
const IMAGE_EDIT_PACK_CATALOGS: string[] = ["src/catalog/openai.gen.ts"];

/**
 * Higgsfield's generated tables, by the output type they describe. One URL
 * template serves both, so the split between `unmodel/image` (and
 * `unmodel/image-edit`, a view over the image routes) and `unmodel/video` is
 * these two lists and nothing finer: a pack carries its own half and none of
 * the other. Wire files are type-only and are not in a pack's module graph.
 */
const HIGGSFIELD_IMAGE_HALF: readonly string[] = [
  "image.ts",
  "image-edit.ts",
  "unified-image.ts",
  "unified-image-edit.ts",
  "gen/models-image.gen.ts",
  "gen/image-narrow.gen.ts",
  "gen/image-params.gen.ts",
  "gen/image-edit-params.gen.ts",
];
const HIGGSFIELD_VIDEO_HALF: readonly string[] = [
  "video.ts",
  "unified-video.ts",
  "gen/models-video.gen.ts",
  "gen/video-narrow.gen.ts",
  "gen/video-params.gen.ts",
];

/** The nine providers `unmodel/image-edit`'s ready-made pack is allowed to reach. */
const IMAGE_EDIT_PACK_PROVIDERS: string[] = [
  "black-forest-labs",
  "fal",
  "higgsfield",
  "ideogram",
  "openai",
  "photoroom",
  "recraft",
  "revana",
  "stability",
];

/**
 * `unmodel/lipsync`'s budget: the kernel plus ONE provider serving eight
 * endpoints. Measured 222.9 KiB at landing, pinned at 245 with the usual ~10%.
 *
 * The number is the interesting part, because it is nothing like the ~120 the
 * plan guessed, and the gap is not fal's fault. **Two hundred of those
 * kilobytes are the shared floor every media pack pays** — `core/pipeline.ts`
 * with its four-layer engine, `core/request.ts`, `core/tokens.ts`,
 * `core/issue-sink.ts`, the kernel and `core/unified/derive.ts` — and they are
 * there whether a pack has one provider or fifteen. What the fal half actually
 * costs is small and countable: the union schema, the eight-row IR, the eight
 * unified rows, eight catalog rows, the queue URL helpers, and
 * `gen/pricing.gen.ts`.
 *
 * `gen/pricing.gen.ts` is the one line item worth naming, because it is
 * shared across all TEN fal verbs rather than scoped to this one: every
 * curated endpoint's rate lives in a single generated table, so this pack
 * carries the whole roster's rows to use 8. Splitting it per verb was
 * considered and refused for the reason its own header gives — a price is a
 * fact about an ENDPOINT, and ten copies of the same lookup is a worse trade
 * than a few kilobytes. Revisit if the roster passes ~200 endpoints.
 *
 * **Bumped 245 → 275 by wave 1d**, and the investigation this file's header
 * demands was run rather than skipped: measured 246.3 KiB, +23.4 on the wave,
 * and this pack gained NOT ONE module of its own. Every byte is the two tables
 * fal shares across its ten verbs growing with the roster —
 * `gen/pricing.gen.ts` from 95 rates to 140, and `gen/endpoints.gen.ts`, whose
 * `FAL_DOC_URLS` every adapter reads to cite a source in its refusals, from 95
 * ids to 140. That is the cost of the shared-table trade stated as a number
 * rather than a hope, and it is the figure to weigh when the roster next grows:
 * ~0.5 KiB per curated endpoint, paid by all ten packs.
 *
 * **Bumped 275 → 350 by the sync. wave**, measured 318.0 KiB, +71.7 — and this
 * time the pack DID gain modules of its own, which is what a second provider
 * is. The sync. half is five files (`unified-lipsync.ts`, `lipsync-params.ts`,
 * `lipsync.ts`, `shared.ts`, `models.ts`) and the largest single item in it is
 * `shared.ts`, which carries a 62-code error catalog and a 93-language dubbing
 * enum as `as const` arrays. Both are DATA a client needs — branching on an
 * error code is the documented way to handle a failure at sync. — and both are
 * published through `unmodel/sync/values` for exactly that. The alternative
 * (typing them and shipping no runtime list) was rejected for the reason
 * `values-entries.test.ts` exists.
 */
// **Bumped 350 → 445 by the natives wave**, measured 395.2 KiB, +77. The two
// halves added are a native provider apiece: VEED brings one validator, one
// zod schema and a row with NOTHING on it; HeyGen brings two validators, a
// schema with five nested objects (background, caption, watermark,
// voice_settings, engine) and two rows of a dozen extras each. HeyGen is most
// of the delta and the schema is most of HeyGen — which is the shape of the
// thing this pack is for.
//
// **Bumped 445 → 490 at the 2026-11-12 model wave**, 445.8 KiB measured: sync's
// error catalog (62 → 135 codes) and dubbing enum (93 → 110) — the same DATA
// described above — on top of heygen's and veed's corrections. No new module.
//
// **Bumped 445 → 585 by revana**, measured 528.8 KiB (macOS), up from 426.1, of
// which the new provider is 100.3 — read off the `//#region
// src/providers/revana/*` blocks in this pack's own chunks. ONE model
// (`bytedance-lipsync`) for a hundred kilobytes, and none of it is the adapter
// (1.6 KiB) or its row (0.6): `revana.lipsync` is a narrower VIEW of
// `revana.video` over the one route Revana serves every media model from
// (decisions.md §4), so it carries the check battery every revana address
// shares (`checks.ts`, 27.1) and the WHOLE video slice — its catalog rows
// (19.0), their shape rows (19.4) and listed prices (8.2) — plus the id lists
// (6.5) and 18.4 of estimate, schema, route and shared derivations. 585 is the
// measurement x 1.1.
//
// **Bumped to 635 where the two land together** (2026-11-13 merge): 574.8 KiB
// measured on macOS — revana's video slice on top of sync's grown catalogs.
// 635 is that x 1.1.
const LIPSYNC_PACK_BUDGET_KIB = 635;

/** The five providers `unmodel/lipsync`'s ready-made pack is allowed to reach. */
const LIPSYNC_PACK_PROVIDERS: string[] = ["fal", "heygen", "revana", "sync", "veed"];

/**
 * `unmodel/avatar`'s budget: the same shape as its lipsync twin, 4.7 KiB
 * heavier. Measured 227.6 KiB at landing, pinned at 250.
 *
 * The difference between the two packs is exactly what the categories differ
 * by: avatar's eight endpoints publish more parameters (OmniHuman's mask and
 * turbo switches, LongCat's ten knobs, and the two 28-value performer enums at
 * VEED and Argil), so its generated wire types and IR rows are longer. Nothing
 * structural: both reach one provider, neither reaches a catalog, and both pay
 * the same ~200 KiB kernel floor. That the two numbers are within 2% of each
 * other is the assertion worth reading — a pack that drifted away from its
 * twin would have acquired something, and this is where it would show.
 *
 * **Bumped 280 → 345 by the sync. wave**, measured 312.5 KiB. It stays within
 * 2% of its lipsync twin, which is the assertion above and is now a stronger
 * one: the two packs reach the SAME two providers, and at sync. they reach the
 * same `shared.ts` and the same `models.ts` — so the 5.5 KiB between them is
 * one adapter leaf and one params leaf apiece, exactly as it should be. If the
 * avatar pack ever picked up sync.'s lipsync rows, this is the number that
 * would move.
 */
// **Bumped 345 → 445 by the natives wave**, measured 396.4 KiB. It stays
// within 2% of its lipsync twin, which is the assertion above and is now the
// strongest version of it there has been: the two packs reach the SAME FOUR
// providers, and at three of them they reach the same `shared.ts` and the same
// `models.ts`. The 1.2 KiB between them is one adapter leaf and one params
// leaf apiece. If the avatar pack ever picked up HeyGen's lipsync rows, this
// is the number that would move.
//
// **Bumped 445 → 490 by the sync. review fixes**, 446.3 KiB measured (441.8
// before; the lipsync twin 456.4 against its own 490): sync.'s `shared.ts`,
// which both packs reach, gained the input ceiling, the react-1 gate lists and
// the `Idempotency-Key` constants. No new module.
//
// **Bumped 445 → 585 by revana**, measured 531.2 KiB (macOS), up from 427.5, of
// which the new provider is 101.2. It stays within 2% of its lipsync twin and
// for the reason it always has, one step further: the two packs now reach the
// SAME FIVE providers, and at revana they reach the same view of the same video
// slice — `checks.ts` (27.1), the video catalog rows (19.0), their shapes
// (19.4) and prices (8.2). The 0.9 KiB between the two revana halves is one
// adapter leaf (2.2 against 1.6), one address (1.4 against 1.3) and one
// generated row table (0.8 against 0.6) apiece: four performance models here,
// one there.
//
// **Bumped to 625 where the two land together** (2026-11-13 merge): 565.8 KiB
// measured on macOS — revana's video slice on top of sync's review fixes;
// still within 2% of the lipsync twin (574.8). 625 is that x 1.1.
const AVATAR_PACK_BUDGET_KIB = 625;

/** The five providers `unmodel/avatar`'s ready-made pack is allowed to reach. */
const AVATAR_PACK_PROVIDERS: string[] = ["fal", "heygen", "revana", "sync", "veed"];

/**
 * `unmodel/upscale`'s budget: the third one-provider pack, and the heaviest of
 * the three. Measured 265.0 KiB at landing, pinned at 295 with the usual ~10%.
 *
 * ~19 KiB above its lipsync twin, and the difference is exactly what the
 * category is: ten endpoints rather than eight, across two media, and the
 * Topaz rows alone publish thirteen and seventeen parameters each (face
 * enhancement, subject detection, denoise, sharpen, texture, detail, and a
 * twenty-one-member network enum at the video arm). Nothing structural — one
 * provider, one adapter leaf, no catalog, and the same ~200 KiB kernel floor
 * every media pack pays.
 *
 * **Bumped 295 → 375 by the Topaz wave**, measured 337.0 KiB, +72.0. The Topaz
 * half is fifteen unified rows across two routes, and the rows are the cost:
 * every one of them carries the whole per-model settings table that Topaz's own
 * OpenAPI document does NOT contain (`additionalProperties: { type: string }`
 * is all the spec says), hand-transcribed from fifteen model pages. That
 * transcription is the entire reason to have a native Topaz provider rather
 * than only fal's resale of three of its endpoints, so the kilobytes are the
 * feature.
 *
 * **Bumped 375 → 415 at the 2026-11 Topaz review fixes**, measured 378.2 KiB
 * on macOS against 374.7 before them, which had left 0.3 KiB of headroom. The
 * +3.5 is provenance: a dated page quote beside every megapixel ceiling and
 * every generative settings row, the `Recover 3` strength check and the
 * `Redefine` creativity narrowing. 415 is measured × ~1.1, the usual slack.
 * Flagged for CI confirmation; JS pins in this file have proven
 * platform-stable, and if the Linux figure differs, re-pin from it.
 * **Bumped 375 → 505 by revana**, measured 458.2 KiB (macOS), up from 368.8,
 * of which the new provider is 86.8 — read off the `//#region
 * src/providers/revana/*` blocks in this pack's own chunks. That is a great
 * deal for ONE model, and the reason is a property of Revana's wire layer
 * rather than of this adapter (2.0 KiB) or its one unified row (0.6):
 * `revana.upscale` is a narrower VIEW of `revana.image` over the one route
 * Revana serves every media model from (decisions.md §4), so it carries the
 * check battery every address shares (`checks.ts`, 27.1) and the WHOLE picture
 * slice — 59 catalog rows (15.1), their shape rows (12.4) and listed prices
 * (5.5) — plus the id lists (6.5) and 17.6 of estimate, schema, route and
 * shared derivations.
 *
 * The same shape recurs at every one-model revana pack (`lipsync`, `music`),
 * and it is the number that would move if a view carried only its own rows.
 * 505 is the measurement x 1.1.
 *
 * **Bumped to 535 where the two land together** (2026-11-13 merge): 482.9 KiB
 * measured on macOS — revana's picture slice on top of the Topaz review
 * fixes' provenance. 535 is that × 1.1.
 */
const UPSCALE_PACK_BUDGET_KIB = 610;

/** The four providers `unmodel/upscale`'s ready-made pack is allowed to reach. */
const UPSCALE_PACK_PROVIDERS: string[] = ["black-forest-labs", "fal", "revana", "topaz"];

/**
 * `unmodel/3d`'s budget: the first of the 2026 categories with TWO providers in
 * its ready-made pack, and the reason its number is not comparable to the three
 * fal-only ones above. Measured 349.4 KiB at landing, pinned at 385 with the
 * usual ~10%.
 *
 * ~54 KiB above `upscale`, and the split is worth reading because it is not
 * "more endpoints". fal's nineteen 3D rows account for most of it — Trellis 2
 * publishes thirty parameters and Meshy twenty, the longest per-endpoint IR in
 * the provider — and the native `tripo3d` half is ~25 KiB of it: two wire
 * validators, the version-gate and polycount checks, a four-row hand catalog
 * and the credit table. Nothing structural: two adapter leaves, no merged
 * catalog, no retarget layer, and the same ~200 KiB kernel floor every media
 * pack pays.
 *
 * 388.0 measured, 2026-11-12: Tripo P2, the texture-version check and its params.
 * 440.2 measured, 2026-12-08 (macOS; confirm on Linux CI): Tripo H3.5
 * (`v3.5-20261108`, `upscale`, updated texture default) plus fal's two
 * `tripo3d/h3.5/{text-to-3d,image-to-3d}` routes. 485 is 440.2 × 1.1.
 */
const THREE_D_PACK_BUDGET_KIB = 485;

/** The two providers `unmodel/3d`'s ready-made pack is allowed to reach. */
const THREE_D_PACK_PROVIDERS: string[] = ["fal", "tripo3d"];

/**
 * Every pack's budget, keyed by entry name — the map the shared budget test
 * iterates, and the thing that makes "every category has a number" checkable
 * rather than a claim. The per-pack `describe`s below add what a number cannot
 * say: which providers, which catalogs, which endpoint modules.
 */
const PACK_BUDGET_KIB: Readonly<Record<string, number>> = {
  image: IMAGE_PACK_BUDGET_KIB,
  "image-edit": IMAGE_EDIT_PACK_BUDGET_KIB,
  video: VIDEO_PACK_BUDGET_KIB,
  lipsync: LIPSYNC_PACK_BUDGET_KIB,
  avatar: AVATAR_PACK_BUDGET_KIB,
  upscale: UPSCALE_PACK_BUDGET_KIB,
  "3d": THREE_D_PACK_BUDGET_KIB,
  tts: TTS_PACK_BUDGET_KIB,
  stt: STT_PACK_BUDGET_KIB,
  music: MUSIC_PACK_BUDGET_KIB,
  sfx: SFX_PACK_BUDGET_KIB,
  sts: STS_PACK_BUDGET_KIB,
  "voice-clone": VOICE_CLONE_PACK_BUDGET_KIB,
  "voice-design": VOICE_DESIGN_PACK_BUDGET_KIB,
};

/**
 * What each pack costs an EDITOR, as opposed to a bundler.
 *
 * The budgets above measure JavaScript, which is what a browser downloads.
 * These measure declarations, which is what `tsc` reads on every keystroke —
 * and the two move independently. A per-model narrowing table is a handful of
 * bytes of JavaScript (an object of `undefined`s) and a full union of literal
 * types in the declaration; adding one adapter with 28 models can leave the JS
 * budget almost still and put megabytes in front of the language server.
 *
 * That failure mode has a precedent in this repo — the chat-entry declaration
 * regressed 48% before anyone noticed, because nothing measured it — and it is
 * the reason `test/unified/completions.test.ts` carries a 30-second timeout as
 * a canary. A canary tells you something died; these numbers tell you what.
 *
 * ## Why the graph and not the file
 *
 * `dist/unified/image.d.ts` is a few hundred BYTES: rolldown emits the packs'
 * declarations as re-export stubs over shared chunks, so `statSync` on the
 * entry measures the stub and nothing it points at. `tsc` follows the whole
 * graph, so this does too — which is also why the numbers overlap heavily
 * between packs (they share `core/unified/**` and every provider they have in
 * common) and why a single pack's number moving is more interesting than the
 * total.
 *
 * ## The numbers
 *
 * Measured, then pinned ~10% over — the same convention as every other budget
 * in this file, and the same instruction applies: find out which declaration
 * joined the graph before raising one.
 *
 * | pack | measured | pinned | what dominates |
 * |---|---|---|---|
 * | `image` | 1138.8 | 1260 | 16 providers' per-model tables; fal's 28 endpoint rows are the newest and largest single block |
 * | `image-edit` | 1502.4 | 1660 | 5 providers, but `ImageEditInputFor` distributes over each adapter's `imageInputs` |
 * | `video` | 1701.7 | 1880 | duration x resolution x ratio matrices at ten providers |
 * | `tts` | 2101.6 | 2320 | voice unions — thousands of literal ids across fifteen providers |
 * | `stt` | 2222.6 | 2450 | language unions, which are longer than the voice ones |
 * | `music` | 1234.5 | 1360 | three providers; this is close to the floor a pack can have |
 * | `voice-clone` | 1525.7 | 1690 | the shared vocabulary plus per-provider sample constraints |
 * | `voice-design` | 1332.7 | 1470 | likewise |
 * | `lipsync` | 541.8 | 615 | fal's ten wire interfaces + sync.'s two `as const` catalogs |
 * | `avatar` | 545.1 | 600 | its twin, within 2% |
 * | `upscale` | 508.8 | 560 | fifteen Topaz rows of hand-transcribed per-model settings |
 *
 * `music` at 1234 KiB for three providers is the number to read first: most of
 * every pack here is the shared kernel and vocabulary, not the adapters. A
 * pack that jumps well above its neighbours has acquired something structural,
 * not another model.
 *
 * **These figures are not deterministic.** rolldown-plugin-dts draws chunk
 * boundaries differently from build to build, and this walker counts every
 * chunk an entry's declaration reaches, so the same tree measures differently
 * on consecutive builds. Five identical builds on 2026-11-12, after the model
 * wave's image/avatar/upscale rows, gave image 1252.2–1355.8, avatar
 * 482.7–567.2 and upscale 486.9–557.2 (video 1072.3–1292.8, tts 1153.0–1272.8).
 * A pin is therefore set from the MAXIMUM of several builds, ~10% over it:
 * image 1260 → 1495, avatar 600 → 625, upscale 560 → 615.
 *
 * A second pass once the whole wave had landed (five more builds, plus the
 * outliers the replay itself hit) found single-build spikes well above the
 * typical figure: lipsync 477.2–768.2, upscale 482.4–751.2, 3d 518.8–591.3. A
 * spike is a whole shared chunk joining the walk, not drift, so the pin has to
 * clear it: lipsync 770 → 845, upscale 615 → 830, 3d 590 → 650. The spread is
 * the measurement's, not the code's — a walker that counted each declaration
 * once regardless of chunking would let these pins tighten back.
 * ## These figures are not deterministic
 *
 * Found during the revana wave, and it changes how every number below should
 * be read: **building one unchanged tree repeatedly, on one machine, gives
 * different figures.** rolldown-plugin-dts settles which declarations share a
 * chunk differently from one build to the next, and this walker counts a whole
 * chunk when an entry touches any of it. The notes below call the artefact
 * "chunking" and "platform-sensitive"; it is also run-to-run.
 *
 * Measured on macOS, in KiB. The commit before revana, four builds:
 *
 * | pack | lowest | highest |
 * |---|---|---|
 * | `image` | 1118.5 | 1155.0 |
 * | `image-edit` | 634.3 | 744.2 |
 * | `video` | 1024.7 | 1207.2 |
 * | `upscale` | 463.4 | 548.9 |
 * | `lipsync` | 465.9 | 551.3 |
 * | `avatar` | 469.3 | 554.7 |
 * | `sfx` | 431.2 | 526.5 — over its own 520 pin, on one build in four |
 *
 * With revana's adapters registered in all eight of its packs, ten builds of
 * the one tree:
 *
 * | pack | lowest | most often | highest |
 * |---|---|---|---|
 * | `image` | 1212.7 | 1251.1 | 1354.7 |
 * | `image-edit` | 717.4 | 841.5 | 841.5 |
 * | `video` | 1172.8 | 1337.8 | 1337.8 |
 * | `upscale` | 565.7 | 638.2 | 640.5 |
 * | `lipsync` | 555.2 | 640.8 | 643.1 |
 * | `avatar` | 563.4 | 645.5 | 647.8 |
 *
 * …and twice among the two dozen or so other builds of this wave, one layout
 * much further out: rolldown placed a small pack's ENTRY declaration in the same
 * chunk as `unmodel/image-edit`'s, so the walker counted the whole image-edit
 * graph for it — `avatar` at 820.0 and `lipsync` at 808.6 (the latter on a
 * tree where revana was not in the lipsync pack at all, which is what shows it
 * is the layout and not the roster).
 *
 * What revana adds for certain is one chunk, read off the build: its
 * `generation.d.ts` — the four generated shape tables and the wire types they
 * narrow — 81.9 KiB, reached by every pack it joins, because eight addresses
 * are one route and so one set of wire types.
 *
 * So the four pins this wave moved are the highest figure observed x 1.1, the
 * layout above included, and each is **flagged for CI confirmation** per the
 * Linux-figure rule in CLAUDE.md. The packs this wave does not touch keep
 * their pins, `sfx`'s included.
 *
 * ## Re-measured on Linux for `imageEdit.operation` (2026-11-24)
 *
 * All fourteen were measured rather than the one pack that gained an adapter,
 * because where the row type is declared decides whether the change reaches
 * one pack or all of them (see `sts` below). linux/amd64 Docker
 * (oven/bun:1.3.14), KiB; three builds of the commit before, sixty-four of
 * this tree:
 *
 * | pack | before, low–high | after, low–high | pin |
 * |---|---|---|---|
 * | `image` | 1448.3–1501.2 | 1430.7–1610.1 | 1650 → 1775 |
 * | `image-edit` | 817.8–853.1 | 825.5–1010.4 | 1660 |
 * | `video` | 1287.6–1431.3 | 1270.1–1507.3 | 1880 |
 * | `lipsync` | 594.2–647.0 | 594.2–682.1, and 955.2 on six builds | 890 → 1055 |
 * | `avatar` | 604.3–653.7 | 600.9–688.7, and 965.4 on two | 905 → 1065 |
 * | `upscale` | 600.4–635.7 | 582.9–670.8, and 943.9 on one | 830 → 1040 |
 * | `3d` | 524.3–559.6 | 506.8–594.7 | 650 → 655 |
 * | `tts` | 1285.9–1311.8 | 1268.4–1408.3 | 2320 |
 * | `stt` | 984.6–1080.6 | 982.2–1102.1 | 2450 |
 * | `music` | 654.6–732.0 | 637.4–732.0 | 1360 |
 * | `sfx` | 463.1–544.0 | 445.6–544.0 | 590 |
 * | `sts` | 366.2–366.4 | 366.2–366.4 | 420 |
 * | `voice-clone` | 479.7–503.8 | 479.3–503.8 | 1690 |
 * | `voice-design` | 437.9–505.3 | 437.7–505.3 | 1470 |
 *
 * `sts` is the row to read first: it does not move between builds, and it did
 * not move with this change. That is by construction. The operation arms and
 * the image-edit row type are declared in `vocabulary/image-edit.ts`, not
 * beside the other categories' rows in `vocabulary/model-params.ts`, which
 * every pack's declaration reaches. Declared there, `model-params.d.ts` names
 * the arms and pulls `vocabulary/image-edit.d.ts` into every graph: **+13.6
 * KiB on all fourteen packs**, measured (`sts` 366.4 → 380.0, `voice-clone`
 * 479.7 → 493.3).
 *
 * What does move is `image-edit` — Stability's adapter, the six edit routes'
 * wire types it shares a module with, and the two operation arms — and,
 * through the layout, the entries that can land in its chunk. A pin moves here
 * only where this change raised the highest figure and that figure x 1.1
 * clears the old pin; `sfx` tops out at the same 544.0 on both sides and keeps
 * its pin.
 *
 * `lipsync`, `avatar` and `upscale` are pinned from the co-locating layout
 * recorded above — the small pack's entry declaration in the chunk that holds
 * `unmodel/image-edit`'s, so the walker counts that whole graph. It was drawn
 * for each of the three in these sixty-four builds, nine builds in all, and
 * each time the entry measures what `image-edit` does on that build to within
 * a KiB (`lipsync` 955.2 beside 955.9, `avatar` 965.4 beside 966.2, `upscale`
 * 943.9 beside 944.6). Those three pins are therefore a bound on image-edit's
 * graph, not on the pack's own: on the other fifty-five builds the three sit
 * at 583–689, well under them. What catches one of the three acquiring a
 * module is the composition, twin and spread assertions on their JS below,
 * not these numbers.
 *
 * ### On the November model wave (rebased 2026-11-25)
 *
 * The sixty-four builds above were of this change on the tree before the
 * November model wave, whose seven fal routes are in the `image`,
 * `image-edit` and `video` graphs, and were not repeated. Eight Linux builds
 * of this change on that wave measured `image` 1460.5–1559.3, `image-edit`
 * 903.3–1025.4 and `video` 1320.1–1545.6 — the last two already past the
 * table's highs — and `avatar` drew the co-locating layout once, at 977.9
 * beside image-edit's 978.7. Eight builds do not find a high, so each high is
 * carried over: the table's, plus what the low end moved (29.8, 77.8 and
 * 50.0, which a sample this small overstates). That is 1639.9, 1088.2 and
 * 1557.3.
 *
 * `image` is re-pinned from it, 1775 → 1805. `lipsync`, `avatar`, `upscale`
 * and `3d` are pinned at 1200, which is image-edit's carried high x 1.1 and
 * not the one figure each happened to draw: on the co-locating layout an
 * entry measures what `image-edit` does on that build, whichever build it is.
 * `video` and `image-edit` stay under the pins they had.
 *
 * ## With higgsfield in three packs (2026-11-25)
 *
 * Measured on linux/amd64 (oven/bun:1.3.14 in Docker), 226 builds of the one
 * tree, in KiB, beside the sixty-four of the tree before it tabled above.
 * These are the Linux figures the rule asks for:
 *
 * | pack | before, low–high | after, low–high | pin |
 * |---|---|---|---|
 * | `image` | 1430.7–1610.1 | 1638.1–1817.5 | 1775 → 2000 |
 * | `image-edit` | 825.5–1010.4 | 1019.8–1227.0 | 1660 |
 * | `video` | 1270.1–1507.3 | 1593.4–1830.6 | 1880 → 2015 |
 * | `lipsync` | 594.2–682.1, and 955.2 | 594.2–682.1, and 1149.4 on fourteen builds | 1055 → 1265 |
 * | `avatar` | 600.9–688.7, and 965.4 | 600.9–688.7, and 1159.6 on one | 1065 → 1280 |
 * | `upscale` | 582.9–670.8, and 943.9 | 582.9–670.8, and 1138.1 on three | 1040 → 1255 |
 * | `3d` | 506.8–594.7 | 506.8–594.7 | 655 → 1280 |
 * | `tts` | 1268.4–1408.3 | 1268.4–1408.3 | 2320 |
 * | `stt` | 982.2–1102.1 | 982.2–1102.2 | 2450 |
 * | `music` | 637.4–732.0 | 637.4–732.1 | 1360 |
 * | `sfx` | 445.6–544.0 | 445.6–544.0 | 590 |
 * | `sts` | 366.2–366.4 | 366.2–366.4 | 420 |
 * | `voice-clone` | 479.3–503.8 | 479.4–503.8 | 1690 |
 * | `voice-design` | 437.7–505.3 | 437.7–505.3 | 1470 |
 *
 * What higgsfield adds for certain, read off the build, is about 200 KiB to
 * each pack it joins: one chunk holding its route-id lists and BOTH wire-type
 * files (143.5 — rolldown-plugin-dts keeps the image and the video interfaces
 * together, so `unmodel/image` reads the video routes' types too), the
 * validator's own types (32.4), and the adapter's declaration, which is the
 * generated row table spelled out as types: 14.2 for image, 7.3 for
 * image-edit, 70.7 for video's 86 rows.
 *
 * The eleven packs higgsfield cannot reach do not move on the usual layouts,
 * to a tenth of a KiB. What moves for four of them is the co-locating layout
 * recorded above: a small pack whose entry declaration shares a chunk with
 * `unmodel/image-edit`'s is counted with the whole image-edit graph, and that
 * graph is now about 200 KiB larger. It was drawn for `lipsync`, `avatar` and
 * `upscale` on eighteen of these builds, each time within a KiB of what
 * `image-edit` measures on that build (`lipsync` 1149.4 beside 1150.0,
 * `avatar` 1159.6 beside 1160.4, `upscale` 1138.1 beside 1138.7), and each of
 * the three is re-pinned from its own figure.
 *
 * `3d` was not drawn on that layout in these 226 builds, and is re-pinned as
 * if it had been: it was drawn there once on ten Linux builds of this change
 * before `photoroom` and `stability` were in image-edit's graph (1095.1), so
 * the layout is open to it and 655 would not survive it. Its pin is the
 * highest co-locating figure any entry drew on this tree, `avatar`'s 1159.6,
 * x 1.1. `sfx` has never been recorded on that layout and keeps its pin;
 * nothing about it rules the layout out, and the figure to re-pin from if CI
 * shows it is the same ~1160.
 *
 * ### On the November model wave (rebased 2026-11-25)
 *
 * The 226 builds above were of this change on the tree before the November
 * model wave, and were not repeated. Fourteen Linux builds of this change on
 * that wave measured `image` 1651.7–1784.6, `image-edit` 1050.9–1193.4 and
 * `video` 1639.8–1813.5; the eleven other packs sat inside the ranges tabled
 * above to within 8 KiB, except that `lipsync` drew the co-locating layout on
 * three builds, at 1163.1 beside image-edit's 1163.7.
 *
 * Fourteen builds do not find a high. The low ends moved by 13.6 (`image`),
 * 31.1 (`image-edit`) and 46.4 (`video`), taken as what the wave's routes add
 * to each graph, so the highs carried over are 1831.1, 1258.1 and 1877.0,
 * and the pins are those x 1.1: `image` 2015, `video` 2065, and 1385 for the
 * four small packs the co-locating layout is open to (`lipsync`, `avatar`,
 * `upscale`, `3d`). Those four are pinned from image-edit's high, not from the
 * figure each happened to draw: on that layout an entry measures what
 * `image-edit` does on that build, whichever build it is. `image-edit` keeps
 * 1660.
 */
const PACK_DECLARATION_BUDGET_KIB: Readonly<Record<string, number>> = {
  // Bumped 1260 → 1490 by the revana wave: 1354.7 at the highest (see "These
  // figures are not deterministic" above), up from a pre-revana high of 1155.0.
  // The 2026-11-12 model wave, measured apart, pinned 1495 from its own maximum.
  //
  // Bumped to 1650 where the two land together (2026-11-13 merge): five builds
  // of the merged tree measured 1447.9–1497.4 on macOS, over BOTH sides' pins
  // on two of them — revana's picture slice and the wave's rows in one graph.
  // 1650 is the maximum x 1.1.
  //
  // 1650 → 1775 for `imageEdit.operation`: 1610.1 at the highest of sixty-four
  // Linux builds (see "Re-measured on Linux" above), which left the old pin
  // 2.5% of headroom; 1775 is that x 1.1. 1805 with the November model wave's
  // routes in the graph (see "On the November model wave" above).
  //
  // Bumped 1805 → 2015 by higgsfield: 1817.5 at the highest of 226 linux/amd64
  // builds (see "With higgsfield in three packs" above), 1831.1 with the
  // November model wave's routes. 2015 is that x 1.1.
  image: 2015,
  // 1227.0 at the highest of the same 226 builds, up from 1010.4. Under the
  // 1660 this entry already carried, which is left where it is.
  "image-edit": 1660,
  // Bumped 1880 → 2065 by higgsfield: 1830.6 at the highest of the same 226
  // builds, which the old pin cleared by 2.7%, and 1877.0 with the November
  // model wave's routes. 2065 is that x 1.1.
  // Bumped 2065 → 2315 by December 2026 wave (native BFL FLUX 3 Video + 14 fal Seedance routes + 9 AtlasCloud routes; 2101.8 measured × 1.1).
  video: 2315,
  // The three fal-only packs, and the cheapest declarations in the table.
  // Each category is five canonical words with one or two narrowed fields, so
  // there is very little for `tsc` to instantiate: no `SizingArms` XOR, no
  // duration enums, no codec matrix. What they do carry is fal's per-endpoint
  // wire interfaces, which is why they are not smaller still.
  //
  // **lipsync bumped 395 → 615 by wave 1d**, measured 556.8 KiB, and the
  // investigation was run rather than skipped: the pack acquired no module of
  // its own, and its own `unified/lipsync.d.ts` is still 1.5 KiB. What changed
  // is CHUNKING — rolldown-plugin-dts now co-locates the shared vocabulary
  // with declarations it names after `image-edit`, and this walker counts a
  // whole chunk when an entry touches any of it. `avatar` and `upscale`, whose
  // graphs are 13 files, did not move; `lipsync`'s is 26. The number to watch
  // is therefore the SPREAD between the three, and the twin-size test below is
  // the assertion that actually has teeth.
  // …and the sync. wave measured 472.7, comfortably under the 615 that
  // chunking artefact had forced. It is left where it is rather than tightened,
  // because the artefact is still there and the SPREAD test below is the one
  // with teeth.
  // 2026-08-26: the artefact turned out to be PLATFORM-SENSITIVE too — the
  // same commit measures ~556 KiB on macOS and 698.0 KiB on the Linux release
  // runner, because rolldown-plugin-dts assigns one shared-vocabulary chunk to
  // a different side of the lipsync/avatar boundary per platform. 770 is the
  // Linux figure ×1.1; the number that matters is still the SPREAD test.
  //
  // Bumped 770 → 890 by the revana wave: 643.1 on the usual layouts and 808.6
  // on the one that co-locates this entry with image-edit's (see "These figures
  // are not deterministic" above). 890 is that x 1.1. The 2026-11-12 model
  // wave, measured apart, pinned 845 from its own spike (768.2).
  //
  // Where the two land together (2026-11-13 merge): five builds of the merged
  // tree measured 593.9–679.4 on macOS, none on the co-locating layout. 890
  // stays — the higher of the two spike-derived pins — because that layout is
  // recorded by both sides and a merged graph can only make it larger.
  // With the seven new fal routes the co-locating layout measures 899.9 KiB on Linux.
  //
  // 915 → 1060 with photoroom in `unmodel/image-edit`, which this pack cannot
  // reach: on the co-locating layout this entry measures what image-edit's
  // declaration graph does on that build, and ten Linux builds of this tree
  // put that graph at 812.4–963.0 (2026-11-25). 1060 is the high x 1.1.
  // `avatar`, `upscale` and `3d` draw the same layout and carry the same bound.
  //
  // 1060 → 1200 for `imageEdit.operation`: 594.2–682.1 on the usual layouts,
  // and 955.2 on the co-locating one, drawn on six of sixty-four Linux builds
  // before those seven fal routes were in the tree (see "Re-measured on
  // Linux" above). That layout counts image-edit's graph for this entry, and
  // the graph grew. 1200 is the bound "On the November model wave" derives
  // for the three packs that draw it.
  //
  // Bumped 1200 → 1385 by higgsfield, which this pack cannot reach:
  // 594.2–682.1 on 212 of 226 linux/amd64 builds, unmoved, and 1149.4 on the
  // fourteen that co-locate this entry with image-edit's — whose graph
  // higgsfield did join (see "With higgsfield in three packs" above). 1385
  // is the bound "On the November model wave" derives there.
  lipsync: 1385,
  // Bumped 425 → 475 by wave 3: 428.7 measured, and the pack acquired no module
  // of its own. What grew is `fal/gen/shared.gen.ts`, the deduplicated $ref
  // components — the 3D roster added `ModelUrls`, `BasicAnimations` and their
  // `File` children to it — and every fal-touching pack counts the whole chunk.
  // Bumped 475 → 545 by the sync. wave: 466.3 measured. The sync. half is one
  // adapter leaf, one params leaf and a shared module — and the shared module
  // is what the declaration counts, because its `as const` catalogs (62 error
  // codes, 93 languages) are literal unions rather than `string[]`.
  //
  // **Bumped 545 → 600 by the atlascloud wave, and NOT because this pack grew.**
  // It measured 545.1 — 0.03% over its pin — and `unmodel/avatar` cannot reach
  // atlascloud: the new provider serves video only and the composition test
  // above pins avatar's roster unchanged. This is the same CHUNKING artefact
  // the lipsync note above describes, and it is now on record twice:
  // rolldown-plugin-dts co-locates the shared vocabulary into chunks whose
  // membership shifts when the entry list changes, and this walker counts a
  // whole chunk when an entry touches any of it. Adding four `providers/
  // atlascloud/*` entries to tsdown.config.ts moved a boundary by ~79 KiB of
  // shared declarations into avatar's reach and out of nobody's.
  //
  // A budget with 0.03% headroom is a tripwire rather than a budget — the next
  // entry to touch the shared vocabulary would trip it for a reason that has
  // nothing to do with avatar — so it goes to ~10%, the convention everywhere
  // else in this file. The assertion with teeth here remains the SPREAD test
  // below, which holds lipsync (541.8) and avatar (545.1) to 2% of each other
  // and is unaffected: they moved together, which is what "the chunk moved"
  // looks like and what "avatar acquired a module" would not.
  //
  // Re-checked on the finished wave, which is when the chunk boundary settles:
  // **543.0** measured, against lipsync's 539.6 — still within 0.7% of each
  // other, and 600 is measured x 1.1. The artefact reading holds; the pin stays.
  //
  // Bumped 600 → 905 by the revana wave: 647.8 on the usual layouts and 820.0
  // on the one that co-locates this entry with image-edit's (see "These figures
  // are not deterministic" above). 905 is that x 1.1. The 2026-11-12 model
  // wave, measured apart, pinned 625 from its own maximum (567.2).
  //
  // Where the two land together (2026-11-13 merge): five builds of the merged
  // tree measured 600.6–686.0 on macOS, within 2% of the lipsync twin on each,
  // none on the co-locating layout. 905 stays, for the reason lipsync's does.
  //
  // 905 → 1060 with photoroom in `unmodel/image-edit`: lipsync's bound, for
  // the layout that counts image-edit's graph for this entry.
  //
  // 1060 → 1200 for `imageEdit.operation`, with its twin: 600.9–688.7 on the
  // usual layouts, and 965.4 on the co-locating one, drawn on two of sixty-four
  // Linux builds before the November model wave (see "Re-measured on Linux"
  // above). 1200 is the bound "On the November model wave" derives.
  //
  // Bumped 1200 → 1385 by higgsfield, for lipsync's reason: 600.9–688.7 on
  // 225 of 226 linux/amd64 builds, unmoved, and 1159.6 on the one that drew
  // the co-locating layout. 1385 is lipsync's bound.
  avatar: 1385,
  // Bumped 450 → 560 by the Topaz wave: 508.8 measured, the largest jump of the
  // three and the one with a real cause rather than a chunking artefact. Topaz
  // brings FIFTEEN rows whose `extras` are hand-transcribed per-model settings
  // tables — between eight and twenty-four typed dials each — so `tsc` has
  // fifteen distinct object types to instantiate where fal's ten share three
  // shapes. That is the declaration cost of the thing this provider exists for.
  //
  // Bumped 560 → 705 by the revana wave: 640.6 at the highest observed (see
  // "These figures are not deterministic" above), up from a pre-revana high of
  // 548.9. This entry was not seen on the image-edit layout; if CI shows it
  // there, re-pin from that figure. The 2026-11-12 model wave, measured apart,
  // pinned 830 from its own spike (751.2).
  //
  // Where the two land together (2026-11-13 merge): five builds of the merged
  // tree measured 582.5–668.1 on macOS. 830 stays — the wave's spike-derived
  // pin, the higher of the two — for the reason lipsync's does.
  //
  // 830 → 1060 with photoroom in `unmodel/image-edit`: lipsync's bound, for
  // the layout that counts image-edit's graph for this entry.
  //
  // 1060 → 1200 for `imageEdit.operation`: 582.9–670.8 on the usual layouts,
  // and 943.9 on the layout that co-locates this entry with image-edit's,
  // drawn on one of sixty-four Linux builds before the November model wave
  // (see "Re-measured on Linux" above). 1200 is the bound "On the November
  // model wave" derives.
  //
  // Bumped 1200 → 1385 by higgsfield, for lipsync's reason: 582.9–670.8 on 223
  // of 226 linux/amd64 builds, unmoved, and 1138.1 on the three that drew the
  // co-locating layout (see "With higgsfield in three packs" above). 1385 is
  // lipsync's bound.
  upscale: 1385,
  // `unmodel/3d`: 534.1 measured. The most expensive of the four small packs
  // and the only one with two providers, which is most of the difference — the
  // `tripo3d` half brings four literal model ids, two quality ladders and its
  // own wire interfaces. The other part is fal's nineteen endpoint interfaces,
  // where Trellis 2's thirty parameters are one declaration.
  //
  // 650 → 1060 with photoroom in `unmodel/image-edit`: lipsync's bound. This
  // entry draws the co-locating layout too — 913.3 on a Linux build of the
  // commit before this one, over the 650 it had.
  //
  // 1060 → 1200 for `imageEdit.operation`: 594.7 at the highest of sixty-four
  // Linux builds on the usual layouts (559.6 of three before), and 1200 the
  // bound "On the November model wave" derives for the co-locating one.
  //
  // Bumped 1200 → 1385 by higgsfield, which this pack cannot reach, and not
  // from a figure of its own: 506.8–594.7 on all 226 linux/amd64 builds,
  // unmoved. The pin is for the layout that co-locates this entry with
  // image-edit's, which this entry has drawn once (1095.1, on a tree without
  // `photoroom` and `stability` in that graph) and which measured 1159.6 at
  // the highest for the entries that drew it here (see "With higgsfield in
  // three packs" above). 1385 is lipsync's bound, for the same layout.
  "3d": 1385,
  tts: 2320,
  stt: 2450,
  music: 1360,
  // `unmodel/sfx`: 442.4 measured on macOS, the cheapest declaration in the
  // table — four canonical words, one narrowed field, and per-model rows whose
  // largest member is a five-entry codec list. The two Stable Audio endpoints
  // SHARE one generated row (identical surfaces, different sampler defaults),
  // so six endpoints cost five row types.
  //
  // Pinned at 520 rather than 487 (measured x1.1) for the reason the `lipsync`
  // note above records: this walker counts a whole rolldown-plugin-dts chunk
  // when an entry touches any of it, and the chunk boundaries are
  // PLATFORM-SENSITIVE — the same commit has measured ~556 KiB on macOS and
  // 698.0 on the Linux release runner for one entry. 520 is the same ~1.17
  // relative slack its nearest neighbours (`3d` at 590, `upscale` at 560)
  // already carry. **Flagged for CI confirmation**: if the Linux figure comes
  // in above this, re-pin from that number and say so here, per the
  // Linux-figure rule in CLAUDE.md.
  //
  // 590 after the 2026-11-12 model wave: google, cartesia, deepgram, elevenlabs and
  // recraft each moved sfx by a few KiB on one build or another without a module
  // joining its graph (sfx imports nothing from those providers) — the dts
  // chunk boundaries move, see the header. Measured 462.7–535.3 over five builds.
  // 680 after the 2026-12-05 model wave (non-deterministic dts chunk packing reached 615 KiB; ~10% headroom).
  sfx: 680,
  // `unmodel/sts`: 349.0 measured on macOS — the cheapest declaration in the
  // table by a wide margin, below `sfx`'s 442.4. Five canonical words, one
  // narrowed field, and four per-model rows whose largest member is a
  // five-entry codec list and a five-key extras object.
  //
  // Pinned at 420 rather than 384 (measured x1.1) for the reason the `sfx` and
  // `lipsync` notes above record: this walker counts a whole
  // rolldown-plugin-dts chunk when an entry touches any of it, and the chunk
  // boundaries are PLATFORM-SENSITIVE — the same commit has measured ~556 KiB
  // on macOS and 698.0 on the Linux release runner for one entry. 420 is the
  // same ~1.20 relative slack its nearest neighbour (`sfx` at 520) carries.
  // **Flagged for CI confirmation**: if the Linux figure comes in above this,
  // re-pin from that number and say so here, per the Linux-figure rule in
  // CLAUDE.md.
  sts: 420,
  "voice-clone": 1690,
  "voice-design": 1470,
};

const FROM_IMPORT = /^[ \t]*(?:import|export)\s[^;]*?\sfrom\s*["']([^"']+)["']/gm;

/** Every dist chunk an entry statically pulls in, the entry included. */
function transitiveChunks(entry: string): string[] {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(FROM_IMPORT)) {
      const specifier = match[1] as string;
      // Bare specifiers are externals (`zod`, `node:*`) — not our weight.
      if (!specifier.startsWith(".")) continue;
      visit(resolve(dirname(file), specifier));
    }
  };
  visit(entry);
  return [...seen];
}

/** TypeScript resolves `.js` specifiers in declarations to sibling `.d.ts`. */
function transitiveDeclarations(entry: string): string[] {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(FROM_IMPORT)) {
      const specifier = match[1] as string;
      if (!specifier.startsWith(".")) continue;
      const resolved = resolve(dirname(file), specifier);
      const declaration = resolved.endsWith(".js")
        ? `${resolved.slice(0, -3)}.d.ts`
        : resolved;
      visit(existsSync(declaration) ? declaration : resolved);
    }
  };
  visit(entry);
  return [...seen];
}

/** Total bytes of an entry chunk plus every chunk it statically pulls in. */
function transitiveBytes(entry: string): number {
  return transitiveChunks(entry).reduce((total, file) => total + statSync(file).size, 0);
}

/**
 * The `src/` modules an entry's chunks were built from.
 *
 * rolldown emits a `//#region <source path>` marker ahead of every module it
 * inlines, which is a far better handle than chunk filenames: a generated
 * catalog small enough to be merged into its consumer leaves no `*.gen-*.js`
 * file behind, and a filename-only check would call that a pass.
 */
const REGION = /^\/\/#region (src\/.+)$/gm;

function sourceModulesOf(entry: string): string[] {
  const modules = new Set<string>();
  for (const chunk of transitiveChunks(entry)) {
    for (const match of readFileSync(chunk, "utf8").matchAll(REGION)) {
      modules.add(match[1] as string);
    }
  }
  return [...modules].sort();
}

const entryFile = (id: string): string => join(DIST, "providers", id, "index.js");
const chatEntry = (): string => join(DIST, "chat", "index.js");
const chatFactoryEntry = (): string => join(DIST, "chat", "factory.js");
const unifiedEntry = (name: string): string => join(DIST, "unified", `${name}.js`);

// CI runs `bun test` before `bun run build`, and `dist/` is gitignored, so the
// suite builds on demand rather than depending on run order. `clean: true` in
// tsdown.config.ts makes this idempotent with the later CI build step.
const built =
  (existsSync(entryFile("anthropic")) && existsSync(chatFactoryEntry())) ||
  (await $`bun run build`.quiet().then(() => true));

describe("per-entry bundle budgets", () => {
  test("the build is present, so the budgets below assert something", () => {
    expect(built).toBe(true);
    for (const id of Object.keys(BUDGET_KIB)) {
      expect(existsSync(entryFile(id)), `dist entry for ${id}`).toBe(true);
    }
  });

  test.each(Object.entries(BUDGET_KIB))("providers/%s stays under %i KiB", (id, budget) => {
    const kib = transitiveBytes(entryFile(id)) / 1024;
    expect(kib, `providers/${id} is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(budget);
  });

  test("a lean overlay does not silently acquire a codec", () => {
    // cerebras declares no decoders: its availability data names only
    // OpenAI-compatible targets, so it must stay materially smaller than an
    // overlay that does pay for one. A relative assertion, so it survives
    // catalog growth that lifts every entry at once.
    const lean = transitiveBytes(entryFile("cerebras"));
    const withCodec = transitiveBytes(entryFile("deepinfra"));
    expect(lean).toBeLessThan(withCodec);
  });

  /**
   * `unmodel/google-vertex` reaches `unmodel/google`'s **barrel** — its
   * `check.ts` imports `checkChat` from `../google`, and its `index.ts` imports
   * a dozen wire types from the same place. That is a re-export away from being
   * the most expensive import in the library, and until this wave nothing said
   * so: the barrel now names five endpoint validators, and a single value that
   * failed to shake would put a whole second provider inside this entry.
   *
   * So what is pinned is what survives tree-shaking, measured rather than
   * assumed:
   *
   * - **absent**, and each for real money: `google/chat.ts` (the validator the
   *   barrel's `checkChat` sits beside), `google/stt.ts`, `google/image.ts`,
   *   `google/video.ts`, `google/tts.ts`, and every unified adapter;
   * - `google/tts.ts` is named separately because it USED to ride in at ~12 KiB
   *   as a chunking artifact: nothing imported it, but `tts-check.ts` needs
   *   `./tts-models` and rolldown emitted those two modules as one chunk.
   *   Since `google/chat-tts-overlay.ts` also imports `./tts-models` (for the
   *   Gemini 3.8 TTS hand rows, 2026-11-12), the rows get a chunk of their own
   *   and the validator no longer arrives with them. Pinned absent so that if
   *   the artifact ever comes back the diff says which.
   */
  test("google-vertex reaches google's check helpers and none of its endpoints", () => {
    const modules = sourceModulesOf(entryFile("google-vertex"));
    // A vacuous scan would be worse than no scan.
    expect(modules).toContain("src/providers/google-vertex/chat.ts");
    expect(modules).toContain("src/providers/google/check.ts");

    for (const endpoint of ["chat", "stt", "image", "video"]) {
      expect(
        modules,
        `google-vertex pulls google/${endpoint}.ts through the barrel`,
      ).not.toContain(`src/providers/google/${endpoint}.ts`);
    }
    expect(modules.filter((m) => /^src\/providers\/google\/unified/.test(m))).toEqual([]);
    expect(modules).not.toContain("src/providers/google/constraints.ts");

    // The former chunking artifact; see the note above.
    expect(modules).not.toContain("src/providers/google/tts.ts");
  });
});

describe("unmodel/catalog", () => {
  test(`its declaration file stays under ${CATALOG_DECLARATION_BUDGET_KIB} KiB`, () => {
    const file = join(DIST, "catalog", "index.d.ts");
    expect(existsSync(file), "dist declaration for catalog").toBe(true);
    const kib = statSync(file).size / 1024;
    expect(kib, `catalog/index.d.ts is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(
      CATALOG_DECLARATION_BUDGET_KIB,
    );
  });

  test("its declaration names no generated namespace — that is what the annotation buys", () => {
    const file = join(DIST, "catalog", "index.d.ts");
    const text = readFileSync(file, "utf8");
    // One import, and it is the shared core types chunk. A `.gen` SPECIFIER
    // here means the widening was dropped and the 3.6 MB came with it. (The
    // prose in the doc comment mentions `.gen`, hence the specifier-shaped
    // pattern rather than a bare substring.)
    expect(text).not.toMatch(/from "[^"]*\.gen/);
    expect(text.match(/^import /gm) ?? []).toHaveLength(1);
  });

  test(`the opt-in typed entry stays under ${TYPED_CATALOG_DECLARATION_BUDGET_KIB} KiB`, () => {
    const file = join(DIST, "catalog", "typed.gen.d.ts");
    expect(existsSync(file), "dist declaration for catalog/typed").toBe(true);
    const kib = statSync(file).size / 1024;
    expect(kib, `catalog/typed.gen.d.ts is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(
      TYPED_CATALOG_DECLARATION_BUDGET_KIB,
    );
    // …and that it IS the heavy one, so a future regression cannot pass by
    // quietly widening both halves back to the same cheap shape.
    expect(kib).toBeGreaterThan(CATALOG_DECLARATION_BUDGET_KIB * 100);
  });

  test("both entries share one runtime object — the split is declarations only", () => {
    const cheap = readFileSync(join(DIST, "catalog", "index.js"), "utf8");
    const typed = readFileSync(join(DIST, "catalog", "typed.gen.js"), "utf8");
    // `index.js` imports the registry rather than declaring a second copy of
    // it; a caller who reaches for both entries pays for one.
    expect(cheap).toMatch(/from "\.\.\/typed\.gen-/);
    expect(typed).toMatch(/from "\.\.\/typed\.gen-/);
  });
});

describe("unmodel/chat", () => {
  test(`stays under ${CHAT_BUDGET_KIB} KiB`, () => {
    expect(existsSync(chatEntry()), "dist entry for chat").toBe(true);
    const kib = transitiveBytes(chatEntry()) / 1024;
    expect(kib, `chat is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(CHAT_BUDGET_KIB);
  });

  test(`its declaration file stays under ${CHAT_DECLARATION_BUDGET_KIB} KiB`, () => {
    const file = join(DIST, "chat", "index.d.ts");
    expect(existsSync(file), "dist declaration for chat").toBe(true);
    const kib = statSync(file).size / 1024;
    expect(kib, `chat/index.d.ts is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(
      CHAT_DECLARATION_BUDGET_KIB,
    );
  });

  test("its graph contains the compiler's own modules", () => {
    const modules = new Set(sourceModulesOf(chatEntry()));
    // Every module under src/chat that emits runtime code has to actually be
    // reached — a compiler step that quietly stopped being part of the entry
    // would show up here and nowhere else.
    //
    // `providers.ts` is the one exception and is pinned separately: it exports
    // a single const used exactly once, so rolldown folds it into the entry's
    // `createChat({ … })` call and emits no region marker for it.
    for (const module of [
      "src/chat/compile.ts",
      "src/chat/encode.ts",
      "src/chat/factory.ts",
      "src/chat/index.ts",
      "src/chat/media-paths.ts",
      "src/chat/refs.ts",
      "src/chat/schema.ts",
      "src/chat/validate.ts",
      "src/chat/wire-paths.ts",
    ]) {
      expect([...modules], `${module} is not in the chat graph`).toContain(module);
    }

    // The registry, inlined: one key per statically addressable provider.
    const entry = readFileSync(chatEntry(), "utf8");
    const registry = entry.slice(entry.indexOf("createChat({"), entry.indexOf("createChat({") + 2000);
    for (const provider of ["alibaba", "anthropic", "google", "openai", "zhipuai"]) {
      expect(registry, `${provider} is missing from the inlined registry`).toContain(provider);
    }
    expect(entry.includes('"fireworks-ai":')).toBe(true);
  });

  /**
   * The 51 provider modules the registry drags in, enumerated.
   *
   * Counting *directories* — which is all the import-graph rule can do — says
   * 32 and stays 32 no matter what a barrel grows. 29 of the 32 providers ship
   * only an `index.ts`, so the registry has to import a barrel for them, and a
   * barrel re-exports whatever its provider adds next: `../providers/mistral`
   * already pulls a transcription endpoint and its audio catalog (~22 KiB) into
   * a chat entry. That is a fact worth a name in a diff, not headroom to be
   * absorbed silently.
   *
   * Two entries look surprising and are legitimate: `google/chat-tts-overlay.ts`
   * is imported by `google/chat.ts` for `chatModels`, and `google/veo-models.ts`
   * by `google/constraints.ts` for its media rules — both leaf-driven, not
   * barrel leakage.
   *
   * **51 → 54 with the google speech surfaces**, and all three are google's,
   * all three are leaf-driven, and none of them is a catalog:
   *
   * - `google/tts-constraints.ts` and `google/audio-constraints.ts` are the two
   *   import-free leaves the TTS/STT constants moved into (`google.tts` may not
   *   reach `google/constraints.ts`, which reads the generated catalog). They
   *   were always in this graph — as bytes inside `constraints.ts` — and are
   *   now named.
   * - `google/tts-checks.ts` is the shared speech check battery `chat.ts` now
   *   CALLS instead of owning. Same reason: those checks were already here, in
   *   `chat.ts`'s body, and the module boundary is what lets `google.tts` run
   *   the identical rules.
   *
   * `google/tts-models.ts` in the old list is `google/chat-tts-overlay.ts` in
   * the new one — a rename, not a departure.
   *
   * **54 → 55 with the values entries**, and the one that joined is a *move*
   * rather than an addition: `google/image-constraints.ts` is the import-free
   * leaf the Imagen and Gemini-image value spaces went to so that
   * `unmodel/google/values` could publish them without `src/catalog/google.gen.ts`
   * riding along (26.1 → 3.6 KiB on a shaken one-import measurement).
   * `google/constraints.ts` re-exports every name, so those bytes were already
   * in this graph — inside `constraints.ts` — and this line is where they went.
   *
   * **55 → 59 with the 2026-11-12 model wave.** Two are google's:
   * `google/thinking-constraints.ts` is the import-free leaf the thinking
   * tables moved to so `google/tts-checks.ts` can enforce the Gemini 4 rules
   * for all three generateContent surfaces (bytes that were inside
   * `constraints.ts`), and `google/tts-models.ts` is reached by the chat
   * overlay for the two Gemini 3.8 TTS hand rows models.dev does not carry.
   *
   * The other two are mistral's chat rules, and both are chat's own,
   * not barrel leakage: `mistral/chat-models.ts` is the catalog `mistral.chat`
   * now validates against (the vendor aliases and doc corrections models.dev
   * lacks, layered on the generated catalog already in this graph), and
   * `mistral/constraints.ts` is the type-only leaf holding the Large 4 / GLM 5.3
   * `reasoning_effort` ladders — the groq/upstage pattern.
   *
   * **+1 (→ 60) with `minimax/constraints.ts`** (2026-11-12): the MiniMax-M3 /
   * M3.1-Flash deny and enum tables, a types-only literal leaf imported by
   * `minimax/chat.ts` — the groq/upstage shape, not barrel leakage.
   *
   * **+1 (→ 61) with zhipuai's GLM-5.3 rules** (61 measured, 2026-11-12):
   * `zhipuai/constraints.ts` is the import-free enum leaf
   * `retarget/target-constraints.ts` registers for `.toApi("zhipuai")`, the
   * same shape as `groq/constraints.ts`. No catalog came with it.
   *
   * **+1 (→ 62) with `anthropic/model-ids.ts`** (2026-11-13): the import-free
   * id lists the anthropic codec spells reasoning by, split out of
   * `anthropic/constraints.ts` (which re-exports them) so the factory entry
   * can carry them without the constraint tables. A move, not new data.
   * **+1 (→ 62) with `deepseek/wire.ts`** (2026-11-13): the wire leaf that
   * types and validates DeepSeek's own content parts and top-level params, so
   * `deepseek.chat` stops refusing documented image shapes. It imports zod and
   * the dialect's wire leaf only; no catalog came with it.
   * **+1 (→ 62) with `minimax/wire.ts`** (2026-11-12): `minimax.chat`'s wire
   * leaf — the `video_url` user part and `image_url.detail: "default"` the
   * shared dialect refuses, as the schema `minimax/chat.ts` validates
   * against. Chat's own, imported by the chat leaf, not barrel leakage.
   * **+1 (→ 62) with `stepfun/constraints.ts`** (2026-11-12): the
   * step-3.5-flash-2603 `reasoning_effort` ladder, a types-only literal leaf
   * imported by `stepfun/chat.ts` — the groq/mistral shape, not barrel leakage.
   *
   * **+3 (→ 65) with revana** (2026-11-13): `revana/chat.ts`, its generated
   * chat slice `revana/gen/models-chat.gen.ts` and `revana/urls.ts` — the
   * oai-base shape every router in this graph has. No media slice came with
   * it.
   */
  test("its provider graph is exactly the enumerated 65 modules", () => {
    const modules = sourceModulesOf(chatEntry()).filter((m) => m.startsWith("src/providers/"));
    expect(modules).toEqual([
      "src/providers/alibaba/chat.ts",
      "src/providers/anthropic/chat.ts",
      "src/providers/anthropic/constraints.ts",
      "src/providers/anthropic/interop.ts",
      "src/providers/anthropic/model-ids.ts",
      "src/providers/anthropic/wire.ts",
      "src/providers/baseten/index.ts",
      "src/providers/cerebras/index.ts",
      "src/providers/deepinfra/index.ts",
      "src/providers/deepseek/index.ts",
      "src/providers/deepseek/wire.ts",
      "src/providers/fireworks-ai/index.ts",
      "src/providers/friendli/index.ts",
      "src/providers/google/audio-constraints.ts",
      "src/providers/google/chat-tts-overlay.ts",
      "src/providers/google/chat.ts",
      "src/providers/google/constraints.ts",
      "src/providers/google/image-constraints.ts",
      "src/providers/google/interop.ts",
      "src/providers/google/model-path.ts",
      "src/providers/google/thinking-constraints.ts",
      "src/providers/google/tts-checks.ts",
      "src/providers/google/tts-constraints.ts",
      "src/providers/google/tts-models.ts",
      "src/providers/google/veo-models.ts",
      "src/providers/google/wire.ts",
      "src/providers/groq/constraints.ts",
      "src/providers/groq/index.ts",
      "src/providers/huggingface/index.ts",
      "src/providers/inception/index.ts",
      "src/providers/longcat/index.ts",
      "src/providers/meta/index.ts",
      // A chat.ts LEAF (the anthropic/google/openai pattern), cut when the
      // voice-creation wave landed: importing the minimax barrel here dragged
      // the new voiceClone/voiceDesign validators (plus the media catalog and
      // tts.ts they import) into every chat bundle, and unlike mistral's
      // enumerated leakage above, that graph would keep growing with each
      // minimax media endpoint. The leaf pins chat's minimax cost to the chat
      // dialect + its two generated catalogs, permanently.
      "src/providers/minimax/chat.ts",
      "src/providers/minimax/constraints.ts",
      "src/providers/minimax/wire.ts",
      // Barrel leakage, measured: mistral's index re-exports its transcribe
      // endpoint. Deleting these three lines requires giving mistral a
      // `chat.ts` leaf, not loosening the assertion.
      "src/providers/mistral/audio-models.ts",
      // Chat's own: the overlaid catalog and the reasoning_effort ladders.
      "src/providers/mistral/chat-models.ts",
      "src/providers/mistral/constraints.ts",
      "src/providers/mistral/index.ts",
      "src/providers/mistral/stt.ts",
      "src/providers/mistral/transcription-check.ts",
      "src/providers/moonshotai/index.ts",
      "src/providers/nebius/index.ts",
      "src/providers/novita-ai/index.ts",
      "src/providers/nvidia/index.ts",
      "src/providers/openai-compatible/chat-completions.ts",
      "src/providers/openai-compatible/check.ts",
      "src/providers/openai-compatible/index.ts",
      "src/providers/openai-compatible/interop.ts",
      "src/providers/openai-compatible/wire.ts",
      "src/providers/openai/chat.ts",
      "src/providers/openai/constraints.ts",
      "src/providers/openrouter/index.ts",
      "src/providers/perplexity/index.ts",
      "src/providers/revana/chat.ts",
      "src/providers/revana/gen/models-chat.gen.ts",
      "src/providers/revana/urls.ts",
      "src/providers/sarvam/index.ts",
      "src/providers/scaleway/index.ts",
      "src/providers/siliconflow/index.ts",
      "src/providers/stepfun/chat.ts",
      "src/providers/stepfun/constraints.ts",
      "src/providers/togetherai/index.ts",
      "src/providers/upstage/index.ts",
      "src/providers/vercel/index.ts",
      "src/providers/xai/chat.ts",
      "src/providers/zhipuai/constraints.ts",
      "src/providers/zhipuai/index.ts",
    ]);
  });

  test("its graph contains the ready registry's exact catalogs and availability", () => {
    const modules = sourceModulesOf(chatEntry());
    // A vacuous scan would be worse than no scan.
    expect(modules).toContain("src/chat/index.ts");
    expect(modules).toContain("src/catalog/chat-profiles.gen.ts");

    expect(modules.filter((m) => m.startsWith("src/catalog/availability/"))).toEqual([
      "src/catalog/availability/alibaba.gen.ts",
      "src/catalog/availability/anthropic.gen.ts",
      "src/catalog/availability/baseten.gen.ts",
      "src/catalog/availability/deepseek.gen.ts",
      "src/catalog/availability/friendli.gen.ts",
      "src/catalog/availability/google.gen.ts",
      "src/catalog/availability/meta.gen.ts",
      // A region of its own because minimax/chat.ts's chunk holds a second
      // module (constraints.ts); in a one-module chunk the bundler inlines this
      // single-use table at its call site — the same bytes, unnamed.
      "src/catalog/availability/minimax.gen.ts",
      "src/catalog/availability/mistral.gen.ts",
      // Not new bytes: this table was always in the graph, inlined into its
      // importer with no region marker. It keeps its own region since
      // moonshotai's index.ts declares constraint tables before the
      // createOpenAICompatible call (measured 2026-11-12).
      "src/catalog/availability/moonshotai.gen.ts",
      "src/catalog/availability/nebius.gen.ts",
      "src/catalog/availability/nvidia.gen.ts",
      "src/catalog/availability/openai.gen.ts",
      // Not new bytes either, for moonshotai's reason: perplexity's index.ts
      // builds its content-chunk schema before the createOpenAICompatible
      // call, so the table keeps its own region (measured 2026-11-13).
      "src/catalog/availability/perplexity.gen.ts",
      "src/catalog/availability/scaleway.gen.ts",
      "src/catalog/availability/siliconflow.gen.ts",
      "src/catalog/availability/stepfun.gen.ts",
      "src/catalog/availability/xai.gen.ts",
      // Not new bytes either, for moonshotai's reason: zhipuai's index.ts
      // declares `chatModels` (its file-input correction) before the
      // createOpenAICompatible call (measured 2026-11-13).
      "src/catalog/availability/zhipuai.gen.ts",
    ]);

    const CHAT_TABLES = new Set([
      "src/catalog/chat-profiles.gen.ts",
      "src/catalog/chat-refs.gen.ts",
    ]);
    const catalogs = modules.filter(
      (m) =>
        /^src\/catalog\/.*\.gen\.ts$/.test(m) &&
        !m.startsWith("src/catalog/availability/") &&
        !CHAT_TABLES.has(m),
    );
    expect(catalogs).toEqual([
      "src/catalog/alibaba.gen.ts",
      "src/catalog/anthropic.gen.ts",
      "src/catalog/baseten.gen.ts",
      "src/catalog/cerebras.gen.ts",
      "src/catalog/deepinfra.gen.ts",
      "src/catalog/deepseek.gen.ts",
      "src/catalog/fireworks-ai.gen.ts",
      "src/catalog/friendli.gen.ts",
      "src/catalog/google.gen.ts",
      "src/catalog/groq.gen.ts",
      "src/catalog/huggingface.gen.ts",
      "src/catalog/inception.gen.ts",
      "src/catalog/longcat.gen.ts",
      "src/catalog/meta.gen.ts",
      "src/catalog/minimax.gen.ts",
      "src/catalog/mistral.gen.ts",
      "src/catalog/moonshotai.gen.ts",
      "src/catalog/nebius.gen.ts",
      "src/catalog/novita-ai.gen.ts",
      "src/catalog/nvidia.gen.ts",
      "src/catalog/openai.gen.ts",
      "src/catalog/openrouter.gen.ts",
      "src/catalog/perplexity.gen.ts",
      "src/catalog/sarvam.gen.ts",
      "src/catalog/scaleway.gen.ts",
      "src/catalog/siliconflow.gen.ts",
      "src/catalog/stepfun.gen.ts",
      "src/catalog/togetherai.gen.ts",
      "src/catalog/upstage.gen.ts",
      "src/catalog/vercel.gen.ts",
      "src/catalog/xai.gen.ts",
      "src/catalog/zhipuai.gen.ts",
    ]);
  });

  test("it reaches exactly three codecs — one per dialect it compiles to", () => {
    // Each codec is ~20 KiB. A fourth means a dialect was added (fine, update
    // this) or a provider barrel leaked in (not fine).
    const codecs = sourceModulesOf(chatEntry()).filter((m) => m.endsWith("/interop.ts"));
    expect(codecs.sort()).toEqual([
      "src/providers/anthropic/interop.ts",
      "src/providers/google/interop.ts",
      "src/providers/openai-compatible/interop.ts",
    ]);
  });
});

describe("unmodel/chat/factory", () => {
  test(`stays under ${CHAT_FACTORY_BUDGET_KIB} KiB before providers are supplied`, () => {
    expect(existsSync(chatFactoryEntry()), "dist entry for chat/factory").toBe(true);
    const kib = transitiveBytes(chatFactoryEntry()) / 1024;
    expect(kib, `chat/factory is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(
      CHAT_FACTORY_BUDGET_KIB,
    );
  });

  test("contains the compiler and codecs, but no ready registry or provider data", () => {
    const modules = sourceModulesOf(chatFactoryEntry());
    expect(modules).toContain("src/chat/factory.ts");
    expect(modules).not.toContain("src/chat/index.ts");
    expect(modules).not.toContain("src/chat/providers.ts");
    expect(modules).not.toContain("src/catalog/chat-profiles.gen.ts");
    expect(modules.filter((m) => /^src\/catalog\/.*\.gen\.ts$/.test(m))).toEqual([]);

    // Not "no endpoint validator" — *no provider module at all* beyond the
    // three codecs the compiler is made of. A catalog, a constraint table or a
    // wire schema arriving here would mean the narrow entry had quietly
    // acquired a provider, which is the one thing it exists not to do. The
    // one leaf beside them is the anthropic codec's import-free id lists
    // (which models have no thinking budget, which say "off" as
    // `between_tools`) — data the codec compiles by, not a table it checks.
    expect(modules.filter((m) => m.startsWith("src/providers/"))).toEqual([
      "src/providers/anthropic/interop.ts",
      "src/providers/anthropic/model-ids.ts",
      "src/providers/google/interop.ts",
      "src/providers/openai-compatible/interop.ts",
    ]);
  });

  test("its declaration graph does not reference the ready registry", () => {
    const declarations = transitiveDeclarations(join(DIST, "chat", "factory.d.ts"));
    const text = declarations.map((file) => readFileSync(file, "utf8")).join("\n");
    expect(text).not.toContain("CHAT_PROVIDER_VALIDATORS");
    expect(text).not.toContain("src/chat/providers.d.ts");
    expect(text).not.toContain("src/chat/index.d.ts");
  });
});

describe("unified media entries", () => {
  test("all fourteen are built, so the assertions below assert something", () => {
    expect(new Set(ALL_UNIFIED_ENTRIES).size).toBe(14);
    for (const name of ALL_UNIFIED_ENTRIES) {
      expect(existsSync(unifiedEntry(name)), `dist entry for unified/${name}`).toBe(true);
    }
  });

  /**
   * Every one of the six now ships a pack, so every one has a budget below.
   * Asserted as a *property of this file* rather than left to reading: a
   * seventh category, or a pack whose budget nobody wrote down, fails here
   * instead of shipping unmeasured.
   */
  test("every entry has a budget of its own", () => {
    expect(Object.keys(PACK_BUDGET_KIB).sort()).toEqual([...ALL_UNIFIED_ENTRIES].sort());
  });

  test.each(Object.entries(PACK_DECLARATION_BUDGET_KIB))(
    "unmodel/%s declares under %i KiB",
    (name, budget) => {
      const entry = join(DIST, "unified", `${name}.d.ts`);
      expect(existsSync(entry), `dist declaration for ${name}`).toBe(true);
      const kib =
        transitiveDeclarations(entry).reduce((total, file) => total + statSync(file).size, 0) / 1024;
      expect(kib, `unified/${name}.d.ts graph is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(budget);
    },
  );

  test.each(Object.entries(PACK_BUDGET_KIB))("unmodel/%s stays under %i KiB", (name, budget) => {
    const kib = transitiveBytes(unifiedEntry(name)) / 1024;
    expect(kib, `unified/${name} is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(budget);
  });

  /**
   * The property every pack shares, in one place: a pack is provider validators
   * plus the kernel plus the four-layer engine, and **never** the retarget layer
   * or the availability data. Both are dead weight in a media bundle — a
   * `Validated` from a unified call carries `.toSdk` and no `.toApi` — and both
   * are one careless barrel import away.
   *
   * The per-pack tests below add the parts that differ: which providers, which
   * catalogs, which endpoint modules.
   */
  test.each(ALL_UNIFIED_ENTRIES)("unmodel/%s carries no retarget or availability layer", (name) => {
    const modules = sourceModulesOf(unifiedEntry(name));
    // A vacuous scan would be worse than no scan.
    expect(modules).toContain(`src/unified/${name}.ts`);
    expect(modules).toContain("src/core/unified/kernel.ts");
    expect(modules).toContain("src/core/pipeline.ts");

    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/catalog/availability/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
  });

  /**
   * The MEDIA half of the same property, added when `.toApi("fal")` landed.
   *
   * The rule above catches the chat retarget layer by directory
   * (`src/retarget/**`) and by basename (`interop.ts`); neither pattern would
   * catch `core/translate/media-retarget.ts`, which lives in core, or a
   * `fal-target.ts` leaf, which lives in a provider directory a pack already
   * reaches. So they are named.
   *
   * This is the assertion the whole seam placement exists to satisfy. A
   * `Validated` from a unified call has no `.toApi` on its declared type, so
   * every byte of the engine and every overlap table would be dead weight
   * here — and both are one careless import away, because the obvious place to
   * wire `api:` is the endpoint module's own `finalize`, which is precisely
   * the module twelve packs reach.
   */
  test.each(ALL_UNIFIED_ENTRIES)("unmodel/%s carries no media retarget seam", (name) => {
    const modules = sourceModulesOf(unifiedEntry(name));
    expect(modules).toContain(`src/unified/${name}.ts`);

    expect(modules.filter((m) => MEDIA_RETARGET_MODULES.includes(m))).toEqual([]);
    expect(modules.filter((m) => /\/fal-target\.ts$/.test(m))).toEqual([]);
  });
});

/**
 * The media retarget seam, from the other side.
 *
 * The pack tests above are negative, and a negative assertion is only worth
 * something when the positive one holds somewhere: if `withApiTarget` were
 * deleted tomorrow, every "no media retarget seam" test would still pass. So
 * this names the six entries that DO carry it and checks the modules are
 * really there.
 */
describe("the media retarget seam", () => {
  test.each(MEDIA_RETARGET_ENTRIES)(
    "unmodel/$provider carries the engine, the target table and its own overlap table",
    ({ provider, falTarget }) => {
      const modules = sourceModulesOf(entryFile(provider));
      for (const required of [...MEDIA_RETARGET_MODULES, falTarget]) {
        expect(modules, `unmodel/${provider} must reach ${required}`).toContain(required);
      }
    },
  );

  /**
   * And that it is reached from the BARREL, not from an endpoint module —
   * which is the fact that keeps the packs clean. `unified-<category>.ts`
   * leaves import `./video` / `./tts` / `./image`; if a `fal-target` import
   * appeared in one of those, this fails and the pack tests fail with it.
   */
  test("no adapter leaf or endpoint module imports a fal-target", () => {
    const providers = join(ROOT, "src", "providers");
    const offenders: string[] = [];
    for (const provider of readdirSync(providers)) {
      const dir = join(providers, provider);
      if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".ts") || file === "index.ts" || file === "fal-target.ts") continue;
        if (file.endsWith(".test.ts") || file.endsWith(".test-d.ts")) continue;
        const text = readFileSync(join(dir, file), "utf8");
        if (/from\s+["']\.\/fal-target["']/.test(text)) {
          offenders.push(`src/providers/${provider}/${file}`);
        }
      }
    }
    expect(
      offenders,
      "only src/providers/<p>/index.ts may import ./fal-target — every other module in the " +
        "directory is reachable from a category pack, which must not pay for the retarget seam",
    ).toEqual([]);
  });
});

describe("unmodel/tts (the first ready-made pack)", () => {
  /**
   * The composition assertion, in the shape the kernel-only one had before a
   * pack existed: the *list* is what does the work, not the byte count.
   *
   * A pack that reaches a sixteenth provider, or that drags in a generated
   * catalog because someone imported `providers/<p>/index.ts` instead of the
   * adapter leaf, fails here in the diff that causes it — which is the whole
   * reason the adapters import `./tts` and not `.`.
   */
  test("it reaches exactly the fifteen tts providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("tts"));
    expect(modules).toContain("src/unified/tts.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(TTS_PACK_PROVIDERS);

    // One adapter leaf per provider, and it is what pulled the provider in.
    // The providers that serve more than one category split their adapter per
    // category, and this pack imports only the speech half — see the
    // independence test below. Which providers those are is read off disk by
    // {@link splitProviders} rather than listed here, so a provider that grows
    // a second category cannot quietly go on being checked against its barrel.
    // Google has the most to lose by a barrel: `google/unified.ts` also exports
    // the Imagen, Veo and stt adapters, and reaching it here would put three
    // more validators and the generated catalog in a tts bundle.
    const SPLIT = splitProviders();
    for (const provider of TTS_PACK_PROVIDERS) {
      const leaf = SPLIT.has(provider) ? "unified-tts" : "unified";
      expect(modules).toContain(`src/providers/${provider}/${leaf}.ts`);
      expect(modules).toContain(`src/providers/${provider}/tts.ts`);
      // The barrel is never in a pack's graph: importing it would pull the
      // other categories' adapters — and their catalogs — in with it.
      if (SPLIT.has(provider)) {
        expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
      }
    }
  });

  test("its graph carries no generated catalog, availability data or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("tts"));
    // Every TTS provider here keys off a hand-written catalog in its own
    // directory, so a `src/catalog/*.gen.ts` in this graph means a provider
    // barrel leaked in — 40–400 KiB of data for zero findings.
    expect(modules.filter((m) => m.startsWith("src/catalog/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    // …but the four-layer engine IS here now, unlike in a kernel-only entry:
    // the pack's whole point is ending in the providers' own validators.
    expect(modules).toContain("src/core/pipeline.ts");
  });

  /**
   * Google is the one provider whose TTS surface shares a *route* with a chat
   * validator, so the zero-catalog assertion above is only half the story: what
   * keeps it true is that `google.tts` reaches the two **import-free**
   * constraint leaves rather than `google/constraints.ts`, which reads
   * `src/catalog/google.gen.ts` and `./veo-models.ts`. One edge from
   * `unified-tts.ts` or `tts.ts` to that module would put ~90 KiB of generated
   * rows and the whole Veo table into a tts bundle — and it would fail above
   * as a bare list mismatch, which says nothing about the cause. These name it.
   */
  test("google reaches the import-free leaves, never the constraint tables", () => {
    const modules = sourceModulesOf(unifiedEntry("tts"));
    expect(modules).toContain("src/providers/google/unified-tts.ts");
    expect(modules).toContain("src/providers/google/tts-constraints.ts");
    expect(modules).toContain("src/providers/google/tts-models.ts");

    expect(modules).not.toContain("src/providers/google/constraints.ts");
    expect(modules).not.toContain("src/providers/google/veo-models.ts");
    expect(modules).not.toContain("src/providers/google/chat.ts");
    expect(modules).not.toContain("src/providers/google/chat-tts-overlay.ts");
    expect(modules).not.toContain("src/providers/google/stt.ts");
    expect(modules).not.toContain("src/providers/google/audio-constraints.ts");
    expect(modules).not.toContain("src/providers/google/index.ts");
    expect(modules).not.toContain("src/providers/google/interop.ts");
  });
});

describe("unmodel/image (the second ready-made pack)", () => {
  /**
   * The composition assertion, and the one doing the real work: a pack that
   * reaches a sixteenth provider, or that drags in a generated catalog because
   * someone imported `providers/<p>/index.ts` instead of the adapter leaf,
   * fails here in the diff that causes it.
   */
  test("it reaches exactly the nineteen image providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("image"));
    expect(modules).toContain("src/unified/image.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(IMAGE_PACK_PROVIDERS);

    // One adapter leaf per provider, and it is what pulled the provider in.
    // The providers that serve more than one category split their adapter per
    // category, and each pack imports only its own half — which is what the
    // independence test below is measuring in bytes. fal is the newest and the
    // starkest: one `unified.ts` holding both its adapters would put 17
    // editing endpoints' narrowing tables and their schema into a pack that
    // can never call them.
    const SPLIT = splitProviders();
    for (const provider of IMAGE_PACK_PROVIDERS) {
      const leaf = SPLIT.has(provider) ? "unified-image" : "unified";
      expect(modules).toContain(`src/providers/${provider}/${leaf}.ts`);
      // The barrel is never in a pack's graph: importing it would pull the
      // other categories' adapters — and their catalogs — in with it.
      if (SPLIT.has(provider)) {
        expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
      }
    }
    // Every provider's generation endpoint module is addressed as `image.ts`,
    // which is the rename made structural: the pack cannot reach a provider
    // except through a file with the uniform name.
    for (const provider of IMAGE_PACK_PROVIDERS) {
      if (provider === "vidu") continue; // its route file is image-from-reference.ts
      expect(modules).toContain(`src/providers/${provider}/image.ts`);
    }
    expect(modules).toContain("src/providers/vidu/image-from-reference.ts");

    // revana's split is by SLICE: the picture rows, and none of the video,
    // speech, music or chat ones the same route also serves.
    for (const slice of ["video", "tts", "music", "chat"]) {
      expect(modules).not.toContain(`src/providers/revana/gen/models-${slice}.gen.ts`);
    }
    for (const slice of ["video", "tts", "music"]) {
      expect(modules).not.toContain(`src/providers/revana/gen/shapes-${slice}.gen.ts`);
    }
    expect(modules).not.toContain("src/providers/revana/models.ts");

    // higgsfield's split is by OUTPUT TYPE, and then by pack: the image rows
    // and this pack's own unified rows, never the video half, the editing
    // pack's rows, or the merged catalog.
    expect(modules).toContain("src/providers/higgsfield/gen/image-params.gen.ts");
    for (const file of HIGGSFIELD_VIDEO_HALF) {
      expect(modules).not.toContain(`src/providers/higgsfield/${file}`);
    }
    expect(modules).not.toContain("src/providers/higgsfield/gen/image-edit-params.gen.ts");
    expect(modules).not.toContain("src/providers/higgsfield/models.ts");
  });

  test("its graph carries exactly two catalogs, and no availability or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("image"));
    // The failure this pins is a provider barrel: `google/unified.ts` importing
    // `.` instead of `./image` would put the gemini chat codec, the translate
    // hub and three more catalogs into a pack that can never call them.
    expect(modules.filter((m) => m.startsWith("src/catalog/")).sort()).toEqual(IMAGE_PACK_CATALOGS);
    expect(modules.filter((m) => m.startsWith("src/catalog/availability/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    expect(modules).not.toContain("src/providers/google/chat.ts");
    // …but the four-layer engine IS here: the pack ends in the providers' own
    // validators.
    expect(modules).toContain("src/core/pipeline.ts");
  });

  test("the two packs are independent — neither pulls the other in", () => {
    const image = sourceModulesOf(unifiedEntry("image"));
    const tts = sourceModulesOf(unifiedEntry("tts"));
    expect(image).not.toContain("src/unified/tts.ts");
    expect(tts).not.toContain("src/unified/image.ts");
    // openai is in both packs and must contribute only the endpoint each pack
    // needs. This is what the per-category adapter split buys, and it is worth
    // 39 KiB: one module exporting both adapters is one *entry* chunk holding
    // both, so `unmodel/tts` carried OpenAI's image catalog — and the
    // generated `src/catalog/openai.gen.ts` behind it — for nothing.
    expect(image).not.toContain("src/providers/openai/tts.ts");
    expect(tts).not.toContain("src/providers/openai/image.ts");
    expect(tts.filter((m) => m.startsWith("src/catalog/"))).toEqual([]);
  });
});

describe("unmodel/video (the third ready-made pack)", () => {
  /**
   * The composition assertion. This pack is the one where "exactly these
   * providers" is doing the most work: seven of the sixteen also serve an image
   * or speech surface, so an adapter that imported its provider's barrel instead
   * of the video leaf would drag a second category's validators and catalogs in
   * without changing a single import in `src/unified/video.ts`.
   */
  test("it reaches exactly the sixteen video providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("video"));
    expect(modules).toContain("src/unified/video.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(VIDEO_PACK_PROVIDERS);

    // pixverse and lightricks serve video only, so their adapter is the
    // unsuffixed leaf; the other fourteen split per category. fal is the sharpest
    // case for the split in this pack: it serves FIVE categories, so a barrel
    // import here would drag its image, image-edit, lipsync and avatar
    // surfaces — validators, union schemas and generated rows — into a video
    // bundle that can never call them.
    //
    // atlascloud serves ONE category and still splits, which is the interesting
    // row: `unified.ts` there is a one-line barrel over `unified-video.ts`, so
    // this loop demands the leaf and forbids the barrel at a provider that has
    // nothing behind the barrel to leak. That is deliberate — the shape is what
    // lets a second Atlas category (image, tts) join without moving a single
    // import in `src/unified/video.ts`, and a pack that had come to depend on
    // the barrel would break on the day it did.
    const SINGLE = new Set(["pixverse", "lightricks"]);
    for (const provider of VIDEO_PACK_PROVIDERS) {
      const leaf = SINGLE.has(provider) ? "unified" : "unified-video";
      expect(modules).toContain(`src/providers/${provider}/${leaf}.ts`);
      if (!SINGLE.has(provider)) {
        expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
      }
      // Every provider's primary generation endpoint is addressed as
      // `video.ts`, which is the rename made structural: the pack cannot reach
      // a provider except through a file with the uniform name.
      expect(modules).toContain(`src/providers/${provider}/video.ts`);
    }

    // revana serves eight categories from ONE route, so its split is by SLICE
    // rather than by endpoint module: `revana.video` carries the video rows,
    // and none of the picture, speech or music ones the same body also serves.
    for (const slice of ["image", "tts", "music", "chat"]) {
      expect(modules).not.toContain(`src/providers/revana/gen/models-${slice}.gen.ts`);
    }
    for (const slice of ["image", "tts", "music"]) {
      expect(modules).not.toContain(`src/providers/revana/gen/shapes-${slice}.gen.ts`);
    }
    expect(modules).not.toContain("src/providers/revana/models.ts");

    // higgsfield's split is by OUTPUT TYPE: the video rows, and none of the
    // image half the same URL template also serves.
    expect(modules).toContain("src/providers/higgsfield/gen/video-params.gen.ts");
    for (const file of HIGGSFIELD_IMAGE_HALF) {
      expect(modules).not.toContain(`src/providers/higgsfield/${file}`);
    }
    expect(modules).not.toContain("src/providers/higgsfield/models.ts");
  });

  /**
   * The R1 barrel trap, at the one provider added this wave — and stated as a
   * SOURCE fact rather than a graph one, because a graph assertion could not
   * say it: `models.ts` is legitimately in this pack's graph (every video
   * validator names its catalog through `createValidator`'s `catalog:`), so
   * "the pack does not reach it" would be false everywhere and prove nothing.
   *
   * What must hold is narrower and is the thing that actually breaks: the
   * ADAPTER LEAF must not import the catalog. `unmodel/atlascloud/values`
   * re-exports `video-params.ts` for client-side pickers, and one `./models`
   * edge in `unified-video.ts` would put twenty-three catalog rows behind every
   * dropdown — the same failure `test/values-entries.test.ts` budgets against
   * from the other side. The import-free halves (`constraints.ts`,
   * `video-params.ts`) are what it may reach, and the validator is where a
   * model id is looked up.
   */
  test("atlascloud's adapter leaf never imports its catalog (R1)", () => {
    const leaf = readFileSync(
      join(ROOT, "src", "providers", "atlascloud", "unified-video.ts"),
      "utf8",
    );
    const specifiers = [...leaf.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1] as string);
    expect(specifiers).not.toContain("./models");
    expect(specifiers).not.toContain("./pricing");
    // …and the positive half, so the assertion cannot pass by the file having
    // no imports at all.
    expect(specifiers).toContain("./video-params");
    expect(specifiers).toContain("./constraints");
    expect(specifiers).toContain("./video");
  });

  /**
   * The same trap at revana, eight times over — and stated here, beside the
   * rule it instantiates, although only one of the eight leaves is this pack's.
   *
   * Revana serves eight categories from ONE route, so its catalog (`models.ts`)
   * is the union of five generated slices and its barrel (`index.ts`) is nine
   * validators: one edge from any adapter leaf to either would put 237 catalog
   * rows into a one-model pack. Each leaf reaches exactly the validator of the
   * uniformly named file — which carries its own slice — and the import-free
   * `-params` leaf `unmodel/revana/values` republishes.
   */
  test("none of revana's eight adapter leaves imports its catalog or its barrel (R1)", () => {
    const categories = [
      "video",
      "image",
      "image-edit",
      "upscale",
      "lipsync",
      "avatar",
      "tts",
      "music",
    ];
    for (const category of categories) {
      const leaf = readFileSync(
        join(ROOT, "src", "providers", "revana", `unified-${category}.ts`),
        "utf8",
      );
      const specifiers = [...leaf.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1] as string);
      expect(specifiers, category).not.toContain("./models");
      expect(specifiers, category).not.toContain("./index");
      expect(specifiers, category).not.toContain(".");
      expect(specifiers, category).not.toContain("./pricing");
      // …and the positive half, so the assertion cannot pass on an empty file.
      expect(specifiers, category).toContain(`./${category}`);
      expect(specifiers, category).toContain(`./${category}-params`);
    }
  });

  test("its graph carries exactly two catalogs, and no availability or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("video"));
    expect(modules.filter((m) => m.startsWith("src/catalog/")).sort()).toEqual(VIDEO_PACK_CATALOGS);
    // Atlas ships no usable price unit, so its validator declares no `estimate`
    // and `pricing.ts` — the caveat plus the transcription table — is reachable
    // only from `unmodel/atlascloud` and `unmodel/atlascloud/values`, never
    // from a pack. A row that acquired a `cost` would land here first.
    expect(modules).not.toContain("src/providers/atlascloud/pricing.ts");
    expect(modules.filter((m) => m.startsWith("src/catalog/availability/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    expect(modules).not.toContain("src/providers/google/chat.ts");
    // …but the four-layer engine IS here: the pack ends in the providers' own
    // validators.
    expect(modules).toContain("src/core/pipeline.ts");
  });

  test("the three packs are independent — none pulls another's endpoints in", () => {
    const video = sourceModulesOf(unifiedEntry("video"));
    const image = sourceModulesOf(unifiedEntry("image"));
    const tts = sourceModulesOf(unifiedEntry("tts"));
    for (const other of ["image", "tts"]) {
      expect(video).not.toContain(`src/unified/${other}.ts`);
    }
    expect(image).not.toContain("src/unified/video.ts");
    expect(tts).not.toContain("src/unified/video.ts");
    // The seven shared providers contribute one category each, per pack.
    for (const shared of ["openai", "google", "luma", "kling", "runway", "vidu", "bytedance"]) {
      expect(video).not.toContain(`src/providers/${shared}/image.ts`);
      expect(image).not.toContain(`src/providers/${shared}/video.ts`);
    }
    expect(video).not.toContain("src/providers/openai/tts.ts");
    expect(video).not.toContain("src/providers/minimax/tts.ts");
    expect(tts).not.toContain("src/providers/minimax/video.ts");
  });
});

describe("unmodel/stt (the fourth ready-made pack)", () => {
  /**
   * The composition assertion. Six of the twelve also serve a speech surface
   * and two also serve image and video, so an adapter that imported its
   * provider's barrel instead of the transcribe leaf would drag a second
   * category's validators and catalogs in without changing a single import in
   * `src/unified/stt.ts`.
   */
  test("it reaches exactly the twelve stt providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("stt"));
    expect(modules).toContain("src/unified/stt.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(STT_PACK_PROVIDERS);

    // Six of the twelve serve transcription only, so their adapter is the
    // unsuffixed leaf; the other six split per category.
    const SPLIT = splitProviders();
    for (const provider of STT_PACK_PROVIDERS) {
      const leaf = SPLIT.has(provider) ? "unified-stt" : "unified";
      expect(modules).toContain(`src/providers/${provider}/${leaf}.ts`);
      if (SPLIT.has(provider)) {
        expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
      }
      // Every provider's endpoint module is addressed as `transcribe.ts`, which
      // is the rename made structural: the pack cannot reach a provider except
      // through a file with the uniform name. Eight wire spellings —
      // `transcription`, `transcriptions`, `transcript`, `speech-to-text`,
      // `listen`, `pre-recorded`, `jobs`, `stt` — collapse onto one.
      expect(modules).toContain(`src/providers/${provider}/stt.ts`);
    }
  });

  test("its graph carries exactly two catalogs, and no availability or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("stt"));
    expect(modules.filter((m) => m.startsWith("src/catalog/")).sort()).toEqual(
      STT_PACK_CATALOGS,
    );
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    // The chat half of a provider that serves both is the loudest possible
    // leak: `mistral/index.ts` would bring the openai-compatible dialect in,
    // and `google/index.ts` the gemini codec and four more endpoints.
    expect(modules).not.toContain("src/providers/mistral/chat.ts");
    expect(modules).not.toContain("src/providers/google/chat.ts");
    expect(modules).not.toContain("src/providers/google/constraints.ts");
    expect(modules).not.toContain("src/providers/google/veo-models.ts");
    expect(modules).not.toContain("src/providers/google/index.ts");
    // …but the four-layer engine IS here: the pack ends in the providers' own
    // validators.
    expect(modules).toContain("src/core/pipeline.ts");
  });

  test("the speech and transcribe packs share six providers and no endpoints", () => {
    const stt = sourceModulesOf(unifiedEntry("stt"));
    const tts = sourceModulesOf(unifiedEntry("tts"));
    expect(stt).not.toContain("src/unified/tts.ts");
    expect(tts).not.toContain("src/unified/stt.ts");
    const SHARED = ["cartesia", "deepgram", "elevenlabs", "google", "inworld", "openai"];
    // The six shared providers contribute one endpoint each, per pack — this
    // is what the per-category adapter split buys, and it is the reason
    // `unmodel/tts` does not carry twelve STT validators.
    //
    // cartesia is the one exception, and it is the provider's own doing rather
    // than the adapter's: `cartesia/stt.ts` imports `CARTESIA_VERSION` from
    // `./tts`, so the TTS module rides along in this pack for one constant.
    // Pinned as an exception so that a *second* one has to be typed out here.
    for (const shared of SHARED) {
      expect(tts).toContain(`src/providers/${shared}/tts.ts`);
      if (shared !== "cartesia") {
        expect(stt).not.toContain(`src/providers/${shared}/tts.ts`);
      }
    }
    for (const shared of SHARED) {
      expect(stt).toContain(`src/providers/${shared}/stt.ts`);
      expect(tts).not.toContain(`src/providers/${shared}/stt.ts`);
    }
    // Google is *nearly* a second cartesia and deliberately is not: its two
    // surfaces share a check battery, so `google/tts-checks.ts` and
    // `google/tts-constraints.ts` are in BOTH packs — but the validator they
    // were extracted from is in neither's other half, which is exactly what the
    // extraction bought. A `google/tts.ts` in the STT graph would mean the
    // shared battery had been re-absorbed into an endpoint module.
    for (const shared of ["src/providers/google/tts-checks.ts", "src/providers/google/tts-constraints.ts"]) {
      expect(tts).toContain(shared);
      expect(stt).toContain(shared);
    }
  });
});

describe("unmodel/sfx (the smallest ready-made pack)", () => {
  test("it reaches exactly the two sound-effect providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("sfx"));
    expect(modules).toContain("src/unified/sfx.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(SFX_PACK_PROVIDERS);

    // Both providers serve several categories, so both split their adapter and
    // this pack imports only the sound-effect half. The endpoint module is
    // addressed as `sfx.ts` at fal and `sound-effects.ts` at ElevenLabs — the
    // address-vs-wire law in one line: the ADDRESS is `elevenlabs.sfx`, and the
    // file keeps the wire's own name (`POST /v1/sound-generation`), exactly as
    // `anthropic/messages`-shaped names do elsewhere.
    for (const provider of SFX_PACK_PROVIDERS) {
      expect(modules).toContain(`src/providers/${provider}/unified-sfx.ts`);
      expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
    }
    expect(modules).toContain("src/providers/fal/sfx.ts");
    expect(modules).toContain("src/providers/elevenlabs/sound-effects.ts");
  });

  test("it carries neither provider's MUSIC half, which is the whole split", () => {
    const modules = sourceModulesOf(unifiedEntry("sfx"));
    // The one assertion this category exists to be able to make. `music` and
    // `sfx` are separate wires at the one vendor that serves both, and a pack
    // that dragged the 673-line composition-plan schema in for a door creak
    // would be the merge this category refused, made real in bytes.
    expect(modules).not.toContain("src/providers/elevenlabs/music.ts");
    expect(modules).not.toContain("src/providers/elevenlabs/unified-music.ts");
    expect(modules).not.toContain("src/providers/fal/music.ts");
    expect(modules).not.toContain("src/providers/fal/unified-music.ts");
    // ElevenLabs is in five packs; sfx must carry only its sound-effects route.
    expect(modules).not.toContain("src/providers/elevenlabs/tts.ts");
    expect(modules).not.toContain("src/providers/elevenlabs/stt.ts");
    expect(modules).not.toContain("src/providers/elevenlabs/voice-clone.ts");
  });

  test("its graph carries no generated catalog, availability data or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("sfx"));
    expect(modules.filter((m) => m.startsWith("src/catalog/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    expect(modules).toContain("src/core/pipeline.ts");
  });
});

describe("unmodel/sts (the smallest ready-made pack in the library)", () => {
  test("it reaches exactly the two voice-conversion providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("sts"));
    expect(modules).toContain("src/unified/sts.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(STS_PACK_PROVIDERS);

    // Both providers serve several categories, so both split their adapter and
    // this pack imports only the voice-conversion half. Unlike `sfx`, the
    // endpoint module keeps the ADDRESS's own name at both — `sts.ts` — because
    // neither vendor's wire has a noun of its own to keep (`/v1/speech-to-speech`
    // and `/v0/tts/voice_conversion/file` are paths, and §2 forbids naming an
    // address after one).
    for (const provider of STS_PACK_PROVIDERS) {
      expect(modules).toContain(`src/providers/${provider}/unified-sts.ts`);
      expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
      expect(modules).toContain(`src/providers/${provider}/sts.ts`);
    }
  });

  test("it carries no fal graph at all — the only audio pack that does not", () => {
    const modules = sourceModulesOf(unifiedEntry("sts"));
    // fal publishes no voice-conversion endpoint, so this pack pays nothing for
    // `endpoints.gen.ts`, `pricing.gen.ts` and `shared.gen.ts` — the chunks
    // every other audio pack carries whole. That is most of why it lands below
    // `unmodel/voice-design`.
    expect(modules.filter((m) => m.startsWith("src/providers/fal/"))).toEqual([]);
  });

  test("it carries neither provider's other five routes, bar the one it reuses", () => {
    const modules = sourceModulesOf(unifiedEntry("sts"));
    // `elevenlabs/tts.ts` IS here, and deliberately: `sts.ts` reuses its
    // 27-value `output_format` enum and its `ElevenlabsVoiceSettings` rather
    // than declaring a second copy of either. Everything else stays out.
    expect(modules).toContain("src/providers/elevenlabs/tts.ts");
    for (const absent of [
      "src/providers/elevenlabs/stt.ts",
      "src/providers/elevenlabs/music.ts",
      "src/providers/elevenlabs/sound-effects.ts",
      "src/providers/elevenlabs/voice-clone.ts",
      "src/providers/elevenlabs/voice-design.ts",
      "src/providers/elevenlabs/dubbing.ts",
      "src/providers/elevenlabs/dubbing-languages.ts",
      "src/providers/hume/tts.ts",
    ]) {
      expect(modules).not.toContain(absent);
    }
  });

  test("its graph carries no generated catalog, availability data or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("sts"));
    expect(modules.filter((m) => m.startsWith("src/catalog/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    expect(modules).toContain("src/core/pipeline.ts");
  });
});

describe("unmodel/music (the fifth and smallest ready-made pack)", () => {
  test("it reaches exactly the two music providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("music"));
    expect(modules).toContain("src/unified/music.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(MUSIC_PACK_PROVIDERS);

    // Providers that serve more than one category split their adapter per
    // category and this pack imports only the music half; mureka is
    // single-modality, so its adapter honestly lives at `unified.ts` (the
    // smallest-ai arrangement). Every endpoint module is addressed as
    // `music.ts` either way — the rename made structural, exactly as in the
    // other packs.
    const SPLIT = splitProviders();
    for (const provider of MUSIC_PACK_PROVIDERS) {
      const leaf = SPLIT.has(provider) ? "unified-music" : "unified";
      expect(modules).toContain(`src/providers/${provider}/${leaf}.ts`);
      expect(modules).toContain(`src/providers/${provider}/music.ts`);
      if (SPLIT.has(provider)) {
        expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
      }
    }
    // Stability's two audio-conditioned routes are wire-only in v1 — they live
    // in the same module as `music`, so what this pins is that no *adapter*
    // exists for them and no other Stability route joined the graph.
    expect(modules.filter((m) => /^src\/providers\/stability\/unified/.test(m))).toEqual([
      "src/providers/stability/unified-music.ts",
    ]);
  });

  test("its graph carries no generated catalog, availability data or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("music"));
    expect(modules.filter((m) => m.startsWith("src/catalog/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    // ElevenLabs is in three packs; music must carry only its music endpoint.
    expect(modules).not.toContain("src/providers/elevenlabs/tts.ts");
    expect(modules).not.toContain("src/providers/elevenlabs/stt.ts");
    // Stability is in two; music must not carry the Stable Image routes.
    expect(modules).not.toContain("src/providers/stability/image.ts");
    expect(modules).toContain("src/core/pipeline.ts");
  });

  test("the packs are independent — none pulls another's entry in", () => {
    for (const name of ALL_UNIFIED_ENTRIES) {
      const modules = sourceModulesOf(unifiedEntry(name));
      for (const other of ALL_UNIFIED_ENTRIES) {
        if (other === name) continue;
        expect(modules, `unified/${name} pulls unified/${other}`).not.toContain(
          `src/unified/${other}.ts`,
        );
      }
    }
  });
});

/**
 * The three media packs with a native half, checked together because the
 * assertion that matters most is a COMPARISON.
 *
 * `fal-ai/sync-lipsync/v3` and `fal-ai/sync-lipsync/v3/image-to-video` are one
 * vendor's one model on two routes, and they are in different categories. If
 * the per-category adapter split ever slipped, the symptom would not be a
 * budget overrun — it would be these two packs quietly becoming the same
 * bundle. So each is pinned to its exact provider set, each provider reached
 * through exactly one leaf, and then pinned NOT to contain the other's leaf,
 * its schema, or its generated rows.
 *
 * The native waves sharpened that considerably, and there are now THREE native
 * providers serving both audio-driven categories. At fal the two categories are
 * two ENDPOINT IDS behind one union schema, so a leak shows up as an extra
 * generated file. At sync., VEED and HeyGen they are two adapter leaves over a
 * shared module — `unified-lipsync.ts` and `unified-avatar.ts`, both importing
 * that provider's `shared.ts` — so a lipsync bundle containing
 * `heygen/unified-avatar.ts` would be a leak with no filename tell at all
 * except this assertion. (At sync. the two leaves even reach the same URL.)
 *
 * fal serves ten categories, which makes it the strongest test of the split in
 * the library: `src/providers/fal/unified.ts` re-exports all ten adapters, and
 * either pack importing that barrel instead of its own leaf would pull ~30
 * video wire types and 45 image endpoints into a ten-endpoint bundle without
 * changing a line in `src/unified/lipsync.ts`.
 */
describe("unmodel/lipsync, unmodel/avatar and unmodel/upscale (the packs with native halves)", () => {
  /** The eight categories revana has an adapter leaf for. */
  const REVANA_UNIFIED_CATEGORIES = [
    "video",
    "image",
    "image-edit",
    "upscale",
    "lipsync",
    "avatar",
    "tts",
    "music",
  ];

  const CASES: Array<{
    name: string;
    providers: string[];
    other: string;
    /** Every native provider that serves BOTH audio-driven categories. */
    natives?: Array<{ provider: string; twin: string }>;
  }> = [
    {
      name: "lipsync",
      providers: LIPSYNC_PACK_PROVIDERS,
      other: "avatar",
      // Three native providers, each serving both categories through two leaves
      // — and at sync. through ONE url, at VEED through two urls with disjoint
      // schemas, at HeyGen through two urls with different response shapes. All
      // three would leak with no filename tell but this.
      natives: [
        { provider: "sync", twin: "avatar" },
        { provider: "veed", twin: "avatar" },
        { provider: "heygen", twin: "avatar" },
      ],
    },
    {
      name: "avatar",
      providers: AVATAR_PACK_PROVIDERS,
      other: "lipsync",
      natives: [
        { provider: "sync", twin: "lipsync" },
        { provider: "veed", twin: "lipsync" },
        { provider: "heygen", twin: "lipsync" },
      ],
    },
    // The third, and the one that makes the sweep below mean something at a
    // provider serving ten categories: `upscale`'s twin is not one of the
    // other two, so its "…and nothing of the twin" assertion is checked against
    // `lipsync` and the six-category loop underneath catches the rest. Its
    // native half is a single-leaf provider (`topaz/unified.ts` IS the adapter),
    // so there is no twin leaf to exclude.
    { name: "upscale", providers: UPSCALE_PACK_PROVIDERS, other: "lipsync" },
  ];

  test.each(CASES)("unmodel/$name reaches exactly $providers, through its own leaf", (kase) => {
    const modules = sourceModulesOf(unifiedEntry(kase.name));
    expect(modules).toContain(`src/unified/${kase.name}.ts`);
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual([...kase.providers]);

    // The leaf, not the barrel — the whole point of the split at a provider
    // that serves five categories.
    expect(modules).toContain(`src/providers/fal/unified-${kase.name}.ts`);
    expect(modules).not.toContain("src/providers/fal/unified.ts");
    // The rename made structural: the pack reaches fal only through a file
    // named after the category's own verb.
    expect(modules).toContain(`src/providers/fal/${kase.name}.ts`);

    // …and nothing of the twin, which is the assertion this describe exists
    // for. One product, two routes, two bundles.
    expect(modules).not.toContain(`src/providers/fal/unified-${kase.other}.ts`);
    expect(modules).not.toContain(`src/providers/fal/${kase.other}.ts`);
    expect(modules).not.toContain(`src/providers/fal/gen/${kase.other}-schema.gen.ts`);
    expect(modules).not.toContain(`src/providers/fal/gen/${kase.other}-params.gen.ts`);

    // Nor of fal's other categories. This is the loop that carries the weight
    // now that fal serves ten: `unified.ts` re-exports all ten
    // adapters, and either pack importing that barrel instead of its own leaf
    // would pull ~30 video wire types, 45 image endpoints and 23 speech
    // rosters into a ten-endpoint bundle without changing a line in
    // `src/unified/<category>.ts`.
    const others = ["image", "image-edit", "video", "lipsync", "avatar", "upscale", "three-d", "tts", "stt", "music"]
      .filter((category) => category !== kase.name);
    for (const category of others) {
      // `three-d` is the one entry here whose leaf name is not its category id:
      // the leaf is `unified-3d.ts` and the generated slice is `three-d-*`,
      // because the id is `3d` and a generated file stem has to be an
      // identifier. Both spellings are checked so neither can leak.
      const leaf = category === "three-d" ? "3d" : category;
      expect(modules).not.toContain(`src/providers/fal/unified-${leaf}.ts`);
      expect(modules).not.toContain(`src/providers/fal/gen/${category}-schema.gen.ts`);
    }
    // A12: the merged catalog is for `unmodel/fal` alone. A validator reaching
    // it would put all ten verbs' rows in every pack.
    expect(modules).not.toContain("src/providers/fal/models.ts");

    // The native half, and the sharper version of the same rule: sync. serves
    // both audio-driven categories from ONE url through two adapter leaves, so
    // this is the only thing standing between them.
    for (const native of kase.natives ?? []) {
      expect(modules).toContain(`src/providers/${native.provider}/unified-${kase.name}.ts`);
      expect(modules).toContain(`src/providers/${native.provider}/${kase.name}.ts`);
      expect(modules).toContain(`src/providers/${native.provider}/${kase.name}-params.ts`);
      expect(modules).not.toContain(`src/providers/${native.provider}/unified.ts`);
      expect(modules).not.toContain(`src/providers/${native.provider}/unified-${native.twin}.ts`);
      expect(modules).not.toContain(`src/providers/${native.provider}/${native.twin}.ts`);
      expect(modules).not.toContain(`src/providers/${native.provider}/${native.twin}-params.ts`);
    }
    // revana, where it is in the pack: eight categories from ONE route, so
    // the split is the leaf, the view it ends in and that view's own generated
    // rows — never the barrel, the merged catalog, or another category's leaf.
    if (kase.providers.includes("revana")) {
      expect(modules).toContain(`src/providers/revana/unified-${kase.name}.ts`);
      expect(modules).toContain(`src/providers/revana/${kase.name}.ts`);
      expect(modules).toContain(`src/providers/revana/gen/${kase.name}-params.gen.ts`);
      expect(modules).not.toContain("src/providers/revana/unified.ts");
      expect(modules).not.toContain("src/providers/revana/models.ts");
      for (const category of REVANA_UNIFIED_CATEGORIES) {
        if (category === kase.name) continue;
        expect(modules).not.toContain(`src/providers/revana/unified-${category}.ts`);
        expect(modules).not.toContain(`src/providers/revana/gen/${category}-params.gen.ts`);
      }
    }
    if (kase.name === "upscale") {
      // Topaz serves one category, so `unified.ts` IS its adapter leaf — the
      // pixverse/tripo3d shape, and the reason `splitProviders()` is derived
      // from disk rather than enumerated.
      expect(modules).toContain("src/providers/topaz/unified.ts");
      expect(modules).toContain("src/providers/topaz/upscale.ts");
      expect(modules).toContain("src/providers/topaz/upscale-generative.ts");
    }
  });

  test.each(CASES)("unmodel/$name carries no catalog, availability or retarget layer", (kase) => {
    const modules = sourceModulesOf(unifiedEntry(kase.name));
    expect(modules.filter((m) => m.startsWith("src/catalog/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    // The pipeline IS here, and deliberately: a unified call ends in the
    // provider's own validator, all four layers of it.
    expect(modules).toContain("src/core/pipeline.ts");
  });

  /**
   * The three stay within 20% of each other.
   *
   * A relative assertion rather than three more absolute ones, because it
   * survives the shared kernel growing and catches the thing an absolute number
   * cannot: one of the three acquiring a module the others have not.
   *
   * **Widened from 10% to 20% by the natives wave**, measured 15.0%. The two
   * audio-driven packs went from two providers to FOUR and `upscale` stayed at
   * two, so the spread is now a difference in ROSTER rather than in structure —
   * which is exactly the thing the assertion was written to tolerate and the
   * absolute budgets above are written to catch. The pair that has to stay tight
   * is `lipsync` against `avatar`, and the twin test below holds them to 2%.
   */
  test("the three media packs stay within a fifth of each other", () => {
    const sizes = CASES.map((kase) => [kase.name, transitiveBytes(unifiedEntry(kase.name))] as const);
    const largest = Math.max(...sizes.map(([, bytes]) => bytes));
    const smallest = Math.min(...sizes.map(([, bytes]) => bytes));
    const drift = (largest - smallest) / largest;
    expect(drift, sizes.map(([name, bytes]) => `${name} ${bytes}`).join(" vs ")).toBeLessThan(0.2);
  });
});

/**
 * `unmodel/3d` — the first of the 2026 categories whose ready-made pack has TWO
 * providers, and the reason the category exists at all.
 *
 * The three packs above are each one provider, and each of their composition
 * tests is really asking "did the per-category split hold". This one asks
 * something the others cannot: that an aggregator's resale of a model and that
 * vendor's own API can sit in one bundle without either dragging the other's
 * neighbours in. `tripo3d/h3.1/image-to-3d` at fal and `tripo3d/v3.1-20260211`
 * here are the SAME MODEL reached two ways — that is the comparison the category
 * was built to make cheap, and this is where the bytes of it are pinned.
 *
 * Note the two leaf shapes. fal serves ten categories, so its 3D adapter is
 * `unified-3d.ts` and the pack must reach it rather than the ten-adapter
 * `unified.ts` barrel. Tripo serves one, so its adapter IS `unified.ts` — which
 * is the pixverse/lightricks shape and costs nothing, because there is no
 * second category behind it to leak.
 */
describe("unmodel/3d (the two-provider pack)", () => {
  test("reaches exactly fal and tripo3d, each through one adapter leaf", () => {
    const modules = sourceModulesOf(unifiedEntry("3d"));
    expect(modules).toContain("src/unified/3d.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual([...THREE_D_PACK_PROVIDERS]);

    // fal: the leaf named after the CATEGORY (`unified-3d.ts`), the validator
    // named after the VERB (`three-d.ts`), and never the ten-adapter barrel.
    expect(modules).toContain("src/providers/fal/unified-3d.ts");
    expect(modules).toContain("src/providers/fal/three-d.ts");
    expect(modules).not.toContain("src/providers/fal/unified.ts");
    expect(modules).not.toContain("src/providers/fal/models.ts");

    // tripo3d: one category, so `unified.ts` IS the leaf, and both wire routes
    // ride because the adapter picks between them at compile time.
    expect(modules).toContain("src/providers/tripo3d/unified.ts");
    expect(modules).toContain("src/providers/tripo3d/three-d.ts");
    expect(modules).toContain("src/providers/tripo3d/three-d-from-image.ts");

    // None of fal's other nine categories, which is what the split buys.
    const others = [
      "image",
      "image-edit",
      "video",
      "lipsync",
      "avatar",
      "upscale",
      "tts",
      "stt",
      "music",
    ];
    for (const category of others) {
      expect(modules).not.toContain(`src/providers/fal/unified-${category}.ts`);
      expect(modules).not.toContain(`src/providers/fal/gen/${category}-schema.gen.ts`);
    }
  });

  test("carries no catalog, availability or retarget layer", () => {
    const modules = sourceModulesOf(unifiedEntry("3d"));
    expect(modules.filter((m) => m.startsWith("src/catalog/"))).toEqual([]);
    expect(modules.filter((m) => m.startsWith("src/retarget/"))).toEqual([]);
    expect(modules.filter((m) => m.endsWith("/interop.ts"))).toEqual([]);
    // The pipeline IS here, and deliberately: a unified call ends in the
    // provider's own validator, all four layers of it.
    expect(modules).toContain("src/core/pipeline.ts");
  });

  test("the native half is a small fraction of the pack", () => {
    // A relative assertion, so it survives roster growth on either side. The
    // point is that adding a native provider beside an aggregator is cheap:
    // `unmodel/tripo3d` is 46 KiB against fal's 562, and a caller who wants
    // only Tripo builds `createThreeD([tripo3d])` and pays for that alone.
    const native = transitiveBytes(entryFile("tripo3d"));
    const aggregator = transitiveBytes(entryFile("fal"));
    expect(native).toBeLessThan(aggregator / 4);
  });
});

describe("unmodel/image-edit (the sixth and last ready-made pack)", () => {
  /**
   * The composition assertion. This pack is the one where the *per-category
   * adapter split* is doing the most work of all six: every one of its four
   * providers also serves `unmodel/image`, so an adapter that imported its
   * provider's barrel instead of the image-edit leaf would drag that provider's
   * whole generation surface — validators, size tables, catalogs — into a pack
   * that can never call it, without changing a single import in
   * `src/unified/image-edit.ts`.
   */
  test("it reaches exactly the nine image-edit providers, through their adapters", () => {
    const modules = sourceModulesOf(unifiedEntry("image-edit"));
    expect(modules).toContain("src/unified/image-edit.ts");
    expect(modules).toContain("src/core/unified/kernel.ts");

    const providers = [
      ...new Set(
        modules
          .filter((m) => m.startsWith("src/providers/"))
          .map((m) => m.split("/")[2] as string),
      ),
    ].sort();
    expect(providers).toEqual(IMAGE_EDIT_PACK_PROVIDERS);

    // Eight of the nine serve more than one category, so their adapters are
    // suffixed leaves and the barrel is never in this graph. Photoroom serves
    // this category alone, so its `unified.ts` IS the adapter. Which is which
    // is read off disk by {@link splitProviders}, so a provider that grows a
    // second category cannot go on being checked against its barrel.
    const SPLIT = splitProviders();
    for (const provider of IMAGE_EDIT_PACK_PROVIDERS) {
      const leaf = SPLIT.has(provider) ? "unified-image-edit" : "unified";
      expect(modules).toContain(`src/providers/${provider}/${leaf}.ts`);
      if (SPLIT.has(provider)) {
        expect(modules).not.toContain(`src/providers/${provider}/unified.ts`);
      }
      // Every provider's editing endpoint module is addressed as
      // `image-edit.ts`, which is the rename made structural: the pack cannot
      // reach a provider except through a file with the uniform name. Four wire
      // spellings — `images-edit`, `kontext`, `edit`, `transform` — collapse
      // onto one.
      expect(modules).toContain(`src/providers/${provider}/image-edit.ts`);
    }

    // higgsfield's editing address is a VIEW over its image routes
    // (decisions.md §4), so this pack carries the image half's catalog and
    // shape rows — and never the video half, the generation pack's unified
    // rows, or the merged catalog.
    expect(modules).toContain("src/providers/higgsfield/gen/image-edit-params.gen.ts");
    for (const file of HIGGSFIELD_VIDEO_HALF) {
      expect(modules).not.toContain(`src/providers/higgsfield/${file}`);
    }
    expect(modules).not.toContain("src/providers/higgsfield/gen/image-params.gen.ts");
    expect(modules).not.toContain("src/providers/higgsfield/models.ts");
  });

  /**
   * Two providers' *generation* endpoint modules ride along, and both are the
   * provider's own doing rather than the adapter's — the same shape as the
   * cartesia exception in the transcribe pack, and pinned as exceptions so that
   * a *third* one has to be typed out here:
   *
   * - `black-forest-labs/image-edit.ts` imports `bflModelUrl` and
   *   `BFL_OUTPUT_FORMATS` from `./image` (the model IS the route on that API,
   *   and the URL builder lives with the FLUX.2 endpoint);
   * - `ideogram/image-edit.ts` imports the rendering-speed, resolution and
   *   aspect-ratio enums from `./image`, because the editing routes share the
   *   generation route's vocabulary verbatim.
   *
   * Neither pulls a *catalog* that the pack does not already need, and neither
   * is an adapter reaching sideways — which is what the assertion below pins.
   */
  test("only the two documented generation modules ride along", () => {
    const modules = sourceModulesOf(unifiedEntry("image-edit"));
    const generation = modules.filter((m) => /^src\/providers\/[^/]+\/image\.ts$/.test(m)).sort();
    expect(generation).toEqual([
      "src/providers/black-forest-labs/image.ts",
      "src/providers/ideogram/image.ts",
    ]);
    // OpenAI's and Recraft's edit modules reach `./image` for *types* only, so
    // those two generation validators stay out — which is the difference a
    // type-only import makes, measured.
    expect(modules).not.toContain("src/providers/openai/image.ts");
    expect(modules).not.toContain("src/providers/recraft/image.ts");
    // Stability's edit routes share `style_preset` and `output_format` with its
    // generation routes, and read both from the import-free
    // `stability/constraints.ts` — which is what keeps three generation
    // validators out of a pack that only removes a background.
    expect(modules).not.toContain("src/providers/stability/image.ts");
    expect(modules).toContain("src/providers/stability/constraints.ts");
  });

  test("its graph carries exactly one catalog, and no chat or speech surface", () => {
    const modules = sourceModulesOf(unifiedEntry("image-edit"));
    expect(modules.filter((m) => m.startsWith("src/catalog/")).sort()).toEqual(
      IMAGE_EDIT_PACK_CATALOGS,
    );
    // OpenAI is in five packs; this one must carry only its edit endpoint.
    expect(modules).not.toContain("src/providers/openai/chat.ts");
    expect(modules).not.toContain("src/providers/openai/tts.ts");
    expect(modules).not.toContain("src/providers/openai/stt.ts");
    expect(modules).not.toContain("src/providers/openai/video.ts");
    expect(modules).toContain("src/core/pipeline.ts");
  });

  test("the image and image-edit packs share providers and no endpoints", () => {
    const edit = sourceModulesOf(unifiedEntry("image-edit"));
    const generate = sourceModulesOf(unifiedEntry("image"));
    expect(edit).not.toContain("src/unified/image.ts");
    expect(generate).not.toContain("src/unified/image-edit.ts");
    // The generation pack must not acquire an editing validator, which is the
    // failure the split exists to prevent in the other direction: `unmodel/image`
    // is the largest pack in the library and has the least room to spare.
    for (const provider of IMAGE_EDIT_PACK_PROVIDERS) {
      expect(generate).not.toContain(`src/providers/${provider}/unified-image-edit.ts`);
      expect(generate).not.toContain(`src/providers/${provider}/image-edit.ts`);
      expect(edit).not.toContain(`src/providers/${provider}/unified-image.ts`);
    }
  });
});

/**
 * The type-only entries — `unmodel/types` and `unmodel/<provider>/types`.
 *
 * These have the inverse budget problem to every entry above: their JavaScript
 * is empty by construction (`test/types-entries.test.ts` pins that against the
 * same build), so the only thing that can grow is the **declaration** graph —
 * and a declaration graph is exactly what a careless re-export grows without
 * changing a single byte of shipped code.
 *
 * Two numbers are pinned:
 *
 * - **per provider entry**, against the fattest of the 70. The catalog-heavy
 *   overlays lead (openrouter's model-id union alone is ~230 KiB), which is
 *   also why this budget is the one a models.dev refresh moves first — the
 *   same drift the note at the top of this file describes for `BUDGET_KIB`.
 * - **the hub**, which must stay in the neighbourhood of the root entry. It is
 *   the canonical vocabulary plus the six media vocabularies and nothing else;
 *   an aggregate of provider wire types would put it an order of magnitude
 *   higher, which is the mistake the per-provider layout exists to avoid.
 */
describe("type-only entries", () => {
  /**
   * Fattest today: fal at 698.8 KiB, then google at 404.3, openai at 319.3 and
   * openrouter at 298.9.
   *
   * **Bumped 460 → 615 by fal's wave 1d, 615 → 730 by wave 3, and 730 → 770 by
   * the adopter-feedback wave** (698.8 measured, up 35.4 from 663.4). The
   * number is a fact about what this entry IS rather than a regression:
   * `unmodel/fal/types` publishes one interface per curated endpoint across TEN
   * categories — 172 of them now — plus, since this wave, the ten
   * `Fal<Verb>ResultById` maps and the `FalQueueResult` / `FalQueueError` pair
   * they need. Every one carries that endpoint's own enums, bounds and doc
   * comment. It is the only provider in the library whose types entry is a
   * whole aggregator's catalogue rather than one vendor's API.
   *
   * The 35.4 splits roughly in three and every part was accounted for before
   * the pin moved: the six newly curated video/upscale endpoints and their
   * `$ref` children in `gen/shared.gen.ts`; the carrier re-exports
   * (`src/core/carriers.ts`, +0.2–0.5 on every provider entry, which is why
   * google/openai/openrouter moved too); and the result-type surfacing, which
   * names declarations that were already in the graph rather than adding any.
   * At the old 730 this entry had 4.5% headroom, below this file's ~10%
   * convention — a tripwire rather than a budget.
   *
   * Zero runtime either way: the emitted JavaScript is an empty module, which
   * the test above pins.
   */
  // Bumped 770 → 930 by December 2026 wave (fal at 845.2 KiB with 207 curated endpoints; × 1.1 headroom).
  const TYPES_ENTRY_DECLARATION_BUDGET_KIB = 930;
  /**
   * **Bumped 385 → 425**: 387.7 KiB measured, up 11.9 from 375.8.
   *
   * Two causes, and separating them was the point of measuring rather than
   * bumping. The smaller half is the hub's own growth: `ChatMediaDetail`
   * joined the canonical vocabulary and `ChatProviderOptions` grew the
   * OpenAI-only bucket half. The larger half is one shared chunk —
   * `src/retarget/dialects.ts` now names OpenAI's endpoint body, so
   * `providers/openai/wire.d.ts` (~5.7 KiB) rides in a chunk this hub already
   * reached, and `constraint-types` gained `imageTokensByDetail` (+0.8).
   *
   * The version of this change that measured **+43 KiB on fifty-seven types
   * entries** is worth recording, because the fix is not obvious and the
   * regression was invisible to `tsc`: the wire leaf originally closed `model`
   * to `OpenaiChatModelId`, which put `catalog/openai.gen` (80 KiB of literal
   * ids) into the dialect hub's chunk and therefore into every provider's
   * declaration graph. Making the body generic in its model id
   * (`ChatCompletionsBodyOf<M>`, closed to the catalog only in `openai/chat.ts`)
   * took it back to +6.4 each. A hub module must not name a catalog.
   *
   * Re-measured on the finished wave, after atlascloud joined: **389.2 KiB**,
   * up 1.5 from the 387.7 above. The pin STAYS at 425 — 9.2% headroom, which
   * is this file's ~10% convention already — because a 0.4% drift is not a
   * reason to loosen a budget. The 1.5 is atlascloud's four ids reaching the
   * video vocabulary; the hub gained no module.
   *
   * **Bumped 425 → 470 for `imageEdit.operation`**: 426.5 KiB on linux/amd64
   * Docker (oven/bun:1.3.14), identical on sixty-four builds and on macOS, up
   * 5.0 from 421.5. The hub gained no module — 40 before and after — and the whole
   * difference is one declaration, read off the regions:
   * `vocabulary/image-edit.d.ts`, which now declares the two operation arms,
   * the words they share, the per-model row that says which a model serves,
   * and the widened `ImageEditParamsFor` / `ImageEditAdapterFor`, each with
   * its note. 470 is the measurement x 1.1.
   */
  const TYPES_HUB_DECLARATION_BUDGET_KIB = 470;

  const typesEntry = (provider: string): string =>
    join(DIST, "providers", provider, "types.d.ts");

  const PROVIDERS: string[] = readdirSync(join(ROOT, "src", "providers"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const declarationKiB = (entry: string): number =>
    transitiveDeclarations(entry).reduce((total, file) => total + statSync(file).size, 0) / 1024;

  test("the build is present, so the budgets below assert something", () => {
    expect(built).toBe(true);
    expect(PROVIDERS.length).toBeGreaterThanOrEqual(70);
    for (const provider of PROVIDERS) {
      expect(existsSync(typesEntry(provider)), `dist types entry for ${provider}`).toBe(true);
    }
    expect(existsSync(join(DIST, "types", "index.d.ts"))).toBe(true);
  });

  test(`every provider types entry declares under ${TYPES_ENTRY_DECLARATION_BUDGET_KIB} KiB`, () => {
    const over: string[] = [];
    for (const provider of PROVIDERS) {
      const kib = declarationKiB(typesEntry(provider));
      if (kib > TYPES_ENTRY_DECLARATION_BUDGET_KIB) {
        over.push(`${provider}: ${kib.toFixed(1)} KiB`);
      }
    }
    expect(over).toEqual([]);
  });

  test(`the hub declares under ${TYPES_HUB_DECLARATION_BUDGET_KIB} KiB`, () => {
    const kib = declarationKiB(join(DIST, "types", "index.d.ts"));
    expect(kib, `unmodel/types is ${kib.toFixed(1)} KiB`).toBeLessThanOrEqual(
      TYPES_HUB_DECLARATION_BUDGET_KIB,
    );
  });

  test("a provider types entry costs no more than that provider's main entry", () => {
    // The proposition of the split is that the types are the *cheap* half. If a
    // types entry ever outgrew its own `index`, it would be carrying something
    // the runtime entry does not — a second provider's declarations, most
    // likely, which amendment A8 in test/import-graph.test.ts forbids at the
    // source and this catches in bytes.
    const over: string[] = [];
    for (const provider of PROVIDERS) {
      const types = declarationKiB(typesEntry(provider));
      const index = declarationKiB(join(DIST, "providers", provider, "index.d.ts"));
      // A small margin: the types entry adds the alias declarations and, for
      // the fleet overlays, the shared dialect wire leaf its index does not
      // re-export.
      if (types > index * 1.15 + 16) over.push(`${provider}: types ${types.toFixed(1)} KiB vs index ${index.toFixed(1)} KiB`);
    }
    expect(over).toEqual([]);
  });

  test("the hub's declaration graph names no provider wire module", () => {
    const graph = transitiveDeclarations(join(DIST, "types", "index.d.ts"));
    // The dialect bodies `ChatBody<Ref>` resolves to are the ONE provider-shaped
    // thing the hub legitimately reaches, and they arrive as chunked wire leaves
    // rather than as a provider entry. What must never appear is a provider's
    // own `dist/providers/<p>/…` declaration: that would mean the hub had
    // acquired an entry, not a leaf.
    expect(graph.filter((file) => file.includes(`${join(DIST, "providers")}/`))).toEqual([]);
  });
});
