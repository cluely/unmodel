export {
  image,
  imageGenerationsUrl,
  IMAGE_GENERATIONS_URL,
} from "./image";
export type {
  BytedanceImageSize,
  ImageGenerationsBody,
  Seedream55Body,
  Seedream50ProBody,
  Seedream50FlashBody,
  Seedream50Body,
  Seedream50LiteBody,
  Seedream45Body,
  Seedream40Body,
  UnknownImageModelBody,
  OptimizePromptOptions,
  StandardOnlyOptimizePromptOptions,
  SequentialImageGenerationOptions,
  LayerDecompositionOptions,
} from "./image";

export {
  video,
  contentGenerationTasksUrl,
  contentGenerationTaskUrl,
  CONTENT_GENERATION_TASKS_URL,
} from "./video";
export type {
  ContentGenerationTasksBody,
  DreaminaSeedance25Body,
  DreaminaSeedance25FlashBody,
  DreaminaSeedance20Body,
  DreaminaSeedance20FastBody,
  DreaminaSeedance20MiniBody,
  Seedance10ProBody,
  Seedance10ProFastBody,
  UnknownVideoModelBody,
  ArkTextContent,
  ArkImageContent,
  ArkVideoContent,
  ArkAudioContent,
  ArkDraftTaskContent,
  ArkOmniContent,
  ArkVideoRatio,
  ArkContentRole,
} from "./video";

export {
  tts,
  checkTts,
  contentGenerationsUrl,
  CONTENT_GENERATIONS_URL,
} from "./tts";
export type {
  ContentGenerationsBody,
  SeedAudio15Body,
  UnknownAudioModelBody,
  ArkAudioOutputFormat,
  ArkAudioSampleRate,
  ArkAudioContentRole,
  ArkAudioIncludeArtifact,
  ArkDubbingLanguage,
  ArkDialogueEnhancement,
  ArkAudioTextContent,
  ArkAudioInputContent,
  ArkAudioImageInputContent,
  ArkAudioVideoInputContent,
  ArkAudioGenerationContent,
  ArkAudioConfig,
  ArkCustomSubtitle,
  ArkDubbingGlossary,
  ArkDubbingConfig,
  SeedAudioTrackLike,
  SeedAudioSubtitleLike,
  SeedAudioResponseLike,
  CheckTtsOptions,
} from "./tts";

export {
  ARK_AP_SOUTHEAST_BASE_URL,
  ARK_EU_WEST_BASE_URL,
  arkBaseUrl,
  parsePixelSize,
} from "./shared";
export type { ArkRegion, ArkImageRule } from "./shared";

export {
  imageConstraints,
  videoConstraints,
  audioConstraints,
  imageShapeRules,
  videoShapeRules,
  IMAGE_RESPONSE_FORMATS,
  IMAGE_OUTPUT_FORMATS,
  IMAGE_BACKGROUNDS,
  SEQUENTIAL_IMAGE_GENERATION,
  PROMPT_OPTIMIZE_MODES,
  IMAGE_SIZE_KEYWORDS,
  MAX_IMAGES_RANGE,
  LAYER_MAX_IMAGES_RANGE,
  SEQUENTIAL_TOTAL_IMAGES,
  IMAGE_INPUT_RULE,
  LAYER_DECOMPOSITION_INPUT_RULE,
  VIDEO_RATIOS,
  VIDEO_OUTPUT_FORMATS,
  OMNI_REFERENCE_TASK_TYPES,
  CONTENT_ROLES,
  SERVICE_TIERS,
  VIDEO_SEED_RANGE,
  EXECUTION_EXPIRES_RANGE,
  PRIORITY_RANGE,
  FRAMES_RANGE,
  VIDEO_FPS,
  VIDEO_IMAGE_INPUT_RULE,
  AUDIO_OUTPUT_FORMATS,
  AUDIO_SAMPLE_RATES,
  AUDIO_CONTENT_ROLES,
  AUDIO_INCLUDE_ARTIFACTS,
  AUDIO_DUBBING_LANGUAGES,
  AUDIO_DIALOGUE_ENHANCEMENT,
  AUDIO_LOUDNESS_RANGE,
  AUDIO_PITCH_RANGE,
  AUDIO_SPEECH_RATE_RANGE,
  AUDIO_TEXT_MAX_CHARACTERS,
  AUDIO_IMAGE_INPUT_RULE,
  AUDIO_MAX_REFERENCE_AUDIO,
  AUDIO_MAX_GLOSSARY_TERMS,
  IMAGE_API_SOURCE,
  IMAGE_MODELS_SOURCE,
  VIDEO_API_SOURCE,
  VIDEO_MODELS_SOURCE,
  VIDEO_DRAFT_SOURCE,
  AUDIO_API_SOURCE,
} from "./constraints";
export type {
  BytedanceImageSizeKeyword,
  ImageShapeRule,
  VideoShapeRule,
} from "./constraints";

export {
  imageCostUSD,
  videoCostUSD,
  audioCostUSD,
  videoUsdPerSecond,
  billedSeconds,
  generatedImageCount,
  outputPixels,
  SEEDREAM_5_PRO_RATES,
  SEEDREAM_5_PRO_TIER_PIXELS,
  SEEDREAM_5_PRO_INPUT_IMAGE_USD,
  SEEDREAM_5_5_RATES,
  SEEDREAM_5_5_TIER_PIXELS,
  SEEDREAM_5_5_HIGH_TIER_PIXELS,
  SEEDREAM_5_5_INPUT_IMAGE_USD,
  SEEDREAM_5_5_DEFAULT_LAYER_IMAGES,
  MAX_DECOMPOSED_LAYERS,
  SEED_AUDIO_1_5_RATES_PER_MINUTE,
} from "./pricing";
export type { ImagePricingFields, VideoPricingFields, SeedAudioTaskKind } from "./pricing";

export { models, imageModels, videoModels, audioModels, provider } from "./models";
export type {
  BytedanceModelId,
  BytedanceImageModelId,
  BytedanceVideoModelId,
  BytedanceAudioModelId,
} from "./models";

// Declaration-portability carriers. One type-only line; see
// src/core/carriers.ts for why a consumer that emits its own `.d.ts` cannot
// name this entry's inferred result types without it (TS2742 / TS2883).
export type * from "../../core/carriers";

/**
 * Per-model body maps, exported so a declaration-emitting consumer can name
 * them. They appear in the inferred result of every call on this entry (the
 * `…Arm<M>` types index them), so leaving them private produced TS4023/TS4058
 * — "has or is using name '…' from external module … but cannot be named" —
 * which no re-export elsewhere could reach. See src/core/carriers.ts.
 */
export type { ImageBodyByModel } from "./image";
export type { VideoBodyByModel } from "./video";
export type { AudioBodyByModel } from "./tts";
