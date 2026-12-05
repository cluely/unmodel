import type { ExactKeys, Validated } from "../../core/request";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";
import type { EndpointConstraints } from "../../core/constraint-types";
import { withApiTarget } from "../../core/translate/media-retarget";
import type { MediaApiMember } from "../../retarget/types";
import {
  image as imageBase,
  type BflSdkTargets,
  type Flux2Arm,
  type Flux2Body,
  type Flux2ModelInput,
} from "./image";
import {
  imageFlux1 as imageFlux1Base,
  type Flux1Arm,
  type Flux1Body,
  type Flux1ModelInput,
} from "./image-flux1";
import {
  bflImageFlux1ToFal,
  bflImageToFal,
  type AnyFlux1,
  type AnyFlux2,
  type BflImageFalOverlap,
  type BflImageFlux1FalOverlap,
} from "./fal-target";

/**
 * `blackForestLabs.image` (FLUX.2), with `.toApi("fal")` attached.
 *
 * Wired here rather than in `./image.ts` so `unmodel/image` — which reaches
 * this provider through `./unified-image.ts` → `./image` — pays nothing for a
 * seam it cannot call. See `core/translate/media-retarget.ts`.
 */
export const image = withApiTarget(
  imageBase as unknown as Parameters<typeof withApiTarget<AnyFlux2, object>>[0],
  bflImageToFal,
) as unknown as {
  <M extends Flux2ModelInput, T extends Flux2Arm<M>>(
    params: T & Flux2Arm<M> & { model: M } & ExactKeys<T, Flux2Arm<M>>,
    options?: ValidateOptions<T>,
  ): Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>> &
    MediaApiMember<BflImageFalOverlap, M>;
  safe<M extends Flux2ModelInput, T extends Flux2Arm<M>>(
    params: T & Flux2Arm<M> & { model: M } & ExactKeys<T, Flux2Arm<M>>,
    options?: ValidateOptions<T>,
  ): ValidateResult<
    Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>> &
      MediaApiMember<BflImageFalOverlap, M>
  >;
  constraintsFor(modelId: string): EndpointConstraints[];
};

/** `blackForestLabs.imageFlux1` (FLUX.1), with `.toApi("fal")`. See {@link image}. */
export const imageFlux1 = withApiTarget(
  imageFlux1Base as unknown as Parameters<typeof withApiTarget<AnyFlux1, object>>[0],
  bflImageFlux1ToFal,
) as unknown as {
  <M extends Flux1ModelInput, T extends Flux1Arm<M>>(
    params: T & Flux1Arm<M> & { model: M } & ExactKeys<T, Flux1Arm<M>>,
    options?: ValidateOptions<T>,
  ): Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>> &
    MediaApiMember<BflImageFlux1FalOverlap, M>;
  safe<M extends Flux1ModelInput, T extends Flux1Arm<M>>(
    params: T & Flux1Arm<M> & { model: M } & ExactKeys<T, Flux1Arm<M>>,
    options?: ValidateOptions<T>,
  ): ValidateResult<
    Validated<Omit<T, "model">, BflSdkTargets<Omit<T, "model">>> &
      MediaApiMember<BflImageFlux1FalOverlap, M>
  >;
  constraintsFor(modelId: string): EndpointConstraints[];
};

export {
  BFL_IMAGE_FAL_OVERLAP,
  BFL_IMAGE_FAL_REFUSALS,
  BFL_IMAGE_FLUX1_FAL_OVERLAP,
  BFL_IMAGE_FLUX1_FAL_REFUSALS,
} from "./fal-target";

export {
  bflModelUrl,
  BFL_API_BASE_URL,
  BFL_GET_RESULT_URL,
  BFL_OUTPUT_FORMATS,
} from "./image";
export type {
  Flux2Body,
  Flux2ProBody,
  Flux2MaxBody,
  Flux2ProPreviewBody,
  Flux2FlexBody,
  Flux2Klein9bBody,
  Flux2Klein9bPreviewBody,
  Flux2Klein4bBody,
  Flux2Klein4bFinetunedBody,
  Flux2Klein9bFinetunedBody,
  Flux2Klein9bKvFinetunedBody,
  Flux2Klein9bKvBf16FinetunedBody,
  UnknownFlux2ModelBody,
  BflOutputFormat,
} from "./image";

export { imageEdit } from "./image-edit";
export type { FluxKontextParams } from "./image-edit";

export type { BflAspectRatio } from "./aspect";

export {
  FLUX1_DIMENSION_MULTIPLE,
  FLUX1_MIN_DIMENSION,
  FLUX1_MAX_DIMENSION,
} from "./image-flux1";
export type {
  Flux1Body,
  FluxPro11Body,
  FluxDevBody,
  FluxUltraBody,
  FluxUltraFinetunedBody,
  UnknownFlux1ModelBody,
} from "./image-flux1";

export { imageEditFill, imageEditExpand, DEFAULT_EXPAND_MODEL_ID, FLUX_EXPAND_MAX_PIXELS } from "./image-edit-flux1";
export type {
  FluxFillParams,
  FluxFillBody,
  UnknownFluxFillBody,
  FluxExpandParams,
} from "./image-edit-flux1";

export {
  imageEditOutpainting,
  imageEditErase,
  imageEditDeblur,
  imageEditVto,
  FLUX_OUTPAINTING_URL,
  FLUX_ERASE_URL,
  FLUX_DEBLUR_URL,
  FLUX_OUTPAINTING_MODEL_ID,
  FLUX_ERASE_MODEL_ID,
  FLUX_DEBLUR_MODEL_ID,
  DEFAULT_VTO_MODEL_ID,
  FLUX_OUTPAINTING_MODES,
  FLUX_OUTPAINTING_MAX_PIXELS,
  FLUX_ERASE_MAX_DILATE_PIXELS,
  FLUX_TOOLS_MIN_DIMENSION,
} from "./image-edit-tools";
export type {
  FluxOutpaintingParams,
  FluxOutpaintingMode,
  FluxEraseParams,
  FluxDeblurParams,
  FluxVtoParams,
} from "./image-edit-tools";

export {
  imageFlux3,
  FLUX3_IMAGE_ASPECT_RATIOS,
  FLUX31_IMAGE_ASPECT_RATIOS,
  FLUX3_IMAGE_ASPECT_RATIO_OPTIONS,
  FLUX31_IMAGE_RESOLUTIONS,
  FLUX3_IMAGE_RESOLUTIONS,
  FLUX3_KLEIN_RESOLUTIONS,
  FLUX3_OUTPUT_FORMATS,
  FLUX31_GROUNDING_MODES,
  FLUX31_IMAGE_MODES,
  FLUX3_MAX_PIXELS,
  FLUX31_MIN_PIXELS,
  FLUX31_MAX_ASPECT_RATIO,
  FLUX3_IMAGE_MIN_DIMENSION,
  FLUX3_IMAGE_MAX_DIMENSION,
  FLUX3_IMAGE_EDIT_MAX_PIXELS,
  FLUX3_KLEIN_MIN_DIMENSION,
  FLUX3_KLEIN_MAX_DIMENSION,
  FLUX3_MAX_IMAGES,
  FLUX31_MAX_IMAGES_WITH_MASK,
  FLUX31_MAX_BOUNDING_BOXES,
  FLUX3_KLEIN_MAX_STEPS,
  FLUX3_KLEIN_MAX_SEED,
} from "./image-flux3";
export type {
  Flux31BoundingBox,
  Flux31ImageBody,
  Flux3ImageBody,
  Flux3ImageKleinBody,
  UnknownFlux3ImageModelBody,
  Flux3ImageBodyUnion,
  Flux3ImageAspectRatio,
  Flux31ImageAspectRatio,
  Flux3ImageAspectRatioOption,
  Flux31ImageResolution,
  Flux3ImageResolution,
  Flux3KleinResolution,
  Flux3OutputFormat,
  Flux31GroundingMode,
} from "./image-flux3";

export {
  video,
  videoEdit,
  videoUpscale,
  FLUX_3_VIDEO_MODEL_ID,
  FLUX_VIDEO_EDIT_MODEL_ID,
  FLUX_VIDEO_UPSCALE_MODEL_ID,
  FLUX_3_VIDEO_URL,
  FLUX_VIDEO_EDIT_URL,
  FLUX_VIDEO_UPSCALE_URL,
  FLUX3_VIDEO_ASPECT_RATIOS,
  FLUX3_VIDEO_RESOLUTIONS,
  FLUX3_VIDEO_MODES,
  FLUX3_VIDEO_MIN_DURATION,
  FLUX3_VIDEO_MAX_DURATION,
  FLUX3_VIDEO_V2V_MAX_DURATION,
  FLUX3_VIDEO_MAX_KEYFRAMES,
  FLUX_VIDEO_EDIT_MAX_PROMPT_LENGTH,
  FLUX_VIDEO_UPSCALE_MIN_FACTOR,
  FLUX_VIDEO_UPSCALE_MAX_FACTOR,
  FLUX_VIDEO_UPSCALE_CREATIVITIES,
} from "./video";
export type {
  Flux3VideoAspectRatio,
  Flux3VideoAspectRatioOption,
  Flux3VideoMode,
  Flux3VideoTimedKeyframe,
  Flux3VideoKeyframes,
  Flux3VideoT2VParams,
  Flux3VideoI2VParams,
  Flux3VideoV2VParams,
  Flux3VideoDraftEnhanceParams,
  Flux3VideoParams,
  Flux3VideoEditParams,
  Flux3VideoUpscaleParams,
  FluxVideoUpscaleCreativity,
} from "./video";

export {
  BFL_MEGAPIXEL,
  FLUX_OUTPAINTING_RATES,
  FLUX_ERASE_RATE,
  FLUX_DEBLUR_RATE,
  outpaintingCostUSD,
  FLUX_31_IMAGE_RATES,
  FLUX_3_IMAGE_RATES,
  FLUX_3_IMAGE_KLEIN_RATES,
  flux3ImageCostUSD,
  FLUX_3_VIDEO_RATES_PER_SECOND,
  flux3VideoCostUSD,
  FLUX_VIDEO_UPSCALE_RATES_PER_MP_SECOND,
} from "./pricing";
export type {
  BflMegapixelRate,
  Flux31ImageMode,
  Flux3VideoResolution,
} from "./pricing";

export { imageConstraints, imageFlux1Constraints, imageFlux3Constraints } from "./constraints";

// No response checker: the submit POST returns an async job envelope
// ({ id, polling_url }), and polling GET /v1/get_result is transport —
// out of unmodel's scope.

export { models, provider } from "./models";
export type {
  BflModelId,
  BflFlux3ImageModelId,
  BflFlux3VideoModelId,
  BflFlux2ModelId,
  BflKontextModelId,
  BflFlux1ModelId,
  BflFlux1EditModelId,
  BflFluxToolsModelId,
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
export type { Flux3ImageBodyByModel } from "./image-flux3";
export type { Flux2BodyByModel } from "./image";
export type { Flux1BodyByModel } from "./image-flux1";
export type { FluxFillBodyByModel } from "./image-edit-flux1";

/**
 * The fal bodies this provider's `.toApi("fal")` maps onto. One type-only
 * line, so a consumer emitting its own declarations can name the result — see
 * src/core/carriers.ts.
 */
export type { FalFlux2Max, FalFlux2Pro, FalFluxDev, FalFluxProV11, FalFluxProV11Ultra } from "./fal-target";
export type { BflImageFalOverlap, BflImageFlux1FalOverlap } from "./fal-target";
export type { BflSdkTargets } from "./image";
