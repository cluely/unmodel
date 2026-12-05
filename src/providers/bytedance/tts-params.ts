/**
 * The ByteDance tts adapter's **data**: model list, per-model narrowing table,
 * format spec, and delivery spec.
 *
 * Kept import-free of the validator and zod schema so `unmodel/bytedance/values`
 * stays light while publishing the exact same tables the adapter compiles with.
 */

import { EXTRA, type AudioFormatSpec } from "../../core/unified/derive";
import type { TtsDeliverySpec, TtsModelParamTable } from "../../core/unified/vocabulary/tts";
import { AUDIO_API_SOURCE, AUDIO_SAMPLE_RATES } from "./constraints";

/** Every BytePlus ModelArk speech model — the ref union for `bytedance/…`. */
export const MODELS = ["dola-seed-audio-1-5-261128"] as const;

/**
 * `output_format` + `audio_config.sample_rate` on `POST /api/v3/contents/generations`.
 *
 * `pcm_s16le` maps to `"wav"` in a WAV container (the default) and `"pcm"` when
 * requested raw. `opus` maps to `"ogg_opus"` at 48 kHz only.
 */
export const FORMAT: AudioFormatSpec = {
  codecs: { mp3: "mp3", opus: "ogg_opus", pcm_s16le: "pcm" },
  containers: { mp3: ["mp3"], opus: ["ogg"], pcm_s16le: ["wav", "raw"] },
  sampleRates: {
    mp3: AUDIO_SAMPLE_RATES,
    pcm_s16le: AUDIO_SAMPLE_RATES,
    opus: [48000],
  },
  unavailable: ["bitrate"],
  source: AUDIO_API_SOURCE,
};

/** The three codecs `output_format` names, in canonical spelling. */
export const CODECS = ["mp3", "opus", "pcm_s16le"] as const;

export const BYTEDANCE_TTS_MODEL_PARAMS = {
  "dola-seed-audio-1-5-261128": {
    codecs: CODECS,
    extras: {
      watermark: EXTRA as boolean,
    },
  },
} as const satisfies TtsModelParamTable;

/**
 * Synchronous JSON returning downloadable URLs (`content.audios[0].url`, valid
 * for 24h / up to 100 downloads).
 */
export const BYTEDANCE_TTS_DELIVERY = {
  kind: "url",
  path: ["content", "audios", 0, "url"],
} as const satisfies TtsDeliverySpec;
