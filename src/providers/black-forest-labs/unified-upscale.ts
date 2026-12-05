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

import { applyExtras, toMediaUri } from "../../core/unified/derive";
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
    const uri = ctx.take(toMediaUri(input.source, { path: ["source"], warn: ctx.warn }));
    if (uri !== undefined) body.input_video = uri;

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
