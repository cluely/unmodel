import { describe, expect, test } from "bun:test";
import { tts, checkTts, contentGenerationsUrl, CONTENT_GENERATIONS_URL } from "./tts";
import { tts as unifiedTts } from "./unified-tts";
import { createTts } from "../../unified/tts";
import { audioModels } from "./models";
import { audioCostUSD } from "./pricing";
import { ARK_AP_SOUTHEAST_BASE_URL, ARK_EU_WEST_BASE_URL } from "./shared";
import { UnmodelValidationError } from "../../core/issues";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";

const safeUnchecked = tts.safe as unknown as (
  params: unknown,
  options?: ValidateOptions,
) => ValidateResult<Record<string, unknown>>;

const MODEL = "dola-seed-audio-1-5-261128" as const;
const TEXT = { type: "text" as const, text: "The lighthouse keeper checked the lamp." };
const REF_AUDIO = {
  type: "audio_url" as const,
  audio_url: { url: "https://example.com/voice.wav" },
  role: "reference_audio" as const,
};
const REF_IMAGE = {
  type: "image_url" as const,
  image_url: { url: "https://example.com/scene.png" },
  role: "reference_image" as const,
};
const REF_VIDEO = {
  type: "video_url" as const,
  video_url: { url: "https://example.com/clip.mp4" },
  role: "reference_video" as const,
};
const DUB_VIDEO = {
  type: "video_url" as const,
  video_url: { url: "https://example.com/talk.mp4" },
  role: "dubbing_video" as const,
};
const SEP_AUDIO = {
  type: "audio_url" as const,
  audio_url: { url: "https://example.com/mix.wav" },
  role: "separate_audio" as const,
};

describe("bytedance.tts wire validation", () => {
  test("validates a minimal text-to-audio request and preserves wire body", () => {
    const v = tts({
      model: MODEL,
      content: [TEXT],
      output_format: "mp3",
      audio_config: { sample_rate: 44100, speech_rate: 10 },
      watermark: false,
    });
    expect(JSON.parse(JSON.stringify(v))).toEqual({
      model: MODEL,
      content: [TEXT],
      output_format: "mp3",
      audio_config: { sample_rate: 44100, speech_rate: 10 },
      watermark: false,
    });
    expect(v.request.url).toBe(`${ARK_AP_SOUTHEAST_BASE_URL}/contents/generations`);
    expect(v.request.url).toBe(CONTENT_GENERATIONS_URL);
    expect(contentGenerationsUrl("eu-west-1")).toBe(`${ARK_EU_WEST_BASE_URL}/contents/generations`);
    expect(v.request.method).toBe("POST");
    expect(v.toSdk("bytedance")).toEqual(JSON.parse(JSON.stringify(v)));
    expect(Object.keys(audioModels)).toContain(MODEL);
  });

  test("validates multimodal reference, separation, and video dubbing tasks", () => {
    expect(tts.safe({ model: MODEL, content: [TEXT, REF_AUDIO, REF_VIDEO], include: ["video_url", "subtitles.srt"] }).ok).toBe(true);
    expect(tts.safe({ model: MODEL, content: [TEXT, REF_IMAGE] }).ok).toBe(true);
    expect(tts.safe({ model: MODEL, content: [{ type: "text", text: "Extract vocals" }, SEP_AUDIO] }).ok).toBe(true);
    expect(
      tts.safe({
        model: MODEL,
        content: [DUB_VIDEO],
        dubbing_config: {
          target_language: "pt-BR",
          dialogue_enhancement: "medium",
          glossaries: [{ source: "ModelArk", target: "ModelArk" }],
        },
        include: ["video_url", "subtitles_source.srt"],
      }).ok,
    ).toBe(true);
  });

  test("rejects combining reference_image with audio or video", () => {
    const r = safeUnchecked({ model: MODEL, content: [TEXT, REF_IMAGE, REF_AUDIO] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.code).toBe("unsupported_capability");
  });

  test("rejects more than 6 reference audio clips", () => {
    const clips = Array.from({ length: 7 }, () => REF_AUDIO);
    const r = safeUnchecked({ model: MODEL, content: [TEXT, ...clips] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.meta).toMatchObject({ count: 7, limit: 6 });
  });

  test("enforces task exclusivity for dubbing and separation", () => {
    const dubWithText = safeUnchecked({
      model: MODEL,
      content: [TEXT, DUB_VIDEO],
      dubbing_config: { target_language: "en" },
    });
    expect(dubWithText.ok).toBe(false);

    const dubWithRate = safeUnchecked({
      model: MODEL,
      content: [DUB_VIDEO],
      audio_config: { speech_rate: 10 },
      dubbing_config: { target_language: "en" },
    });
    expect(dubWithRate.ok).toBe(false);
    if (!dubWithRate.ok) expect(dubWithRate.errors[0]?.path).toEqual(["audio_config", "speech_rate"]);

    const dubMutualExclusive = safeUnchecked({
      model: MODEL,
      content: [DUB_VIDEO],
      dubbing_config: {
        target_language: "en",
        custom_subtitle: { format: "srt", url: "https://example.com/sub.srt" },
        glossaries: [{ source: "foo", target: "bar" }],
      },
    });
    expect(dubMutualExclusive.ok).toBe(false);

    const sepWithInclude = safeUnchecked({
      model: MODEL,
      content: [TEXT, SEP_AUDIO],
      include: ["subtitles.srt"],
    });
    expect(sepWithInclude.ok).toBe(false);
    if (!sepWithInclude.ok) expect(sepWithInclude.errors[0]?.path).toEqual(["include"]);
  });

  test("enforces ogg_opus 48000 Hz sample rate lock", () => {
    expect(
      tts.safe({ model: MODEL, content: [TEXT], output_format: "ogg_opus", audio_config: { sample_rate: 48000 } }).ok,
    ).toBe(true);
    const bad = safeUnchecked({
      model: MODEL,
      content: [TEXT],
      output_format: "ogg_opus",
      audio_config: { sample_rate: 24000 },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]?.meta?.["allowed"]).toEqual([48000]);
  });

  test("warns when text exceeds 10,000 characters instead of refusing", () => {
    const r = tts.safe({ model: MODEL, content: [{ type: "text", text: "a".repeat(10_001) }] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings.map((w) => w.code)).toContain("over_output_limit");
  });

  test("rejects dubbing_config and source subtitles on non-dubbing requests", () => {
    const r = safeUnchecked({
      model: MODEL,
      content: [TEXT],
      dubbing_config: { target_language: "en" },
      include: ["subtitles_source.srt", "video_url"],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const paths = r.errors.map((e) => e.path.join("."));
      expect(paths).toContain("dubbing_config");
      expect(paths).toContain("include.0");
      expect(paths).toContain("include.1");
    }
  });

  test("throwing form raises UnmodelValidationError", () => {
    expect(() =>
      tts({
        model: MODEL,
        content: [TEXT],
        output_format: "ogg_opus",
        audio_config: { sample_rate: 16000 },
      }),
    ).toThrow(UnmodelValidationError);
  });
});

describe("bytedance.checkTts", () => {
  test("computes cost from usage.duration_ms per task", () => {
    const report = checkTts({
      id: "gen-1",
      model: MODEL,
      output_format: "wav",
      content: { audios: [{ url: "https://example.com/out.wav" }] },
      usage: { duration_ms: 60_000, final_duration_ms: 60_000 },
    });
    expect(report.warnings).toEqual([]);
    expect(report.finishReason).toBe("ok");
    expect(report.costUSD).toBeCloseTo(0.15, 10);

    expect(
      checkTts(
        { content: { audios: [{ url: "https://example.com/out.wav" }] }, usage: { duration_ms: 60_000 } },
        { task: "dubbing" },
      ).costUSD,
    ).toBeCloseTo(0.6, 10);
    expect(audioCostUSD(30_000, "referenceWithVideo")).toBeCloseTo(0.45, 10);
    expect(audioCostUSD(60_000, "separation")).toBeCloseTo(0.05, 10);
  });

  test("surfaces in-band errors and missing audio", () => {
    const err = checkTts({ error: { code: "InvalidParameter", message: "bad input" } });
    expect(err.finishReason).toBe("error");
    expect(err.warnings.length).toBeGreaterThan(0);

    const empty = checkTts({ content: { audios: [] }, usage: { duration_ms: 0 } });
    expect(empty.warnings.length).toBe(2);
  });
});

describe("bytedance unified tts adapter", () => {
  const speak = createTts([unifiedTts]);

  test("compiles canonical text, outputFormat, speed, and watermark", () => {
    const r = speak.safe({
      model: `bytedance/${MODEL}`,
      text: "Hello from ModelArk",
      outputFormat: { format: "pcm_s16le", container: "raw", sampleRate: 24000 },
      speed: 1.25,
      watermark: true,
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings).toEqual([]);
      expect(JSON.parse(JSON.stringify(r.params))).toEqual({
        model: MODEL,
        content: [{ type: "text", text: "Hello from ModelArk" }],
        output_format: "pcm",
        audio_config: { sample_rate: 24000, speech_rate: 25 },
        watermark: true,
      });
    }
  });

  test("maps opus shorthand to ogg_opus and refuses voice/language", () => {
    const opus = speak.safe({
      model: `bytedance/${MODEL}`,
      text: "Opus output",
      outputFormat: "opus",
    });
    expect(opus.ok).toBe(true);
    if (opus.ok) expect(opus.params.output_format).toBe("ogg_opus");

    const withVoice = (speak.safe as unknown as (p: unknown) => ValidateResult<unknown>)({
      model: `bytedance/${MODEL}`,
      text: "hi",
      voice: "alloy",
    });
    expect(withVoice.ok).toBe(false);
    if (!withVoice.ok) expect(withVoice.errors[0]?.code).toBe("unsupported_param");
  });
});
