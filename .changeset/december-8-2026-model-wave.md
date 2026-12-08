---
"unmodel": minor
---

December 8, 2026 model sweep across Google, Google Vertex, Meta, Tripo, fal, AtlasCloud, Revana, and models.dev:

- **Google & Google Vertex**: Add `gemini-nano-banana-3` (Nano Banana 3) with `8K` (`IMAGE_SIZE_EIGHT_K`) output resolution, `imageConfig.background` (`AUTO`/`TRANSPARENT`/`OPAQUE`), `imageConfig.task` (`UPSCALE`/`SVG_LAYERING`), `Part.imageMetadata` (`BASE_IMAGE`/`MASK`), Google Web/Image Search grounding, and Vertex's documented sampling parameter refusals (`temperature`, `topP`, `topK`, `seed`, `logprobs`, `responseLogprobs`).
- **fal**: Curate 12 new endpoints — all 8 `google/nano-banana-3` routes (`text-to-image`, `edit`, `upsample`, `svg-layering`, `layer-decomposition`, `segment`, `dense-perception`, `video-to-image`), both `google/nano-banana-2.1` routes, and `tripo3d/h3.5/{text-to-3d,image-to-3d}` (229 curated endpoints total).
- **Tripo**: Add `v3.5-20261108` (H3.5 Preview) with `upscale`, raised triangle ceilings (2M standard / 5M detailed), preview restrictions (`quad`/`smart_low_poly` refused), Preview credit/USD pricing, and updated v3.5 default texture version behavior.
- **Meta**: Add `muse-ember-1.1` (1M context, 524,288 max output, flat $0.07/$0.35/$0.002 per 1M token pricing with no >200K surcharge, `reasoning_effort: "max"`).
- **AtlasCloud & Revana**: Add all 5 `alibaba/happywan-prime/*` video routes on AtlasCloud (46 curated models) and refresh Seedance 2.0/2.5 listed figures; add `happywan-prime` and refresh snapshots on Revana.
- **models.dev**: Refresh catalog snapshot with 137 new models across providers (including OpenRouter `google/gemini-nano-banana-3`, `meta/muse-ember-1.1`, `qwen/qwen4-35b-a3b:tee`, `amazon/ergo-1.0:tee`, and `upstage/solar-mini-4-5`).
