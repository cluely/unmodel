---
"unmodel": minor
---

December 2026 model wave across catalogs, native providers, and aggregators:

- **ByteDance (`unmodel/bytedance`, `unmodel/tts`):** Seedance 2.5 `4k` and draft `4k` video tiers, Seedream 5.5 `2880x2880` (`$0.079` ultra tier), and native BytePlus ModelArk Seed Audio 1.5 (`bytedance.tts`, `bytedance.checkTts`, and `unmodel/tts` adapter — 21st speech provider).
- **Black Forest Labs (`unmodel/black-forest-labs`, `unmodel/image`, `unmodel/video`, `unmodel/upscale`):** Native FLUX 3 / 3.1 image (`imageFlux3`: `flux-3.1-image`, `flux-3-image`, `flux-3-image-klein`), FLUX 3 Video (`video`: `flux-3-video` across `t2v`/`i2v`/`v2v`/`draft_enhance`), FLUX Video Edit (`videoEdit`: `flux-tools/video-edit-v1`), and FLUX Video Upscale (`videoUpscale`: `flux-tools/video-upscale-v1`), wired into `unmodel/image`, `unmodel/video` (17th video provider), and `unmodel/upscale` (4th upscale provider).
- **AtlasCloud (`unmodel/atlascloud`):** Nine new Seedance routes (`seedance-2.5-flash/*`, `seedance-2.5-us/*`, `seedance-2.0-us/*`) and `1080p-esr` resolution support on `bytedance/seedance-2.0-fast/image-to-video`.
- **fal.ai (`unmodel/fal`):** 21 new curated endpoints (207 total) — FLUX 3.1 text/edit/fast, Seed TTS v3, Seed Audio 1.5 text-to-audio, Hunyuan 3D v3.6 image-to-3d, Seedance 2.5 US + draft complete, and Seedance 2.0 US / Mini / Fast — plus refreshed Seedance 2.5 snapshots with `4k` and `draft` support.
- **Revana (`unmodel/revana`):** Refreshed catalog (249 models) and fixed mandatory `audio_url` check so general video models with optional reference audio no longer require `audio_url`.
- **Catalog (`unmodel/catalog`, `unmodel/chat`):** Refreshed `models.dev` snapshot (including OpenAI healthcare models and current upstream model metadata).
