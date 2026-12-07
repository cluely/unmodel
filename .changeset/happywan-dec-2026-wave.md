---
"unmodel": minor
---

Add HappyWan video generation across native Alibaba Cloud, fal.ai, AtlasCloud, and Revana, and refresh the Revana and `models.dev` catalogs:

- **Alibaba (`unmodel/alibaba`, `unmodel/video`):** Add native `happywan` and `happywan-prime` on DashScope `video-synthesis` (2–45s or smart `-1` duration, 480P/720P/1080P, up to 50 reference images, 10 videos, and 10 audio clips, `reference_task_type`, `return_last_frame`, `output_format`, frame/reference mutual-exclusion check, truncation warning above 25,000 characters, and input-video-aware `videoPriceUSD`).
- **fal.ai (`unmodel/fal`, `unmodel/video`):** Curate all ten HappyWan endpoints (`alibaba/happy-wan/{text-to-video,image-to-video,reference-to-video,edit-video,extend-video}` and `alibaba/happy-wan/prime/*`, bringing the fal roster to 217) and map canonical `video` onto `reference_video_urls` for reference-to-video routes.
- **AtlasCloud (`unmodel/atlascloud`, `unmodel/video`):** Curate all five `alibaba/happywan/*` routes (`text-to-video`, `image-to-video`, `reference-to-video`, `video-edit`, `video-extend`, bringing the AtlasCloud roster to 41) with committed OpenAPI snapshots.
- **Revana (`unmodel/revana`, `unmodel/video`, `unmodel/avatar`, `unmodel/chat`):** Refresh the live catalog to 253 models, adding `wan-4-preview` (HappyWan), `longcat-avatar-1.6`, `glm-5.4`, and `minimax-m4`, and price `first_frame_usd` tiers when a first frame is supplied (e.g. Seedance 2.5).
- **Catalog (`unmodel/catalog`, `unmodel/chat`):** Refresh the `models.dev` snapshot (`alibaba/glm-5.4`, `amazon-bedrock/*zai.glm-5.4` + `us.openai.gpt-5.4`/`5.5`, `novita-ai/qwen/qwen4-35b-a3b`, `huggingface/LiquidAI/LFM3-1.7B`, `gnani`, and current upstream entries).
