import { describe, expect, test } from "bun:test";
import {
  video,
  videoPriceUSD,
  videoBillingTier,
  videoSynthesisUrl,
  videoTaskUrl,
  DEFAULT_BASE_URL,
  VIDEO_SYNTHESIS_URL,
  VIDEO_MODEL_RULES,
  VIDEO_PRICE_PER_SECOND_USD,
} from "./video";
import { videoModels, VIDEO_MODEL_IDS } from "./models";
import { UnmodelValidationError } from "../../core/issues";
import { video as unifiedVideo } from "../../unified/video";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";

const safeUnchecked = video.safe as unknown as (
  params: unknown,
  options?: ValidateOptions,
) => ValidateResult<Record<string, unknown>>;

const IMAGE = "https://cdn.example/frame.jpg";
const CLIP = "https://cdn.example/clip.mp4";

describe("alibaba.video wire shape", () => {
  test("the whole params object is the JSON body; the route is async", () => {
    const v = video({
      model: "wan2.7-t2v",
      input: { prompt: "A corgi runs on a beach at sunset" },
      parameters: { resolution: "1080P", duration: 5 },
    });
    expect(Object.keys(v)).toEqual(["model", "input", "parameters"]);
    expect(v.request.url).toBe(VIDEO_SYNTHESIS_URL);
    expect(v.request.method).toBe("POST");
    expect(v.request.headers["content-type"]).toBe("application/json");
    // Mandatory: without it DashScope answers "does not support synchronous calls".
    expect(v.request.headers["x-dashscope-async"]).toBe("enable");
  });

  test("URL helpers take a workspace-scoped base; the legacy intl domain is the default", () => {
    expect(videoSynthesisUrl()).toBe(
      `${DEFAULT_BASE_URL}/api/v1/services/aigc/video-generation/video-synthesis`,
    );
    expect(videoSynthesisUrl("https://ws-123.ap-southeast-1.maas.aliyuncs.com/")).toBe(
      "https://ws-123.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis",
    );
    expect(videoTaskUrl("abc-123")).toBe(`${DEFAULT_BASE_URL}/api/v1/tasks/abc-123`);
    expect(videoTaskUrl("t1", "https://ws.eu-central-1.maas.aliyuncs.com")).toBe(
      "https://ws.eu-central-1.maas.aliyuncs.com/api/v1/tasks/t1",
    );
  });

  test("unknown params warn but pass through", () => {
    const r = safeUnchecked({
      model: "wan2.7-t2v",
      input: { prompt: "hi" },
      template: "flying",
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings.map((w) => w.code)).toEqual(["unknown_param"]);
  });
});

describe("alibaba.video model gate", () => {
  test("every catalogued video model has a rule row and is in the enum", () => {
    expect([...VIDEO_MODEL_IDS].sort()).toEqual(Object.keys(videoModels).sort());
    expect(Object.keys(VIDEO_MODEL_RULES).sort()).toEqual(Object.keys(videoModels).sort());
  });

  test("an undocumented model is invalid_enum_value plus unknown_model", () => {
    const r = video.safe({ model: "wan9.9-t2v", input: { prompt: "hi" } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.map((e) => e.code)).toEqual(["invalid_enum_value"]);
      expect(r.errors[0]?.path).toEqual(["model"]);
      expect(r.warnings.map((w) => w.code)).toEqual(["unknown_model"]);
    }
  });
});

describe("alibaba.video input rules", () => {
  test("text-to-video requires a prompt", () => {
    const r = video.safe({ model: "happyhorse-1.1-t2v", input: {} });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.path).toEqual(["input", "prompt"]);
  });

  test("prompt over the per-model cap is over_output_limit (wan2.2 caps at 800)", () => {
    const r = video.safe({
      model: "wan2.2-t2v-plus",
      input: { prompt: "x".repeat(801) },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]?.code).toBe("over_output_limit");
      expect(r.errors[0]?.meta?.limitCharacters).toBe(800);
    }
    expect(
      video.safe({ model: "wan2.2-t2v-plus", input: { prompt: "x".repeat(800) } }).ok,
    ).toBe(true);
  });

  test("negative_prompt is a wan field; HappyHorse rejects it", () => {
    expect(
      video.safe({
        model: "wan2.7-t2v",
        input: { prompt: "hi", negative_prompt: "blurry" },
      }).ok,
    ).toBe(true);
    const r = video.safe({
      model: "happyhorse-1.1-t2v",
      input: { prompt: "hi", negative_prompt: "blurry" },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.path).toEqual(["input", "negative_prompt"]);
  });

  test("audio_url is wan2.7/2.6/2.5 t2v only", () => {
    expect(
      video.safe({
        model: "wan2.6-t2v",
        input: { prompt: "hi", audio_url: "https://cdn.example/song.mp3" },
      }).ok,
    ).toBe(true);
    const r = video.safe({
      model: "wan2.2-t2v-plus",
      input: { prompt: "hi", audio_url: "https://cdn.example/song.mp3" },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.path).toEqual(["input", "audio_url"]);
  });

  test("media on a pure text-to-video model is unsupported_param", () => {
    const r = video.safe({
      model: "wan2.7-t2v",
      input: { prompt: "hi", media: [{ type: "first_frame", url: IMAGE }] },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.path).toEqual(["input", "media"]);
  });

  test("HappyHorse i2v requires media and may omit the prompt", () => {
    const missing = video.safe({ model: "happyhorse-1.1-i2v", input: { prompt: "hi" } });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]?.path).toEqual(["input", "media"]);
    expect(
      video.safe({
        model: "happyhorse-1.1-i2v",
        input: { media: [{ type: "first_frame", url: IMAGE }] },
      }).ok,
    ).toBe(true);
  });

  test("HappyHorse r2v takes 1–9 reference images, and only reference images", () => {
    const refs = (n: number) =>
      Array.from({ length: n }, () => ({ type: "reference_image" as const, url: IMAGE }));
    expect(
      video.safe({ model: "happyhorse-1.1-r2v", input: { prompt: "hi", media: refs(9) } }).ok,
    ).toBe(true);
    const tooMany = video.safe({
      model: "happyhorse-1.1-r2v",
      input: { prompt: "hi", media: refs(10) },
    });
    expect(tooMany.ok).toBe(false);

    const wrongType = video.safe({
      model: "happyhorse-1.1-r2v",
      input: { prompt: "hi", media: [{ type: "first_frame", url: IMAGE }] },
    });
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) {
      expect(wrongType.errors[0]?.path).toEqual(["input", "media", 0, "type"]);
    }
  });

  test("video-edit takes exactly one video plus up to 5 reference images", () => {
    expect(
      video.safe({
        model: "happyhorse-1.0-video-edit",
        input: {
          prompt: "make it snow",
          media: [
            { type: "video", url: CLIP },
            { type: "reference_image", url: IMAGE },
          ],
        },
      }).ok,
    ).toBe(true);
    const noVideo = video.safe({
      model: "happyhorse-1.0-video-edit",
      input: { prompt: "make it snow", media: [{ type: "reference_image", url: IMAGE }] },
    });
    expect(noVideo.ok).toBe(false);
  });

  test("wan2.7-i2v needs a first_frame or first_clip; driving_audio pairs with first_frame", () => {
    expect(
      video.safe({
        model: "wan2.7-i2v-2026-04-25",
        input: { media: [{ type: "first_frame", url: IMAGE }] },
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "wan2.7-i2v-2026-04-25",
        input: { media: [{ type: "first_clip", url: CLIP }] },
      }).ok,
    ).toBe(true);
    const lastOnly = video.safe({
      model: "wan2.7-i2v-2026-04-25",
      input: { media: [{ type: "last_frame", url: IMAGE }] },
    });
    expect(lastOnly.ok).toBe(false);
    const clipWithAudio = video.safe({
      model: "wan2.7-i2v-2026-04-25",
      input: {
        media: [
          { type: "first_clip", url: CLIP },
          { type: "driving_audio", url: "https://cdn.example/voice.mp3" },
        ],
      },
    });
    expect(clipWithAudio.ok).toBe(false);
  });

  test("wan3.0-video takes prompt OR media, and caps reference images at 10", () => {
    expect(video.safe({ model: "wan3.0-video", input: { prompt: "hi" } }).ok).toBe(true);
    expect(
      video.safe({
        model: "wan3.0-video",
        input: { media: [{ type: "first_frame", url: IMAGE }] },
      }).ok,
    ).toBe(true);
    const neither = video.safe({ model: "wan3.0-video", input: {} });
    expect(neither.ok).toBe(false);

    const refs = Array.from({ length: 11 }, () => ({
      type: "reference_image" as const,
      url: IMAGE,
    }));
    expect(video.safe({ model: "wan3.0-video", input: { media: refs } }).ok).toBe(false);
  });

  test("wan3.0-video-prime takes the wan3.0 surface: prompt OR media, smart duration, audio flag", () => {
    expect(video.safe({ model: "wan3.0-video-prime", input: { prompt: "hi" } }).ok).toBe(true);
    expect(
      video.safe({
        model: "wan3.0-video-prime",
        input: { media: [{ type: "reference_video", url: CLIP }] },
        parameters: { resolution: "480P", duration: -1, audio: false },
      }).ok,
    ).toBe(true);
    const neither = video.safe({ model: "wan3.0-video-prime", input: {} });
    expect(neither.ok).toBe(false);
    if (!neither.ok) expect(neither.errors[0]?.path).toEqual(["input"]);
  });

  test("wan2.7-r2v needs a reference image or video; a first_frame alone is refused", () => {
    expect(
      video.safe({
        model: "wan2.7-r2v",
        input: {
          prompt: "Image 1 waves at the camera",
          media: [
            { type: "reference_image", url: IMAGE, reference_voice: "https://cdn.example/v.mp3" },
            { type: "first_frame", url: IMAGE },
          ],
        },
        parameters: { resolution: "720P", ratio: "9:16", prompt_extend: false },
      }).ok,
    ).toBe(true);
    const frameOnly = video.safe({
      model: "wan2.7-r2v",
      input: { prompt: "hi", media: [{ type: "first_frame", url: IMAGE }] },
    });
    expect(frameOnly.ok).toBe(false);
    if (!frameOnly.ok) {
      expect(frameOnly.errors[0]?.code).toBe("invalid_shape");
      expect(frameOnly.errors[0]?.path).toEqual(["input", "media"]);
    }
    // The route documents no `last_frame`.
    const lastFrame = video.safe({
      model: "wan2.7-r2v-2026-06-12",
      input: {
        prompt: "hi",
        media: [
          { type: "reference_image", url: IMAGE },
          { type: "last_frame", url: IMAGE },
        ],
      },
    });
    expect(lastFrame.ok).toBe(false);
    if (!lastFrame.ok) expect(lastFrame.errors[0]?.path).toEqual(["input", "media", 1, "type"]);
  });

  test("reference_voice rides a wan2.7-r2v reference_image / reference_video entry only", () => {
    const VOICE = "https://cdn.example/v.mp3";
    expect(
      video.safe({
        model: "wan2.7-r2v",
        input: {
          prompt: "Video 1 sings",
          media: [{ type: "reference_video", url: CLIP, reference_voice: VOICE }],
        },
      }).ok,
    ).toBe(true);
    const onFrame = video.safe({
      model: "wan2.7-r2v",
      input: {
        prompt: "hi",
        media: [
          { type: "reference_image", url: IMAGE },
          { type: "first_frame", url: IMAGE, reference_voice: VOICE },
        ],
      },
    });
    expect(onFrame.ok).toBe(false);
    if (!onFrame.ok) {
      expect(onFrame.errors[0]?.code).toBe("unsupported_param");
      expect(onFrame.errors[0]?.path).toEqual(["input", "media", 1, "reference_voice"]);
    }
    for (const model of ["wan3.0-video", "happyhorse-1.0-r2v"] as const) {
      const r = video.safe({
        model,
        input: {
          prompt: "hi",
          media: [{ type: "reference_image", url: IMAGE, reference_voice: VOICE }],
        },
      });
      expect(r.ok, model).toBe(false);
      if (!r.ok) {
        expect(r.errors[0]?.code, model).toBe("unsupported_param");
        expect(r.errors[0]?.path, model).toEqual(["input", "media", 0, "reference_voice"]);
      }
    }
  });

  test("HappyWan takes prompt OR media: frames or references, never both", () => {
    for (const model of ["happywan", "happywan-prime"]) {
      expect(video.safe({ model, input: { prompt: "hi" } }).ok, model).toBe(true);
      const neither = video.safe({ model, input: {} });
      expect(neither.ok, model).toBe(false);
      if (!neither.ok) expect(neither.errors[0]?.path).toEqual(["input"]);
      expect(
        video.safe({
          model,
          input: {
            media: [
              { type: "first_frame", url: IMAGE },
              { type: "last_frame", url: IMAGE },
            ],
          },
        }).ok,
        model,
      ).toBe(true);
      // References combine freely.
      expect(
        video.safe({
          model,
          input: {
            prompt: "Image 1 sings Audio 1 in Video 1's room",
            media: [
              { type: "reference_image", url: IMAGE },
              { type: "reference_video", url: CLIP },
              { type: "reference_audio", url: "https://cdn.example/a.mp3" },
            ],
          },
        }).ok,
        model,
      ).toBe(true);
      for (const type of ["reference_image", "reference_video", "reference_audio"] as const) {
        const mixed = video.safe({
          model,
          input: {
            media: [
              { type: "first_frame", url: IMAGE },
              { type, url: CLIP },
            ],
          },
        });
        expect(mixed.ok, `${model} first_frame + ${type}`).toBe(false);
        if (!mixed.ok) {
          expect(mixed.errors.map((e) => e.code)).toEqual(["invalid_shape"]);
          expect(mixed.errors[0]?.path).toEqual(["input", "media"]);
        }
      }
    }
  });

  test("HappyWan caps: 50 reference images, 10 clips, 10 audio; no file/link, negative_prompt or audio_url", () => {
    const of = (type: string, n: number) => Array.from({ length: n }, () => ({ type, url: IMAGE }));
    const ok = (input: Record<string, unknown>) => safeUnchecked({ model: "happywan", input }).ok;
    expect(ok({ media: of("reference_image", 50) })).toBe(true);
    expect(ok({ media: of("reference_image", 51) })).toBe(false);
    expect(ok({ media: [...of("reference_video", 10), ...of("reference_audio", 10)] })).toBe(true);
    expect(ok({ media: of("reference_video", 11) })).toBe(false);
    expect(ok({ media: of("reference_audio", 11) })).toBe(false);
    expect(ok({ media: of("first_frame", 2) })).toBe(false);
    // wan3.0 types HappyWan does not document.
    for (const type of ["file", "link"]) {
      const r = safeUnchecked({ model: "happywan", input: { media: [{ type, url: IMAGE }] } });
      expect(r.ok, type).toBe(false);
      if (!r.ok) expect(r.errors[0]?.path).toEqual(["input", "media", 0, "type"]);
    }
    expect(ok({ prompt: "hi", negative_prompt: "blurry" })).toBe(false);
    expect(ok({ prompt: "hi", audio_url: "https://cdn.example/a.mp3" })).toBe(false);
  });

  test("a HappyWan prompt over 25,000 characters warns: the excess is truncated, not refused", () => {
    expect(video.safe({ model: "happywan", input: { prompt: "x".repeat(25000) } }).warnings).toEqual(
      [],
    );
    const r = video.safe({ model: "happywan-prime", input: { prompt: "x".repeat(25001) } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings.map((w) => w.code)).toEqual(["over_output_limit"]);
      expect(r.warnings[0]?.meta?.truncated).toBe(true);
      expect(r.warnings[0]?.meta?.limitCharacters).toBe(25000);
    }
  });

  test("wan2.7-r2v caps reference images + reference videos at 5 combined", () => {
    const media = [
      ...Array.from({ length: 3 }, () => ({ type: "reference_image" as const, url: IMAGE })),
      ...Array.from({ length: 2 }, () => ({ type: "reference_video" as const, url: CLIP })),
    ];
    expect(video.safe({ model: "wan2.7-r2v", input: { prompt: "hi", media } }).ok).toBe(true);
    const six = video.safe({
      model: "wan2.7-r2v",
      input: { prompt: "hi", media: [...media, { type: "reference_image", url: IMAGE }] },
    });
    expect(six.ok).toBe(false);
    if (!six.ok) {
      expect(six.errors.map((e) => e.code)).toEqual(["invalid_shape"]);
      expect(six.errors[0]?.meta?.count).toBe(6);
    }
  });
});

describe("alibaba.video parameters rules", () => {
  test("legacy models take `size`, tier models take `resolution` — never both spellings", () => {
    const sizeOnTier = video.safe({
      model: "wan2.7-t2v",
      input: { prompt: "hi" },
      parameters: { size: "1920*1080" },
    });
    expect(sizeOnTier.ok).toBe(false);
    if (!sizeOnTier.ok) expect(sizeOnTier.errors[0]?.path).toEqual(["parameters", "size"]);

    const resolutionOnLegacy = video.safe({
      model: "wan2.6-t2v",
      input: { prompt: "hi" },
      parameters: { resolution: "1080P" },
    });
    expect(resolutionOnLegacy.ok).toBe(false);
    if (!resolutionOnLegacy.ok) {
      expect(resolutionOnLegacy.errors[0]?.path).toEqual(["parameters", "resolution"]);
    }
  });

  test("size values are the documented per-model lists", () => {
    expect(
      video.safe({
        model: "wan2.6-t2v",
        input: { prompt: "hi" },
        parameters: { size: "1280*720" },
      }).ok,
    ).toBe(true);
    // 480p sizes exist on wan2.5 but not wan2.6.
    const r = video.safe({
      model: "wan2.6-t2v",
      input: { prompt: "hi" },
      parameters: { size: "832*480" },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.code).toBe("invalid_enum_value");
    expect(
      video.safe({
        model: "wan2.5-t2v-preview",
        input: { prompt: "hi" },
        parameters: { size: "832*480" },
      }).ok,
    ).toBe(true);
  });

  test("480P is a wan3.0 / HappyHorse 1.1 tier; wan2.7 and HappyHorse 1.0 refuse it", () => {
    for (const model of ["wan2.7-t2v", "happyhorse-1.0-t2v"]) {
      const r = video.safe({ model, input: { prompt: "hi" }, parameters: { resolution: "480P" } });
      expect(r.ok, model).toBe(false);
      if (!r.ok) expect(r.errors[0]?.path).toEqual(["parameters", "resolution"]);
    }
    expect(
      video.safe({
        model: "wan3.0-video",
        input: { prompt: "hi" },
        parameters: { resolution: "480P" },
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "happyhorse-1.1-t2v",
        input: { prompt: "hi" },
        parameters: { resolution: "480P" },
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "happyhorse-1.1-i2v",
        input: { media: [{ type: "first_frame", url: IMAGE }] },
        parameters: { resolution: "480P" },
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "happyhorse-1.1-r2v",
        input: { prompt: "hi", media: [{ type: "reference_image", url: IMAGE }] },
        parameters: { resolution: "480P" },
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "happyhorse-1.0-r2v",
        input: { prompt: "hi", media: [{ type: "reference_image", url: IMAGE }] },
        parameters: { resolution: "480P" },
      }).ok,
    ).toBe(false);
  });

  test("ratio is refused where the frame follows the input", () => {
    const r = video.safe({
      model: "wan2.7-i2v-2026-04-25",
      input: { media: [{ type: "first_frame", url: IMAGE }] },
      parameters: { ratio: "16:9" },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.path).toEqual(["parameters", "ratio"]);
    // The HappyHorse t2v ratio enum is wider than wan's.
    expect(
      video.safe({
        model: "happyhorse-1.1-t2v",
        input: { prompt: "hi" },
        parameters: { ratio: "21:9" },
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "wan2.7-t2v",
        input: { prompt: "hi" },
        parameters: { ratio: "21:9" },
      }).ok,
    ).toBe(false);
    // wan3.0 documents 21:9 beside "adaptive"; 9:21 is not on its list.
    for (const model of ["wan3.0-video", "wan3.0-video-prime"]) {
      expect(
        video.safe({ model, input: { prompt: "hi" }, parameters: { ratio: "21:9" } }).ok,
        model,
      ).toBe(true);
      expect(
        video.safe({ model, input: { prompt: "hi" }, parameters: { ratio: "9:21" } }).ok,
        model,
      ).toBe(false);
    }
  });

  test("durations follow each model's documented values", () => {
    // wan2.6-t2v: 2–15; wan2.6-t2v-us: 5 or 10; wan2.2: fixed 5.
    expect(
      video.safe({ model: "wan2.6-t2v", input: { prompt: "hi" }, parameters: { duration: 15 } })
        .ok,
    ).toBe(true);
    expect(
      video.safe({ model: "wan2.6-t2v", input: { prompt: "hi" }, parameters: { duration: 20 } })
        .ok,
    ).toBe(false);
    expect(
      video.safe({
        model: "wan2.6-t2v-us",
        input: { prompt: "hi" },
        parameters: { duration: 7 },
      }).ok,
    ).toBe(false);
    expect(
      video.safe({
        model: "wan2.2-t2v-plus",
        input: { prompt: "hi" },
        parameters: { duration: 10 },
      }).ok,
    ).toBe(false);
    // wan3.0: 2–30, and -1 is smart-duration mode.
    expect(
      video.safe({ model: "wan3.0-video", input: { prompt: "hi" }, parameters: { duration: 30 } })
        .ok,
    ).toBe(true);
    expect(
      video.safe({ model: "wan3.0-video", input: { prompt: "hi" }, parameters: { duration: -1 } })
        .ok,
    ).toBe(true);
    expect(
      video.safe({ model: "wan3.0-video", input: { prompt: "hi" }, parameters: { duration: 31 } })
        .ok,
    ).toBe(false);
    // wan2.7-r2v: 2–15 without a reference video, 2–10 with one.
    const r2v = (media: Array<{ type: "reference_image" | "reference_video"; url: string }>) =>
      video.safe({ model: "wan2.7-r2v", input: { prompt: "hi", media }, parameters: { duration: 12 } });
    expect(r2v([{ type: "reference_image", url: IMAGE }]).ok).toBe(true);
    const withClip = r2v([{ type: "reference_video", url: CLIP }]);
    expect(withClip.ok).toBe(false);
    if (!withClip.ok) {
      expect(withClip.errors[0]?.path).toEqual(["parameters", "duration"]);
      expect(withClip.errors[0]?.meta?.allowed).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    }
    // video-edit has no duration param at all.
    expect(
      video.safe({
        model: "happyhorse-1.0-video-edit",
        input: { prompt: "hi", media: [{ type: "video", url: CLIP }] },
        parameters: { duration: 5 },
      }).ok,
    ).toBe(false);
  });

  test("protocol-specific parameters are gated per model", () => {
    const cases = [
      { model: "wan2.7-t2v", parameters: { shot_type: "single" as const } },
      { model: "wan2.7-t2v", parameters: { audio: true } },
      { model: "wan2.7-t2v", parameters: { audio_setting: "auto" as const } },
      { model: "happyhorse-1.1-t2v", parameters: { prompt_extend: true } },
    ];
    for (const { model, parameters } of cases) {
      const r = video.safe({ model, input: { prompt: "hi" }, parameters });
      expect(r.ok, `${Object.keys(parameters)[0]} should be refused on ${model}`).toBe(false);
      if (!r.ok) expect(r.errors[0]?.code).toBe("unsupported_param");
    }
    expect(
      video.safe({
        model: "wan2.6-t2v",
        input: { prompt: "hi" },
        parameters: { shot_type: "multi", prompt_extend: true },
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "wan3.0-video",
        input: { prompt: "hi" },
        parameters: { audio: false, ratio: "adaptive" },
      }).ok,
    ).toBe(true);
  });

  test("HappyWan: duration 2–45 or -1, the wan3 ratio list, and three parameters of its own", () => {
    const ok = (model: string, parameters: Record<string, unknown>) =>
      safeUnchecked({ model, input: { prompt: "hi" }, parameters }).ok;
    for (const model of ["happywan", "happywan-prime"]) {
      expect(ok(model, { duration: 45, resolution: "480P", ratio: "21:9" }), model).toBe(true);
      expect(ok(model, { duration: 2 }), model).toBe(true);
      expect(ok(model, { duration: -1, ratio: "adaptive" }), model).toBe(true);
      expect(ok(model, { duration: 46 }), model).toBe(false);
      expect(ok(model, { duration: 1 }), model).toBe(false);
      expect(ok(model, { ratio: "9:21" }), model).toBe(false);
      expect(
        ok(model, { audio: false, watermark: true, return_last_frame: true, output_format: "mov" }),
        model,
      ).toBe(true);
      expect(ok(model, { output_format: "webm" }), model).toBe(false);
      const extend = safeUnchecked({ model, input: { prompt: "hi" }, parameters: { prompt_extend: true } });
      expect(extend.ok, model).toBe(false);
      if (!extend.ok) expect(extend.errors[0]?.code).toBe("unsupported_param");
    }
    for (const field of ["reference_task_type", "return_last_frame", "output_format"] as const) {
      const value = { reference_task_type: "auto", return_last_frame: true, output_format: "mp4" }[field];
      const r = safeUnchecked({
        model: "wan3.0-video",
        input: { prompt: "hi" },
        parameters: { [field]: value },
      });
      expect(r.ok, field).toBe(false);
      if (!r.ok) {
        expect(r.errors[0]?.code, field).toBe("unsupported_param");
        expect(r.errors[0]?.path, field).toEqual(["parameters", field]);
      }
    }
  });

  test("HappyWan reference_task_type: edit/extend need a reference video and an adaptive ratio", () => {
    const run = (
      media: Array<{ type: string; url: string }> | undefined,
      parameters: Record<string, unknown>,
    ) => safeUnchecked({ model: "happywan", input: { prompt: "hi", media }, parameters });
    const clip = { type: "reference_video", url: CLIP };

    expect(run([clip], { reference_task_type: "edit", duration: -1, ratio: "adaptive" }).ok).toBe(true);
    const editNoClip = run([{ type: "reference_image", url: IMAGE }], { reference_task_type: "edit" });
    expect(editNoClip.ok).toBe(false);
    if (!editNoClip.ok) {
      expect(editNoClip.errors[0]?.path).toEqual(["parameters", "reference_task_type"]);
    }
    const editDuration = run([clip], { reference_task_type: "edit", duration: 10 });
    expect(editDuration.ok).toBe(false);
    if (!editDuration.ok) {
      expect(editDuration.errors[0]?.path).toEqual(["parameters", "duration"]);
      expect(editDuration.errors[0]?.meta?.allowed).toEqual([-1]);
    }

    // Extend pairs a clip with reference images and audio (the page's own
    // media-combinations table) and takes an explicit duration.
    expect(
      run(
        [clip, { type: "reference_image", url: IMAGE }, { type: "reference_audio", url: "https://cdn.example/a.mp3" }],
        { reference_task_type: "extend", duration: 10 },
      ).ok,
    ).toBe(true);
    for (const taskType of ["edit", "extend"]) {
      const r = run([clip], { reference_task_type: taskType, ratio: "16:9" });
      expect(r.ok, taskType).toBe(false);
      if (!r.ok) expect(r.errors[0]?.path, taskType).toEqual(["parameters", "ratio"]);
    }

    // "For text-to-video and image-to-video tasks, reference_task_type must be auto."
    expect(run(undefined, { reference_task_type: "auto" }).ok).toBe(true);
    expect(run(undefined, { reference_task_type: "reference" }).ok).toBe(false);
    expect(run([{ type: "first_frame", url: IMAGE }], { reference_task_type: "reference" }).ok).toBe(
      false,
    );
    expect(
      run([{ type: "reference_audio", url: "https://cdn.example/a.mp3" }], {
        reference_task_type: "reference",
        ratio: "16:9",
        duration: 20,
      }).ok,
    ).toBe(true);
  });

  test("seed outside [0, 2147483647] is invalid_shape", () => {
    const r = safeUnchecked({
      model: "wan2.7-t2v",
      input: { prompt: "hi" },
      parameters: { seed: -1 },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.code).toBe("invalid_shape");
  });
});

describe("alibaba.video pricing (Singapore USD tables, 2026-08-24)", () => {
  test("per-second rates times duration, at the requested tier", () => {
    expect(videoPriceUSD("wan2.7-t2v", { resolution: "720P", duration: 10 })).toBeCloseTo(1, 10);
    // Defaults: 1080P at 5 seconds.
    expect(videoPriceUSD("wan2.7-t2v")).toBeCloseTo(0.75, 10);
    // Legacy sizes bill by their tier.
    expect(
      videoPriceUSD("wan2.5-t2v-preview", { size: "832*480", duration: 5 }),
    ).toBeCloseTo(0.25, 10);
    expect(videoBillingTier("wan2.5-t2v-preview", { size: "832*480" })).toBe("480P");
    // wan2.1-turbo's default size is 1280*720 → the 720P rate.
    expect(videoPriceUSD("wan2.1-t2v-turbo")).toBeCloseTo(0.18, 10);
    expect(videoPriceUSD("happyhorse-1.1-t2v")).toBeCloseTo(0.9, 10);
    expect(videoPriceUSD("happyhorse-1.0-t2v", { resolution: "720P" })).toBeCloseTo(0.7, 10);
    // wan3.0-video-prime: $0.28/s at 1080P (default), $0.068/s at 480P.
    expect(videoPriceUSD("wan3.0-video-prime")).toBeCloseTo(1.4, 10);
    expect(videoPriceUSD("wan3.0-video-prime", { resolution: "480P", duration: 10 })).toBeCloseTo(
      0.68,
      10,
    );
    // wan2.7-r2v: the wan2.7 table ($0.10 720P / $0.15 1080P).
    expect(videoPriceUSD("wan2.7-r2v")).toBeCloseTo(0.75, 10);
    expect(
      videoPriceUSD("wan2.7-r2v-2026-06-12", { resolution: "720P", duration: 10 }),
    ).toBeCloseTo(1, 10);
    // wan3.0-video at its list rates: $0.2/s 1080P (default), $0.05/s 480P.
    expect(videoPriceUSD("wan3.0-video")).toBeCloseTo(1, 10);
    expect(videoPriceUSD("wan3.0-video", { resolution: "480P", duration: 10 })).toBeCloseTo(0.5, 10);
    // HappyHorse 1.1 prices 480P at $0.07/s.
    expect(videoPriceUSD("happyhorse-1.1-i2v", { resolution: "480P" })).toBeCloseTo(0.35, 10);
    // Bills input+output duration the request does not carry → no estimate.
    expect(videoPriceUSD("happyhorse-1.0-video-edit")).toBeUndefined();
    // Smart duration prices at run time.
    expect(videoPriceUSD("wan3.0-video", { duration: -1 })).toBeUndefined();
  });

  test("every priced model resolves a rate for each of its documented tiers", () => {
    for (const [model, tiers] of Object.entries(VIDEO_PRICE_PER_SECOND_USD)) {
      for (const rate of Object.values(tiers)) {
        expect(rate, `${model} rate`).toBeGreaterThan(0);
      }
      expect(Object.keys(videoModels)).toContain(model);
    }
  });

  test("the estimate flows into maxCostUSD", () => {
    const r = video.safe(
      {
        model: "happyhorse-1.1-t2v",
        input: { prompt: "hi" },
        parameters: { resolution: "1080P", duration: 15 },
      },
      { maxCostUSD: 1 },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.code === "over_budget")).toBe(true);

    const priced = video.safe({
      model: "wan2.7-t2v",
      input: { prompt: "hi" },
      parameters: { resolution: "720P", duration: 8 },
    });
    expect(priced.ok).toBe(true);
    if (priced.ok) expect(priced.estimate.costUSD).toBeCloseTo(0.8, 10);
  });

  test("the catalog rate is the default configuration's per-second price", () => {
    expect(videoModels["wan2.7-t2v"].cost?.perVideoSecond).toBeCloseTo(0.15, 10);
    expect(videoModels["happyhorse-1.0-t2v"].cost?.perVideoSecond).toBeCloseTo(0.24, 10);
    expect(videoModels["wan3.0-video-prime"].cost?.perVideoSecond).toBeCloseTo(0.28, 10);
    expect(videoModels["wan2.7-r2v"].cost?.perVideoSecond).toBeCloseTo(0.15, 10);
    expect(videoModels["wan3.0-video"].cost?.perVideoSecond).toBeCloseTo(0.2, 10);
    expect(videoModels.happywan.cost?.perVideoSecond).toBeCloseTo(0.2, 10);
    expect(videoModels["happywan-prime"].cost?.perVideoSecond).toBeCloseTo(0.28, 10);
  });

  test("every catalogued video model produces an estimate unless its bill depends on the input", () => {
    for (const model of Object.keys(videoModels)) {
      if (model === "happyhorse-1.0-video-edit") continue;
      // Smart duration (-1) is HappyWan's default; an explicit length prices.
      const parameters = VIDEO_MODEL_RULES[model]?.defaultDuration === -1 ? { duration: 5 } : {};
      expect(videoPriceUSD(model, parameters), model).toBeGreaterThan(0);
    }
  });

  test("HappyWan prices an explicit duration at the output rate, and nothing it cannot know", () => {
    // 1080P (default) output: $0.2/s standard, $0.28/s prime.
    expect(videoPriceUSD("happywan", { duration: 10 })).toBeCloseTo(2, 10);
    expect(videoPriceUSD("happywan-prime", { duration: 10 })).toBeCloseTo(2.8, 10);
    expect(videoPriceUSD("happywan", { resolution: "480P", duration: 10 })).toBeCloseTo(0.5, 10);
    expect(videoPriceUSD("happywan-prime", { resolution: "720P", duration: 5 })).toBeCloseTo(0.7, 10);
    // The default is smart duration: the length is decided at run time.
    expect(videoPriceUSD("happywan")).toBeUndefined();
    expect(videoPriceUSD("happywan", { duration: -1 })).toBeUndefined();
    // Reference images and audio are not billed; an input video is.
    expect(
      videoPriceUSD("happywan", { duration: 10 }, { media: [{ type: "reference_image", url: IMAGE }] }),
    ).toBeCloseTo(2, 10);
    expect(
      videoPriceUSD("happywan", { duration: 10 }, { media: [{ type: "reference_video", url: CLIP }] }),
    ).toBeUndefined();

    const withClip = video.safe({
      model: "happywan-prime",
      input: { prompt: "Video 1, extended", media: [{ type: "reference_video", url: CLIP }] },
      parameters: { duration: 10, reference_task_type: "extend" },
    });
    expect(withClip.ok).toBe(true);
    if (withClip.ok) expect(withClip.estimate.costUSD).toBeUndefined();
    const textOnly = video.safe({
      model: "happywan-prime",
      input: { prompt: "hi" },
      parameters: { duration: 10, resolution: "480P" },
    });
    expect(textOnly.ok).toBe(true);
    if (textOnly.ok) expect(textOnly.estimate.costUSD).toBeCloseTo(0.68, 10);
  });

  test("the throwing form throws UnmodelValidationError", () => {
    const throwing = video as unknown as (params: unknown) => unknown;
    let caught: unknown;
    try {
      throwing({ model: "happyhorse-1.1-i2v", input: { prompt: "hi" } });
    } catch (error) {
      caught = error;
    }
    expect(UnmodelValidationError.isInstance(caught)).toBe(true);
  });
});

describe("alibaba.video catalog", () => {
  test("video rows are video-shaped non-token models", () => {
    for (const info of Object.values(videoModels)) {
      expect(info.limit.context).toBe(0);
      expect(info.modalities.output).toEqual(["video"]);
    }
  });
});

describe("alibaba video through unmodel/video", () => {
  test("wan3.0-video-prime serves the wan3.0 routes; a video lands as reference_video", () => {
    const r = unifiedVideo.safe({
      model: "alibaba/wan3.0-video-prime",
      prompt: "hi",
      video: { url: CLIP },
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.params.input.media).toEqual([{ type: "reference_video", url: CLIP }]);
  });

  test("wan3.0 compiles aspectRatio 21:9 and HappyHorse 1.1 compiles 480p", () => {
    const wide = unifiedVideo.safe({ model: "alibaba/wan3.0-video", prompt: "hi", aspectRatio: "21:9" });
    expect(wide.ok).toBe(true);
    if (wide.ok) expect(wide.params.parameters).toEqual({ ratio: "21:9" });
    const low = unifiedVideo.safe({ model: "alibaba/happyhorse-1.1-t2v", prompt: "hi", resolution: "480p" });
    expect(low.ok).toBe(true);
    if (low.ok) expect(low.params.parameters).toEqual({ resolution: "480P" });
  });

  test("wan2.7-r2v compiles references and a video to reference media; a plain image is refused", () => {
    const r = unifiedVideo.safe({
      model: "alibaba/wan2.7-r2v",
      prompt: "Image 1 dances",
      image: [{ url: IMAGE, role: "reference" }],
      video: { url: CLIP },
      resolution: "720p",
      aspectRatio: "9:16",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.params.input.media).toEqual([
        { type: "reference_image", url: IMAGE },
        { type: "reference_video", url: CLIP },
      ]);
      expect(r.params.parameters).toEqual({ resolution: "720P", ratio: "9:16" });
    }
    const imageOnly = unifiedVideo.safe({
      model: "alibaba/wan2.7-r2v",
      prompt: "hi",
      image: { url: IMAGE },
    });
    expect(imageOnly.ok).toBe(false);
    if (!imageOnly.ok) expect(imageOnly.errors[0]?.code).toBe("unsupported_capability");
  });

  test("happywan serves every route; a video is a reference clip and its extras nest under parameters", () => {
    const r = unifiedVideo.safe({
      model: "alibaba/happywan",
      prompt: "Extend Video 1 by ten seconds",
      video: { url: CLIP },
      duration: 10,
      reference_task_type: "extend",
      return_last_frame: true,
      output_format: "mov",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.params.input.media).toEqual([{ type: "reference_video", url: CLIP }]);
      expect(r.params.parameters).toEqual({
        duration: 10,
        reference_task_type: "extend",
        return_last_frame: true,
        output_format: "mov",
      });
      expect(r.estimate.costUSD).toBeUndefined();
    }

    const frame = unifiedVideo.safe({
      model: "alibaba/happywan-prime",
      image: { url: IMAGE },
      resolution: "720p",
      aspectRatio: "21:9",
      duration: 45,
    });
    expect(frame.ok).toBe(true);
    if (frame.ok) {
      expect(frame.params.input.media).toEqual([{ type: "first_frame", url: IMAGE }]);
      expect(frame.params.parameters).toEqual({ duration: 45, resolution: "720P", ratio: "21:9" });
      expect(frame.estimate.costUSD).toBeCloseTo(6.3, 10);
    }

    const negative = unifiedVideo.safe({
      model: "alibaba/happywan",
      prompt: "hi",
      negativePrompt: "blurry",
    });
    expect(negative.ok).toBe(false);
    if (!negative.ok) expect(negative.errors[0]?.code).toBe("unsupported_param");
  });

  test("a HappyWan extra on wan3.0 is refused, naming the models that take it", () => {
    const r = unifiedVideo.safe({
      model: "alibaba/wan3.0-video",
      prompt: "hi",
      output_format: "mov",
    } as Parameters<typeof unifiedVideo.safe>[0]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]?.code).toBe("unsupported_param");
      expect(r.errors[0]?.meta?.models).toEqual(["happywan", "happywan-prime"]);
    }
  });
});
