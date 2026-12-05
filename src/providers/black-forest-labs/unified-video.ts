/**
 * `unmodel/video` → `black-forest-labs.video`
 * (`POST https://api.bfl.ai/v1/flux-3-video`).
 *
 * | canonical | wire | notes |
 * |---|---|---|
 * | `prompt` | `prompt` | required for `t2v`/`i2v`/`v2v` |
 * | `image` (`first` / `last`) | `mode: "i2v"`, `keyframes` | single image or `[first, last]` |
 * | `video` | `mode: "v2v"`, `start_video` | video continuation (5–15 s) |
 * | `duration` | `duration` | integer seconds (5–20 t2v/i2v, 5–15 v2v) |
 * | `resolution` | `resolution` | `720p`→`hd`, `1080p`→`fhd`, `1440p`→`qhd`, `4k`→`uhd` |
 * | `aspectRatio` | `aspect_ratio` | S1 closed 8-value enum |
 * | `n`, `seed`, `negativePrompt` | — | declared unsupported |
 */

import {
  applyExtras,
  base64Payload,
  resolveImageSlots,
  resolveVideoRoute,
  toDurationNumber,
  toRatioEnum,
  toTier,
  unsupportedSlot,
  type VideoRoute,
} from "../../core/unified/derive";
import type { CompileContext, CompiledCall } from "../../core/unified/types";
import type {
  VideoAdapterFor,
  VideoParams,
  VideoResolution,
} from "../../core/unified/vocabulary/video";
import type { Flux3VideoResolution } from "./pricing";
import {
  video as validator,
  FLUX3_VIDEO_ASPECT_RATIOS,
  type Flux3VideoAspectRatioOption,
  type Flux3VideoKeyframes,
  type Flux3VideoMode,
} from "./video";
import { BFL_VIDEO_MODEL_PARAMS, MODELS } from "./video-params";

const VIDEO_SCHEMA_URL = "https://api.bfl.ai/openapi.json#/components/schemas/Flux3VideoInputsBody";

const RESOLUTIONS: Readonly<Partial<Record<VideoResolution, Flux3VideoResolution>>> = {
  "720p": "hd",
  "1080p": "fhd",
  "1440p": "qhd",
  "4k": "uhd",
};

const ROUTES: readonly VideoRoute[] = ["text", "image", "video"];

/** Wire shape this adapter emits for `bfl.video`. */
export interface BflVideoWire {
  model?: string;
  mode: Flux3VideoMode;
  prompt?: string;
  aspect_ratio?: Flux3VideoAspectRatioOption;
  duration?: number | "auto";
  resolution?: Flux3VideoResolution;
  keyframes?: Flux3VideoKeyframes;
  start_video?: string;
  generate_audio?: boolean;
  draft?: boolean;
  safety_tolerance?: number;
  version?: "latest";
  user?: string | null;
}

/** What a unified video call to `black-forest-labs/…` returns. */
export type BflVideoResult = ReturnType<typeof validator>;

type BflVideoValidate = CompiledCall<BflVideoWire, BflVideoResult>["validate"];

function mediaToBflString(input: { url?: string; data?: string }): string | undefined {
  if (typeof input.url === "string") return input.url;
  if (typeof input.data === "string") return base64Payload(input.data);
  return undefined;
}

export const video = {
  category: "video",
  provider: "black-forest-labs",
  models: MODELS,
  modelParams: BFL_VIDEO_MODEL_PARAMS,
  unsupported: {
    n:
      "Black Forest Labs generates one video per request — POST /v1/flux-3-video submits a single " +
      "async job (`{ id, polling_url }`) with no sample count field.",
    seed:
      "POST /v1/flux-3-video declares no `seed` field; video generations are not seed-reproducible " +
      "from the request.",
    negativePrompt:
      "POST /v1/flux-3-video has no negative-prompt field; describe what to avoid inside `prompt`.",
  },
  compile(
    input: VideoParams,
    ctx: CompileContext<VideoParams>,
  ): CompiledCall<BflVideoWire, BflVideoResult> {
    ctx.from(["aspect_ratio"], "aspectRatio");
    ctx.from(["keyframes"], "image");
    ctx.from(["start_video"], "video");

    const route = ctx.take(
      resolveVideoRoute(
        input,
        { model: ctx.model, routes: ROUTES, source: VIDEO_SCHEMA_URL },
        { path: ["image"], warn: ctx.warn },
      ),
    );

    const mode: Flux3VideoMode = route === "video" ? "v2v" : route === "image" ? "i2v" : "t2v";
    const body: BflVideoWire = {
      model: ctx.model,
      mode,
      ...(input.prompt !== undefined && { prompt: input.prompt }),
    };

    if (input.duration !== undefined) {
      const duration = ctx.take(
        toDurationNumber(input.duration, undefined, { path: ["duration"], warn: ctx.warn }),
      );
      if (duration !== undefined) body.duration = duration;
    }

    if (input.resolution !== undefined) {
      const resolution = ctx.take(
        toTier(input.resolution, RESOLUTIONS, { path: ["resolution"], warn: ctx.warn }),
      );
      if (resolution !== undefined) body.resolution = resolution;
    }

    if (input.aspectRatio !== undefined) {
      const ratio = ctx.take(
        toRatioEnum(
          input.aspectRatio,
          FLUX3_VIDEO_ASPECT_RATIOS,
          { source: VIDEO_SCHEMA_URL },
          { path: ["aspectRatio"], warn: ctx.warn },
        ),
      );
      if (ratio !== undefined) body.aspect_ratio = ratio as Flux3VideoAspectRatioOption;
    }

    if (input.video !== undefined) {
      const clip = mediaToBflString(input.video);
      if (clip !== undefined) body.start_video = clip;
    }

    const slots = ctx.take(resolveImageSlots(input.image, { path: ["image"], warn: ctx.warn }));
    if (slots !== undefined) {
      const first = slots.first === undefined ? undefined : mediaToBflString(slots.first);
      const last = slots.last === undefined ? undefined : mediaToBflString(slots.last);
      if (slots.references.length > 0) {
        ctx.take(
          unsupportedSlot(
            "reference",
            ctx.model,
            "`keyframes` are timeline frames (start / end / timed keyframes); POST /v1/flux-3-video has no subject-reference image field.",
            { path: ["image"], warn: ctx.warn },
          ),
        );
      }
      if (first !== undefined && last !== undefined) {
        body.keyframes = [first, last];
      } else if (first !== undefined) {
        body.keyframes = first;
      } else if (last !== undefined) {
        ctx.take(
          unsupportedSlot(
            "last",
            ctx.model,
            "`keyframes` with a single plain image sets the starting frame; pass both `first` and `last`, or use `black-forest-labs.video` with timed `[seconds, image]` keyframes.",
            { path: ["image"], warn: ctx.warn },
          ),
        );
      }
    }

    applyExtras(input, BFL_VIDEO_MODEL_PARAMS, body, ctx);

    return { params: body, validate: validator.safe as BflVideoValidate };
  },
} as const satisfies VideoAdapterFor<
  typeof BFL_VIDEO_MODEL_PARAMS,
  BflVideoWire,
  BflVideoResult
>;
