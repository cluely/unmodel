/**
 * `unmodel/upscale` → `black-forest-labs.videoUpscale`
 * (`POST https://api.bfl.ai/v1/flux-tools/video-upscale-v1`).
 *
 * | canonical | wire | notes |
 * |---|---|---|
 * | `source` (`video`) | `input_video` | http(s) URL or base64 mp4 |
 * | `factor` | `upscale_factor` | range 1.5–3, checked by validator |
 * | `prompt` | `prompt` | optional detail-steering description |
 */

import { applyExtras, base64Payload } from "../../core/unified/derive";
import type { CompileContext, CompiledCall } from "../../core/unified/types";
import type { UpscaleAdapterFor, UpscaleParams } from "../../core/unified/vocabulary/upscale";
import { BFL_UPSCALE_MODEL_PARAMS, MODELS } from "./upscale-params";
import { videoUpscale as validator, type Flux3VideoUpscaleParams } from "./video";

/** The wire body this adapter compiles to. */
export interface BflUpscaleWire extends Omit<Flux3VideoUpscaleParams, "input_video"> {
  input_video?: string;
}

/** What a unified upscale call to `black-forest-labs/…` returns. */
export type BflUpscaleResult = ReturnType<typeof validator>;

type BflUpscaleValidate = CompiledCall<BflUpscaleWire, BflUpscaleResult>["validate"];

export const upscale = {
  category: "upscale",
  provider: "black-forest-labs",
  models: MODELS,
  modelParams: BFL_UPSCALE_MODEL_PARAMS,
  compile(
    input: UpscaleParams,
    ctx: CompileContext<UpscaleParams>,
  ): CompiledCall<BflUpscaleWire, BflUpscaleResult> {
    ctx.from(["input_video"], "source");
    ctx.from(["upscale_factor"], "factor");

    const body: BflUpscaleWire = { model: ctx.model };
    const source = input.source as { url?: string; data?: string } | undefined;
    if (typeof source?.url === "string") {
      body.input_video = source.url;
    } else if (typeof source?.data === "string") {
      // BFL OpenAPI: "base64-encoded mp4 (max 50MB) or an http(s) URL" — raw
      // base64 payload, matching `unified-video.ts` (`start_video`) and
      // `unified-image-edit.ts` (`input_image`).
      body.input_video = base64Payload(source.data);
    }

    if (input.factor !== undefined) body.upscale_factor = input.factor;
    if (input.prompt !== undefined) body.prompt = input.prompt;

    applyExtras(input, BFL_UPSCALE_MODEL_PARAMS, body, ctx);

    return { params: body, validate: validator.safe as BflUpscaleValidate };
  },
} as const satisfies UpscaleAdapterFor<
  typeof BFL_UPSCALE_MODEL_PARAMS,
  BflUpscaleWire,
  BflUpscaleResult
>;
