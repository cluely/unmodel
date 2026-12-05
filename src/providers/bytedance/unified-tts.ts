/**
 * `unmodel/tts` → `bytedance.tts` (`POST /api/v3/contents/generations`, Seed Audio 1.5).
 *
 * Maps the canonical text-to-speech fields onto Seed Audio 1.5's chat-style
 * `content` array and `audio_config`:
 * - `text` → `content: [{ type: "text", text }]`
 * - `outputFormat` → `output_format` (`wav` / `pcm` / `mp3` / `ogg_opus`) +
 *   optional `audio_config.sample_rate`
 * - `speed` → `audio_config.speech_rate` via signed percentage delta (`0.5×–2.0×`
 *   → `[-50, 100]`), rounding and warning when a fractional percent is requested
 * - `voice` and `language` are declared unsupported: Seed Audio 1.5 steers
 *   voice from the text prompt or `reference_audio` items in `content` (via
 *   `providerOptions.bytedance`), and infers synthesis language from the text.
 */

import { applyExtras, resolveAudioFormat, toSpeedPercentDelta } from "../../core/unified/derive";
import type { CompileContext, CompiledCall } from "../../core/unified/types";
import type { TtsAdapterFor, TtsParams } from "../../core/unified/vocabulary/tts";
import { AUDIO_API_SOURCE } from "./constraints";
import { tts as validator, type ArkAudioConfig, type ArkAudioGenerationContent } from "./tts";
import {
  BYTEDANCE_TTS_DELIVERY,
  BYTEDANCE_TTS_MODEL_PARAMS,
  FORMAT,
  MODELS,
} from "./tts-params";

export interface BytedanceTtsWire {
  model: string;
  content: ArkAudioGenerationContent[];
  output_format?: string;
  audio_config?: ArkAudioConfig;
  watermark?: boolean;
  [key: string]: unknown;
}

export type BytedanceTtsResult = ReturnType<typeof validator>;

const SPEED = { min: 0.5, max: 2, source: AUDIO_API_SOURCE };

export const tts = {
  category: "tts",
  provider: "bytedance",
  models: MODELS,
  modelParams: BYTEDANCE_TTS_MODEL_PARAMS,
  delivery: BYTEDANCE_TTS_DELIVERY,
  unsupported: {
    voice:
      "Seed Audio 1.5 has no flat `voice` field — describe the voice in `text` or pass " +
      "`reference_audio` items in `content` via `providerOptions.bytedance`.",
    language:
      "Seed Audio 1.5 infers synthesis language from `text` (`dubbing_config.target_language` " +
      "applies only to video dubbing tasks via `providerOptions.bytedance`).",
  },
  compile(
    input: TtsParams,
    ctx: CompileContext<TtsParams>,
  ): CompiledCall<BytedanceTtsWire, BytedanceTtsResult> {
    const body: BytedanceTtsWire = {
      model: ctx.model,
      content: [{ type: "text", text: input.text }],
    };
    ctx.from(["content", 0, "text"], "text");
    ctx.from(["output_format"], "outputFormat");
    ctx.from(["audio_config", "sample_rate"], "outputFormat");
    ctx.from(["audio_config", "speech_rate"], "speed");

    if (input.outputFormat !== undefined) {
      const format = ctx.take(
        resolveAudioFormat(input.outputFormat, FORMAT, { path: ["outputFormat"], warn: ctx.warn }),
      );
      if (format !== undefined) {
        body.output_format =
          format.codec === "pcm_s16le" ? (format.container === "wav" ? "wav" : "pcm") : format.wire;
        if (format.sampleRate !== undefined) {
          body.audio_config ??= {};
          body.audio_config.sample_rate = format.sampleRate as ArkAudioConfig["sample_rate"];
        }
      }
    }

    if (input.speed !== undefined) {
      const rate = ctx.take(
        toSpeedPercentDelta(input.speed, SPEED, { path: ["speed"], warn: ctx.warn }),
      );
      if (rate !== undefined) {
        body.audio_config ??= {};
        body.audio_config.speech_rate = rate;
      }
    }

    applyExtras(input, BYTEDANCE_TTS_MODEL_PARAMS, body, ctx);

    return { params: body, validate: validator.safe };
  },
} as const satisfies TtsAdapterFor<
  typeof BYTEDANCE_TTS_MODEL_PARAMS,
  BytedanceTtsWire,
  BytedanceTtsResult
>;
