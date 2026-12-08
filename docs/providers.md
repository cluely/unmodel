# Provider roster

Sourced from artificialanalysis.ai leaderboards (fetched 2026-08-12) cross-checked against our
models.dev catalog snapshot (`data/models-dev.json`). Tiers describe how unmodel supports each
provider — not their quality ranking.

## Implementation tiers

- **native** — hand-written wire schemas, deep per-model constraints, own subpath (`unmodel/<id>`).
- **oai-base** — thin named overlay on the shared OpenAI-compatible chat validator: base URL,
  catalog, and quirk constraints only. Own subpath, ~30 lines each.
- **generated** — per-model constraint data and catalog rows (and, at fal, wire types and schemas)
  emitted by a codegen from the provider's own published OpenAPI or catalog, over a committed
  snapshot. Behaviour (checks, messages, estimates, docs) is still hand-written beside it. Three
  providers: **fal** — see [the fal.ai wave](#falai-wave--one-aggregator-ten-verbs) —
  **revana** — see [the Revana wave](#revana-wave--one-router-thirteen-addresses) — and
  **higgsfield** — see [the Higgsfield wave](#higgsfield-wave--one-url-template-four-addresses).
- **catalog-only** — model metadata available via `unmodel/catalog`; no request validator yet.
- **excluded** — no public developer API today (noted; revisit when one ships).

`models.dev`: ✅ = in the generated catalog already; ✋ = needs a hand-maintained catalog file
(mostly speech/image/video providers — models.dev is LLM-centric).

## Wave 1 — user-named priorities

| Provider | Categories | API style | Tier | models.dev | Notes |
|---|---|---|---|---|---|
| openai | llm, image, tts, stt, video (Sora) | native (the reference) | **native** (chat + image + imageEdit + tts + stt + video + realtime session done) | ✅ | complete for the REST surface unmodel serves; `POST /v1/responses` is deliberately absent — see decisions.md §7. `openai.chat` warns on the 17 catalog rows Chat Completions refuses (codex, pro, Daybreak, embeddings, image, realtime) and names the route each is served on |
| anthropic | llm | native (the reference) | **native** (`chat`, the `/v1/messages` wire format — done) | ✅ | |
| google | llm, image, video, tts, stt | native | **native** (`chat` + `tts` + `stt` + Imagen `image` + Veo `video` done) | ✅ | `tts` and `stt` are dedicated Tier-A surfaces — required AUDIO modality, XOR'd `speechConfig`, bounded speaker tuple, 78-language table, closed audio MIME set, typed `audioTranscriptionConfig`. Both post to `:generateContent`, which is also what `chat` serves, so the same ids stay valid there too — one shared check battery backs both surfaces |
| xai (grok) | llm, image, video, stt | openai-compatible (+anthropic-compat) | **oai-base** (chat) + native `image`/`video`/`videoEdit`/`videoExtend` (Grok Imagine, live) | ✅ (`xai`) | |
| groq | inference (chat, Whisper STT, Orpheus TTS) | openai-compatible | **oai-base** (chat live) | ✅ | chat only. Groq also serves `/audio/transcriptions` + `/audio/translations` (Whisper) and `/audio/speech` (Orpheus); no unmodel validator covers them yet, so those ids are catalog rows only (checked 2026-11-12, https://console.groq.com/docs/speech-to-text, https://console.groq.com/docs/text-to-speech) |
| cerebras | inference | openai-compatible | **oai-base** (live) | ✅ | |
| openrouter | aggregator (400+ models) | openai-compatible | **oai-base** (live) | ✅ | |
| huggingface | aggregator (router.huggingface.co) | openai-compatible | **oai-base** (live) | ✅ | |
| elevenlabs | tts (r11), stt (Scribe, r1), music, sfx, sts, dubbing | native | **native** (TTS+STT+music+sfx+sts+dubbing live; realtime configs live) | ✋ | per-character pricing; `textToSpeechStreamInput` + `speechToTextRealtime` validate the socket configs; `dub` + `dubLanguage` are wire-only (no `unmodel/dubbing` — see "Dubbing" below); `sts` (voice changer) is `MULTIPART_ONLY` — its `audio` is a required `Blob` |
| cartesia | tts (Sonic, r6), stt (Ink) | native | **native** (TTS+STT live; realtime configs live) | ✋ | `ttsWebsocket` (generation message) + `sttWebsocket` (connection query set) |
| inworld | tts (Realtime TTS, r7), stt | native | **native** (TTS+STT live; realtime configs live) | ✋ | STT validates the JSON body (inline base64; the multipart variant is not described); `realtimeTranscribeConfig` + `realtimeVoiceContext` validate the first frames |
| soniox | stt (v6, r11) | native | **native** (STT live; realtime config live) | ✋ | async `stt` + `realtimeTranscription` config message |
| stepfun | llm (r83), tts (r5) | openai-compatible | **oai-base** (chat live) + native `tts` (stepaudio-3-tts, stepaudio-2.5-tts, live) | ✅ | speech is a hand catalog mirroring the generated rows, plus `stepaudio-3-tts` by hand (not in models.dev yet); image generation/edit is gone — "`step-2x-large` and `step-image-edit-2` were retired on October 10, 2026" (platform.stepfun.ai pricing page, 2026-11-12); `stepaudio-2.5-asr` is served by `POST /v1/audio/asr/sse`, so `stepfun.chat` warns on it and `unmodel/chat` has no ref for it. Open owner decision: the documented `video_url` user content part ("include a `video_url` item along with your prompt in the `user` message", [video chat guide](https://platform.stepfun.ai/docs/en/guides/developer/video-chat.md); step-5-preview and step-3.7-flash, which "natively supports text, image, and video input" per the [step-5-preview model page](https://platform.stepfun.ai/docs/en/guides/models/step-5-preview.md), 2026-11-12) is refused today with `invalid_shape`. Accepting it needs either a `video_url` arm in the shared openai-compatible dialect, which `openai.chat` and `azure` also validate against, or a per-factory extra-part hook the factory does not have. It is the same gap as perplexity's, and openrouter, alibaba, zhipuai and moonshotai have video-input rows too |

## Wave 2 — inference hosts & aggregators (all openai-compatible, all in models.dev → oai-base)

**Live:** togetherai, fireworks-ai, deepinfra, nebius, novita-ai, baseten, friendli,
scaleway, siliconflow, vercel (gateway), cloudflare (workers-ai — `createCloudflare(accountId)`
factory; the base URL embeds the account id).
Remaining: sambanova, hyperbolic, parasail, crusoe, gmi, coreweave, lambda, modal,
databricks, digitalocean, lightning-ai.
Special cases — now **live as endpoint factories** (no provider-wide static URL):
**azure** (`createAzure({ endpoint })`, OpenAI v1 dialect, deployment-name model ids),
**google-vertex** (`createGoogleVertex({ project, location })`, Gemini `chat` on the
`:generateContent` route),
**amazon-bedrock** (`createAmazonBedrock({ region })`, `chat` on the native Converse wire
format).
Still catalog-only: **replicate** (native API — until a native validator lands).

**Open question — Kimi K3 sampling on hosts (2026-11-12).** The hosts that resell the
Kimi K3 series under `temperature: false` rows (deepinfra, fireworks-ai, huggingface,
nebius, novita-ai, nvidia, togetherai, vercel) inherit the generic fixed-sampling rule —
`top_p` 1 only — so they refuse `top_p: 0.95`, the value Moonshot fixes for the series
("`top_p` | Fixed at `0.95`", https://platform.kimi.ai/docs/api/models-overview) and that
`moonshotai.chat` and `alibaba.chat` pin. No host page states its own rule, so none is
pinned until host-level evidence exists.

## Wave 2 — model creators with first-party OpenAI-compatible APIs (oai-base)

**Live:** mistral, deepseek, moonshotai, alibaba, zhipuai, minimax, nvidia, perplexity,
meta (Model API), upstage (Solar), inception (Mercury), sarvam, longcat.
Remaining: tencent (Hunyuan), baidu (ERNIE/Qianfan), bytedance-seed (Doubao), ai21, reka,
microsoft (Phi), liquid-ai, nous-research, arcee-ai, prime-intellect, kwaikat/streamlake.
Native-API exceptions: **cohere** — now **native** (v2 Chat live, `unmodel/cohere`);
**amazon** (Nova — reachable via the Bedrock Converse factory); catalog-only:
**ibm** (Granite/watsonx), **naver**, **snowflake**.
Mixed-tier: **minimax** and **mistral** are oai-base for chat *and* native for their media
routes on the same subpath (`minimax.tts` / `video` / `videoV2`,
`mistral.stt`). **bytedance** is a separate native subpath for the BytePlus
ModelArk image/video routes — the Doubao chat overlay above is still to do.

**perplexity** addresses Sonar Chat Completions (`POST /chat/completions`, the documented
alias of `/v1/sonar`), which the Agent API superseded but Perplexity still serves: "Sonar
Chat Completions support ended on September 27, 2026. Synchronous and streaming requests
keep working: they are being reformulated as Agent API requests"
([migration overview](https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/overview),
2026-11-12). All four sonar ids stay reachable and warn `deprecated_model`. Perplexity's
suggested Agent API `effort` levels (the field that replaces `model` there): "`sonar` →
`fast`, `sonar-pro` → `fast`, `sonar-reasoning-pro` → `low`, `sonar-deep-research` →
`high`." ([migration how-to](https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/how-to),
2026-11-12). User messages take the reference's `file_url` and `pdf_url` chunks and string
`image_url` ([API reference](https://docs.perplexity.ai/api-reference/legacy/sonar-post),
2026-11-12); its `video_url` chunk is shape-checked but refused `unsupported_capability` on
every sonar row — none has video input, and the
[media guide](https://docs.perplexity.ai/docs/legacy/sonar/media) documents none (2026-11-13).
`checkChat` reports the billed `usage.cost.total_cost`. Open owner
decisions: the Agent API (`POST /v1/agent`, Responses-shaped — decisions.md §7), the
Embeddings and Decisions APIs (no unmodel surface takes either), and request-fee-aware
pre-send estimates. **Excluded:** the Orchestrator API (`/orchestrator/v1`) — "Orchestrator
API is in private preview." ([orchestrator models](https://docs.perplexity.ai/docs/orchestrator/models),
2026-11-12).

**upstage** addresses Chat Completions (`POST https://api.upstage.ai/v1/chat/completions`)
for solar-pro4 and solar-mini4. Upstage retired the older Solar ids on October 30, 2026
(KST): "Support ended for `solar-pro3` and all of its versions", with the same line for
`solar-pro2` and `solar-mini` ([changelog](https://console.upstage.ai/docs/resources/changelog),
2026-11-12). Replacements: `solar-pro4` for solar-pro3 and solar-pro2, `solar-mini4` for
solar-mini. Upstage answers a retired id with 400 `invalid_request_body`, "a model that is
invalid or no longer supported" ([error codes](https://console.upstage.ai/docs/resources/error-codes),
2026-11-12). models.dev still carries the three rows with no `status`, so `upstage.chat`
validates and prices them without a `deprecated_model` warning until upstream marks them
deprecated; the one exception is `reasoning_effort` on the solar-mini family, still refused.
Open owner decisions: a hand retired-ids refusal (google's `VIDEO_RETIRED_IDS` shape) and
whether the solar-mini `reasoning_effort` deny retires with its model.

## Speech wave — TTS / STT (native APIs, hand-maintained catalogs ✋)

**Live — TTS:** every provider addresses its synthesis route as `tts` (the address-vs-wire
law — the wire spellings `/v1/text-to-speech/{voice_id}`, `/tts/bytes`, `/v1/speak`,
`/v1/t2a_v2`, `/synthesize`, `:generateContent` survive only on the URL constants and wire
types): openai (tts-1/tts-1-hd/gpt-4o-mini-tts/gpt-4o-mini-tts-2025-12-15), cartesia,
deepgram (Aura 1/2 on `/v1/speak`), elevenlabs, fish-audio, google (Gemini TTS), hume (Octave — deprecated;
the API was retired 2026-11-13 and every route answers 404; see `hume.sts` below), inworld,
lmnt (`tts` + `ttsDetailed`), minimax (T2A v2), murf (`tts` + `ttsStream`),
resemble (`tts` + `ttsStream`; closed to new customers since 2026-08-13, existing customers
still served — see `src/providers/resemble/models.ts`), rime, smallest-ai,
speechify (`tts` + `ttsStream`), stepfun (StepAudio 3, StepAudio 2.5), breezeblue (Breeze TTS 2 and
Breeze TTS 2 Multilingual),
alibaba (Qwen3-TTS on DashScope; the realtime ids — WebSocket, and for
qwen-audio-3.0-tts-plus/-flash also the HTTP SpeechSynthesizer route — are catalog
rows the multimodal-generation validator rejects by name, naming the route that serves them),
bytedance (BytePlus ModelArk `tts` on `POST /api/v3/contents/generations` for Seed Audio 1.5
`dola-seed-audio-1-5-261128`, with `checkTts` cost checking across text-to-audio, dubbing,
video-reference, and stem separation),
fal (25 hosted endpoints — ElevenLabs, MiniMax, Gemini TTS, Chatterbox, Inworld,
xAI, Seed-Speech v2, Seed TTS v3, Seed Audio 1.5 text-to-audio, Qwen-3 and nine Kokoro languages —
behind one `fal.tts`).
All twenty-one also ship an adapter at `unmodel/<provider>/unified`, so `tts()` from
`unmodel/tts` reaches them through one canonical vocabulary. One leaderboard name that
LOOKS like a gap is not: ElevenLabs "v3 Conversational" is the realtime
`eleven_v3_conversational` (catalog row; Text-to-Dialogue WebSocket only).
**Live — STT:** every provider addresses the route as `stt` — openai
(gpt-transcribe/gpt-4o-transcribe/gpt-4o-mini-transcribe/
gpt-4o-mini-transcribe-2025-12-15/gpt-4o-transcribe-diarize/whisper-1), assemblyai, cartesia,
deepgram, elevenlabs (Scribe), gladia, google (20 curated Gemini ids including the dedicated
`gemini-3.5-transcribe`, 6 excluded by name and reason), inworld (base64 audio inline in the
JSON body; its multipart variant is not validated), mistral
(Voxtral), revai, soniox, speechmatics, fal (6 hosted endpoints — Wizper, fal's own
speech-to-text + turbo, ElevenLabs Scribe v1/v2, Cohere Transcribe; the `/stream` variants are
excluded by name as a socket surface). All thirteen also ship an adapter at
`unmodel/<provider>/unified`, so `stt()` from `unmodel/stt`
reaches them through one canonical vocabulary — where the `audio` shapes each route accepts
are enforced at compile time.
Google is the one provider whose TTS and STT are the *same wire route* as its chat
(`:generateContent` — there is no separate endpoint upstream). `google.tts` and `google.stt`
are narrower, modality-specific *views* of those bytes, not different endpoints; the ids
therefore remain valid on `google.chat`, and both surfaces run one shared check battery so
they cannot drift about what a valid request is.
**Live — realtime session configs:** the documented JSON config object of each socket surface
(connection query set, first configuration frame, or per-chunk generation message) — never the
socket lifecycle, which stays out of unmodel's scope and is stated in every module header.
openai (`realtimeSession`), cartesia (`ttsWebsocket`, `sttWebsocket`), deepgram (`listenLive`,
`listenFlux` + `fluxConfigure`, `speakLive`), elevenlabs (`textToSpeechStreamInput`,
`speechToTextRealtime`), inworld (`realtimeTranscribeConfig`, `realtimeVoiceContext`), soniox
(`realtimeTranscription`).
**Realtime still to do:** the streaming/live socket configs of assemblyai, gladia and
speechmatics, plus Cartesia's sibling turn-detection socket (`/stt/turns/websocket`) and
mistral's Voxtral realtime transcription socket (`/v1/audio/transcriptions/realtime` — its
model ids are catalogued, and `mistral.stt` rejects them by name), and fish-audio's
`transcribe-stream-1` (Preview, MessagePack-only `wss://api.fish.audio/v1/asr/realtime`).
**TTS still to do (leaderboard order):** typecast,
gradium, async, microsoft/azure, mistral (Voxtral TTS), boson-ai, neuphonic, amazon (Polly),
nvidia (Magpie), zyphra; not on the leaderboard: soniox (`tts-rt-v2` on
`POST https://tts-rt.soniox.com/tts` and the `wss://tts-rt.soniox.com/tts-websocket` socket,
plus voice cloning on `POST /v1/voices`; "`tts-rt-v2` is available to all API customers",
https://docs.soniox.com/tts/models, checked 2026-11-12). Also still to do: deepgram's Flux TTS `/v2/speak`
(`POST https://api.deepgram.com/v2/speak` batch and the `wss://api.deepgram.com/v2/speak`
socket, `flux-{voice}-{language}` voices, GA 2026-08-12 —
https://developers.deepgram.com/docs/flux-tts/overview; `deepgram.tts` and
`deepgram.speakLive` refuse `flux-*` voices by name). **Excluded (no public developer API):** VUI Labs (Luna TTS —
contact-gated, no published docs).
**STT still to do:** azure, smallest-ai, alibaba, deepinfra, xai, amazon,
nvidia, gradium, reson8, modulate, cohere (stt), fish-audio (`transcribe-1-pro` and the deprecated
`transcribe-1` on `POST /v1/asr`, model in a header, multipart or MessagePack).

## Image wave (native APIs unless noted)

**Live — generation:** every text-to-image route is addressed as `<provider>.image`,
whatever the wire calls it; a provider with more than one generation route qualifies the
extras (`imageCore`, `imageV4`, `imageFlux1`) and never the primary one. openai gpt-image +
DALL·E (`image`, at /v1/images), google (Imagen 4 via `image` → `:predict`; Nano Banana /
gemini-*-image via `chat`), black-forest-labs (FLUX.2 `image`, FLUX 3 / 3.1 `imageFlux3` (`flux-3.1-image`, `flux-3-image`,
`flux-3-image-klein`), FLUX 1.x `imageFlux1`, Kontext — api.bfl.ai, `unmodel/black-forest-labs`), bria (`image` + `imageLite`, Fibo 2 / Fibo Lite),
bytedance (`image`, Seedream on BytePlus ModelArk), kling (`image` + `imageOmni`), krea
(`image`), leonardo (`image`, Lucid / Phoenix / nine more image models — `kino-xl` …
`lightning-xl` — that add `transparency` and the `user_elements` / `platform_elements` arrays), recraft (`image`), ideogram (v3 `image` + v4 `imageV4`), reve (`image` + `imageV2`), stability (Stable Image `image` / `imageCore` /
`imageSd3`), luma (Photon `image`), runway (`image`), vidu (`imageFromReference`),
xai (Grok Imagine `image` at /v1/images/generations), azure (Microsoft Foundry MAI-Image-2.5 and MAI-Image-2.7
families via the `createAzure({ endpoint })` factory — deployment-name model field, so wire
validators only, no unified refs, same doctrine as azure chat),
fal (`image`, 36 hosted endpoints — the FLUX 3.1 / FLUX.2 families, Nano Banana 1/2/Pro, GPT Image 1.5/2,
Seedream 4.5/5 Pro, Ideogram v3/v4, Recraft v3/v4, Krea 2, Kling Image v3, Reve 2.1, Qwen-Image,
Z-Image, Grok Imagine, Hunyuan Image 3, SD 3.5 Large, FLUX general, and MAI Image 2.5 and 2.7).
The pack providers also ship a unified adapter at `unmodel/<provider>/unified`, and
`unmodel/image` carries the ready-made pack over all seventeen of them. "Reve 2.1" needs no
new ids: Reve's API has no 2.1 version strings — `latest` serves it. Several fal rows are the
same model unmodel already serves first-party (FLUX at black-forest-labs, Seedream at
bytedance, Krea, Ideogram, Recraft, Reve): the same weights behind a different queue, which is
what `.toApi("fal")` moves a validated request onto — see
[Media retargeting](#media-retargeting--toapifal) below.
**Live — editing:** every image-to-image route is addressed as
`<provider>.imageEdit`, with each extra route qualified by what it does to the
picture. openai (`imageEdit`), black-forest-labs (Kontext `imageEdit`, FLUX.1
`imageEditFill` / `imageEditExpand`, FLUX Tools
`imageEditOutpainting`/`imageEditErase`/`imageEditDeblur`/`imageEditVto`), bria
(`imageEdit`), recraft (`imageEdit`, `imageEditInpaint`, `imageEditOutpaint`,
`imageEditGenerateBackground`, `imageEditReplaceBackground`), ideogram
(`imageEdit`, `imageEditRemix`, `imageEditReframe`,
`imageEditReplaceBackground`), reve (`imageEdit`, `imageEditRemix`), stability
(`imageEditErase`, `imageEditInpaint`, `imageEditOutpaint`,
`imageEditSearchAndReplace`, `imageEditSearchAndRecolor`,
`imageEditRemoveBackground`), luma (`imageEditReframe`), photoroom (`imageEdit`,
`imageEditRemoveBackground` — see below), fal (`imageEdit`, 22 hosted
endpoints — FLUX 3.1 / 3.1 Fast edit, Nano Banana 1/2/Pro edit, GPT Image 1.5/2 edit, FLUX Kontext / Kontext Max /
Kontext Multi, FLUX.2 pro/dev edit, FLUX fill and i2i, Seedream 4.5 / 5 Pro edit,
Qwen-Image-Edit 2511, Qwen Image 3 edit, and the prompt-less FIBO Relight route).
Seven of the ten — openai, black-forest-labs, ideogram, recraft, photoroom, stability, fal — ship a
unified adapter, and `unmodel/image-edit` carries the ready-made pack over
them (and over revana and higgsfield, the routers). fal's adapter contains the 17 prompt-based rows; FIBO Relight is exact on
the provider-native substrate and marked `unified: false`, because a canonical
`operation: "edit"` requires a prompt the route does not accept.

**`operation: "removeBackground"`.** `unmodel/image-edit` speaks two operations, and which one
a model serves is a fact of its row (`docs/decisions.md` §10). Two refs serve the removal, both
native multipart routes: `stability/stable-image-remove-background`
(`stability.imageEditRemoveBackground`; `image` → `image`, `outputFormat` → `output_format`,
`jpeg` refused because the route returns an alpha channel) and `photoroom/remove-background`
(`photoroom.imageEditRemoveBackground`; `image` → `image_file`, `outputFormat` → `format` with
`jpeg` written `jpg`, and `bg_color` / `channels` / `crop` / `despill` as extras). Stability's
other five edit routes are mask- or search-driven and stay wire-only.

Background-removal routes that exist at a vendor and are **not** behind the operation yet —
follow-ups, each needing its substrate address first:

- **recraft** — `POST https://external.api.recraft.ai/v1/images/removeBackground`
  (`operationId: RemoveBackground`; multipart `image` or JSON `image_url`, plus `image_format`,
  `response_format`, `upscale`, `zdr`; no `model` and no prompt). Verified 2026-11-24 against
  https://www.recraft.ai/docs/api-reference/openapi.json. Not modeled: `src/providers/recraft/`
  has no validator for the route, and it needs a catalog row priced from Recraft's pricing page.
- **bria** — `POST https://engine.prod.bria-api.com/v2/image/edit/remove_background` (JSON;
  `image` required, a URL or base64; `model: "RMBG2" | "RMBG3"`, an optional `prompt` that
  narrows what the cut keeps and "cannot be combined with" `RMBG3`, `preserve_alpha`, async by
  default). Verified 2026-11-24 against https://docs.bria.ai/_bundle/image-editing.yaml. Not
  modeled: it is one of the ~20 task routes `src/providers/bria/image-edit.ts` names as outside
  `bria.imageEdit`, each with its own schema and price.
- **fal** — seven still-image routes (`fal-ai/imageutils/rembg`, `fal-ai/birefnet`,
  `fal-ai/birefnet/v2`, `fal-ai/ben/v2/image`, `fal-ai/bria/background/remove`,
  `fal-ai/ideogram/remove-background`, `pixelcut/background-removal`), all `image_url` and
  prompt-less (probed 2026-08-26). Excluded by name in `data/fal/curation.json` with the reason,
  which ships as `FAL_EXCLUDED`: promoting them is generator work (`scripts/codegen-fal.ts` must
  emit `operations` on the unified rows and the fal adapter must branch on it). fal's nine
  **video** background-removal routes are excluded under their own reason and never join this
  category — its one content word is `image`.
- **photoroom `GET /v2/edit`** — the URL-input variant of the Image Editing API; not addressed
  (see below), so both Photoroom refs take `{ file }` only.

**Photoroom — `photoroom.imageEdit` and `photoroom.imageEditRemoveBackground`.** Tier:
**native**, with one generated part. Two routes on two hosts, both `x-api-key: <PHOTOROOM_API_KEY>`
and both **multipart/form-data** (`.request.body` is `"form"`; post `photoroom.toFormData(req)`):

- `imageEdit` — `POST https://image-api.photoroom.com/v2/edit`, the Image Editing API. One
  route for background removal, AI backgrounds, shadows, relighting, text removal, expand,
  uncrop, upscale, beautify, ironing, flat lay, ghost mannequin, virtual model, templating and
  prompt-driven edits ("Edit With AI"). 90 fixed form fields plus three open-keyed families
  (`editWithAI.additionalImages.<name>.…`, `layers.<id>.…`,
  `virtualModel.additionalProductImages….…`), every key a dotted name written flat —
  `"background.blur.radius": 0.02` — because that is the wire.
- `imageEditRemoveBackground` — `POST https://sdk.photoroom.com/v1/segment`, the Remove
  Background API: seven snake_case fields, remove.bg-compatible by design.

The field tables are **generated** from Photoroom's own OpenAPI document — snapshot at
`data/photoroom/openapi.json`, hand corrections with a reason, a source and a date each in
`data/photoroom/overlays.json`, `bun run codegen:photoroom` — because the document types the
POST body with names and descriptions only and keeps every enum, range and default on the
query parameters of `GET /v2/edit`: typing the form is a join of two lists, and three of its
features ship under "breaking changes with a 2-week notice period". The catalog, the checks and
the messages are hand-written, which is why the tier is native and not generated.

Four things a caller would otherwise have to find out:

- **A form part is text, so a field takes either spelling of its value.** The OpenAPI document
  types `maxWidth` as a number and gives `"200"` as its example (ten number-typed parameters carry
  a quoted example), and every docs cURL sends text, so a numeric field takes `200` and `"200"`,
  with its bounds applied to the number the text spells. Booleans take `true` and `"true"` on both
  routes. Nothing is converted, and `toFormData` writes a number in plain decimal digits.

- **Five features are switched by a request header** that appears in no schema
  (`pr-ai-shadows-model-version`, `pr-ai-background-model-version`, `pr-hd-background-removal`,
  `pr-ai-upscale-model-version`, `pr-ironing-model-version`). `imageEdit` takes them as params
  under their own names and returns them on `.request.headers`.
- **An unknown field on `/v2/edit` is billed and ignored.** The server answers 200 and names the
  field in the `pr-unsupported-attributes` response header ("[Temporary] … Soon to be replaced
  by a 400 Bad Request response", OpenAPI, read 2026-11-24). unmodel reports it as an
  `unknown_param` warning before the send.
- **Most cross-field rules are warnings.** The spec says `referenceBox` "Can't be provided if
  `removeBackground` is set to `false`" and nine of Photoroom's own feature pages send exactly
  that pair, so a "can only be provided if" sentence is treated as evidence a combination is
  pointless, not that it is refused. A rule is an error only where a source states the rejection:
  `background.prompt` with a background image, a background image with `removeBackground: false`,
  `colorSpace: "original"` with the operations the spec names, `beautify.onSubjectMismatch: "error"`
  off `ai.food`, more than four Edit With AI reference images, a file over the byte limit.
  `test/fixtures/photoroom/docs-examples.json` holds all 56 multipart examples from the docs, and
  every one validates with no error and no warning.

Pricing is flat per successful call on the self-serve plans: "each API call is priced at $0.10"
for the Image Editing API, whatever it combines, and "$0.02" for the Remove Background API; the
rate follows the endpoint, not the plan. Those are unit prices of a prepaid monthly block.
Enterprise usage wallets have no published rate, and neither does `virtualModel.quality` above
`standard` — `imageEdit` returns no estimate for those two values. The caveat ships as
`PHOTOROOM_PRICING_CAVEAT`. Catalog ids are synthetic (neither wire has a model field):
`image-editing`, `edit-with-ai` (the same route with `editWithAI.mode` set) and
`remove-background`.

Not served, each for a stated reason:

- `GET /v2/edit` — the same parameters as a query string, and the only Photoroom route that
  takes the picture as a URL (`imageUrl`). `.request.method` is `"POST"` for every HTTP endpoint
  in unmodel, so a body-less GET has no request shape to be expressed in, and `imageUrl` is
  therefore not a field of `imageEdit`. A follow-up, by owner decision of 2026-11-24.
- The JSON body on `/v1/segment` (`{"image_file_b64": "…"}`) — documented in prose, absent from
  the OpenAPI document, with no statement of which other fields may accompany it
  (https://docs.photoroom.com/tutorials/how-to-migrate-from-remove.bg-api-before-it-shuts-down.md:
  "`image_file_b64` — Supported, but only when the request is sent as JSON rather than as a form",
  2026-11-24).
- `GET /v2/account` / `/v1/account` (a balance read), `POST /v3/visual-qa` and `/v2/visual-qa`
  (Enterprise-only JSON analysis), `/v1/render` ("[LEGACY] Image Editing v1").
- The Video API, the Visual Agent API and Perspective Correction — no endpoint or parameter is
  documented for any of them.

**In `unmodel/image-edit`: two refs, one per operation** (`unmodel/photoroom/unified`, with the
tables at `unmodel/photoroom/values`). `photoroom/edit-with-ai` serves `operation: "edit"`: of
everything `/v2/edit` does, Edit With AI is the one mode that is a picture and a sentence with
no mask:

| Canonical | `POST /v2/edit` form field |
|---|---|
| `prompt` | `editWithAI.prompt`, with `editWithAI.mode: "ai.auto"` |
| `image: { file }` | `imageFile` |
| `seed` | `editWithAI.seed` |
| `outputFormat` | `export.format` (`png`, `jpeg`, `webp`) |
| — | `removeBackground: false`, written by the adapter |
| `image: { url }`, `image: { data }` | refused: "The POST endpoint accepts `imageFile` only", and the route has no base64 field |
| `strength`, `n` | refused: no such field |
| `size`, `aspectRatio`, `dimensions` | refused: output is "1K (`1024x1024`)"; `outputSize` is the canvas a result is positioned in, not a generation size |

`removeBackground: false` is written because the route's default (`true`) would return a
cut-out of the edit; all five examples on
https://docs.photoroom.com/image-editing-api-plus-plan/edit-with-ai.md send it (read
2026-11-24). `referenceBox` is NOT written: one of those five examples adds
`referenceBox=originalImage`, four do not, and the OpenAPI document says it "Can't be provided
if `removeBackground` is set to `false`". Whether it changes the picture is unconfirmed — it
needs one `sandbox_` call — so the adapter sends the form the docs send most, and
`providerOptions: { photoroom: { referenceBox: "originalImage" } }` reproduces the other.
Reference pictures (`editWithAI.additionalImages.<name>.imageFile`, up to four) ride in
`providerOptions.photoroom` as well, which is typed from the whole `/v2/edit` form.

`photoroom/remove-background` serves `operation: "removeBackground"` and compiles to
`photoroom.imageEditRemoveBackground` — `POST /v1/segment`, not `/v2/edit`, although a bare
`/v2/edit` call is also a background removal. `/v1/segment` is the route Photoroom names for
the job and a fifth of the price ("each API call is priced at $0.02" against $0.10; "you'll be
charged the Basic price per image of $0.02" whichever plan the key is on —
https://docs.photoroom.com/remove-background-api-basic-plan/pricing.md and
https://www.photoroom.com/api/pricing, read 2026-11-24).

| Canonical | `POST /v1/segment` form field |
|---|---|
| `image: { file }` | `image_file` |
| `outputFormat` | `format` — `png`, `webp`, and `jpeg` written `jpg` |
| extras `bg_color`, `channels`, `crop`, `despill` | the same names, verbatim |
| `providerOptions.photoroom.size` | `size` (`preview` / `medium` / `hd` / `full`) — not an extra, because the name is the canonical word for a shape |
| `image: { url }`, `image: { data }` | refused: "The Remove Background API requires you to upload the content of your image file"; the base64 form is a separate JSON body (`image_file_b64`) that is not addressed |
| `prompt`, `seed` | refused, naming `photoroom/edit-with-ai` as the ref that reads them |
| `strength`, `n`, `size`, `aspectRatio`, `dimensions` | refused: no such field on either route |

Each ref refuses the other's operation at `operation`, and at compile time the wrong pairing
does not type-check. Research: `docs/research/photoroom-api-2026-11-24.md`.
Remaining: alibaba (Qwen-Image), baidu, tencent (HunyuanImage), minimax, z-ai, nvidia,
amazon (Titan/Nova); azure MAI `imageEdit` sends up to five JPEG or PNG references as repeated `image` parts to `/mai/v1/images/edits`.
**Excluded (no public API):** midjourney, hidream, pruna, playground, sapiens-ai, eigen-ai,
deepseek (Janus — weights only).

## Video / music wave

**Video — live:** openai (Sora 2, `video` at /v1/videos), google (`video` on
:predictLongRunning — every served id is shut down upstream: Veo 2 / Veo 3 / Veo 3 Fast on
2026-06-30, the Veo 3.1 previews and `gemini-omni-flash-preview` on 2026-10-22. The Veo 2 /
Veo 3 ids still validate, with a `deprecated_model` warning, pending an owner decision on the
surface (retire `google.video`, move Veo GA onto google-vertex, or wait to serve the
replacement, `gemini-omni-1.2-flash` — an Interactions API model unmodel does not serve yet);
`gemini-omni-flash-preview` is refused by name. Source: the deprecations page's Veo
"Deprecated models" table, https://ai.google.dev/gemini-api/docs/deprecations, retrieved
2026-11-12),
black-forest-labs (FLUX 3 Video `video` at `/v1/flux-3-video` across t2v/i2v/v2v/draft_enhance,
plus `videoEdit` at `/v1/flux-tools/video-edit-v1` and `videoUpscale` at
`/v1/flux-tools/video-upscale-v1`, wired into `unmodel/video` and `unmodel/upscale`),
bytedance (`video`, Seedance and Dreamina Seedance, including 2.5 `4k` + draft `4k` and 2.5 Flash), kling (`video` /
`videoFromImage` on `POST /v1/videos/*`, plus the EXPERIMENTAL path-addressed
`videoV3` / `videoV3FromImage` / `videoOmni` — the only family serving Kling 4.0 /
4.0 Flash), lightricks (LTX-2.5 / LTX-2.3: `video` /
`videoFromImage` / `videoFromAudio`), minimax (`video` Hailuo + `videoV2`
MiniMax-H3 / -Highspeed / -Lite / -Max), pixverse (`video` + `videoFromImage`), runway (`video` +
`videoFromImage` + `videoFromVideo`), luma (Ray, `video`, plus post-production
`videoModify` / `videoReframe` / `videoUpscale` / `videoAddAudio`), vidu
(`video` / `videoFromImage` / `videoFromReference`), alibaba (HappyWan / HappyWan Prime + Wan 3.0/2.x + HappyHorse 1.x
on DashScope video-synthesis, async create-then-poll), xai (Grok Imagine `video` +
`videoEdit` + `videoExtend` at /v1/videos/*), fal (`video`, 62 hosted endpoints — HappyWan + HappyWan Prime (text / image / reference / edit / extend), Seedance
2.0/2.0-fast/2.0-mini/2.0-us/2.5/2.5-flash/2.5-us plus wire-only `draft/complete`, Kling v2.5-turbo/v2.6/v3, v3 motion-control and the o1/o3 video edits, MiniMax H3 +
Hailuo-02 + Hailuo-2.3, Veo 3.1 and its fast / i2v / first-last / extend / reference arms, Wan
v2.2/v2.7, LTX-2.5, PixVerse v6, Grok Imagine, Gemini Omni Flash, Light-X relight),
atlascloud (`video`, 46 curated models on ONE url — HappyWan and HappyWan Prime (text / image / reference / video-edit / video-extend), Seedance 2.5 (incl. the wire-only
`draft-complete`, `2.5-flash`, and `2.5-us`) / 2.0 / 2.0-us / 2.0-mini / 2.0-fast (incl.
`1080p-esr`), Wan 3.0 + 3.0-prime (incl. their
`refers` reference routes), Veo 3.1 / 3.1 Fast / 3.1 Lite; async create-then-poll,
`ATLASCLOUD_API_KEY`).
All seventeen are reachable
through one canonical `video()` at `unmodel/video`.
fal and atlascloud are the two providers here with **no** `videoFromImage`, for opposite
reasons. At fal the model IS the route, so text-to-video, image-to-video, reference and
first-last are separate endpoint ids reached through the same `fal.video`, and
`videoFromImage` exists to qualify a wire-route fork rather than a model choice. At Atlas there
is one POST path for every video model and `model` is a real, required BODY field naming the
model *and* the task — `bytedance/seedance-2.5/text-to-video` and `.../image-to-video` are two
refs with two OpenAPI documents — so a qualified id would again name a model choice rather than
a second route (the argument is recorded in `src/cli-registry.test.ts`).
Atlas resells weights unmodel already reaches: `bytedance/seedance-*` is also `bytedance.video`
(ByteDance's own ModelArk) and `fal.video`, and `google/veo3.1/*` is also `google.video` and
`fal.video` — three transports, three visibly different bodies, and no normalisation between
them. **No `atlascloud` model ships a cost:** Atlas publishes no unit-bearing rate for them (no
curated catalog row carries a `unit`, and its billing page says video pricing "Varies by model,
duration, and resolution", so the model page's one per-second figure is the floor of an
unpublished ladder), so the caveat ships instead — `ATLASCLOUD_PRICING_CAVEAT` on
`unmodel/atlascloud`.
Remaining (first-party APIs): tencent (HunyuanVideo).
Several are also reachable as hosted routes on `unmodel/runway`
(`hailuo3`, `h3_max`, `seedance2*`, `gemini_omni_flash*`, `grok_imagine_1_5*`,
`happyhorse_1_0`, the Kling 2.5 / 3.0 / O3 / 4.0 arms, `wan3*`).
**Excluded:** pika, genmo/haiper, sand-ai (MAGI-2 Preview is open weights on HF, no hosted
API), skywork, sapiens-ai (no public API), ByteDance Seedance Space (VR/spatial video for
PICO Space Pro headset only, no public developer API as of 2026-12-05).
**Music / audio — live:** elevenlabs (Eleven Music, `music`), stability (Stable Audio 2.x:
`music` / `musicFromAudio` / `musicInpaint`), google (Lyria 3.5 + Lyria 3 Pro / Clip via the
Gemini Interactions API, `music`), mureka (`music` at /v1/song/generate, `musicFromPrompt` at
/v1/song/easy-generate + `instrumental`, async create-then-poll, mureka-7.6…9.5), fal
(`music`, 10 hosted endpoints — MiniMax Music
3 / v2.6 / v2, ElevenLabs Music, Lyria 3 Pro + Lyria 2, Stable Audio 2.5 and 3 Medium,
ACE-Step, DiffRhythm). All five text-to-music routes ship an adapter at
`unmodel/<provider>/unified` behind `music()` from `unmodel/music`; the audio-conditioned
Stability routes and mureka's lyrics/extend/stem routes stay wire-only or doc-noted
(see `src/unified/music.ts`). Mureka is the one adapter with three arms:
`instrumental: true` picks the instrumental route, a `lyrics` extra picks the
lyrics-to-song route, and a bare prompt picks /v1/song/easy-generate, which writes the
lyrics from the prompt. Sound effects are a **separate category** — `unmodel/sfx`, six
curated fal routes plus ElevenLabs natively; an SFX prompt is not a song, and the two wires are
disjoint at the one vendor that serves both. (This paragraph used to say an `sfx` category
"with one witness would be a guess". That was wrong on the facts, not just on the conclusion:
the live roster has FIVE independent vendors — elevenlabs, sonilo, cassetteai, stability,
mirelo — and the vocabulary was never the blocker. See the sound-effects wave below.)
Remaining: sonauto. **Excluded:** suno, udio, producer-ai (no public API).
MiniMax music is reachable **only** through fal here: the native
/v1/music_generation API closed to NEW users on 2026-08-20 (current ids
music-3.0/music-cover; existing subscribers only, so it fails the public-accessibility
bar), while `minimax/music-3` on fal's queue is open to anyone with a `FAL_KEY`.

## Lipsync / avatar / upscale wave (four providers, four providers, two)

Three categories that arrived on fal alone because fal is where their models were hosted. Each
is a full unmodel category — own vocabulary, own kernel id, own pack, own `unmodel/<category>`
subpath — rather than an arm bolted onto an existing one, which is what was meant to keep a
second provider a one-file addition. It has now happened four times over: sync., VEED and
HeyGen are native witnesses for lipsync and for avatar, Topaz Labs the second for upscale, and
**not one of them needed a word added to a vocabulary**. Examples and the narrowing rules live
in [surfaces.md](surfaces.md#lipsync).

The four lipsync providers are also the strongest evidence the library has for a vocabulary
decision it declined to make. `unmodel/lipsync` has never had a canonical word for "what
happens when the track and the clip are different lengths", and the rule for adding one is two
INDEPENDENT vendors spelling it compatibly. With four providers the count is finally testable,
and the answer is still no:

| vendor | field | value space |
|---|---|---|
| sync. (natively, and resold at fal) | `sync_mode` / `options.sync_mode` | 5-arm enum: `bounce`, `loop`, `cut_off`, `silence`, `remap` |
| LatentSync (at fal) | `loop_mode` | 2-arm enum |
| HeyGen (natively, and resold at fal) | `enable_dynamic_duration` | boolean, default `true` |
| VEED | — | the route has **no such field** |

Five rows, three vendors: fal's resale of sync.'s models keeps `sync_mode` and its resale of
HeyGen's keeps `enable_dynamic_duration`, and a vendor agreeing with itself through a reseller
is one witness. Three spellings with three shapes and one outright absence is not a vocabulary
— a canonical word would have to pick a value space, and a boolean and a five-strategy enum
have none in common — so it stays a per-model extra everywhere. `test/unified/lipsync-capabilities.test.ts`
holds that as an assertion that FAILS the day two of them agree, which is the day to promote
it.

**Lipsync — `lipsync`, 18 refs across four providers.** A clip in, an audio track in, a clip
whose mouth matches the audio out. Ten at fal, five at sync., one at VEED, two at HeyGen. sync. lipsync v3, v2 and v2/pro; VEED lipsync v1 and v2; LatentSync; Kling
LipSync (audio-to-video); PixVerse lipsync; HeyGen v3 lipsync precision and speed. Five
canonical words and no geometry — the output's shape **is** the input's. `fal-ai/sync-lipsync/v2`
is the roster's reminder that fal's route selector cannot be `model`: it has a real `model` body
field (`"lipsync-2" | "lipsync-2-pro"`) that stays on the wire while `endpoint` routes.
Excluded by name: `fal-ai/sync-lipsync/v1.9.0-beta` (superseded) and
`fal-ai/kling-video/lipsync/text-to-video` (a script + a voice id is TTS composed with lipsync,
and composing it here would hide which half failed).

**sync. — `sync.lipsync` and `sync.avatar`, 5 models.** Tier: **native**.
`https://api.sync.so/v2`, JSON bodies, `x-api-key: <SYNC_API_KEY>`, and ONE url —
`POST /v2/generate` — carrying both addresses. The provider id is `sync` rather than `sync-so`
because unmodel's provider ids are vendor names and not domains: sync.'s own SDKs import as
`sync` and read `SYNC_API_KEY`, so the ref reads `"sync/lipsync-2"`. Five models — `sync-3` (the
default, 4K native, and the only one that reads an image), `lipsync-2`, `lipsync-2-pro`, the
legacy `lipsync-1.9.0-beta`, and `react-1`, the expressive one that takes an emotion prompt and a
`model_mode`. Two addresses on one url because the required fields differ: a still narrows
`model` to `sync-3` and can carry neither `segments` (no timeline to slice) nor `dubParams` (no
track to extract). That is the same split `unmodel/lipsync` and `unmodel/avatar` make one layer
up. `input` itself is an ARRAY of tagged items
(`{ type: "video" | "image" | "audio" | "text", url | assetId }`) under an arity rule — exactly
one visual item and one audio-or-text item — which type-checks either way and 422s when it is
wrong, so it is checked here.

Pricing is per second of OUTPUT at 25 fps, and each rate is published as a band whose low end is
a volume discount rather than an uncertainty: sync-3 $0.107–$0.133, lipsync-2 $0.04–$0.05,
lipsync-2-pro $0.067–$0.083, lipsync-1.9.0-beta $0.02–$0.025, react-1 $0.133–$0.167. The charge
is per output FRAME — "per-second equivalents at **25 output frames per second**, not flat prices
per second at every frame rate" — so a 30 fps output costs 20% more per second, and dubbing,
a `text` input's speech and the reasoning pass are billed on top. sync.'s own estimate endpoint
(`ESTIMATE_COST_URL`) quotes a model and a duration you supply.

Not served: `POST /v2/tts`, its asynchronous twin `POST /v2/tts/jobs` and the `/v2/voices` clone
surface, which are an ElevenLabs passthrough — unmodel carries ElevenLabs natively, with the real
voice roster and the real format controls rather than a two-field projection of them — and
`/v2/assets`, `/v2/audio-trims`, `/v2/projects` and `/v2/batch`, which are storage, asset
preparation, organisation and an envelope rather than generation.

The overlap with fal is the comparison this pack exists to make cheap: four of fal's ten lipsync
endpoints are sync.'s own models resold, so `lipsync({ model: "fal/fal-ai/sync-lipsync/v2", … })`
and `lipsync({ model: "sync/lipsync-2", … })` are the same weights and compile to visibly
different bodies. Two flat URL fields (`video_url` / `audio_url`) at fal against a tagged `input`
array natively; `sync_mode` at the body root at fal against `options.sync_mode` natively; and fal
accepts inline bytes as a `data:` URI where sync. fetches URLs and asset ids only. Neither is a
superset of the other.

**Avatar — `avatar`, 11 refs across four providers.** A still in, the same audio in, a clip out.
Eight at fal, one at sync., one at VEED, one at HeyGen. sync-lipsync
v3/image-to-video, ByteDance OmniHuman 1.5, Kling AI Avatar v2 standard and pro, EchoMimic v3,
LongCat single-avatar, VEED Avatars, Argil Avatars. The split from lipsync is by INPUT rather
than by vendor, which is why `fal-ai/sync-lipsync/v3` and
`fal-ai/sync-lipsync/v3/image-to-video` — one product on two routes — land in different
categories. Two rows take neither a still nor a clip: their performer is a catalogued id, so
`image` is narrowed per model and types as `never` there.

**sync. — `sync.avatar`, 1 model.** `sync-3` is the only one of sync.'s five models that reads an
image, so it is the whole of this provider's avatar roster — and it is the same id, on the same
url, that `sync.lipsync` serves. This is the first place in the library where the split lands on
ONE model id rather than on two endpoint ids: at fal the product is `fal-ai/sync-lipsync/v3` and
`fal-ai/sync-lipsync/v3/image-to-video`, two paths, while here `model` never changes and
`input[0].type` moves from `"video"` to `"image"`. `image` is required rather than `never` here,
because sync. catalogues no preset performers and publishes no field to name one.

**VEED — `veed.lipsync` and `veed.avatar`, 2 models.** Tier: **native**.
`https://api.veed.io/v1`, JSON bodies, `Authorization: Bearer vp_…` (`VEED_API_KEY`), and two
URLs with disjoint schemas: `POST /v1/lipsync-2.0` takes `{ video_url, audio_url }` and
`POST /v1/fabric-1.0` takes `{ image_url, audio_url, resolution }`. Everything here comes from
one publicly fetchable OpenAPI 3.1.0 document (`https://api.veed.io/openapi.json`, 18
operations, 37 schemas, verified 2026-11-12) whose components are also served standalone at
`/schemas/{Name}.json` — the same URL every response carries in its own `$schema`. VEED's
official SDKs (npm `@veedstudio/sdk`, PyPI `veed`, Go `veed-sdk-go`) are generated from that
document and lag it — `@veedstudio/sdk` 0.3.0's job types omit the `credits_charged` /
`credits_estimated` fields the spec declares — so the spec stays the primary source.

Three facts about that document decide the whole provider. **Every request schema is
`additionalProperties: false`**, so an undeclared key is a 422 with no job created rather than a
field VEED ignores — the opposite of sync. and Topaz, and the reason unmodel's unknown-param
check reports an ERROR here where theirs report warnings. **Every media field is a URL with the
pattern `^[Hh][Tt][Tt][Pp][Ss]?://` and an 8192-character ceiling**, and VEED publishes no
upload arm of any kind — no multipart, no base64, no asset ids — so a `data:` URI, an `s3://`
reference and a bare path are three 422s that look like URLs. And **`resolution` on `fabric-1.0`
is `required` with no `default`**, which makes `{ image_url, audio_url }` alone a 422 and makes
this the only route in either audio-driven category that needs a word the vocabulary has not
got. It rides as a per-model extra and the refusal quotes both rates, because unmodel picking
one would be a line item: 480p is $0.08 per second of output and 720p is $0.15.

Pricing is unusually good here: it is IN THE SPEC. Each submit operation carries an
`x-veed-pricing` extension with currency, unit, rounding and a `rates` array that may be
conditioned on a request field — `{"rates":[{"amount":0.07}],"unit":"second","rounding":"exact"}`
on lipsync, and the two-way `resolution` fork on fabric. So the rates unmodel carries change in
the same diff as a schema change rather than drifting away from a marketing page.
(`https://www.veed.io/api` prices Fabric up to $0.20/sec because it lists a "Fast" tier —
480p $0.10, 720p $0.20 — that has no native route; its "Regular" rows are the native $0.08 and
$0.15, matching `https://api.veed.io/pricing` and the extension.)

Neither address estimates. The rate is per second of GENERATED video and the generated video's
length is the input's, behind a URL unmodel never fetches; VEED publishes no pre-flight quote
endpoint either.

Not served: the `video-background-removal` family — three variants and six of VEED's eighteen
operations. It is a real, priced, publicly documented product that matches no category unmodel
has (it mattes a subject out of a clip and returns a WebM with an alpha channel, or two files on
h264), and a one-provider `matting` category read off a single witness is exactly what this
library declines to build. Also not served because it does not exist: a presenter roster. fal
sells `veed/avatars/audio-to-video`, a library of trained presenters named by `avatar_id`, and
`POST /v1/avatars` answers a real JSON 404 — so the same vendor is a `sources: []` row at fal
and a `sources: ["image"]` row here, two products that happen to share a name.

Not yet served, and each a new endpoint address awaiting an owner decision: Dubbing
(`/v1/dubbing` $0.11/sec, `/v1/dubbing-pro` $0.18/sec, of generated video — a third native
dubbing witness beside `elevenlabs.dub` and HeyGen's declined video-translations route) and
Clean Audio (`/v1/clean-audio`, `/v1/clean-audio-video`, $0.0125 per minute of input audio — no
category and no second witness).

**Keys are self-serve.** Create one in the workspace dashboard
(`https://api.veed.io/docs/quickstart`); self-serve workspaces prepay credits, and sales is for
Enterprise arrears billing, higher rate limits and volume pricing
(`https://api.veed.io/docs/accounts`). The types here were transcribed from the spec and have
not been exercised against a live key.

**HeyGen — `heygen.avatar` and `heygen.lipsync`, 5 models.** Tier: **native**.
`https://api.heygen.com/v3`, JSON bodies, `x-api-key: <HEYGEN_API_KEY>`, two URLs with two
response shapes and two status enums. Typed from a 1.96 MB OpenAPI 3.1.0 document with 136 paths
and 517 schemas (2026-11-12) — the most complete spec in this wave — curated hard down to the
generation surface.

**Two traps this provider exists to have already walked into.** HeyGen serves TWO OpenAPI
documents and both answer 200: `developers.heygen.com/openapi.yaml` is a v4.0.8 document with 52
v1/v2 paths whose only `/v3` route is `/v3/template/{id}`, and it contains no `/v3/videos` at
all; `developers.heygen.com/openapi/external-api.json` is the current one. A refresh pointed at
the first would emit a v2-shaped provider and nothing would fail loudly, so the URL is pinned
with that note. And `docs.heygen.com` is gone: it 301s to `developers.heygen.com`, but the old
canonical slugs 404 at the new host (`/reference/create-an-avatar-video-v2` → 404; the live page
is `/reference/create-video`). Every URL this provider cites was re-resolved by fetching it
rather than by rewriting the hostname.

**There is no `model` field on either route, and both defaults are prices.** `POST /v3/videos`
has an `engine` discriminated union — `avatar_iii`, `avatar_iv` (applied when `engine` is
omitted), `avatar_v` — and those three are what unmodel catalogs, because they are three
products with three documentation pages and a twelve-fold price spread. `POST /v3/lipsyncs` has
`mode: "speed" | "precision"` (default `"speed"`), two products with two pages and a 2× price
difference, catalogued as `lipsync-speed` and `lipsync-precision` after HeyGen's own doc slugs.
The unified lipsync adapter writes `mode` out on every call: a ref that names a price should not
depend on a server-side default to get it. The unified avatar adapter compiles the `image` arm,
which declares no `engine` and runs on Avatar IV — its one ref — so its body carries none.

`POST /v3/videos` is a `oneOf` on `type` with four arms and unmodel serves two: `"avatar"`
requires `avatar_id` and declares no `image`, `"image"` requires `image` and declares no
`avatar_id`, and both are `additionalProperties: false` — so the wrong field for the arm is a
400, which is HeyGen's own documented example error ("Exactly one visual source required").
Six more cross-field rules are stated in prose on individually-optional fields and checked here:
only Avatar IV renders raw image input; `expressiveness` is Avatar IV only and
`motion_prompt` is not Avatar III, and HeyGen REJECTS both rather than ignoring them; `script`
and the audio fields are mutually exclusive; `voice_id` is required with a script unless
`avatar_id` supplies a default voice; `voice_settings` is silently ignored when the audio is
uploaded (a warning, because it is a no-op rather than a refusal); and `output_format: "webm"`
rejects any `background` value.

Pricing is USD behind a sign-in: the public `/docs/pricing` page is a 404, and
`platform.heygen.com/pricing` shows the table only to a signed-in session. The rates ship as data
in that platform's own catalog module (`platform.heygen.com/assets/catalogText-<hash>.js`, the
hash rotating per deploy and every rate byte-identical across the three builds read on
2026-11-12), which is what `src/providers/heygen/models.ts` quotes. The engine table is keyed by
engine × AVATAR TYPE and the avatar type lives on the look rather than in the request: Avatar III
$0.01/sec (Custom Video Avatar) to $0.0165 (Studio, Photo), Avatar IV $0.0385 (Photo) to $0.0805,
Avatar V $0.12 for a Custom Video Avatar and no published rate for its other two look types,
lipsync speed $0.014 and precision $0.029 exactly; "Rates apply to 720p and 1080p output", so 4K
is unpriced. The Avatar III and IV rows carry the top of each band — an upper bound, which is the
right direction for one. Nothing estimates: every rate is per second of output and the output's
length follows the audio's.

`Idempotency-Key` is accepted on both POSTs (1–255 characters, a 24-hour replay window, 409
`request_in_progress` on an overlapping retry) and is worth using: renders are billed by the
second. The self-serve concurrency ceiling is 10 in-flight jobs across video generation, Video
Agent sessions and translations together, with a `Retry-After` on the 429; no per-endpoint RPM
figures are published. v1 and v2 endpoints passed their **October 31, 2026** sunset and are being
removed, and nothing here is modelled on them.

**Not served, and why each one.** `POST /v3/voices/speech` — TTS, and the closest call in this
wave. There is no model id on the wire at all (the engine is fixed to Starfish and stated only
in `voice_id`'s prose), `voice_id` is an account-scoped handle from `GET /v3/voices` with no
published roster, `input_type` is typed as a bare `string` with its two arms in a description,
and there is no output format, sample rate, codec or bitrate control — which is most of what
`unmodel/tts`'s vocabulary is made of. A `heygen.tts` would be a row that narrows nothing: a
me-too entry widening the tts matrix while telling a caller less than every other row in it. It
joins the day HeyGen publishes a voice roster or a second engine. (`POST /v1/audio/text_to_speech`
is the v1 spelling of the same thing and is past its sunset besides.)
`type: "cinematic_avatar"` — a prompt-to-video model wearing an avatar route's URL: 4–15
seconds, $7.00 flat, Seedance-backed, whose required fields are a `prompt` and an ARRAY of look
ids and which takes no audio at all. `type: "studio"` — a `scenes` array of up to 50, which is a
timeline document rather than a generation request. Video translation, background removal,
HyperFrames, AI clipping and filler-word removal — five more priced products, none matching a
category unmodel has. And the platform surface (avatars, looks, voices, assets, brand kits,
glossaries, folders, webhooks, templates, workflows, podcasts, video agents, realtime streaming,
batches, bulk statuses) — it mints and lists the ids a generation request names, which unmodel
types, and generates nothing.

**Argil** was researched alongside HeyGen in the same round and is **not** implemented. It has a
real, self-serve, fully public API (`https://api.argil.ai/v1`, `x-api-key`) and two things
unmodel needs and cannot get from it: there is **no aggregated OpenAPI document** — the one
`llms.txt` advertises, `https://docs.argil.ai/openapi.yml`, returns 404, and the schemas exist
only as per-endpoint YAML fences inside 23 separate `.md` pages that would have to be scraped
and stitched — and there is **no published USD pricing**, only credits per minute, with the
$/credit rate visible solely inside the app. A row unmodel cannot price and a schema it can only
reconstruct is a row it should not ship; Argil's avatars remain reachable through fal
(`fal/argil/avatars/audio-to-video`), whose resale does publish a presenter enum. Argil also
documents no rate limits at all.

**Upscale — `upscale`, 11 endpoints.** Clarity Upscaler, Topaz image precision and generative,
Topaz video precision and generative, ESRGAN, AuraSR, SeedVR upscale image and video, Recraft
crisp upscale, FLUX video upscale. The only verb in the roster with no fixed modality: seven
routes take a still and four take a clip, so `source` is narrowed per model and the output
modality is read off each endpoint's own response schema. `factor` is the one cross-vendor word, and it has
three answers per model: a range, a closed set (AuraSR upscales by 4 or not at all), or absent.

**Topaz Labs — `topaz.upscale` and `topaz.upscaleGenerative`, 18 models.** Tier: **native**.
`https://api.topazlabs.com/image/v1`, `X-API-Key: <TOPAZ_API_KEY>`, and **multipart/form-data**
bodies at both addresses: neither path declares a JSON arm, so even a request whose only input is
a `source_url` is a form. `.request.headers` is empty — the boundary belongs to the `FormData` —
and `.request.body` is `"form"`; post `topaz.toFormData(params)`. Two addresses because Topaz
publishes two real urls with disjoint model enums and different dials, `POST /enhance/async` for
the six classic Gigapixel (GAN) models and `POST /enhance-gen/async` for the twelve generative
Wonder, Bloom and Detail ones — the `stability.imageCore` / `ideogram.imageV4` shape. The ids are
Topaz's own PRODUCT NAMES, spaces and all: `Standard V2`, `High Fidelity V2`,
`Upscale High Fidelity V3`, `Low Resolution V2`, `CGI` and `Text Refine` on the classic route;
`Redefine`, `Wonder`, `Wonder 2`, `Wonder 3`, `Wonder 3.5`, `Wonder 4`, `Standard MAX`,
`Recover 3`, `Detail`, `Bloom 2`, `Bloom Realism` and `Bloom` on the generative one. So a ref
reads `"topaz/Standard V2"`.

Pricing is credits, per output megapixel, `credits = ceil(outputMP / mpPerCredit)` at the rate
each model's page states (`MP_PER_CREDIT`, per model) — 24 MP per credit for the classic six and
`Detail`, 8 for `Wonder 3`, `Wonder 3.5` and `Wonder 4`, 4 for `Redefine`, `Wonder`, `Wonder 2`,
`Standard MAX` and `Recover 3`, 2 for the Bloom models — at $0.10 a credit, the highest published
plan rate (Developer; Scale is $0.08). Topaz bills the OUTPUT's pixel count and the request states
it, which makes this one of the few media providers whose estimate is EXACT; the other half of
the same fact is that `output_width` and `output_height` are both optional, so a request that
names neither (or only one) gets `undefined` rather than a guess.

Topaz has **no `factor`** — it states an absolute output size rather than a multiplier — so the
category's one cross-vendor word types as `never` at every Topaz ref. That is a DIFFERENT reason
from `fal-ai/recraft/upscale/crisp`'s `never`, which has no multiplier because it chooses its own
size, and the two therefore carry different messages. What Topaz did bring the category is a
second witness for the canonical `prompt`: three of its eighteen models (`Redefine`, `Bloom 2`,
`Bloom`) steer on one.

The per-model tuning dials — `faceEnhancement`, `creativity`, `texture`, `denoise`, `strength`
and the rest — are not in Topaz's published OpenAPI document, which types the whole space as
`additionalProperties: { type: string }`. unmodel hand-transcribes them per model from Topaz's
prose, and Topaz IGNORES a dial a model does not read rather than refusing it, so a wrong dial is
a silent no-op at the API and a warning here. That transcription is the whole argument for a
native Topaz provider.

Not served: the rest of the Image API — `/denoise`, `/denoise-gen`, `/sharpen`, `/sharpen-gen`,
`/restore-gen`, `/lighting` and `/matting` clean, sharpen, relight or cut out a picture at the size
it arrived,
and `/tool` ("Transparency Upscale") does enlarge but is a third route with a one-value enum,
so it would be a third address rather than a model here. Nor the **Video API**, which is not a
request but a five-step protocol (quote → accept → S3 multipart upload → complete-upload → poll)
in which only the first step has a body, whose body needs facts about the file that unmodel has
no words for (`container`, `duration`, `frameCount`, `frameRate`, `resolution`), and whose model
ids are opaque codes (`prob-4`, `iris-3`, `thd-3`) with no published mapping to the product
names. `unmodel/upscale` reaches Topaz video through fal
(`fal/topaz/upscale/video/precision`) instead, which is the sort of gap an aggregator is for.

**Wire notes, shared by all three at fal:** the request is a queue submit to
`https://queue.fal.run/{endpoint}`, the media arguments are https URLs or `data:` URIs, and the
result is a queue envelope rather than a file. Polling is out of scope — follow the
`response_url` fal hands back, never a URL you construct. Each native half answers a job of its
own shape: sync. a 201 carrying a generation id to poll at `GET /v2/generate/{id}`; Topaz a
`process_id` to poll and then download; VEED a 202 carrying a `job_id` readable only at its own
model's path (`GET /v1/<model>/{job_id}`, no model-agnostic job route), with a
spec-declared ten-second poll interval and no webhooks; HeyGen a `{ data: { video_id } }` or
`{ data: { lipsync_id } }` over two DIFFERENT status enums (`processing` on the video route,
`running` on the lipsync one — a shared `switch` over them falls through).

**Inline bytes now have three fates in one category, which is why the capability table has a
column for it.** fal builds a `data:` URI and puts it in a field that fetches URLs. sync. and
VEED refuse bytes by name, because their fields only fetch — sync.'s naming
`POST /v2/assets/upload`, VEED's naming the fact that it publishes no upload endpoint of any
kind. HeyGen has a real third arm on its own `oneOf`, `{ type: "base64", media_type, data }`, so
the bytes land structurally rather than encoded into a string — and its `audio_url` does NOT
have that arm, so one HeyGen request accepts bytes for the still and refuses them for the track.
That asymmetry is the vendor's, and the refusal says so.

**Two kinds of failure at VEED, and code that checks `res.ok` sees one of them.** A submit
rejected at the HTTP layer creates no job and carries a nine-member `error.code`; a job that
was ACCEPTED and then failed carries an eight-member, disjoint `result.error.code` and arrives
through the GET with a 200. Both vocabularies are exported from `unmodel/veed/values`.

## 3D wave — the first category with two witnesses

`unmodel/3d` is the fourth category added in 2026 and the only one that did **not** ship on one
provider. The three above each shipped on fal alone and gained their native second witness
later; this one waited for one before shipping at all, because a 3D vocabulary read off a
single vendor would have been that vendor's request schema with the field names changed. Two
schemas in, `texture` already had five spellings and the output container four more.

**Tripo — `tripo3d.threeD` and `tripo3d.threeDFromImage`, 6 models.** Tier: **native**.
`https://openapi.tripo3d.ai/v3`, flat JSON, `Authorization: Bearer <TRIPO_API_KEY>`, one endpoint
per operation. Models `v3.5-20261108` (H3.5 Preview), `v3.1-20260211`, `v3.0-20250812`, the retired
`v2.5-20250123` (deprecated December 1, 2026, `400 / 2015`), the low-poly
`P1-20260311` and its quad-capable successor `P2-20260801` — the DATED ids every endpoint
reference page, every `curl` example and the `models-and-versions` roster publish. Two
routes, both qualified the way `vidu.videoFromImage` is, because they are two URLs with
different required fields. Not served: the mesh-processing surface (texture, convert, segment,
decimate, rig, retarget) — mesh in, mesh out is a question no unmodel verb asks — and the
text-to-image routes, which resell seedream, gemini and gpt-image that unmodel already carries
from the vendors themselves.

Four cross-field rules Tripo documents and unmodel checks, each of them a 4xx otherwise:
seven parameters are gated on the model version — `v2.5-20250123` takes none of them, P1 three
and P2 four; `generate_parts: true` requires `texture` and `pbr` both false, and both DEFAULT
to true (`quad` with it is ignored and `smart_low_poly` suppresses the parts — both warnings);
`texture_quality: "fast"` requires `texture_version: "v3.5-20260815"` (which is now the default
when omitted or when `v3.0-20250812` is sent on active geometry); and the polycount ceiling moves with the model, with Ultra mode and with `quad`
(150,000 quads on the H series, 25,000 on P2). A fifth is a heuristic: `input` is one
polymorphic string that accepts a `file_…` token, a public URL or a prior task's id (a bare
UUID), and never inline bytes. `texture_version`, `delight` and `export_orientation` sit
outside the version gate and every model takes them.

Pricing is per task in credits at $0.01 each, and this is the rare media provider whose estimate
is EXACT: the price is a pure function of the request body (base task type plus the add-ons the
body switched on), with no duration to guess and no output pixel count to infer. The P-Series
figures (P1 30/40 text and 40/50 image, P2 100/110 on both, texture tiers +10/+20 on each) are
read from the JS chunk that renders the pricing page's client-side P tab, whose H rows match
the server-rendered ones exactly; P2's are also stated in Tripo's changelog. The one exception
is P2 with `quad: true`, whose surcharge the P-Series tab does not publish — `undefined` rather
than borrowing the H series' +5.

**fal — `fal.threeD`, 19 endpoints.** Tripo H3.1 text/image, Tripo P1 text/image, Tripo v2.5
image and multiview, Hunyuan3D 2.0 and turbo, Hunyuan 3D 3.1 Pro text/image and Rapid image,
TRELLIS and TRELLIS 2, TripoSR, Hyper3D Rodin v2.5 and its text-only sibling, Meshy 7
text/image, Hi3D v3.0. Seven vendors, one address. `hitem3d/hi3d/v3.0/image-to-3d` is this
category's `model`-collision case: a `const "hi3dv3.0"` body field that stays on the wire while
`endpoint` routes.

Excluded by name: `tripo3d/h3.1/multiview-to-3d` (requires two views; `image` is one reference,
and half-serving it would be worse than not serving it), `fal-ai/hunyuan3d-v21` (fal marked it
`deprecated`), `tripo3d/triposplat` (gaussian splats are a point cloud, not a mesh),
`fal-ai/hunyuan_world/image-to-world` (a navigable scene, not an object). Excluded wholesale:
fal's twelve `3d-to-3d` endpoints — retopology, segmentation, retexture, rigging, part
splitting — which take a mesh and return one. `unmodel/3d` asks for an object to be MADE.

The overlap between the two providers is deliberate: `tripo3d/h3.1/image-to-3d` at fal and
`tripo3d/v3.1-20260211` natively are the same model reached two ways, which is the comparison
the category exists to make cheap. Where they disagree on a word — fal renames Tripo's `input`
to `image_url` and drops `smart_low_poly`, `generate_parts` and `compress` — the disagreement
lands in each row's extras rather than in the vocabulary.

## Sound-effects wave — five witnesses on day one

`unmodel/sfx` is the fifth category added in 2026 and the one that arrived with the most
evidence behind it: **five independent vendors**, four of them reachable through fal and one of
them — ElevenLabs — natively as well. It is also the smallest vocabulary in the library, four
words, every one of which is also a `music` word.

That subset relationship is the whole argument for a separate category rather than an arm of
`music`. At ElevenLabs, the one vendor serving both, the two wires are disjoint and so are
their model-id enums: `/v1/music` counts MILLISECONDS with a floor of 3 000 and takes a
`composition_plan` and a `force_instrumental`, while `/v1/sound-generation` counts seconds with
a floor of **0.5** and takes a `loop` and a `prompt_influence`. Merging them would have pushed
the category floor from three seconds to half of one and put `instrumental?: boolean` on a door
creak. Each route refuses the other's ids by name.

**ElevenLabs — `elevenlabs.sfx`, 2 models** (`eleven_text_to_sound_v2`, `eleven_text_to_sound_v3`). Tier: **native**.
`POST https://api.elevenlabs.io/v1/sound-generation`, JSON body, `xi-api-key` header. `text` is
the only required field; `output_format` is a **query param** (the `/v1/music` placement, and
the same trap: sending it in the body is a silent no-op) whose 28 values (the 21-member
`AllowedOutputFormats` enum plus seven `wav_*` rates) are NOT the music list — there is no
48 kHz MP3 arm here, so a shared constant would have accepted four values this endpoint
rejects. `eleven_text_to_sound_v2` is the server default and deprecated, removal 2027-03-01. The catalog row already existed and gains its $0.12-per-generated-minute
rate; the endpoint answers raw audio bytes plus a `character-cost` header, so there is no
response checker.

**fal — `fal.sfx`, 7 endpoints from five vendors.** ElevenLabs Sound Effects v2 and v3, Sonilo v1.1,
CassetteAI, Mirelo SFX 1.6, and both arms of Stable Audio 3 Small SFX. fal files every one of
them under `text-to-audio` — the same category it files Lyria under — which is exactly why the
verb is curated rather than read off fal's own listing.

The ElevenLabs route here is a **narrowed reseller**, and pinning that is half the reason it is
curated beside the native leaf: the length caps at 22 seconds rather than 30, `output_format`
is a body field rather than a query param, `text` caps at 450 characters, and there is no
`model_id` because the endpoint IS the model. That is the `sync_mode` vs `options.sync_mode`
lesson recorded above, in a category where the two surfaces are both served.

**The vocabulary decision this category is built on** is what omitting `durationSeconds` means.
Five vendors, three answers: both ElevenLabs routes read a length off the prompt (nothing is
invented, so nothing warns), Sonilo silently generates 8 seconds, Mirelo 10 and Stable Audio 30
(a documented default, so an `approximated_param` names it), and CassetteAI answers **HTTP 422**
because the field is required there (a compile error, through the avatar three-arm requiredness
precedent). Absence therefore means the PROVIDER's default and never `"auto"` — none of the six
wire fields has such a value, and writing a string into a numeric field to mean "you decide"
would be a request none of them accepts. The full table is in
[surfaces.md](surfaces.md#sound-effects).

`loop` is the word the two-witness rule kept out. One vendor of five publishes it, and Mirelo's
`ambience` is a near-miss that changes what is generated rather than where it ends — the same
disqualifier the lipsync `sync_mode` table above carries. It rides as a per-model extra, fully
typed, and `test/unified/sfx-capabilities.test.ts` holds the decline as an assertion that FAILS
the day a second vendor spells it compatibly.

## Voice-conversion wave (two providers, and two recorded exclusions)

`unmodel/sts` is voice conversion: a recording goes in, the same performance comes out in a
different voice. Five canonical words — `model`, `audio`, `voice`, `outputFormat`,
`providerOptions` — and it is the only category where three of them are **required**. A
text-to-speech request can leave the voice out and get a default speaker; a conversion with no
target voice is not a conversion.

**The address is `<provider>.sts`**, the category id, the same construction `tts` and `stt`
already use: all three are the operation's own initialism rather than a wire path.
`voiceConvert` was the near-miss and lost on the property `src/cli-registry.test.ts` exists to
keep — the word you type at `unmodel/<category>` and the word you type at `unmodel/<provider>`
must be the same word, and `unmodel/voice-convert` would have put a fourth `voice*` entry point
next to `voiceClone` and `voiceDesign` for an operation that creates no voice at all. It spends
one. `speechToSpeech` and `voiceChanger` were never candidates (a wire path and a vendor
product name). The reasoning is pinned in that test's `STS_IDS` block.

**ElevenLabs — `elevenlabs.sts`, 3 models.** Tier: **native**.
`POST https://api.elevenlabs.io/v1/speech-to-speech/{voice_id}`, `multipart/form-data`,
`xi-api-key` header. `audio` is `format: binary` and the only member of the schema's `required`
list — no URL, no base64 — which is what makes this endpoint (and the whole category)
`MULTIPART_ONLY`. `voice_id` is a PATH segment and `output_format` + `enable_logging` are QUERY
params, so all three are stripped from the body and live in `.request.url`; the format enum is
byte-identical to the text-to-speech one, so `sts.ts` reuses it. `voice_settings` is a
**JSON-encoded string** part, typed structured and serialized by `stsToFormData` (the
`voiceClone` `labels` arrangement). `model_id` defaults to `eleven_english_sts_v2` server-side
— the ENGLISH model, not the multilingual one the capability docs recommend. Priced at $0.12
per minute of processed audio, estimated from
`options.media = [{ path: ["audio"], durationSeconds }]`.

Two things deliberately absent. `optimize_streaming_latency` is a fourth query param that the
OpenAPI marks `deprecated: true` **on this operation**, so it is not typed (`elevenlabs.tts`
still carries it because the field is not marked so there). And the `/stream` sibling is not a
second address: a normalised diff of the two body schemas is identical except for the schema
title, and their query sets match, so there is nothing for a second validator to validate —
unlike `murf.ttsStream` / `resemble.ttsStream`, which exist because those routes genuinely
differ.

**The 5-minute / 10,000-character tension, resolved.**
`elevenlabs.io/docs/capabilities/voice-changer` says "Maximum segment length: 5 minutes — split
longer recordings into chunks"; `elevenlabs.io/docs/models` publishes a 10,000-character limit
for `eleven_english_sts_v2`/`_v1` annotated "~10 minutes" (both fetched 2026-08-31). They are
not the same limit: the character figure is a BILLING quota at the documented 1,000 characters
per minute of processed audio, the five minutes is a per-request segment cap. **No duration
check ships** — unmodel cannot read a duration out of a `Blob`, and the caller-supplied
`options.media` declaration is for pricing, not for enforcing a cap the caller might have
measured differently. `limit.characters` stays on the catalog rows as the billing fact it is.

**Hume — `hume.sts`, 1 synthetic id.** Tier: **native**.
`POST https://api.hume.ai/v0/tts/voice_conversion/file`, `multipart/form-data`,
`X-Hume-Api-Key` header. Six fields and that is the complete list: `audio` (required here,
optional on the `/json` sibling — docs and SDK agree, so it is treated as the contract),
`voice`, `format`, `context`, `strip_headers`, `include_timestamp_types`. **No model field and
no `version` either**, unlike `/v0/tts` — so the catalog row is the synthetic id
`voice-conversion` (HAND_CATALOGS.md), and `hume/voice-conversion` is the ref.

Hume documents **two** multipart encodings for the object fields: the reference's cURL uses
bracket parts (`voice[name]=…`, `voice[provider]=…`) and its prose says
`include_timestamp_types` takes indexed brackets, while the official `hume` npm client sends one
JSON-string part per object and one repeated part per list element. `stsToFormData` emits the
**SDK's**, for two reasons — it is one uniform rule rather than a mix (a nested `context` has no
readable bracket spelling), and it is what every user of Hume's own client provably sends. The
bracket form is documented in the module header for anyone building the form by hand.

**No cost.** `hume.ai/pricing` (checked 2026-08-31) carries "Voice conversion" as a
feature-availability row across all seven plans with no rate attached, and the page's only usage
rates are TTS **per-character** rates for a route that takes no text. How an audio-in request
draws down a character quota is documented nowhere, so `cost` is omitted and the estimate
returns `undefined` — "Unverifiable → caveat, never catalog". (The page's separate
"Speech-to-speech" row is flagged `eviToggle` and belongs to EVI, the realtime product.)

**Retired 2026-11-13 — every Hume row is `status: "deprecated"`.** Hume's changelog, last
captured at `https://web.archive.org/web/20261003165626/https://dev.hume.ai/changelog` (read
2026-11-12): "Hume is sunsetting the TTS and EVI APIs. Access ends November 13, 2026 at 12:01
a.m. EST, and both APIs remain fully supported until then." The cutoff (05:01 UTC) has passed.
Probed 2026-11-13, a `POST` to `/v0/tts`, `/v0/tts/file`, `/v0/tts/stream/json`,
`/v0/tts/stream/file`, `/v0/tts/voice_conversion/file` or `/v0/tts/voice_conversion/json`, and a
`GET` to `/v0/tts/voices`, all answer `404` with `sunset: Fri, 13 Nov 2026 05:01:00 GMT`,
`deprecation: @1790899200` (2026-10-02) and the body "This API was retired on 2026-11-13 and is
no longer available. For questions, contact assist@hume.ai." An unknown route answers a bare
`404` with no body, so that message is the retirement and not a wrong path. Voice conversion
answers the same retirement `404`, so `hume/voice-conversion` is retired with `hume/octave` and
`hume/octave-2`. Every id still validates and warns only `deprecated_model`, so a `hume.tts` /
`hume.sts` request that passes here is one Hume now refuses. The live docs and pricing URLs
answer 308 to Hume's Audio Decisions docs; `src/providers/hume/models.ts` cites the archived
captures. Removing `unmodel/hume` (which leaves `unmodel/sts` one witness) is an owner decision
that was still open on 2026-11-13.

**Excluded: cartesia — the route was SUNSET eleven days before this wave landed.**
`docs.cartesia.ai/build-with-cartesia/tts-models/api-changes` lists
`POST /voice-changer/bytes` and `POST /voice-changer/sse` in its endpoint table —
"These endpoints have been sunset. Requests after an endpoint's sunset date return an error."
(2026-11-12) — replacement "—", sunset date **August 20, 2026** (first read 2026-08-31). Both are also gone from
the api-reference index. `@cartesia/cartesia-js` 4.1.0, published 2026-08-26 (six days *after*
the sunset), still ships an undeprecated `VoiceChanger` resource, and the OpenAPI spec is
login-gated so the disagreement cannot be settled from outside — but the docs state the sunset
outright, and typing a route that answers an error is the reverse of what this library is for.
Recorded in `src/providers/cartesia/models.ts`. Revisit if the reference page returns.

**Excluded: resemble — its speech-to-speech is a payload mode of a route already addressed.**
`docs.resemble.ai/voice-generation/speech-to-speech` (fetched 2026-08-31), verbatim:
"Speech-to-speech uses the same synthesis endpoint as synchronous TTS, but you pass SSML that
references a source recording." The `data` field carries `<resemble:convert src="…">` naming an
**HTTPS URL to a WAV file**, and `voice_uuid` is the target — both already typed on
`resemble.tts` (`POST https://f.cluster.resemble.ai/synthesize`). A second address for one wire
is what §2 forbids, and the category cannot reach it anyway: `audio` here is a required
multipart `Blob` and that route has no file part at all. The three `sts-*` catalog ids are voice
properties, not request values ("The model associated with the voice is selected
automatically"). Recorded in `src/providers/resemble/models.ts`.

**fal has none** — no voice-conversion endpoint in `data/fal/curation.json` or the generated
tree — which is why `unmodel/sts` is the only media pack with no fal arm, and most of why it is
the smallest.

**What is not a canonical word.** Every knob on both wires, because every one has exactly ONE
witness: `remove_background_noise`, `seed`, `voice_settings`, `file_format` and `enable_logging`
at ElevenLabs; `strip_headers`, `context` and `include_timestamp_types` at Hume.
`test/unified/sts-capabilities.test.ts` holds that as an assertion that FAILS the day a name
appears on both rows.

## fal.ai wave — one aggregator, eleven verbs

fal.ai is a generative-media inference cloud. unmodel serves **178 curated endpoints across
eleven verbs** — `fal.image` (32), `fal.imageEdit` (18), `fal.video` (35), `fal.lipsync` (10),
`fal.upscale` (11), `fal.avatar` (8), `fal.threeD` (19), `fal.tts` (23), `fal.stt` (6),
`fal.music` (10), `fal.sfx` (6) — all bare ids, all on `unmodel/fal`, with a unified adapter over each
category's eligible rows behind `unmodel/fal/unified`. The one direct-only row is
`bria/fibo-edit/relight`: `unified: false` keeps a prompt-less body out of the prompt-required
image-edit vocabulary. Tier: **generated**.

`fal.threeD` is the one verb here that is not its category's id, and the reason is mechanical:
an endpoint id's second segment is a module export name, and `3d` is not a JavaScript
identifier. The category id, the subpath (`unmodel/3d`) and the CLI's `unified.3d` all keep the
digit.

**The model IS the route.** `POST https://queue.fal.run/{endpoint_id}` with a flat JSON body and
no model field in it — the endpoint id is the URL path, at arbitrary depth. So the selector is a
pseudo-param named `endpoint`, stripped in `finalize` and interpolated into the URL; `model`
could not be it, because `model` is a **real wire field** on several endpoints
(`fal-ai/sync-lipsync/v2`, the Topaz and ESRGAN upscalers) and codegen hard-errors on a
top-level `model` property that curation has not allow-listed. Unified refs are unaffected:
`"fal/fal-ai/flux/dev"` splits on the FIRST slash, so unified callers still write `model:`.

```ts
import { image } from "unmodel/fal";

const request = image({ endpoint: "fal-ai/flux/dev", prompt: "a cat", image_size: "landscape_4_3" });

JSON.stringify(request);
// → {"prompt":"a cat","image_size":"landscape_4_3"}
request.request.url; // "https://queue.fal.run/fal-ai/flux/dev"
```

`endpoint` is not enumerable on the result — the body is exactly what fal accepts.

**Auth is prose, never derived.** `Authorization: Key ${FAL_KEY}` — the `Key ` prefix is real and
fal's own OpenAPI security scheme omits it, so unmodel states it in every validator's JSDoc
rather than deriving a header from the schema (the vidu `Token` precedent). No unmodel export
takes your key.

**Types come from fal's own OpenAPI.** fal publishes an OpenAPI 3.0.4 document per endpoint
through its documented Platform API (`GET https://api.fal.ai/v1/models?endpoint_id=…&expand=openapi-3.0`),
which makes it the first provider where "types from docs, never SDKs" has a machine-readable
source. `bun run codegen:fal` regenerates `src/providers/fal/gen/` from committed snapshots in
`data/fal/openapi/`; `codegen:fal:refresh` re-fetches them; `codegen:fal:audit` crawls the
roster and reports drift without writing. The generator emits DATA and TYPES only — every check,
message, estimate and doc comment is hand-written beside it, and no generated file is ever
hand-edited. See [src/providers/HAND_CATALOGS.md](../src/providers/HAND_CATALOGS.md).

**What is hand-maintained, and on what clock:** `data/fal/curation.json` (which endpoints, under
which verb, and an `excluded` map with a reason per skip), `data/fal/pricing.json` (every rate
transcribed from the public model page with its URL, date and exact quote — a curated endpoint
with neither a rate nor an `unpriced` reason fails codegen), and `data/fal/overlays.json` (every
deviation from fal's schema, each needing reason + source + verified). Three files because they
change on three different clocks; one blob would make an overlay look ordinary.

**Roster drift is a real failure mode, not a hypothetical.** `fal-ai/veo3` and `fal-ai/whisper`
both vanished from fal during the week this integration was designed. A weekly scheduled job
(`.github/workflows/codegen-fal-refresh.yml`) re-fetches every curated snapshot, reports each
hash change, status flip and 404, and opens a rolling pull request with the regenerated
surface; the CI run itself stays offline, because a provider outage must never be able to fail
an unrelated pull request. A `retiredOn` date in `curation.json` then ships the row as
`deprecated` for 90 days and hard-fails codegen after that, so it cannot rot silently. Pricing
is deliberately NOT refreshed by the job: fal publishes no machine-readable rate, so a human
re-reads the page.

**An uncurated endpoint id still routes — that arm is the point, not a gap.** The roster is a
snapshot of a catalog that grows weekly, so `fal.video({ endpoint: "fal-ai/whatever-shipped-on-tuesday" })`
compiles, produces the right URL and sends the body verbatim. Refusing an id fal added last
Tuesday would make unmodel the reason a valid request failed. What that path gives you is the
URL, the auth prose and the body untouched. What it does not give you is everything curation
buys: no per-endpoint type (`FalVideoArm<Id>` widens to `Record<string, unknown>`, so nothing
completes and nothing is refused at compile time), no required / enum / range / media checks —
`src/providers/fal/checks.ts` stands down for that id entirely — no doc URL in messages, and no
rate, so the estimate is empty.

Two signals survive, and one of them is the whole safety net:

```ts
const r = video.safe({ endpoint: "fal-ai/some-new-route", prompt: "a cat", frobnicate: 3 });
r.ok && r.params.request.url; // "https://queue.fal.run/fal-ai/some-new-route"
r.ok && r.estimate;           // {}  ← no rate for an id that is not in pricing.json
r.ok && r.warnings.map((w) => [w.code, w.path.join(".")]);
// → [["unknown_param", "frobnicate"], ["unknown_model", "model"]]
```

`prompt` is *not* warned about: the `unknown_param` warnings come from
`reportUnknownTopLevelKeys` in `src/core/pipeline.ts` against the CATEGORY's union schema, so
every key any curated video endpoint declares stays quiet, and only the genuinely unrecognised
one speaks. Measured across the 172-endpoint roster that is **15.6% of keys on average, and zero
keys for 58% of endpoints** — a smaller noise floor than "one warning per parameter" suggests.
Auto-suppressing it was asked for and declined: the widened arm is the one path where the TYPE
system has also stood down, so removing the last remaining signal would let a `promt` typo go out
unremarked on the call with the least help. A caller who wants silence at one uncurated call site
has it, per call and losslessly:

```ts
video.safe({ endpoint: "fal-ai/some-new-route", prompt: "a cat", frobnicate: 3 },
           { severity: { unknown_param: "off" } });
// warnings → [["unknown_model", …]]   ← the routing signal stays
```

An id unmodel **declined** is told apart from one it has simply never seen. The 65 entries under
`excluded.endpoints` in `data/fal/curation.json` each carry a written reason, ship to the runtime
as `FAL_EXCLUDED` / `FAL_EXCLUDED_CATEGORIES` from `unmodel/fal`, and arrive as a second warning
beginning ``unmodel deliberately does not serve `fal-ai/ffmpeg-api/compose`: …`` — so "we chose
not to serve this" stops reaching callers as "the catalog is a week behind". The request is still
routed and sent as written; it is a curation decision, never a claim that fal refuses the call.

**Vendor semantics do not cross the aggregator — one case, recorded.** Everything here is
generated from fal's own OpenAPI documents, so a rule a vendor states in prose and not in its
schema does not arrive. The live instance: ElevenLabs documents that `force_instrumental` is
ignored when a `composition_plan` is present, and `elevenlabs.music` warns on the pair
(`unsupported_param` with `meta.ignored: true`); `fal.music` at `fal-ai/elevenlabs/music`
compiles the same pair with **zero warnings**, at the wire address and through
`unmodel/music` alike. Hand-writing that one rule into `src/providers/fal/unified-music.ts`
is the per-endpoint check battery [`src/providers/fal/checks.ts`](../src/providers/fal/checks.ts)
exists to refuse: one endpoint's vendor prose inside a file that serves 172. So it is a
documented limitation, not a bug — and the native `elevenlabs/music_v1` ref is the one that
warns. **What would change it:** an overlay kind in `data/fal/overlays.json` for a cross-field
rule carrying reason + source + verified date, the way `enumAdd` already carries an enum
member. Then the fact is data — generated, refreshable, auditable — and the adapter still
holds no hand-written vendor knowledge.

**Retargeting onto fal is live** — see [Media retargeting](#media-retargeting--toapifal).
Uncurated by decision, with reasons in `curation.json`: fal's `llm` category
(an OpenRouter passthrough — unmodel ships the real OpenRouter), `training` (57 endpoints that
start a fine-tune rather than an inference request), `vision` (34 doing image-in/text-out, which
`unmodel/chat` already owns), `3d` (53 — a 3D vocabulary on a single witness is a guess), and
the ffmpeg / workflow-utils / subtitles plumbing.

## Revana wave — one router, thirteen addresses

Revana (https://revana.si) is a router: one key and one prepaid balance over image, video,
speech, music and language models from two dozen makers, each served by the cheapest of several
routes with automatic fallback. unmodel serves **all of it** — 138 media models and 99 language
models at landing — on `unmodel/revana`. Tier: **generated** (media) + **oai-base** (chat).
Research: [`docs/research/revana.md`](./research/revana.md).

| address | route | serves |
|---|---|---|
| `revana.video` | `POST /v1/generations` | every `kind: "video"` model |
| `revana.lipsync` | 〃 | the clip-and-sound video models — a view |
| `revana.avatar` | 〃 | the still-and-sound video models — a view |
| `revana.image` | 〃 | every `kind: "image"` model |
| `revana.imageEdit` | 〃 | the image models that edit — a view |
| `revana.upscale` | 〃 | the upscalers — a view |
| `revana.tts` | 〃 | the speech models |
| `revana.music` | 〃 | the music models |
| `revana.videoQueue` | `POST /v1/queue/revana/{model_id}` | every `kind: "video"` model |
| `revana.imageQueue` | 〃 | every `kind: "image"` model |
| `revana.ttsQueue` | 〃 | the speech models |
| `revana.musicQueue` | 〃 | the music models |
| `revana.chat` | `POST /v1/chat/completions` | every `kind: "text"` model |

**Neither the route nor the model is the task.** fal puts the endpoint id in the URL; Atlas puts
the task in the model id. Revana does neither: every media model posts `{ model, input }` to one
path, and a single id is text-to-video or image-to-video depending on `input` alone. So the
eight media ids are category verbs over ONE route (decisions.md §2), four of them wide and four
of them narrower *views* that share the wide address's check battery and refuse nothing it
accepts except what is not theirs (§4). There is no `revana.videoFromImage`: it would name
neither a second path nor a second model.

**The queue route is a second path, so it does get qualified siblings.**
`POST /v1/queue/revana/{model_id}` runs the same jobs through fal's HTTP convention: the model
is the URL path, the body is the input with no `{ model, input }` wrapper, the answer is fal's
`IN_QUEUE | IN_PROGRESS | COMPLETED` envelope, and `fal_webhook` has Revana POST the outcome
instead of being polled for it — the one thing the generation route cannot do. Each wide verb
has a `*Queue` sibling, named for the route family that serves it (§2); the four views do not,
because they exist for the unified packs and the packs compile to the generation route.
`model` and `fal_webhook` are params the validator moves into `.request.url` — neither is a
body field, and the API refuses a body that carries one. Admission is shared: the queue answers
the generation route's own sentences, so it is one battery over the same tables, plus the two
fields the queue reads its own way (`num_images` only as 1; `duration` also as `"8"` / `"8s"`)
and the webhook's URL rules, all of them established against the live route.

**What comes back is typed by its own verdict.** A `Generation` is a union on `status`
(`output` and a numeric `cost_usd` exist on `"succeeded"`, `error` on `"failed"`), and each arm
is a recorded response. The queue's envelope needs it more: a request that failed is
`COMPLETED` too, "with `error` and `error_type`", so `QueueEnvelope` is a union that narrows on
`error`, and `revana.checkQueueStatus` reports that outcome as `ERROR` — the webhook's own word
for it — so that `finishReason === "COMPLETED"` means the request worked.
`revana.checkGeneration` reports the charge the document states (`cost_usd`: the charge, or
`0` for a failure), never the listed price. Neither route's result is typed from the model id:
which document a request answers is the kind of file it made, and the upscaler is a picture
model that also takes a clip.

**The webhook's receiving end is `revana.verifyWebhook`.** The caller owns the server, the
route and the 2xx; what unmodel does is check `Revana-Signature` (HMAC-SHA256 over
`"<t>.<raw body>"`, within 300 seconds) with WebCrypto and return the delivery typed. Two real
deliveries fixed the one thing the page does not say — the key is the signing secret's own
text. That secret is the only one any unmodel function is handed, and it is not the API key: it
can check a delivery and nothing else. A signature that holds over a body unmodel does not know
is reported as authentic and unrecognised, not as a forgery.

**Generated from the catalog, not the OpenAPI document.** Revana's OpenAPI declares one
`ModelInput` for 135 models with `resolution`, `quality` and `aspect_ratio` as bare strings —
"Which fields and values a model takes … are in /data/models.json". `scripts/codegen-revana.ts`
lowers the keyless `GET /v1/models` (snapshotted at `data/revana/models.json`) into one shape
table, one listed-price table and one catalog slice per wide address; `generation-wire.ts` types
each model's `input` from its own row. `bun run codegen:revana` is offline and in the CI drift
check; `codegen-revana-refresh.yml` re-fetches weekly, because the roster moved by eleven models
during the afternoon this was researched. Two hand files carry what the catalog cannot say, every
entry with a reason, a source and a date: `data/revana/curation.json` (which video models are the
lipsync and avatar views; the routes not addressed) and `data/revana/overlays.json` (the fields
each speech model takes, and which models take `negative_prompt`).

**Model-level rules are errors; route-level ones are not.** Revana's API states two kinds of
refusal, and words them differently: a fact about the model (`veo-3.1 takes no input.resolution`)
and a fact about that day's routes (`No route for <id> can take this input (…)`). unmodel
encodes the first and leaves the second alone — a route fact changes when a route is added, and
a validator that refuses what the API then fulfils is the one failure this library must not
have. The single route fact reported at all is `negative_prompt`, a documented field that all
but two models' routes refuse, as a **warning**. Verified against the free quote endpoint for
every model: 5,167 bodies, none refused by unmodel and accepted by the API.

**The estimate is the listed price — a lower bound.** Revana charges the route that succeeds,
and a backup route can cost more; what it adds is stated two ways on Revana's own pages, so no
worst case is computed. `revanaCostUSD` answers the catalog's listed rate, and only when the
request states what it is priced by (Revana publishes no default resolution, duration or audio).
`REVANA_PRICING_CAVEAT` is the sentence to show beside it; `POST /v1/generations/quote` is the
exact answer. Language models carry their base token rates, and `revana.checkChat` reports the
charge the response itself states (`usage.cost_usd`).

**The unified refs — eight packs, one body.** Every media address has an adapter
(`unmodel/revana/unified`), so `revana/<model>` is a ref in eight category packs:

| pack | finishes in | models |
|---|---|---|
| `unmodel/video` | `revana.video` | 69 — every video model but the two views below |
| `unmodel/lipsync` | `revana.lipsync` | 1 (`bytedance-lipsync`) |
| `unmodel/avatar` | `revana.avatar` | 4 |
| `unmodel/image` | `revana.image` | 56 — the picture models that can start from a prompt alone |
| `unmodel/image-edit` | `revana.imageEdit` | 46 |
| `unmodel/upscale` | `revana.upscale` | 1 (`recraft-crisp-upscale`) |
| `unmodel/tts` | `revana.tts` | 4 |
| `unmodel/music` | `revana.music` | 1 (`suno-v6`) |

The per-model rows the packs narrow by — a model's listed clip lengths as an enum, its
resolutions as canonical tiers, its shapes, its voice ids, its extras — are **generated** from
the same catalog snapshot (`gen/<category>-params.gen.ts`, one per pack) and published by
reference on `unmodel/revana/values`.

The adapters compile and stop. Each canonical input is written to the field of the same meaning
under `input`, and the address it finishes in answers — in the API's own sentence, at the
canonical path — whether that combination, that value or that field is one the model offers.
`unmodel/video` derives no route here: `revana/veo-3.1` with a first frame is image-to-video, a
reference picture on it is `"veo-3.1" cannot take this combination of inputs. It takes: …`, and
a picture beside a motion-control clip rides along exactly as it does on the wire. The three
input schemas need no branch for the same reason — every field the vocabulary reaches has the
same name in `ModelInput`, `SeedanceInput` and `NemesisInput`, and a field a schema lacks
(`seed` on Seedance 2.5, `duration` on Nemesis) is refused by that schema's own unknown-key rule.
A second copy of any of this in the adapter would be the second definition of valid §1 forbids.

What the adapters do decide is only what is about the canonical vocabulary rather than the wire:

- **A size tier maps to a listed resolution only when it is the same word ignoring case** —
  `"4k"` is `"4K"`, the rule the API matches settings by. Nothing is mapped by meaning: Revana
  does not publish how many lines `2K` is, so `1440p` reaches no model, and `2K`, `768p` and
  `1MP` stay reachable in their own spelling through `providerOptions.revana.input.resolution`.
- **A media reference is a public `https://` URL.** There is no base64 field, no `data:` URI and
  no file id on the route, so inline bytes (and a `Blob`) are refused naming
  `POST /v1/uploads`, which turns a local file into one.
- **A picture is sized by shape and by tier; there is no pixel field.** `dimensions` and a `WxH`
  `size` are sent as the shape they describe, with the `approximated_param` that always carries.

**Declared gaps**, each naming what Revana does take: `n` on video (one generation is one clip);
`outputFormat` everywhere and `outputDelivery` on pictures (no encoding or delivery field — the
finished files are the `output.urls` of a poll); `strength` on edits (an edit is steered by
`prompt` alone); `factor` on upscale (no multiplier field); `durationSeconds` and `seed` on music
("It takes prompt, style, lyrics and instrumental"). Three are worth knowing before they are
hit:

- **A music request needs `style` or `lyrics`**, and the canonical vocabulary has a word for
  neither. Both are per-model extras, and `music({ model: "revana/suno-v6", prompt })` alone is
  refused by `revana.music` with the API's sentence. `prompt` is deliberately *not* written to
  `style` to make it pass: they are two fields with two caps, and Revana says which is which.
- **`dialogue` is not reachable from `unmodel/tts`.** It replaces `text` and `voice` ("not
  both"), and `text` is the one word that vocabulary requires. It is `revana.tts`'s, by name.
- **An upscale source is the still.** The model takes "input.image_url or input.video_url" —
  two fields — and a canonical `{ url }` cannot say which medium is behind it, so every row is
  `sources: ["image"]`; a clip is `revana.upscale`'s, by name.

Route-level facts stay out of this layer exactly as they stay out of the one below it: a
`negativePrompt` is sent and warned about, never refused, and a `prompt` is an extra on the
lipsync and avatar rows rather than a requirement, although some of those models' routes were
seen to want one.

**What is not here, and why.**

- `revana.chat` is registered in `unmodel/chat` as `revana/<model>`. Its discovery
  rows come from the committed Revana snapshot; calls delegate to the wire validator.
- Revana publishes no per-model capability flags for language models, so the generated chat rows
  state the endpoint's envelope (text and image in, function tools) rather than a per-model claim.
- The three fal alias paths on the queue route (`/v1/queue/fal-ai/nano-banana-2` and two
  more — a migration aid over models the canonical paths already serve) and the undocumented
  `/v1/videos` are declined by name in `data/revana/curation.json`.
- The queue addresses are not unified refs. `revana/<model>` in a pack compiles to
  `POST /v1/generations`; a caller who wants the webhook reaches `revana.*Queue` by name.
- No checker for the queue's RESULT document, and no cost on `checkQueueStatus`: no queue
  document states a charge. A queue `request_id` is a generation id, so
  `generationUrl(request_id)` is where it is read, and `checkGeneration` reads it.
- The eight undocumented second names (`start_image_url`, `reference_images` …) are read as
  the API reads them and are not typed: nothing published says they will go on being taken.

Revana resells weights unmodel already reaches natively — `veo-3.1` is also `google.video`,
`seedance-2.5` also `bytedance.video`, `elevenlabs-v3` also `elevenlabs.tts` — through a
different body each time, and nothing is normalised between them (§1).

## Higgsfield wave — one URL template, four addresses

Higgsfield (https://higgsfield.ai) serves its own image and video models — Soul, Marketing
Studio, Ads Studio, AI Influencer, Cinema Studio, Genjutsu — and hosts third-party ones behind
the same key: Seedance, Seedream, Kling, Wan, Happy Horse, Qwen Image, MiniMax, LTX, PixVerse,
MAGI-2, Recraft, Ideogram, Grok Imagine, Z-Image. unmodel serves **every route** — 111
generation routes and the one training route at landing — on `unmodel/higgsfield`. Tier:
**generated**. Research: [`docs/research/higgsfield-api-2026-11-24.md`](./research/higgsfield-api-2026-11-24.md).

| address | route | serves |
|---|---|---|
| `higgsfield.image` | `POST https://api.higgsfield.ai/{endpoint}` | every route that answers images — 24 |
| `higgsfield.imageEdit` | 〃 | the image routes that take a picture to edit — 10, a view |
| `higgsfield.video` | 〃 | every route that answers a video — 87 |
| `higgsfield.characterTrain` | `POST https://api.higgsfield.ai/v1/custom-references` | Soul ID training |

Base URL `https://api.higgsfield.ai`, no version prefix. Auth is
`Authorization: Key <KEY_ID>:<KEY_SECRET>` (the legacy `hf-api-key` / `hf-secret` header pair
is still accepted). Every generation route is asynchronous: the POST answers
`{ status: "queued", request_id, status_url, cancel_url }`, and the caller polls `status_url` or
passes `hf_webhook`. **Not exercised against a live key** — unmodel holds no Higgsfield
credential, so every body, bound and price is the published contract, read 2026-11-24.

**The route is the path, so it is a parameter.** A Higgsfield body has no `model` field: the
route id (`bytedance/seedance-2.5/text-to-video`) IS the URL path, at any depth. The three
generation addresses take it as `endpoint` and strip it into `.request.url`, as `fal.*` does,
and `hf_webhook` likewise becomes the query parameter the API reads it from. Nothing else is
touched — no key added, removed or defaulted, and an explicit `null` stays one. That is the
house rule, and here it is load-bearing: an `Idempotency-Key` replay fingerprints the body, and
"Array order, omitted fields, explicit `null` values, and different URLs do matter".
`Idempotency-Key` and `Hf-Expires-After` are per-request headers the caller chooses, so they
are exported names and bounds, not parameters.

**One `video`, no `videoFromImage` or `videoEdit`** — `fal.video`'s argument (decisions.md §2).
Text-to-video, image-to-video, reference-to-video, motion control, clip editing and clip
extension are different keys on one route shape whose path is a parameter, and the path's tail
is not a rule: Higgsfield files `alibaba/happy-horse/text-to-video` under `image2video`.
`higgsfield.imageEdit` is a *view* over `higgsfield.image` (§4): the routes Higgsfield files
under `image_edit`, asked to edit. AI Influencer is filed there too and is not in the view —
its optional `image_url` is an identity photo for a character sheet, recorded in
`data/higgsfield/curation.json`.

**An id at the "wrong" address is not refused.** Every route is the same URL template, so
`higgsfield.video({ endpoint: "z-image/turbo", … })` builds a request the API fulfils. The type
says the id belongs elsewhere (`never`), and the runtime answers a *warning* naming
`higgsfield.image`. Only the view refuses, which is what makes it a view. For the same reason
the three addresses share ONE pipeline schema across both output types, and it types no body key
at all: it settles that `endpoint` and `hf_webhook` are strings, and names every key some route
declares so that an unknown one can be reported. A finding from that layer fails the request
whatever `options.severity` says, and the layer also runs for the requests no row covers: an open
route that does not declare the key (the API ignores it), a route unmodel deliberately does not
type, and a route id newer than the snapshot. `duration` is a number everywhere it is declared
today; a typed key would refuse `duration: "5"` on next month's route that takes a string, with no
override. Every type, `null`, vocabulary and bound is checked per route from the shape rows, where
the message names the route and cites its page, and where the caller can overrule it for one call.

**A value that cannot be a route id is refused.** `endpoint` is the path after
`https://api.higgsfield.ai/`: a pasted URL, a leading or trailing slash, a query string or a `..`
segment builds a URL Higgsfield does not serve, so it is an error at `endpoint` naming the id it
should have been. A well-formed id unmodel has no row for is a different thing — an
`unknown_model` warning at `endpoint`, sent as written.

**Strictness is per route, and published.** 54 of the 111 routes declare
`additionalProperties: false`; on those an undeclared key is an error whose message names the
per-call override (`{ severity: { unsupported_param: "warning" } }`), because a closed route is
the one place a stale snapshot can refuse a request the API fulfils — Seedance 2.5's `draft`
reached the console schema before the docs schema. On the other 57 an undeclared key is sent
with a warning. Cross-field rules (22 routes carry `if` / `then` / `else`, `allOf`, `anyOf` or
`not`; a 23rd, Cinema Studio, states its prompt-token rule in prose) are lowered to rule rows, not to hand checks; where the schema's strict reading and the
server-fills-defaults reading disagree about a request that omits the tested parameter, the
rule is not enforced for that request.

**Generated from three documented, keyless surfaces.** `scripts/codegen-higgsfield.ts` reads
the per-route console document (`dash.higgsfield.ai/models/<id>/llms.txt`), the data each
`open.higgsfield.ai/models/<id>/api-reference` page server-renders, and the docs.higgsfield.ai
model pages, into `data/higgsfield/routes/`. It does **not** request the console's JSON API
(`dash.higgsfield.ai/api/v2/app-models`): that surface is undocumented, and
`open.higgsfield.ai/robots.txt` disallows `/api/` (owner decision, 2026-11-24). Most routes are
published twice, and where the two schemas differ every differing pointer is decided in
writing in `data/higgsfield/overlays.json` — there is no default winner.
`bun run codegen:higgsfield` is offline and in the CI drift check; the weekly
`codegen-higgsfield-refresh.yml` re-fetches, and fails on purpose when a human has to decide
something.

**Two deliberate non-uniformities, both owner decisions of 2026-11-24.**

- *Hosted third-party routes ARE served here.* Krea also proxies third-party models and
  `unmodel/krea` leaves them out ("Those belong to their own providers' catalogs",
  `src/providers/krea/models.ts`). Higgsfield's are served because they are the roster: 96 of
  the 111 generation routes are hosted, each publishes its own schema, and a caller holding one
  Higgsfield key reaches them at Higgsfield's path with Higgsfield's body. What would change
  it: nothing short of the owner reversing it. Nothing is normalised between
  `higgsfield/bytedance/seedance-2.5/…` and `bytedance.video` (§1).
- *`characterTrain` is served, while fal's 57 `training` endpoints stay excluded.* fal's are
  fine-tunes — a job that produces weights. Soul ID produces an id a generation request
  passes as `custom_reference_id`; without the address, four Soul routes have a parameter no
  unmodel call can obtain a value for. It is a new verb (§2: "a new category gets a new
  verb"), named for what the caller does on the `voiceClone` precedent, and wire-only: one
  provider, so no unified category (§8).

**Pricing is transcribed from sentences, and most of it is not on `cost`.** Higgsfield
publishes no machine-readable rate. `data/higgsfield/pricing.json` holds one row per generation
route — 64 rates and 47 `unpriced` reasons — each with its verbatim quote, and codegen checks
that the quote is still in the snapshot and that every number is in its own quote.

- `ModelInfo.cost` carries a figure on 18 routes: a flat per-image rate, or a per-second rate
  billed on the request's own `duration`. Everything keyed by resolution, billed on a source
  clip or surcharged for some requests is in `HIGGSFIELD_RATES` and resolved per request by
  `higgsfieldCostUSD`, which answers `undefined` whenever the request does not state what it is
  priced by. An omitted parameter is priced at its default only where every Higgsfield source
  that declares it agrees on that default.
- **Soul is the exception, by owner decision:** "Images cost $0.0938 each at 720p and $0.1875
  each at 1080p." is keyed by resolution, and `cost.perImage` on the three priced Soul routes
  carries the **720p** figure, the default. The estimate keys by resolution, and a
  `batch_size` of 4 has no estimate: no source says how a batch bills.
- **The console contradicts its own model pages.** Where a route's page data has no pricing
  paragraph, its console document prints "Public pricing information is not available for
  this model." — 43 routes, 20 of which state a price on their model page (the three Soul
  routes, AI Influencer, Ideogram 4.0, Z-Image Turbo, Kling Image 4.0 ×4, Recraft 4.1 ×4,
  Qwen Image 3 ×2, Seedream 5.0 Pro ×2, Hailuo 2.3 ×2). Contradicting pages are not catalogued
  (`docs/decisions.md` §11): sixteen of the twenty are `unpriced`, the reason and the page's
  sentence on the row, and `higgsfieldCostUSD` answers `undefined` for them.
- **Four of them are catalogued, by owner decision of 2026-11-24:** the three priced Soul
  routes and AI Influencer. Each carries `contradicted: true` on its rate and a CAVEAT line
  above its row, `HIGGSFIELD_CONTRADICTED_PRICING_CAVEAT` is the sentence to show beside the
  figure, and a validated request whose estimate came from one carries an `unconfirmed_cost`
  warning. The decision is recorded per row (`decided` in `pricing.json`), and codegen stops on
  a rate at a contradicted route without it. **Open, for the owner:** whether the same ruling
  extends to the other sixteen; each is one `decided` date away, with its rate still in the
  row's quote.
- **Unpriced, with the reason on the row:** sample points ("$0.14 per second at 720p for 1
  second clips" prices one combination), rates the vendor calls approximate (Genjutsu
  Restyle), token metering (Cinema Studio, Ads Studio, Marketing Studio), the sixteen
  contradicted sentences above, and the four routes only the docs publish.
- Source-billed routes (Genjutsu, Kling motion control) are estimated when the clip's length
  is declared through `options.media`; the body only links to it.

`HIGGSFIELD_PRICING_CAVEAT` goes beside every figure: these are standard self-serve rates, and
`POST /estimate/{endpoint}` with the same body answers the account's own amount.

**The three generation addresses are refs in `unmodel/image`, `unmodel/image-edit` and
`unmodel/video`.** A ref names a route — `higgsfield/higgsfield-ai/soul/standard`,
`higgsfield/bytedance/seedance-2.5/text-to-video` — and splits on the first slash. The three
adapters branch on the route's generated row and never on its id
(`gen/{image,image-edit,video}-params.gen.ts`, emitted by the same generator): which wire
parameters a canonical word may write, the shapes, the tiers the route can express, where a
count or a picture lands, which picture roles the route has a parameter for.

| Pack | Routes | Not addressed, and why |
|---|---|---|
| `unmodel/image` | 18 of the 24 image routes | the five that require a source picture (`unmodel/image-edit` addresses them) and `higgsfield/ai-influencer`, which has no `prompt` |
| `unmodel/image-edit` | the 10 of the view | — |
| `unmodel/video` | 86 of the 87 video routes | `bytedance/seedance-2.5/finalize-draft`: its one input is a prior request's id |

The opt-outs are rules in the generator, not a list, so a route the next refresh adds is
filed without anyone editing a file; each generated file prints the routes it leaves out with
the reason. Every route stays reachable by id at its `higgsfield.*` address.

- **Every gap is per route.** `seed` is on 22 of the 86 video routes and `negative_prompt`
  on 9, so no word a route's schema can carry is declared unsupported adapter-wide; a refusal
  names the route and counts the siblings that take the word. The two adapter-wide
  declarations — `strength` on image-edit, `n` on video — are guarded: the generator stops if
  a route ever declares a parameter either could mean.
- **`resolution` maps only where the route's own word is a canonical tier.** The Soul routes
  list `720p | 1080p`, which `unmodel/image`'s `1k | 2k | 4k` has no word for, so `resolution`
  is `never` there and the route's own value is `providerOptions.higgsfield.resolution`. No
  tier is mapped onto a pixel class: on Soul the resolution selects the price. The same rule
  leaves out Seedream's `1.5k`, Kling Image's `8k`, and MiniMax H3's `768P` and `2K`. On
  `unmodel/image-edit`, which has no tier word, a route's `resolution` is one of its extras.
- **`aspect_ratio: "auto"` and `"adaptive"` are not shapes.** `AspectRatio` has no word for
  "you decide" or "follow the inputs"; both are the default wherever a route lists them, and
  `providerOptions.higgsfield.aspect_ratio` otherwise. Any other member a closed list
  publishes must reach the row, or the generator stops (`assertRatiosComplete`).
- **Media is a public URL.** No route takes bytes, so `{ file }`, `{ data }` and an inline
  video frame are refused with `POST /files/generate-upload-url` named.
- **A source clip is `video_url`, or a one-element `video_urls`.** Where a route has only the
  list (Cinema Studio 4.0, the reference-to-video routes), the canonical `video` goes there,
  which is the row fal's adapter has for the same Seedance route. Where it has both
  (Seedance 2.5 video-edit), `video_urls` is its extra.
- **The route's validator has the last word.** A count outside Soul's `1 | 4`, a duration
  outside a route's list or range, the Kling Image series routes' required count and Genjutsu
  Restyle's required `preset_id` are `higgsfield.*` findings, reported at the canonical word
  the adapter compiled from.
- **A route unmodel has no row for** draws `unknown_model` (from the pack at `model`, and from
  `higgsfield.*` at `endpoint`, which is what the wire validator calls it) and stays callable for the words
  Higgsfield spells one way everywhere (`prompt`, `seed`, `negative_prompt`, `aspect_ratio`,
  `duration`). A count, a picture, a clip, a size and an encoding — the words whose parameter
  or whose value differs by route — are refused there instead of guessed, naming
  `providerOptions.higgsfield`.

**What is not here, and why.**

- *Webhook verification.* Deliveries are signed (Standard Webhooks). unmodel ships
  `WebhookDelivery`, the three header names and `HIGGSFIELD_WEBHOOK_STATUSES`, and no
  verifier: there is no recorded delivery to pin the `whsec_` decoding or the two-signature
  rotation against, and `revana.verifyWebhook` exists only because two recorded deliveries
  settled the equivalent question there. It needs one in `test/fixtures/higgsfield/`.
- *A checker for a Soul ID character.* Its `failed` carries `fail_reason`, whose type is not
  published.
- *`higgsfiled/genjutsu/{motion-transfer,object-swap}/v1.0`* — two misspelled legacy paths
  that still answer. Excluded in `data/higgsfield/curation.json`; a request naming one is
  routed, and warned with the recorded reason.
- *The console's playground presets* (`workflows/*`): pages over a model row, with no path of
  their own.
- *The Agent API* (`/v1/agent/sessions`): in the SDKs only, in no documentation page.
- *The legacy v1 surface* (`/v1/image2video/dop`, `/v1/speak/higgsfield`,
  `/v1/text2image/soul`, `/v1/job-sets`): named by the JavaScript SDK's v1 client and by no
  current document.
- *Four routes are documented and absent from the console* — `higgsfield-ai/soul/cinema` and
  `minimax/h3/{text-to-video,image-to-video,reference-to-video}`. They are served from their
  docs schema, unpriced, and whether a self-serve account can reach them is unverified.

Revana resells six of these models (Soul, Soul 2, Soul Cinema, Marketing Studio and the two
Genjutsu workflows are also `revana.image` / `revana.video` ids) through a different body, and
nothing is normalised between them (§1).

## LLM creators without a public API today (catalog-only or excluded)

motif-technologies, xiaomi (MiMo), thinking-machines (Inkling), nex-agi, china-mobile,
sapiens-ai, inclusionai (Ant Ling/Ring), sk-telecom, ai9stars, lg-ai-research (EXAONE),
servicenow, multiverse-computing, mbzuai-ifm, korea-telecom, celeris, trillion-labs,
openbmb, nanbeige, tii-falcon, allenai (Olmo — weights only).

## Unified surfaces — coverage per category

Sixteen entries take a **standardized camelCase vocabulary** instead of a wire body and
compile it to whichever provider the `"provider/model"` ref names. They are a layer *over*
the roster above, not a replacement for it: a unified call compiles to a provider's wire
params and then runs **that provider's own validator**, so there is exactly one definition
of a valid request and the wire-exact subpaths stay the substrate and the escape hatch.
See `docs/decisions.md` for why that layering is fixed.

`unmodel/chat` is the one entry that can be asked for *any* provider from a bare
`"provider/model"` string, so its ready form composes all 33 validators (~1.7 MB, and it
is the whole of what a chat result's `.toApi` / `.toSdk` are built from). The composition
is the same either way: `unmodel/chat/factory`'s `createChat({ … })` builds the identical
surface from only the validators an application registers (~144 KiB plus those), and the
two produce byte-identical requests — asserted in `test/chat/factory.test.ts`. The media
packs make the same split with `create*`, but from one entry, because their adapters are
leaves rather than whole validators.

| Entry | Function(s) | Adapters | Providers covered |
|---|---|---|---|
| `unmodel/chat` | `chat` | n/a — three dialect codecs, composed with all 33 concrete provider `chat` validators | 33: every chat-validating provider except the four endpoint factories (amazon-bedrock, azure, cloudflare-workers-ai, google-vertex — a bare ref cannot carry their config) and cohere (a fifth dialect with no codec) |
| `unmodel/chat/factory` | `createChat` | the same three codecs, no registry | whichever provider validators you register: `createChat({ anthropic, openai })` |
| `unmodel/image` | `image`, `createImage` | 19 | black-forest-labs, bria, bytedance, fal, google, higgsfield, ideogram, kling, krea, leonardo, luma, openai, recraft, revana, reve, runway, stability, vidu, xai |
| `unmodel/tts` | `tts`, `createTts` | 20 | alibaba, breezeblue, cartesia, deepgram, elevenlabs, fal, fish-audio, google, hume (API retired 2026-11-13; every route answers 404), inworld, lmnt, minimax, murf, openai, resemble, revana, rime, smallest-ai, speechify, stepfun |
| `unmodel/stt` | `stt`, `createStt` | 13 | assemblyai, cartesia, deepgram, elevenlabs, fal, gladia, google, inworld, mistral, openai, revai, soniox, speechmatics |
| `unmodel/video` | `video`, `createVideo` | 16 | alibaba, atlascloud, bytedance, fal, google, higgsfield, kling, lightricks, luma, minimax, openai, pixverse, revana, runway, vidu, xai |
| `unmodel/image-edit` | `imageEdit`, `createImageEdit` | 9 | black-forest-labs, fal, higgsfield, ideogram, openai, photoroom (two refs: `photoroom/edit-with-ai`, the one mode of `POST /v2/edit` that is a picture and a sentence, and `photoroom/remove-background`), recraft, revana, stability (one ref, `stability/stable-image-remove-background`, `operation: "removeBackground"` only) — the nine with a route that is *image + prompt, no mask* or *image, background removed* |
| `unmodel/music` | `music`, `createMusic` | 6 | elevenlabs, fal, google, mureka, revana, stability |
| `unmodel/sfx` | `sfx`, `createSfx` | 2 | elevenlabs (2 models, `POST /v1/sound-generation`), fal (7 endpoints from five vendors, ElevenLabs' v2 and v3 among them) — the smallest vocabulary in the library, and the one whose `durationSeconds` requiredness is a per-model fact |
| `unmodel/lipsync` | `lipsync`, `createLipsync` | 5 | fal (10 endpoints behind one adapter, because at fal the route is a parameter rather than a provider), heygen (2 ids that are one wire field, `mode`), revana (1 curated model on the one route it serves every media model from), sync (5 models on one url — four of fal's ten are these same weights resold), veed (1 model, and the smallest request surface in the library: two required URLs and no dials) |
| `unmodel/avatar` | `avatar`, `createAvatar` | 5 | fal (8 endpoints; the still-driven twin of lipsync), heygen (`avatar_iv`, the one engine that renders raw image input — Avatar V and Avatar III do not), revana (4 curated models, every one still-driven, with `prompt` as a per-model extra), sync (`sync-3` alone, the same id its lipsync adapter serves — here the split is the tag on the input item), veed (`fabric-1.0`, the one route in the category with a REQUIRED extra the vocabulary has no word for) |
| `unmodel/upscale` | `upscale`, `createUpscale` | 3 | fal (11 endpoints, seven taking a still and four taking a clip), revana (1 model, a still, no multiplier), topaz (18 models over two routes, stills only, multipart bodies) |
| `unmodel/3d` | `threeD`, `createThreeD` | 2 | fal (22 endpoints from seven vendors), tripo3d (6 models over two routes) — the first category shipped with two witnesses, and the only one where an aggregator's resale and the vendor's own API are both in the pack |
| `unmodel/sts` | `sts`, `createSts` | 2 | elevenlabs (3 models, `POST /v1/speech-to-speech/{voice_id}`), hume (1 synthetic id, `POST /v0/tts/voice_conversion/file`; the API was retired 2026-11-13 and the route answers 404) — the smallest pack in the library, the only one with no fal arm, and the only category where three of five words are REQUIRED. Both endpoints are `MULTIPART_ONLY`, so there is no `unified.sts` CLI entry |
| `unmodel/voice-clone` | `voiceClone`, `createVoiceClone` | 6 | cartesia, elevenlabs, fish-audio, inworld, lmnt, minimax — speechify's clone route is wire-only (its consent challenge/response ceremony is a one-provider, multi-request flow) |
| `unmodel/voice-design` | `voiceDesign`, `createVoiceDesign` | 4 | elevenlabs, fish-audio, inworld, minimax — the unified surface is phase 1 (the generative call); the ElevenLabs/Inworld save steps are wire-only (`voiceDesignSave`, `voiceDesignPublish`) |

**Layout.** Each adapter lives in the provider's own directory as
`unified-<category>.ts`, re-exported from a single `unified.ts` barrel published as
`unmodel/<provider>/unified` (51 such subpaths). A provider serving more than one category
therefore splits per category, so no pack pays for another category's schemas or catalogs.
`test/bundle-budget.test.ts` asserts a pack can only reach a provider through that
provider's uniformly-named endpoint module — which is what makes the address-vs-wire
rename structural rather than cosmetic. The split is **derived from disk** rather than
listed: a provider with more than one `unified-<category>.ts` leaf is split, which is what
keeps a newly split provider from silently skipping every per-category budget.

**Types without runtime.** Every provider in the roster above also publishes
`unmodel/<provider>/types` (82 subpaths): its wire names verbatim plus one uniform
`<Endpoint>Body` alias per endpoint address it serves — 227 endpoints in all — and nothing
executable. `unmodel/types` is the matching hub for the canonical vocabulary
(`ChatParams`, `TtsParams`, `ImageParams`, …, `Issue`, `ValidateResult`), deliberately with
no aggregate of provider wire types. All 83 entries emit an empty JavaScript module, which
`test/types-entries.test.ts` asserts against a real build alongside the completeness drift
guard keyed on `src/cli-registry.ts`.

**Values without a validator.** The 51 providers with a unified adapter also publish
`unmodel/<provider>/values`: the runtime twin of those types — `<CATEGORY>_MODEL_PARAMS`,
`<CATEGORY>_MODELS` and `<CATEGORY>_FORMAT_SPEC` per category served, plus that provider's own
published enums (voices, sizes, ratios, durations, codecs, languages) under their own names.
The tables are the **same objects** the adapter compiles with, which is why they sit on
import-free `<category>-params.ts` leaves that both read: one import from a values entry costs
~1 KiB (30.4 KiB at the worst, fal's `VIDEO_MODEL_PARAMS`) instead of the 30–82 KiB a validator would drag.
`unmodel/values` is the canonical hub (the closed unions as arrays, `CANONICAL_KEY_LISTS`,
`CHAT_PROVIDERS`) and `unmodel/values/chat-refs` carries the 1,530 chat refs on their own
subpath to keep the model list out of unrelated imports. `test/values-entries.test.ts` measures every export against a
real build and asserts the tables by reference.

**Contract, identical in every media category.** A param a provider cannot express is an **error**
naming what it does offer; a value it can only express approximately is an
`approximated_param` **warning** naming both the requested and the achieved value;
everything else is silent — so zero warnings means the request mapped exactly, asserted per
category by a golden matrix that compiles one canonical request at every provider that can
express it. Anything genuinely one-off rides in `providerOptions`, keyed by provider and
deep-merged over the compiled body **before** validation.

**Declared gaps** (each is a typed refusal with a message naming the wire-only sibling that
does the job): black-forest-labs' Kontext
`input_image` is a JSON string, so its `imageInputs` is `["data", "url"]`; Google's
`fileData.fileUri` is a Files API name rather than an arbitrary URL and Gemini fetches no
third-party host, so `google.stt`'s `audioInputs` is `["data", "fileId"]` and `{ url }` is
refused with the upload path spelled out; Stability's
`musicFromAudio` / `musicInpaint` and the sixteen masked editing routes take controls no
other provider has, so a canonical vocabulary for them would be a vocabulary of one; Hume's
voice design IS its TTS wire (a description-only `/v0/tts` call, fully expressible through
`unmodel/hume`'s own `tts`), so a `voiceDesign` adapter there would return a TTS `Validated`
from a design call and muddle what the result is; HeyGen's `POST /v3/voices/speech` publishes
no model id, no voice roster and no format control, so a `heygen.tts` row would narrow nothing
and is excluded rather than shipped thin; VEED's presenter library has no native endpoint at all
(`POST /v1/avatars` is a real JSON 404), so `veed/fabric-1.0` is `sources: ["image"]` while the
same vendor's `fal/veed/avatars/audio-to-video` is `sources: []`; and HeyGen's catalogued-look
arm (`type: "avatar"`) is wire-only for a typed reason rather than an oversight — an avatar row
can say `image` is required, forbidden or unknown and never "optional", and `avatar_iv` serves
BOTH arms, so the pack compiles the one whose inputs a caller actually has.

**Researched and declined (native).** Two vendors were researched in the same rounds as the
natives above, found to have real public APIs, and deliberately not implemented. Both are
reachable through fal today, which is what an aggregator is for.

*Argil* (`https://api.argil.ai/v1`, `x-api-key`, self-serve on a paid plan) — avatar only.
Two blockers, and each alone would be enough. There is **no aggregated OpenAPI document**: the
one `llms.txt` advertises (`https://docs.argil.ai/openapi.yml`) returns 404, as do
`openapi.yaml`, `openapi.json`, `docs.json`, `mint.json` and the `api-reference/` variants, so
the schemas exist only as per-endpoint YAML fences inside 23 separate `.md` pages that would
have to be scraped and stitched — fragile against a docs-template change in a way a pinned
document is not. And there is **no published USD pricing**: 160 credits per minute of video, 20
per minute of voice, 20 per video of avatar royalty, with the $/credit rate visible only inside
the app. A row unmodel cannot price is a row whose `ModelCost` would be empty and whose estimate
would be a guess. Argil also documents no rate limits at all (verified by grep over the full
99 KB docs dump), and its create-then-render two-step (`POST /videos` answers `201` with status
`IDLE` and starts nothing; generation begins at `POST /videos/{id}/render`) is a second request
shape the avatar category has no vocabulary for. `fal/argil/avatars/audio-to-video` is the
supported route, and fal's resale does publish the presenter enum.

*Tencent Hunyuan3D native* (Tencent Cloud "AI3D") — 3D. A real hosted commercial API exists and
is not open-source-only, but it is a Tencent Cloud product rather than a product API: auth is
**TC3-HMAC-SHA256 request signing** rather than a bearer token or a header key, the operation is
selected by an `X-TC-Action` header (`SubmitHunyuanTo3DProJob`, `SubmitHunyuanTo3DRapidJob`)
against a versioned `X-TC-Version` and a regional `X-TC-Region` rather than by a path, and the
English documentation describes a superseded version — third-party clients calling the older
`hunyuan.*` actions fail against the current AI3D endpoints. unmodel builds request bodies and
never touches credentials; a provider whose request cannot be composed without computing a
signature over it is a provider whose `.request` object would be a half-truth. The Hunyuan3D
models themselves are already served — `fal.threeD` carries Hunyuan3D 2.0, turbo, and 3.1 Pro
text/image and Rapid image.

**Voice creation, and who is out.** The clone pack's excluded providers each carry a
documented reason rather than a gap: Speechify is wire-only (consent ceremony, above);
Resemble's voice building is a create-then-upload-then-build multi-endpoint flow (its
models.ts already catalogs unvalidated capabilities and this is one); Google's
`voices:generateVoiceCloningKey` is allowlist-gated and returns an opaque key rather than a
voice; smallest.ai's `add_voice` survives only in archived docs (the current docs describe
cloning as console-only); Murf's Instant Voice Cloning (`POST /v1/speech/voices/create`)
"is available on the Enterprise plan only … until it has been turned on for yours, the
voice cloning endpoints return `403`" (murf.ai/api/docs/voices-styles/instant-voice-cloning,
2026-11-12), so it is not a public developer API; OpenAI, Gemini, Deepgram and Rime publish
no self-serve voice-creation endpoint at all.

**Dubbing — shipped as wire, declined as a category.** `elevenlabs.dub` (multipart,
`POST /v1/dubbing/project`) and `elevenlabs.dubLanguage` (JSON,
`POST /v1/dubbing/project/{id}/language`) are wire-only addresses at `unmodel/elevenlabs`,
and there is no `unmodel/dubbing`. The reason is the witness rule, applied to two witnesses
that disagree: `src/providers/heygen/models.ts` already declines `POST /v3/video-translations`
by name — "no unmodel vocabulary for 'same clip, new language'" — and ElevenLabs' shape does
not match it. ElevenLabs is a two-request project/target model with an editable transcript, a
monotonic `revision`, a `stale` output state, `keyterms`, `translations`, `cloning_strength`
and `webhook_ids`; HeyGen's is a one-shot job. A canonical `{ source, targetLanguage }` would
have nowhere to put either half, which is the "vocabulary of one" refusal that also keeps
Stability's `musicFromAudio` wire-only — here it applies twice rather than once. Revisit when
a third witness lands or when the two shapes converge. Three ElevenLabs dubbing surfaces are
deliberately unserved and say so in `dubbing.ts`: legacy `POST /v1/dubbing` (it cannot select
Dubbing v2 at all, and shipping both would put two addresses on one verb), the Studio resource
family (`/v1/dubbing/resource/*` — a timeline editor, the same refusal HeyGen's `type: "studio"`
gets), and the SDK's `v1DubbingRealtime` types (no client, no REST path, no published connect
URL — it needs its own research pass before it can be typed from documents).

**Roadmap.** Every category with more than one provider now has a pack, so a new adapter is
the unit of growth rather than a new entry. The voice-creation pair landed exactly the way
this paragraph has always prescribed — thirteen wire-exact endpoints first, the two packs
second — and embeddings, which still have neither, follow the same order when they land:
wire-exact subpath first, adapter second.

## Output targets — `.toSdk(target)` and `.toApi(provider)`

Two different vocabularies, both closed unions, both catalog-id-based.

**`.toSdk(target)` — every endpoint, 227 of them.** (The count is not maintained by hand:
`src/cli.test.ts`'s drift guard asserts `REGISTRY` + `MULTIPART_ONLY` are exactly the set of
module-level validators, so that test is the source of truth if this number ever rots.)
The target set is a property of
the *endpoint*: each `finalize` declares a literal map of zero-arg formatters and the
union is `keyof` that map. There is no zero-argument form and no global registry — a
registry would be order-dependent under bundled `.d.ts` emit and would offer
`unmodel/openai`'s `tts` endpoint Anthropic's targets. Targets are catalog provider
ids, plus exactly one reserved non-catalog id, `"ai-sdk"` (the `ai` npm package).

`"ai-sdk"` is declared only where the AI SDK's own API is stable (checked 2026-08-13):
`generateText`/`streamText` — so every chat endpoint. `experimental_generateVideo`,
`experimental_streamTranscribe` and `experimental_streamTranslate` keep video and the
streaming audio routes out for now. Offering a target the SDK cannot actually serve is
worse than offering none.

**`.toApi(provider)` — chat only.** Availability is derived from the models.dev snapshot
by `scripts/availability.ts` (id-tail normalization **and** display-name normalization,
conjoined) and emitted per provider into `src/catalog/availability/<id>.gen.ts` — no
`index.ts` aggregator, since one would defeat the tree-shaking the layout exists for.
Scope is the 36 chat-validating providers listed explicitly in
`data/availability-overrides.json`, and that file is also the manual valve:
`deny`/`force` pairs applied after the heuristic so every deviation is a reviewable diff
rather than a silent 404, plus a `targetOnly` list for providers that are reachable as
*destinations* but get no source table of their own.

34 files are emitted — one per in-scope provider except `amazon-bedrock` and `azure`,
which are `targetOnly` (they are endpoint factories — see below — so their modules wire
no `api:`, and a source table for them would be generated code with no importer). The
one-importer rule is asserted by `test/import-graph.test.ts`.

**Every row carries its own provider as a target.** A provider serves its own models by
definition, so `.toApi("openai")` on an OpenAI model is a valid — and lossless, no-op —
retarget, which is what makes a provider-generic call site writable. It also means every
in-scope chat row gets an entry, not only the rows in multi-provider groups: a model
nobody else serves resolves to a union of exactly its home provider rather than falling
through to the permissive `StaticApiTargetId` arm (28 targets that all fail at runtime).
That is why `sarvam`, whose models no other in-scope provider serves, has a table at all,
and why the tables grew from ~288 KiB to ~350 KiB. Identity entries never carry `narrows`
(a model does not narrow against itself) and are suppressed by a `deny` pair that matches
the row on both halves — which is how google-vertex's Claude rows, whose `rawPredict`
surface unmodel has no module for, stay out of the data entirely.

Two normalizations are worth naming because they are where merges are won or lost. The
id half collapses **digit-dot-digit version separators** (`anthropic/claude-haiku-4.5` ≡
`claude-haiku-4-5`), without which every Claude row on OpenRouter and Vercel goes
missing and `.toApi("openrouter")` becomes a compile error on models OpenRouter serves.
The scope half keeps chat models only: `modalities.output` including `text` is necessary
but not sufficient, since models.dev records embeddings, transcription and music
generation as text-out too, so a row that charges for input and nothing for output (it
generates no tokens) or that emits audio/video without tool calling (music, speech,
realtime voice) is dropped. Image-out rows are deliberately kept — `gemini-3-pro-image`
really is a `google.chat` (`:generateContent`) request.

Currently denied there, each for a wire surface unmodel has not verified or has no
module for:

- `*  → azure:*claude*` — Azure serves Claude on the Anthropic Messages API
  (`https://<resource>.services.ai.azure.com/anthropic/v1/messages`, plus `count_tokens`
  and nothing else, per Microsoft's
  [Claude-in-Foundry page](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/claude-models),
  ms.date 2026-09-21, checked 2026-11-13), and unmodel's Azure module has no Messages
  surface. models.dev agrees: its 16 azure Claude rows carry a row-level `provider`
  override (`@ai-sdk/anthropic`, `…/anthropic/v1`). `azure.chat` does not model that
  route, yet a deployment named after a Claude row still resolves to that row there —
  Microsoft documents no chat-completions route for Claude.
- `*  → google-vertex:*claude*` — Vertex serves Claude through an Anthropic-shaped
  `rawPredict` route that unmodel has no module for.
- `*  → google-vertex:mistral-*`, `*  → google-vertex:codestral-*` — Vertex serves
  Mistral's models on `publishers/mistralai/models/{model}:rawPredict`, not
  `:generateContent`, and unmodel has no module for that route either.

Vertex's `xai/` Grok rows are not denied: Vertex serves them on the same OpenAI-compatible
`endpoints/openapi/chat/completions` route as its `-maas` models, so their edges are
labelled `google-vertex.chatMaas`.

Not denied but worth knowing: `claude → openrouter` ships through the chat-completions
dialect. Whether OpenRouter also exposes an Anthropic-compatible `/v1/messages` surface
is unverified; if it does, that default is needlessly lossy (thinking blocks,
`cache_control` and server tools are dropped) and should be revisited.

**Excluded from the `.toApi` union in v1: the endpoint factories** — `amazon-bedrock`,
`google-vertex`, `azure`. `.toApi` is synchronous and total, and there is no defensible
default for a `region`, a `project` + `location`, or a resource `endpoint`; Azure is worse
still, since its `model` is a user-chosen deployment name rather than a catalog id. Their
edges **are** emitted into the availability data, so the reserved two-argument overload
(`toApi("amazon-bedrock", { region })`) is a types + runtime change with no codegen work.

**Media `.toApi` is a different mechanism, not the same one widened** — see
[Media retargeting](#media-retargeting--toapifal). Nothing above changes: the providers one
would expect in a media availability table — black-forest-labs, elevenlabs, kling, pixverse,
lightricks, minimax — are absent from models.dev entirely (they are the ✋ hand catalogs
above), so there is still nothing to *generate*, and their wire formats still share no dialect
to translate through. What changed is the conclusion drawn from that: instead of no media
retarget at all, the overlap is a hand table per family and the crossing is a hand mapping per
family, checked against fal's generated wire types.

## Media retargeting — `.toApi("fal")`

`.toApi("fal")` moves a **validated native media request** onto fal's queue: same model, same
vendor, different host. It is the media counterpart of chat's `.toApi(provider)` and shares its
contract (`.toApiSafe` for the non-throwing form, a non-enumerable `.warnings`, `.request`
carrying URL + static non-auth headers and never a credential) — and almost nothing else.

```ts
import { video } from "unmodel/kling";

const request = video({
  model_name: "kling-v2-5-turbo",
  prompt: "A slow push-in through a rainy neon alley",
  mode: "pro",
  duration: "10",
});

const onFal = request.toApi("fal");
// onFal.request.url  → "https://queue.fal.run/fal-ai/kling-video/v2.5-turbo/pro/text-to-video"
// { ...onFal }       → { prompt: "…", negative_prompt: "", duration: "10" }
// onFal.warnings     → []   ← empty means the mapping was exact
// onFal.toSdk("fal") → { input: { … } }   for @fal-ai/client
```

Auth is yours, and it *changes*: Kling takes `authorization: Bearer <key>`, fal takes
`authorization: Key <FAL_KEY>` — the literal word `Key`. That is what
`EndpointAuth.scheme |= "Key"` is for, and why the media target table carries an `auth` column
at all: retargeting invalidates the header the caller already wrote.

**Native → fal only.** The reverse is deliberately out of scope: a fal request names an
endpoint id, and one endpoint id routinely corresponds to several native routes
(`fal-ai/kling-video/v3/pro/text-to-video` is `kling.video` at `mode: "pro"` *and*
`kling.videoV3`, depending on which family the caller is in), so the mapping would have to
guess.

### The loss policy

Stated normatively, and asserted by the goldens in `test/interop/media-retarget.test.ts`:

- a param the target **cannot express** is an **error** naming the param, the fal endpoint and
  the reason. It is never dropped and never warned — a dropped `image_tail` produces a
  *different* video, not a lossier one;
- a param the target expresses **approximately** (a value derived from two source fields, or a
  structure flattened) is exactly one `approximated_param` warning carrying `requested` and
  `achieved`;
- **zero warnings therefore means the mapping was exact.**

### What ships, and what is deliberately refused

Six provider families across three categories, each transcribed from fal's own endpoint pages
on 2026-08-25 and drift-guarded against fal's curated roster (`FAL_ENDPOINTS`):

| source endpoint | models mapped | fal endpoints |
|---|---|---|
| `kling.video` | `kling-v3`, `kling-v2-6`, `kling-v2-5-turbo` | `fal-ai/kling-video/{v3/pro,v3/standard,v2.6/pro,v2.5-turbo/pro}/text-to-video` |
| `kling.videoFromImage` | the same three | the `…/image-to-video` siblings |
| `pixverse.video` | `v6` | `fal-ai/pixverse/v6/text-to-video` |
| `lightricks.video` | `ltx-2-5-pro` | `lightricks/ltx-2.5/text-to-video/pro` |
| `elevenlabs.tts` | `eleven_v3`, `eleven_multilingual_v2`, `eleven_turbo_v2_5` | `fal-ai/elevenlabs/tts/*` |
| `minimax.tts` | `speech-2.8-hd`, `speech-2.8-turbo`, `speech-02-hd` | `fal-ai/minimax/speech-*` |
| `black-forest-labs.image` | `flux-2-pro`, `flux-2-max` | `fal-ai/flux-2-pro`, `fal-ai/flux-2-max` |
| `black-forest-labs.imageFlux1` | `flux-pro-1.1`, `flux-pro-1.1-ultra`, `flux-dev` | `fal-ai/flux-pro/v1.1`, `…/v1.1-ultra`, `fal-ai/flux/dev` |

Every model outside those rows carries a **recorded reason** in its family's
`*_FAL_REFUSALS` table rather than a bare "unknown model", and `.toApi` is simply not on the
result type — the deliberate-exclusion law, applied at both levels. The reasons worth reading
here rather than in the code:

- **Recraft is refused as a family.** fal's Recraft rows drop `num_images`, `seed` and
  `negative_prompt` entirely and speak the *legacy* `realistic_image/b_and_w` style vocabulary
  that Recraft retired in favour of curated names, so most native ids — the whole V4.1,
  V4.1 Flash, V4 Styles and V2 lines — have no endpoint and the V3 / V4 ones that do would
  need an invented style-name translation table plus silently dropped colour weights. Quality
  over count.
- **Ideogram is not shipped in this wave.** Its v3 shape maps well, but its `aspect_ratio`
  (a closed `WxH` ratio enum) has no field on fal's `fal-ai/ideogram/v3`, and synthesizing a
  pixel pair from a ratio is a guess about which pixels Ideogram would have chosen. The v4 arm
  is worse: `json_prompt` has no string equivalent.
- **`minimax.video`'s Hailuo-02 arm is refused.** fal's `fal-ai/minimax/hailuo-02/pro/image-to-video`
  publishes no `duration` and no `resolution`, which is exactly the pair MiniMax's own rate
  table is built on.
- **`mode: "std"` on Kling 2.5-turbo and 2.6** — Kling's own default — is refused rather than
  promoted to fal's pro tier. Resolution and price are the facts a retarget is supposed to
  preserve, and a warning on a doubled bill is not consent.
- **`safety_tolerance: 0`** at Black Forest Labs is refused: fal's enum starts at `"1"`, and 0
  is the *strictest* native setting, so promoting it would loosen moderation.
- **Zero-retention** (`enable_logging: false` at ElevenLabs), **webhooks**, **seeds where the
  target has none**, and **account-scoped ids** (pronunciation dictionaries, Kling Elements,
  PixVerse templates) are refused everywhere. Each is either a privacy request, a determinism
  request, or unresolvable across accounts.

### Where the machinery lives, and why

The engine is `src/core/translate/media-retarget.ts`, the target table is
`src/core/translate/media-endpoints.ts`, and each family's overlap table is
`src/providers/<p>/fal-target.ts`. The seam is applied in **`src/providers/<p>/index.ts`** —
not in the endpoint module's `finalize`, which is where chat wires its `api:`.

That difference is forced. Every media pack (`unmodel/video`, `unmodel/tts`, …) reaches these
providers through their `unified-<category>.ts` adapter leaves, and those leaves import
`./video` / `./tts` / `./image` directly; a seam wired in `finalize` would put the engine and
every mapping table into twelve bundles whose results have no `.toApi` at all. `index.ts` is
the one module only `unmodel/<p>` imports, so `withApiTarget` is applied there and the pack
graphs are byte-identical to what they were. `test/bundle-budget.test.ts` asserts both
halves — the packs reach none of it, the six provider entries reach all of it, and no module
but `index.ts` may import a `fal-target`.

## Architecture implications

1. **OpenAI-compatible base validator** (`src/providers/openai-compatible/`) parameterized by
   base URL + catalog + constraints; named overlays re-export a configured instance per
   provider. Covers ~35 providers at ~30 lines each.
2. **Supplemental hand-maintained catalogs** for providers absent from models.dev (speech,
   image, video): same `ModelInfo` contract, hand-written `models.ts` next to the validator,
   refreshed manually. `ModelCost` carries the non-token rates these modalities need:
   `perMillionCharacters` (TTS), `perAudioMinute` (STT), `perImage`, `perVideoSecond`.
   `ModelLimit.characters` bounds character-priced inputs.
3. **New endpoint shapes**: TTS (`tts`), STT (`stt`), image
   generation and editing, and video generation + post-production, each mirroring its native
   wire format on the same pipeline/constraints machinery. Realtime *transports* stay out of
   scope; the session-config object is validated (`openai.realtimeSession`).
4. **Multipart endpoints** ship a `toFormData(validated)` builder next to the validator.
   Multipart transport alone does *not* exclude an endpoint from the CLI: the params are
   still a JSON document, so `unmodel validate` registers them and prints a
   `transport: multipart/form-data` note naming the subpath's `toFormData` (it detects them
   by their intentionally empty `.request.headers` — the boundary belongs to the `FormData`).
   Only the endpoints whose schema *requires* a `Blob` field are library-only, since no JSON
   document can express one; those live in the CLI's `MULTIPART_ONLY` map, which points the
   caller at the library API instead of failing with "expected Blob".
   Two builders, two jobs — keep the names apart: `toFormData(validated)` re-encodes the
   *same* endpoint's validated body as multipart; `toUploadFormData(params)` builds the body
   for a *distinct* upload endpoint whose response id then feeds the validator
   (`gladia.toUploadFormData` → `UPLOAD_URL`, `soniox.toUploadFormData` → `FILES_URL`).
   A provider needing both disambiguates per endpoint instead (openai's
   `imageEditToFormData` / `sttToFormData`).
5. **Translation is hub-and-spoke, and the spokes are per *dialect*, not per provider.**
   The hub lives in `src/core/translate/` (`ir.ts`, `warnings.ts`, `endpoints.ts`,
   `retarget.ts`, `ai-sdk.ts`, `availability-types.ts`) and imports nothing from
   `src/providers/`, not even type-only. Each dialect's codec is an `interop.ts` beside its
   own wire types — three of them in v1 (`openai-compatible`, `anthropic`, `google`), with
   `openai-compatible/interop.ts` alone serving all ~30 fleet overlays. `bedrock-converse`
   is deliberately deferred: its only targets are the factory providers, which are out of
   the `.toApi` union anyway. An endpoint module may import *other* providers' `interop.ts`
   and nothing else of theirs, which is what keeps `unmodel/anthropic` from pulling
   OpenRouter's schema, constraints or catalog. `test/import-graph.test.ts` enforces these
   rules over every import specifier in `src/`, because a single stray barrel import would
   quietly multiply a provider's bundle. Measured, this costs little: 90.4% of retarget
   edges are OpenAI-compatible → OpenAI-compatible and skip the IR entirely (id respell +
   URL swap), so only the cross-dialect endpoints pay for a codec at all.
