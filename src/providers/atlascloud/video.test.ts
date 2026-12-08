import { describe, expect, test } from "bun:test";
import { video } from "./video";
import { models, provider, videoModels } from "./models";
import {
  ATLASCLOUD_BASE_URL,
  GENERATE_VIDEO_URL,
  MODELS_CATALOG_URL,
  UPLOAD_MEDIA_URL,
  modelSchemaUrl,
  predictionUrl,
  resultUrl,
  uploadMediaUrl,
} from "./urls";
import {
  ATLASCLOUD_LISTED_BASE_PRICE_USD,
  ATLASCLOUD_PRICING_CAVEAT,
  listedPrice,
} from "./pricing";
import {
  SEEDANCE_25_RESOLUTIONS,
  VIDEO_RATIOS,
  videoConstraints,
  videoShapeRules,
} from "./constraints";
import { MODELS } from "./video-params";
import { video as unifiedAdapter } from "./unified-video";
import { createVideo } from "../../unified/video";
import { UnmodelValidationError } from "../../core/issues";
import type { ValidateOptions } from "../../core/options";
import type { ValidateResult } from "../../core/result";

/** Bypasses the compile-time surface so runtime enforcement can be exercised. */
const safeUnchecked = video.safe as unknown as (
  params: unknown,
  options?: ValidateOptions,
) => ValidateResult<Record<string, unknown>>;

const codes = (result: ValidateResult<Record<string, unknown>>): string[] =>
  result.ok ? [] : result.errors.map((issue) => `${String(issue.code)}@${issue.path.join(".")}`);

const IMAGE_URL = "https://example.com/frame.png";
const CLIP_URL = "https://example.com/clip.mp4";

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

describe("the Atlas routes", () => {
  test("one POST path serves every video model", () => {
    expect(ATLASCLOUD_BASE_URL).toBe("https://api.atlascloud.ai/api/v1");
    expect(GENERATE_VIDEO_URL).toBe("https://api.atlascloud.ai/api/v1/model/generateVideo");
    expect(UPLOAD_MEDIA_URL).toBe("https://api.atlascloud.ai/api/v1/model/uploadMedia");
    expect(uploadMediaUrl()).toBe(UPLOAD_MEDIA_URL);
    expect(MODELS_CATALOG_URL).toBe("https://api.atlascloud.ai/api/v1/models");
  });

  test("both documented read-back spellings are exported, and both escape the id", () => {
    expect(predictionUrl("abc 1")).toBe(
      "https://api.atlascloud.ai/api/v1/model/prediction/abc%201",
    );
    // Five of the twenty-seven schemas declare `/model/result/{request_id}`
    // instead; a helper that picked one would be guessing for the other family.
    expect(resultUrl("abc 1")).toBe("https://api.atlascloud.ai/api/v1/model/result/abc%201");
  });

  test("a model's schema url is its id with the slashes swapped for dashes", () => {
    expect(modelSchemaUrl("bytedance/seedance-2.5/reference-to-video")).toBe(
      "https://static.atlascloud.ai/model/schema/bytedance-seedance-2.5-reference-to-video.json",
    );
  });
});

// ---------------------------------------------------------------------------
// The wire body
// ---------------------------------------------------------------------------

describe("atlascloud.video happy path", () => {
  test("returns the exact wire body plus request metadata", () => {
    const v = video({
      model: "bytedance/seedance-2.0/text-to-video",
      prompt: "A golden retriever running on a sunny beach",
      duration: 5,
      resolution: "720p",
      ratio: "16:9",
      bitrate_mode: "high",
      generate_audio: true,
      seed: 11,
      watermark: false,
    });

    expect(JSON.parse(JSON.stringify(v))).toEqual({
      model: "bytedance/seedance-2.0/text-to-video",
      prompt: "A golden retriever running on a sunny beach",
      duration: 5,
      resolution: "720p",
      ratio: "16:9",
      bitrate_mode: "high",
      generate_audio: true,
      seed: 11,
      watermark: false,
    });
    expect(v.request.url).toBe(GENERATE_VIDEO_URL);
    expect(v.request.method).toBe("POST");
    expect(v.request.headers).toEqual({ "content-type": "application/json" });
  });

  test("`model` is a REAL body field, not a route pseudo-param", () => {
    // The whole difference from fal, in one assertion: fal strips `endpoint`
    // into the URL path, Atlas keeps `model` in the JSON and the url is fixed.
    const v = video({ model: "bytedance/seedance-2.5/text-to-video", prompt: "hi" });
    expect(Object.keys(JSON.parse(JSON.stringify(v)))).toContain("model");
    expect(v.request.url).toBe(GENERATE_VIDEO_URL);
    expect(v.request.url).not.toContain("seedance");
  });

  test("`.toSdk(\"atlascloud\")` is the identity — Atlas ships no typed client", () => {
    const v = video({ model: "bytedance/seedance-2.5/text-to-video", prompt: "hi" });
    expect(v.toSdk("atlascloud")).toEqual(JSON.parse(JSON.stringify(v)));
  });

  test("a reference request carries all three flat arrays", () => {
    const v = video({
      model: "bytedance/seedance-2.5/reference-to-video",
      prompt: "@Image1 dances to @Audio1",
      reference_images: [IMAGE_URL],
      reference_videos: [CLIP_URL],
      reference_audios: ["https://example.com/bgm.mp3"],
      ratio: "adaptive",
      output_format: "mov",
    });
    expect(JSON.parse(JSON.stringify(v))).toMatchObject({
      reference_images: [IMAGE_URL],
      reference_videos: [CLIP_URL],
      reference_audios: ["https://example.com/bgm.mp3"],
      output_format: "mov",
    });
  });

  test("the three documented media forms all pass: URL, Base64 and asset://", () => {
    const v = video({
      model: "bytedance/seedance-2.5/reference-to-video",
      prompt: "@Image1 @Image2 @Image3",
      reference_images: [
        "https://example.com/a.png",
        "data:image/png;base64,iVBORw0KGgo=",
        "asset://01HZX9QK3M",
      ],
    });
    expect((JSON.parse(JSON.stringify(v)) as { reference_images: string[] }).reference_images).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// `duration`, and the `-1` sentinel
// ---------------------------------------------------------------------------

describe("duration", () => {
  test("`-1` is accepted where the schema lists it", () => {
    for (const model of [
      "bytedance/seedance-2.5/text-to-video",
      "bytedance/seedance-2.0/text-to-video",
      "bytedance/seedance-2.0-mini/text-to-video",
      "bytedance/seedance-2.0-fast/text-to-video",
      "alibaba/wan-3.0/text-to-video",
      "alibaba/wan-3.0-prime/text-to-video",
      "alibaba/happywan/text-to-video",
    ]) {
      const result = safeUnchecked({ model, prompt: "hi", duration: -1 });
      expect(codes(result), model).toEqual([]);
      expect(result.ok).toBe(true);
    }
  });

  test("Veo 3.1 has no sentinel either — its enum is three members", () => {
    const noSentinel = safeUnchecked({ model: "google/veo3.1/text-to-video", prompt: "p", duration: -1 });
    expect(codes(noSentinel)).toEqual(["invalid_enum_value@duration"]);
    expect(noSentinel.ok).toBe(false);
    if (noSentinel.ok) return;
    expect(noSentinel.errors[0]).toMatchObject({ code: "invalid_enum_value", path: ["duration"] });
    expect(noSentinel.errors[0]!.message).toContain("Seedance 2.x, Wan 3.0 and HappyWan");
    expect(noSentinel.errors[0]!.message).toContain("4–8 seconds");
    expect(codes(safeUnchecked({ model: "google/veo3.1/text-to-video", prompt: "p", duration: 6 })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model: "google/veo3.1/text-to-video", prompt: "p", duration: 5 })))
      .toEqual(["invalid_enum_value@duration"]);
  });

  test("the enums differ per family: 30s on 2.5, 15s on the 2.0 series", () => {
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.5/text-to-video", prompt: "p", duration: 30 })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", duration: 30 })))
      .toEqual(["invalid_enum_value@duration"]);
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", duration: 15 })))
      .toEqual([]);
  });

  test("Wan 3.0 starts at 2 seconds, where every Seedance starts at 4", () => {
    expect(codes(safeUnchecked({ model: "alibaba/wan-3.0/text-to-video", prompt: "p", duration: 2 })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", duration: 2 })))
      .toEqual(["invalid_enum_value@duration"]);
  });
});

// ---------------------------------------------------------------------------
// Veo 3.1's `allOf` conditional
// ---------------------------------------------------------------------------

describe("the one cross-field rule Atlas expresses in JSON Schema", () => {
  test("1080p and 4k lock `duration` to 8", () => {
    for (const resolution of ["1080p", "4k"]) {
      const result = safeUnchecked({
        model: "google/veo3.1/image-to-video",
        prompt: "p",
        image: IMAGE_URL,
        resolution,
        duration: 4,
      });
      expect(codes(result), resolution).toEqual(["invalid_enum_value@duration"]);
      if (result.ok) continue;
      expect(result.errors[0]!.message).toContain(
        "When resolution is 1080p or 4k, duration must be 8",
      );
    }
  });

  test("720p leaves the three-member enum alone", () => {
    expect(
      codes(
        safeUnchecked({
          model: "google/veo3.1/image-to-video",
          prompt: "p",
          image: IMAGE_URL,
          resolution: "720p",
          duration: 4,
        }),
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Required fields — per MODEL, because each model has its own schema
// ---------------------------------------------------------------------------

describe("required fields", () => {
  test("`prompt` is required on the text routes and optional on the Seedance image ones", () => {
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video" })))
      .toEqual(["invalid_shape@prompt"]);
    // "Optional but recommended." — the image route's own prompt description.
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/image-to-video", image: IMAGE_URL })))
      .toEqual([]);
    // …but Wan requires it on BOTH routes.
    expect(codes(safeUnchecked({ model: "alibaba/wan-3.0/image-to-video", image: IMAGE_URL })))
      .toEqual(["invalid_shape@prompt"]);
  });

  test("`image` is required on every image-to-video id", () => {
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.5/image-to-video", prompt: "p" })))
      .toEqual(["invalid_shape@image"]);
  });

  test("Veo 3.1 reference-to-video requires `images`, and an empty array is not one", () => {
    expect(codes(safeUnchecked({ model: "google/veo3.1/reference-to-video", prompt: "p" })))
      .toEqual(["invalid_shape@images"]);
    expect(codes(safeUnchecked({ model: "google/veo3.1/reference-to-video", prompt: "p", images: [] })))
      .toEqual(["invalid_shape@images"]);
  });

  test("the Seedance reference routes require nothing but `model`", () => {
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.5/reference-to-video" }))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Reference arrays
// ---------------------------------------------------------------------------

describe("reference arrays", () => {
  test("the caps are per family: 30/10/10 on 2.5, 9/3/3 on the 2.0 series", () => {
    const many = (n: number): string[] => Array.from({ length: n }, (_, i) => `${IMAGE_URL}?${i}`);
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/reference-to-video",
      reference_images: many(30),
    }))).toEqual([]);
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/reference-to-video",
      reference_images: many(31),
    }))).toEqual(["unsupported_capability@reference_images"]);
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.0/reference-to-video",
      reference_images: many(10),
    }))).toEqual(["unsupported_capability@reference_images"]);
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.0/reference-to-video",
      reference_images: many(9),
    }))).toEqual([]);
  });

  test("the 2.0 series declares `minItems: 1`, so an empty array is a shape error", () => {
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.0/reference-to-video",
      reference_images: [],
    }))).toEqual(["invalid_shape@reference_images"]);
    // 2.5 declares `minItems: 0`, so the same body is fine there.
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/reference-to-video",
      reference_images: [],
    }))).toEqual([]);
  });

  test("audio-only reference is unique to 2.5", () => {
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/reference-to-video",
      reference_audios: ["https://example.com/bgm.mp3"],
    }))).toEqual([]);
    const twoZero = safeUnchecked({
      model: "bytedance/seedance-2.0/reference-to-video",
      reference_audios: ["https://example.com/bgm.mp3"],
    });
    expect(codes(twoZero)).toEqual(["unsupported_capability@reference_audios"]);
    if (twoZero.ok) return;
    expect(twoZero.errors[0]!.message).toContain(
      "Must include at least 1 reference video or image.",
    );
  });

  test("Veo 3.1 caps `images` at 3", () => {
    const three = [IMAGE_URL, `${IMAGE_URL}?2`, `${IMAGE_URL}?3`];
    expect(codes(safeUnchecked({ model: "google/veo3.1/reference-to-video", prompt: "p", images: three })))
      .toEqual([]);
    expect(codes(safeUnchecked({
      model: "google/veo3.1/reference-to-video",
      prompt: "p",
      images: [...three, `${IMAGE_URL}?4`],
    }))).toEqual(["unsupported_capability@images"]);
  });
});

// ---------------------------------------------------------------------------
// `omni_reference_task_type`
// ---------------------------------------------------------------------------

describe("omni_reference_task_type", () => {
  const base = {
    model: "bytedance/seedance-2.5/reference-to-video",
    prompt: "continue the shot",
    reference_videos: [CLIP_URL],
  };

  test("`edit` demands one clip, an adaptive ratio and duration -1", () => {
    expect(codes(safeUnchecked({ ...base, omni_reference_task_type: "edit", duration: -1 })))
      .toEqual([]);
    expect(codes(safeUnchecked({ ...base, omni_reference_task_type: "edit", duration: 5 })))
      .toEqual(["invalid_enum_value@duration"]);
    expect(codes(safeUnchecked({
      ...base,
      omni_reference_task_type: "edit",
      duration: -1,
      ratio: "16:9",
    }))).toEqual(["invalid_enum_value@ratio"]);
    expect(codes(safeUnchecked({
      ...base,
      reference_videos: [CLIP_URL, `${CLIP_URL}?2`],
      omni_reference_task_type: "edit",
      duration: -1,
    }))).toEqual(["invalid_shape@reference_videos"]);
  });

  test("`extend` keeps the ratio rule and drops the duration one", () => {
    expect(codes(safeUnchecked({ ...base, omni_reference_task_type: "extend", duration: 10 })))
      .toEqual([]);
    expect(codes(safeUnchecked({ ...base, omni_reference_task_type: "extend", ratio: "9:16" })))
      .toEqual(["invalid_enum_value@ratio"]);
  });

  test("`auto` and `reference` add no constraints", () => {
    expect(codes(safeUnchecked({ ...base, omni_reference_task_type: "auto", ratio: "16:9" }))).toEqual([]);
    expect(codes(safeUnchecked({ ...base, omni_reference_task_type: "reference", duration: 5 }))).toEqual([]);
  });

  test("it belongs to 2.5's reference route alone", () => {
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.0/reference-to-video",
      omni_reference_task_type: "reference",
    }))).toEqual(["unsupported_param@omni_reference_task_type"]);
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/text-to-video",
      prompt: "p",
      omni_reference_task_type: "reference",
    }))).toEqual(["unsupported_param@omni_reference_task_type"]);
  });
});

// ---------------------------------------------------------------------------
// `ratio` / `aspect_ratio` — one idea, two spellings, and one pinned value
// ---------------------------------------------------------------------------

describe("the shape field", () => {
  test("Seedance 2.5 image-to-video accepts only `adaptive`, and says why", () => {
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/image-to-video",
      image: IMAGE_URL,
      ratio: "adaptive",
    }))).toEqual([]);
    const named = safeUnchecked({
      model: "bytedance/seedance-2.5/image-to-video",
      image: IMAGE_URL,
      ratio: "16:9",
    });
    expect(named.ok).toBe(false);
    if (named.ok) return;
    expect(named.errors.map((i) => String(i.code))).toContain("unsupported_capability");
    expect(named.errors.map((i) => i.message).join(" ")).toContain(
      "the output preserves the source image's aspect ratio",
    );
  });

  test("`ratio` and `aspect_ratio` are refused for each other by name", () => {
    const ratioOnVeo = safeUnchecked({
      model: "google/veo3.1/text-to-video",
      prompt: "p",
      ratio: "16:9",
    });
    expect(codes(ratioOnVeo)).toEqual(["unsupported_param@ratio"]);
    if (!ratioOnVeo.ok) {
      expect(ratioOnVeo.errors[0]!.message).toContain("aspect_ratio");
    }
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.0/text-to-video",
      prompt: "p",
      aspect_ratio: "16:9",
    }))).toEqual(["unsupported_param@aspect_ratio"]);
  });

  test("Wan's image-to-video route has no shape field at all", () => {
    const result = safeUnchecked({
      model: "alibaba/wan-3.0/image-to-video",
      prompt: "p",
      image: IMAGE_URL,
      ratio: "16:9",
    });
    expect(codes(result)).toEqual(["unsupported_param@ratio"]);
    if (result.ok) return;
    expect(result.errors[0]!.message).toContain("the first frame decides the shape");
  });

  test("Veo 3.1 offers two shapes and its reference route offers none", () => {
    expect(codes(safeUnchecked({ model: "google/veo3.1/text-to-video", prompt: "p", aspect_ratio: "9:16" })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model: "google/veo3.1/text-to-video", prompt: "p", aspect_ratio: "4:3" })))
      .toEqual(["invalid_enum_value@aspect_ratio"]);
    expect(codes(safeUnchecked({
      model: "google/veo3.1/reference-to-video",
      prompt: "p",
      images: [IMAGE_URL],
      aspect_ratio: "16:9",
    }))).toEqual(["unsupported_param@aspect_ratio"]);
  });
});

// ---------------------------------------------------------------------------
// `resolution` — the twelve-value ladder, and the spellings of one tier
// ---------------------------------------------------------------------------

describe("resolution", () => {
  test("Seedance 2.5 publishes twelve values and every one of them validates", () => {
    expect(SEEDANCE_25_RESOLUTIONS).toHaveLength(12);
    for (const resolution of SEEDANCE_25_RESOLUTIONS) {
      expect(
        codes(safeUnchecked({ model: "bytedance/seedance-2.5/text-to-video", prompt: "p", resolution })),
        resolution,
      ).toEqual([]);
    }
  });

  test("the 2.0 series casings are the wire's own, `-SR` and all", () => {
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", resolution: "1440p-SR" })))
      .toEqual([]);
    // 2.5 spells the same rung lower-case; the two are not interchangeable.
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", resolution: "1440p-sr" })))
      .toEqual(["invalid_enum_value@resolution"]);
  });

  test("native 4k: the full 2.0 model and all three 2.5 routes, never 2.0 mini/fast", () => {
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", resolution: "4k" })))
      .toEqual([]);
    for (const body of [
      { model: "bytedance/seedance-2.5/text-to-video", prompt: "p" },
      { model: "bytedance/seedance-2.5/image-to-video", image: IMAGE_URL },
      { model: "bytedance/seedance-2.5/reference-to-video", reference_images: [IMAGE_URL] },
    ]) {
      expect(codes(safeUnchecked({ ...body, resolution: "4k" })), body.model).toEqual([]);
    }
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0-mini/text-to-video", prompt: "p", resolution: "4k" })))
      .toEqual(["invalid_enum_value@resolution"]);
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0-fast/text-to-video", prompt: "p", resolution: "4k" })))
      .toEqual(["invalid_enum_value@resolution"]);
  });

  test("Wan 3.0-prime takes the same lower-case ladder as Wan 3.0", () => {
    for (const model of ["alibaba/wan-3.0-prime/text-to-video", "alibaba/wan-3.0/text-to-video"]) {
      expect(codes(safeUnchecked({ model, prompt: "p", resolution: "1080p" }))).toEqual([]);
      expect(codes(safeUnchecked({ model, prompt: "p", resolution: "4k-esr" }))).toEqual([]);
      expect(codes(safeUnchecked({ model, prompt: "p", resolution: "1080P" })))
        .toEqual(["invalid_enum_value@resolution"]);
    }
  });

});

// ---------------------------------------------------------------------------
// Cross-family params, refused by name
// ---------------------------------------------------------------------------

describe("a param from another family is named, not swallowed", () => {
  test("`seed` is absent from every Seedance 2.5 schema", () => {
    const result = safeUnchecked({ model: "bytedance/seedance-2.5/text-to-video", prompt: "p", seed: 1 });
    expect(codes(result)).toEqual(["unsupported_param@seed"]);
    // …and present on the 2.0 series, Wan and Veo.
    for (const model of [
      "bytedance/seedance-2.0/text-to-video",
      "alibaba/wan-3.0/text-to-video",
      "google/veo3.1/text-to-video",
    ]) {
      expect(codes(safeUnchecked({ model, prompt: "p", seed: 1 })), model).toEqual([]);
    }
  });

  test("`audio` and `generate_audio` are two families' spellings of one toggle", () => {
    expect(codes(safeUnchecked({ model: "alibaba/wan-3.0/text-to-video", prompt: "p", audio: false })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model: "alibaba/wan-3.0/text-to-video", prompt: "p", generate_audio: false })))
      .toEqual(["unsupported_param@generate_audio"]);
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", audio: false })))
      .toEqual(["unsupported_param@audio"]);
  });

  test("`negative_prompt` is Veo 3.1's alone", () => {
    expect(codes(safeUnchecked({ model: "google/veo3.1/text-to-video", prompt: "p", negative_prompt: "blurry" })))
      .toEqual([]);
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/text-to-video",
      prompt: "p",
      negative_prompt: "blurry",
    }))).toEqual(["unsupported_param@negative_prompt"]);
  });

  test("a reference array on a text route names the id to pick instead", () => {
    const result = safeUnchecked({
      model: "bytedance/seedance-2.0/text-to-video",
      prompt: "p",
      reference_images: [IMAGE_URL],
    });
    expect(codes(result)).toEqual(["unsupported_param@reference_images"]);
    if (result.ok) return;
    expect(result.errors[0]!.message).toContain("/reference-to-video");
  });

  test("a frame field on a reference route does the same", () => {
    const result = safeUnchecked({
      model: "bytedance/seedance-2.0/reference-to-video",
      image: IMAGE_URL,
    });
    expect(codes(result)).toEqual(["unsupported_param@image"]);
    if (result.ok) return;
    expect(result.errors[0]!.message).toContain("/image-to-video");
  });

  test("`bitrate_mode` and `output_format` belong to different Seedance tiers", () => {
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.5/text-to-video",
      prompt: "p",
      bitrate_mode: "high",
    }))).toEqual(["unsupported_param@bitrate_mode"]);
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.0/text-to-video",
      prompt: "p",
      output_format: "mov",
    }))).toEqual(["unsupported_param@output_format"]);
  });

  test("`draft` is a Seedance 2.5 field on all three routes", () => {
    for (const body of [
      { model: "bytedance/seedance-2.5/text-to-video", prompt: "p" },
      { model: "bytedance/seedance-2.5/image-to-video", image: IMAGE_URL },
      { model: "bytedance/seedance-2.5/reference-to-video", prompt: "p", reference_images: [IMAGE_URL] },
    ]) {
      const result = safeUnchecked({ ...body, draft: true });
      expect(codes(result)).toEqual([]);
      expect(result.warnings.map((warning) => warning.code)).not.toContain("unknown_param");
    }
    expect(codes(safeUnchecked({
      model: "bytedance/seedance-2.0/text-to-video",
      prompt: "p",
      draft: true,
    }))).toEqual(["unsupported_param@draft"]);
  });
});

// ---------------------------------------------------------------------------
// Degradation
// ---------------------------------------------------------------------------

describe("degradation", () => {
  test("an id Atlas added after this snapshot warns and still routes", () => {
    const result = safeUnchecked({
      model: "kwaivgi/kling-v3.0-pro/text-to-video",
      prompt: "p",
      duration: 5,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings.map((issue) => String(issue.code))).toContain("unknown_model");
    expect((result.params as unknown as { request: { url: string } }).request.url).toBe(
      GENERATE_VIDEO_URL,
    );
  });

  test("a key no Atlas video schema declares is passed through with a warning", () => {
    const result = safeUnchecked({
      model: "bytedance/seedance-2.5/text-to-video",
      prompt: "p",
      future_atlas_control: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.warnings.some(
        (issue) => String(issue.code) === "unknown_param" && issue.path[0] === "future_atlas_control",
      ),
    ).toBe(true);
    // …and it still reaches the wire: loose does not mean dropped.
    expect(JSON.parse(JSON.stringify(result.params))).toMatchObject({ future_atlas_control: true });
  });

  test("the throwing form carries the same issues", () => {
    expect(() =>
      video({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", duration: 99 } as never),
    ).toThrow(UnmodelValidationError);
  });
});

// ---------------------------------------------------------------------------
// The tables themselves
// ---------------------------------------------------------------------------

describe("the roster and its tables agree", () => {
  test("every curated id has a catalog row, a shape rule, a constraint row and a listed price", () => {
    expect(Object.keys(models)).toHaveLength(46);
    for (const id of Object.keys(models)) {
      expect(videoShapeRules[id], `${id} shape rule`).toBeDefined();
      expect(videoConstraints[id], `${id} constraints`).toBeDefined();
      expect(ATLASCLOUD_LISTED_BASE_PRICE_USD[id], `${id} listed price`).toBeDefined();
    }
  });

  test("`unmodel/video` reaches every catalogued id but the wire-only draft completion", () => {
    expect(MODELS).toHaveLength(45);
    for (const id of MODELS) {
      expect(videoModels[id as keyof typeof videoModels], `${id} catalog`).toBeDefined();
    }
    const unreached = Object.keys(models).filter((id) => !(MODELS as readonly string[]).includes(id));
    expect(unreached).toEqual(["bytedance/seedance-2.5/draft-complete"]);
  });

  test("the provider reads its key from ATLASCLOUD_API_KEY", () => {
    expect(provider).toMatchObject({
      id: "atlascloud",
      env: ["ATLASCLOUD_API_KEY"],
      api: "https://api.atlascloud.ai/api/v1",
    });
  });

  test("NO row carries a cost, and the caveat says why", () => {
    for (const row of Object.values(videoModels)) {
      expect((row as { cost?: unknown }).cost, row.id).toBeUndefined();
    }
    expect(ATLASCLOUD_PRICING_CAVEAT).toContain("Varies by model, duration, and resolution");
    expect(listedPrice("bytedance/seedance-2.5/text-to-video")).toEqual({
      actual: 0.112,
      origin: 0.167,
      discount: 67,
    });
    expect(listedPrice("bytedance/seedance-2.0/text-to-video")).toEqual({
      actual: 0.076,
      origin: 0.112,
      discount: 68,
    });
    expect(listedPrice("bytedance/seedance-2.0-mini/text-to-video")).toEqual({
      actual: 0.045,
      origin: 0.056,
      discount: 80,
    });
    expect(listedPrice("nope/nope")).toBeUndefined();
  });

  test("`adaptive` is in the wire enum and is not a shape", () => {
    expect(VIDEO_RATIOS).toContain("adaptive");
    // The adapter filters it; see unified-video.ts. Here the point is only that
    // the wire genuinely has it, which is what makes the filter a choice.
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.0/text-to-video", prompt: "p", ratio: "adaptive" })))
      .toEqual([]);
  });

  test("constraintsFor exposes the per-model table", () => {
    const rules = video.constraintsFor("bytedance/seedance-2.5/reference-to-video");
    expect(rules).toHaveLength(1);
    expect(rules[0]!.enums?.["resolution"]).toEqual([...SEEDANCE_25_RESOLUTIONS]);
  });
});

// ---------------------------------------------------------------------------
// Veo 3.1 Fast / Lite, Seedance 2.5 draft-complete, the Wan 3.0 reference routes
// ---------------------------------------------------------------------------

/** The unified pack with only this provider in it. */
const unified = createVideo([unifiedAdapter]);

/** A unified compile's wire body, or its issue codes when it fails. */
function compile(params: Record<string, unknown>): Record<string, unknown> | string[] {
  const result = (unified.safe as unknown as (p: unknown) => ValidateResult<unknown>)(params);
  if (!result.ok) return result.errors.map((issue) => `${String(issue.code)}@${issue.path.join(".")}`);
  return JSON.parse(JSON.stringify(result.params)) as Record<string, unknown>;
}

describe("Veo 3.1 Fast: Veo 3.1's schema under another id", () => {
  test("it validates, and keeps Veo 3.1's 1080p/4k duration lock", () => {
    expect(codes(safeUnchecked({ model: "google/veo3.1-fast/text-to-video", prompt: "p", resolution: "4k", duration: 8 })))
      .toEqual([]);
    const locked = safeUnchecked({
      model: "google/veo3.1-fast/image-to-video",
      prompt: "p",
      image: IMAGE_URL,
      resolution: "1080p",
      duration: 4,
    });
    expect(codes(locked)).toEqual(["invalid_enum_value@duration"]);
    if (locked.ok) return;
    expect(locked.errors[0]!.message).toContain("When resolution is 1080p or 4k, duration must be 8");
  });

  test("its listed figure is Atlas's, unit-less, and no row carries a cost", () => {
    expect(listedPrice("google/veo3.1-fast/text-to-video")).toEqual({ actual: 0.08, origin: 0.08, discount: 100 });
    expect((videoModels["google/veo3.1-fast/text-to-video"] as { cost?: unknown }).cost).toBeUndefined();
  });
});

describe("Veo 3.1 Lite: no 4K, no audio toggle, its own duration lock", () => {
  test("720p and 1080p validate; 4k is not in its enum", () => {
    expect(codes(safeUnchecked({ model: "google/veo3.1-lite/text-to-video", prompt: "p", resolution: "1080p", duration: 8 })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model: "google/veo3.1-lite/text-to-video", prompt: "p", resolution: "4k" })))
      .toEqual(["invalid_enum_value@resolution"]);
  });

  test("1080p locks `duration` to 8, quoted in Lite's own words", () => {
    expect(codes(safeUnchecked({ model: "google/veo3.1-lite/text-to-video", prompt: "p", resolution: "720p", duration: 4 })))
      .toEqual([]);
    const locked = safeUnchecked({ model: "google/veo3.1-lite/text-to-video", prompt: "p", resolution: "1080p", duration: 6 });
    expect(codes(locked)).toEqual(["invalid_enum_value@duration"]);
    if (locked.ok) return;
    expect(locked.errors[0]!.message).toContain("When resolution is 1080p, duration must be 8");
  });

  test("`generate_audio` and `negative_prompt` are refused by name", () => {
    const audio = safeUnchecked({ model: "google/veo3.1-lite/text-to-video", prompt: "p", generate_audio: true });
    expect(codes(audio)).toEqual(["unsupported_param@generate_audio"]);
    if (!audio.ok) expect(audio.errors[0]!.message).toContain("Audio is always generated");
    expect(codes(safeUnchecked({ model: "google/veo3.1-lite/text-to-video", prompt: "p", negative_prompt: "x" })))
      .toEqual(["unsupported_param@negative_prompt"]);
  });

  test("the image route has no last frame and names the route that does", () => {
    const result = safeUnchecked({
      model: "google/veo3.1-lite/image-to-video",
      prompt: "p",
      image: IMAGE_URL,
      last_image: IMAGE_URL,
    });
    expect(codes(result)).toEqual(["unsupported_param@last_image"]);
    if (!result.ok) expect(result.errors[0]!.message).toContain("google/veo3.1-lite/start-end-frame-to-video");
  });

  test("the start-end-frame route requires both frames", () => {
    expect(codes(safeUnchecked({
      model: "google/veo3.1-lite/start-end-frame-to-video",
      prompt: "p",
      image: IMAGE_URL,
      last_image: IMAGE_URL,
    }))).toEqual([]);
    expect(codes(safeUnchecked({ model: "google/veo3.1-lite/start-end-frame-to-video", prompt: "p", image: IMAGE_URL })))
      .toEqual(["invalid_shape@last_image"]);
  });

  test("unmodel/video offers Lite's own lengths and tiers", () => {
    expect(compile({ model: "atlascloud/google/veo3.1-lite/text-to-video", prompt: "p", duration: 4, resolution: "1080p" }))
      .toEqual(["invalid_enum_value@duration"]);
    expect(compile({ model: "atlascloud/google/veo3.1-lite/text-to-video", prompt: "p", resolution: "4k" }))
      .toEqual(["invalid_enum_value@resolution"]);
    expect(compile({ model: "atlascloud/google/veo3.1-lite/text-to-video", prompt: "p", duration: 6 })).toMatchObject({
      model: "google/veo3.1-lite/text-to-video",
      duration: 6,
    });
  });
});

describe("Seedance 2.5 draft-complete: a draft_id and delivery options, nothing else", () => {
  const model = "bytedance/seedance-2.5/draft-complete";

  test("`draft_id` is the one required field, and `4k` is the schema's", () => {
    expect(codes(safeUnchecked({ model, draft_id: "pred_123" }))).toEqual([]);
    expect(codes(safeUnchecked({ model, draft_id: "pred_123", resolution: "4k", output_format: "mov" })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model }))).toEqual(["invalid_shape@draft_id"]);
    expect(codes(safeUnchecked({ model, draft_id: "pred_123", resolution: "720p" })))
      .toEqual(["invalid_enum_value@resolution"]);
  });

  test("what the draft already fixed is refused by name, once", () => {
    const result = safeUnchecked({ model, draft_id: "pred_123", prompt: "p", duration: 5, seed: 1 });
    expect(codes(result)).toEqual([
      "unsupported_param@prompt",
      "unsupported_param@duration",
      "unsupported_param@seed",
    ]);
    if (result.ok) return;
    expect(result.errors[0]!.message).toContain("do not send those fields again");
  });

  test("`draft_id` belongs to draft-complete alone", () => {
    expect(codes(safeUnchecked({ model: "bytedance/seedance-2.5/text-to-video", prompt: "p", draft_id: "pred_123" })))
      .toEqual(["unsupported_param@draft_id"]);
  });

  test("its listed figure is transcribed, unit-less", () => {
    expect(listedPrice(model)).toEqual({ actual: 0.22, origin: 0.329, discount: 67 });
  });
});

describe("Wan 3.0 reference-to-video: one typed `refers` list", () => {
  const plain = "alibaba/wan-3.0/reference-to-video";
  const prime = "alibaba/wan-3.0-prime/reference-to-video";

  test("typed items validate on both routes", () => {
    for (const model of [plain, prime]) {
      expect(codes(safeUnchecked({
        model,
        prompt: "p",
        refers: [{ url: IMAGE_URL, type: "image" }, { url: CLIP_URL, type: "video" }],
        resolution: "1080p",
        ratio: "adaptive",
      })), model).toEqual([]);
    }
  });

  test("`type` is required on plain Wan 3.0 and inferred on prime", () => {
    const result = safeUnchecked({ model: plain, prompt: "p", refers: [{ url: IMAGE_URL }] });
    expect(codes(result)).toEqual(["invalid_shape@refers.0.type"]);
    if (!result.ok) expect(result.errors[0]!.message).toContain("explicit media type");
    expect(codes(safeUnchecked({ model: prime, prompt: "p", refers: [{ url: IMAGE_URL }] }))).toEqual([]);
  });

  test("the caps: 20 items on both, and prime's per-kind limits", () => {
    const images = (n: number): Array<{ url: string; type: string }> =>
      Array.from({ length: n }, (_, i) => ({ url: `${IMAGE_URL}?${i}`, type: "image" }));
    expect(codes(safeUnchecked({ model: plain, prompt: "p", refers: images(20) }))).toEqual([]);
    expect(codes(safeUnchecked({ model: plain, prompt: "p", refers: images(21) })))
      .toEqual(["unsupported_capability@refers"]);
    expect(codes(safeUnchecked({ model: prime, prompt: "p", refers: images(10) }))).toEqual([]);
    expect(codes(safeUnchecked({ model: prime, prompt: "p", refers: images(11) })))
      .toEqual(["unsupported_capability@refers"]);
  });

  test("frames and the Seedance flat arrays are refused, naming `refers`", () => {
    expect(codes(safeUnchecked({ model: plain, prompt: "p", image: IMAGE_URL })))
      .toEqual(["unsupported_param@image"]);
    const flat = safeUnchecked({ model: plain, prompt: "p", reference_images: [IMAGE_URL] });
    expect(codes(flat)).toEqual(["unsupported_param@reference_images"]);
    if (!flat.ok) expect(flat.errors[0]!.message).toContain("refers");
  });

  test("`refers` on any other route names the Wan reference ids", () => {
    const result = safeUnchecked({
      model: "bytedance/seedance-2.5/reference-to-video",
      refers: [{ url: IMAGE_URL, type: "image" }],
    });
    expect(codes(result)).toEqual(["unsupported_param@refers"]);
    if (!result.ok) expect(result.errors[0]!.message).toContain("alibaba/wan-3.0/reference-to-video");
  });

  test("`file` / `link` need thinking on — the prime route's default is on", () => {
    expect(codes(safeUnchecked({ model: plain, prompt: "p", file: "https://example.com/brief.pdf", enable_thinking: true })))
      .toEqual([]);
    expect(codes(safeUnchecked({ model: plain, prompt: "p", file: "https://example.com/brief.pdf" })))
      .toEqual(["invalid_shape@enable_thinking"]);
    expect(codes(safeUnchecked({ model: prime, prompt: "p", link: "https://example.com/" }))).toEqual([]);
    expect(codes(safeUnchecked({ model: prime, prompt: "p", link: "https://example.com/", enable_thinking: false })))
      .toEqual(["invalid_shape@enable_thinking"]);
  });

  test("`file` and `link` are mutually exclusive", () => {
    expect(codes(safeUnchecked({
      model: prime,
      prompt: "p",
      file: "https://example.com/brief.pdf",
      link: "https://example.com/",
    }))).toEqual(["invalid_shape@link"]);
  });

  test("unmodel/video compiles reference images and the clip into `refers`", () => {
    expect(compile({
      model: `atlascloud/${plain}`,
      prompt: "p",
      image: [{ url: IMAGE_URL, role: "reference" }],
      video: { url: CLIP_URL },
      resolution: "4k",
    })).toMatchObject({
      model: plain,
      refers: [{ url: IMAGE_URL, type: "image" }, { url: CLIP_URL, type: "video" }],
      resolution: "4k-esr",
    });
  });

  test("their listed figures are the text routes' own", () => {
    expect(listedPrice(plain)).toEqual({ actual: 0.04, origin: 0.05, discount: 80 });
    expect(listedPrice(prime)).toEqual({ actual: 0.061, origin: 0.068, discount: 90 });
  });
});

describe("Seedance 2.5 Flash, Seedance 2.5 US, Seedance 2.0 US, and 2.0 Fast i2v 1080p-esr", () => {
  test("bytedance/seedance-2.0-fast/image-to-video accepts 1080p-esr", () => {
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.0-fast/image-to-video",
          image: IMAGE_URL,
          resolution: "1080p-esr",
        }),
      ),
    ).toEqual([]);
  });

  test("Seedance 2.5 Flash validates across all three routes and rejects draft", () => {
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.5-flash/text-to-video",
          prompt: "waves crashing",
          resolution: "1080p-esr",
          duration: 30,
          output_format: "mov",
        }),
      ),
    ).toEqual([]);
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.5-flash/image-to-video",
          image: IMAGE_URL,
          resolution: "1080p-esr & 60fps",
          ratio: "adaptive",
        }),
      ),
    ).toEqual([]);
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.5-flash/text-to-video",
          prompt: "waves crashing",
          draft: true,
        }),
      ),
    ).toEqual(["unsupported_param@draft"]);
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.5-flash/reference-to-video",
          reference_images: Array.from({ length: 11 }, (_, i) => `${IMAGE_URL}?${i}`),
        }),
      ),
    ).toEqual(["unsupported_capability@reference_images"]);
  });

  test("Seedance 2.5 US and 2.0 US serve native resolutions only and reject watermark/return_last_frame", () => {
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.5-us/text-to-video",
          prompt: "sunset",
          resolution: "1080p",
          output_format: "mp4",
        }),
      ),
    ).toEqual([]);
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.5-us/text-to-video",
          prompt: "sunset",
          resolution: "1080p-esr",
          watermark: false,
        }),
      ),
    ).toEqual(["unsupported_param@watermark", "invalid_enum_value@resolution"]);
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.0-us/text-to-video",
          prompt: "sunset",
          resolution: "4k",
          bitrate_mode: "high",
          seed: 42,
        }),
      ),
    ).toEqual([]);
    expect(
      codes(
        safeUnchecked({
          model: "bytedance/seedance-2.0-us/image-to-video",
          image: IMAGE_URL,
          return_last_frame: true,
        }),
      ),
    ).toEqual(["unsupported_param@return_last_frame"]);
  });
});

describe("HappyWan: one model behind five routes", () => {
  const t2v = "alibaba/happywan/text-to-video";
  const i2v = "alibaba/happywan/image-to-video";
  const r2v = "alibaba/happywan/reference-to-video";
  const edit = "alibaba/happywan/video-edit";
  const extend = "alibaba/happywan/video-extend";
  const AUDIO_URL = "https://example.com/voice.mp3";
  const many = (url: string, length: number): string[] =>
    Array.from({ length }, (_, index) => `${url}?${index}`);

  test("each route validates its own minimal body, and the body is sent verbatim", () => {
    expect(codes(safeUnchecked({ model: t2v, prompt: "p" }))).toEqual([]);
    expect(codes(safeUnchecked({ model: i2v, image: IMAGE_URL }))).toEqual([]);
    expect(codes(safeUnchecked({ model: r2v, prompt: "图1 walks", reference_images: [IMAGE_URL] }))).toEqual([]);
    expect(codes(safeUnchecked({ model: extend, prompt: "向后延长", video: CLIP_URL }))).toEqual([]);

    const result = safeUnchecked({
      model: edit,
      prompt: "去掉背景里的车",
      video: CLIP_URL,
      reference_images: [IMAGE_URL],
      reference_audios: [AUDIO_URL],
      resolution: "720p",
      aspect_ratio: "auto",
      duration: -1,
      generate_audio: false,
      output_format: "mov",
      return_last_frame: true,
      watermark: false,
    });
    expect(codes(result)).toEqual([]);
    if (!result.ok) return;
    expect(JSON.parse(JSON.stringify(result.params))).toEqual({
      model: edit,
      prompt: "去掉背景里的车",
      video: CLIP_URL,
      reference_images: [IMAGE_URL],
      reference_audios: [AUDIO_URL],
      resolution: "720p",
      aspect_ratio: "auto",
      duration: -1,
      generate_audio: false,
      output_format: "mov",
      return_last_frame: true,
      watermark: false,
    });
  });

  test("`prompt` is required everywhere but the image route, which needs a frame instead", () => {
    expect(codes(safeUnchecked({ model: t2v }))).toEqual(["invalid_shape@prompt"]);
    expect(codes(safeUnchecked({ model: r2v, reference_images: [IMAGE_URL] }))).toEqual(["invalid_shape@prompt"]);
    expect(codes(safeUnchecked({ model: edit, video: CLIP_URL }))).toEqual(["invalid_shape@prompt"]);
    expect(codes(safeUnchecked({ model: extend, prompt: "p" }))).toEqual(["invalid_shape@video"]);
    expect(codes(safeUnchecked({ model: edit, prompt: "p" }))).toEqual(["invalid_shape@video"]);
    // "Provide image, last_image, or both." — a last frame alone is legal.
    expect(codes(safeUnchecked({ model: i2v, last_image: IMAGE_URL }))).toEqual([]);
    expect(codes(safeUnchecked({ model: i2v, image: IMAGE_URL, last_image: IMAGE_URL }))).toEqual([]);
    const frameless = safeUnchecked({ model: i2v, prompt: "p" });
    expect(codes(frameless)).toEqual(["invalid_shape@image"]);
    if (frameless.ok) return;
    expect(frameless.errors[0]!.message).toContain("at least one of `image`, `last_image`");
  });

  test("the reference route needs one reference of any kind, and audio alone counts", () => {
    expect(codes(safeUnchecked({ model: r2v, prompt: "p", reference_audios: [AUDIO_URL] }))).toEqual([]);
    expect(codes(safeUnchecked({ model: r2v, prompt: "p", reference_videos: [CLIP_URL] }))).toEqual([]);
    expect(codes(safeUnchecked({ model: r2v, prompt: "p" }))).toEqual(["invalid_shape@reference_images"]);
    // An empty array is not a reference.
    expect(codes(safeUnchecked({ model: r2v, prompt: "p", reference_images: [] })))
      .toEqual(["invalid_shape@reference_images"]);
  });

  test("the caps: 50 images, 10 clips, 10 audio clips", () => {
    expect(codes(safeUnchecked({
      model: r2v,
      prompt: "p",
      reference_images: many(IMAGE_URL, 50),
      reference_videos: many(CLIP_URL, 10),
      reference_audios: many(AUDIO_URL, 10),
    }))).toEqual([]);
    expect(codes(safeUnchecked({ model: r2v, prompt: "p", reference_images: many(IMAGE_URL, 51) })))
      .toEqual(["unsupported_capability@reference_images"]);
    expect(codes(safeUnchecked({ model: r2v, prompt: "p", reference_videos: many(CLIP_URL, 11) })))
      .toEqual(["unsupported_capability@reference_videos"]);
    expect(codes(safeUnchecked({ model: r2v, prompt: "p", reference_audios: many(AUDIO_URL, 11) })))
      .toEqual(["unsupported_capability@reference_audios"]);
    expect(codes(safeUnchecked({
      model: extend,
      prompt: "p",
      video: CLIP_URL,
      reference_images: many(IMAGE_URL, 51),
    }))).toEqual(["unsupported_capability@reference_images"]);
  });

  test("edit and extend take ONE source `video`, never `reference_videos` or frames", () => {
    for (const model of [edit, extend]) {
      const clips = safeUnchecked({ model, prompt: "p", video: CLIP_URL, reference_videos: [CLIP_URL] });
      expect(codes(clips), model).toEqual(["unsupported_param@reference_videos"]);
      if (!clips.ok) expect(clips.errors[0]!.message).toContain("alibaba/happywan/reference-to-video");
      expect(codes(safeUnchecked({ model, prompt: "p", video: CLIP_URL, image: IMAGE_URL })), model)
        .toEqual(["unsupported_param@image"]);
      expect(codes(safeUnchecked({ model, prompt: "p", video: CLIP_URL, reference_audios: [AUDIO_URL] })), model)
        .toEqual([]);
    }
  });

  test("`video` is edit's and extend's alone, on HappyWan and everywhere else", () => {
    for (const body of [
      { model: t2v, prompt: "p", video: CLIP_URL },
      { model: r2v, prompt: "p", reference_images: [IMAGE_URL], video: CLIP_URL },
      { model: "bytedance/seedance-2.5/reference-to-video", reference_images: [IMAGE_URL], video: CLIP_URL },
      { model: "alibaba/wan-3.0/text-to-video", prompt: "p", video: CLIP_URL },
      { model: "google/veo3.1/text-to-video", prompt: "p", video: CLIP_URL },
      { model: "bytedance/seedance-2.5/draft-complete", draft_id: "d", video: CLIP_URL },
    ]) {
      expect(codes(safeUnchecked(body)), body.model).toEqual(["unsupported_param@video"]);
    }
  });

  test("duration: 2–45 or -1, except video-edit, where -1 is the only member", () => {
    for (const model of [t2v, extend]) {
      const base = model === extend ? { model, prompt: "p", video: CLIP_URL } : { model, prompt: "p" };
      expect(codes(safeUnchecked({ ...base, duration: 2 })), model).toEqual([]);
      expect(codes(safeUnchecked({ ...base, duration: 45 })), model).toEqual([]);
      expect(codes(safeUnchecked({ ...base, duration: -1 })), model).toEqual([]);
      expect(codes(safeUnchecked({ ...base, duration: 1 })), model).toEqual(["invalid_enum_value@duration"]);
      expect(codes(safeUnchecked({ ...base, duration: 46 })), model).toEqual(["invalid_enum_value@duration"]);
    }
    expect(codes(safeUnchecked({ model: edit, prompt: "p", video: CLIP_URL, duration: -1 }))).toEqual([]);
    const fixed = safeUnchecked({ model: edit, prompt: "p", video: CLIP_URL, duration: 5 });
    expect(codes(fixed)).toEqual(["invalid_enum_value@duration"]);
    if (fixed.ok) return;
    expect(fixed.errors[0]!.message).toContain("fixed to -1");
    expect(fixed.errors[0]!.meta).toMatchObject({ allowed: [-1], value: 5 });
  });

  test("`aspect_ratio`: `auto` plus six shapes, `auto` alone on edit and extend", () => {
    for (const aspect_ratio of ["auto", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]) {
      expect(codes(safeUnchecked({ model: t2v, prompt: "p", aspect_ratio })), aspect_ratio).toEqual([]);
    }
    expect(codes(safeUnchecked({ model: i2v, image: IMAGE_URL, aspect_ratio: "9:16" }))).toEqual([]);
    expect(codes(safeUnchecked({ model: t2v, prompt: "p", aspect_ratio: "2:3" })))
      .toEqual(["invalid_enum_value@aspect_ratio"]);
    for (const model of [edit, extend]) {
      expect(codes(safeUnchecked({ model, prompt: "p", video: CLIP_URL, aspect_ratio: "16:9" })), model)
        .toEqual(["invalid_enum_value@aspect_ratio"]);
    }
    expect(video.constraintsFor(edit)[0]!.enums?.["aspect_ratio"]).toEqual(["auto"]);
    // HappyWan spells it Veo's way, so Seedance's `ratio` is refused by name.
    const ratio = safeUnchecked({ model: t2v, prompt: "p", ratio: "16:9" });
    expect(codes(ratio)).toEqual(["unsupported_param@ratio"]);
    if (!ratio.ok) expect(ratio.errors[0]!.message).toContain("HappyWan spell it `aspect_ratio`");
  });

  test("native 480p / 720p / 1080p only, and the delivery fields are HappyWan's", () => {
    for (const resolution of ["480p", "720p", "1080p"]) {
      expect(codes(safeUnchecked({ model: t2v, prompt: "p", resolution })), resolution).toEqual([]);
    }
    expect(codes(safeUnchecked({ model: t2v, prompt: "p", resolution: "1080p-esr" })))
      .toEqual(["invalid_enum_value@resolution"]);
    expect(codes(safeUnchecked({
      model: i2v,
      image: IMAGE_URL,
      generate_audio: true,
      output_format: "mp4",
      return_last_frame: true,
      watermark: true,
    }))).toEqual([]);
  });

  test("no seed, no draft, no other family's fields", () => {
    const seed = safeUnchecked({ model: t2v, prompt: "p", seed: 7 });
    expect(codes(seed)).toEqual(["unsupported_param@seed"]);
    if (!seed.ok) expect(seed.errors[0]!.message).toContain("Seed Not available");
    expect(codes(safeUnchecked({ model: t2v, prompt: "p", draft: true }))).toEqual(["unsupported_param@draft"]);
    expect(codes(safeUnchecked({ model: t2v, prompt: "p", audio: true }))).toEqual(["unsupported_param@audio"]);
    expect(codes(safeUnchecked({ model: t2v, prompt: "p", negative_prompt: "x" })))
      .toEqual(["unsupported_param@negative_prompt"]);
    expect(codes(safeUnchecked({ model: r2v, prompt: "p", reference_images: [IMAGE_URL], omni_reference_task_type: "auto" })))
      .toEqual(["unsupported_param@omni_reference_task_type"]);
  });

  test("unmodel/video: `aspectRatio` lands on `aspect_ratio`, and a last frame alone is an image request", () => {
    expect(compile({
      model: `atlascloud/${t2v}`,
      prompt: "p",
      aspectRatio: "21:9",
      resolution: "720p",
      duration: 45,
      generate_audio: false,
      output_format: "mov",
    })).toEqual({
      model: t2v,
      prompt: "p",
      aspect_ratio: "21:9",
      resolution: "720p",
      duration: 45,
      generate_audio: false,
      output_format: "mov",
    });
    expect(compile({ model: `atlascloud/${i2v}`, image: [{ url: IMAGE_URL, role: "last" }] }))
      .toEqual({ model: i2v, last_image: IMAGE_URL });
    expect(compile({ model: `atlascloud/${t2v}`, prompt: "p", seed: 1 })).toEqual(["unsupported_param@seed"]);
  });

  test("unmodel/video: the reference route takes clips as references, edit and extend as the source", () => {
    expect(compile({
      model: `atlascloud/${r2v}`,
      prompt: "p",
      image: [{ url: IMAGE_URL, role: "reference" }],
      video: { url: CLIP_URL },
    })).toEqual({ model: r2v, prompt: "p", reference_images: [IMAGE_URL], reference_videos: [CLIP_URL] });
    expect(compile({
      model: `atlascloud/${edit}`,
      prompt: "p",
      video: { url: CLIP_URL },
      image: [{ url: IMAGE_URL, role: "reference" }],
      resolution: "480p",
    })).toEqual({ model: edit, prompt: "p", video: CLIP_URL, reference_images: [IMAGE_URL], resolution: "480p" });
    expect(compile({ model: `atlascloud/${extend}`, prompt: "p", video: { url: CLIP_URL }, duration: 10 }))
      .toEqual({ model: extend, prompt: "p", video: CLIP_URL, duration: 10 });
    // The source clip decides the shape and, on edit, the length.
    expect(compile({ model: `atlascloud/${extend}`, prompt: "p", video: { url: CLIP_URL }, aspectRatio: "16:9" }))
      .toEqual(["unsupported_param@aspectRatio"]);
    expect(compile({ model: `atlascloud/${edit}`, prompt: "p", video: { url: CLIP_URL }, duration: 5 }))
      .toEqual(["invalid_enum_value@duration"]);
    // A clip is not a text request.
    expect(compile({ model: `atlascloud/${t2v}`, prompt: "p", video: { url: CLIP_URL } }))
      .toEqual(["unsupported_capability@video"]);
    expect(compile({ model: `atlascloud/${edit}`, prompt: "p" })).toEqual(["unsupported_capability@prompt"]);
  });

  test("its listed figure carries a unit, and still no row carries a cost", () => {
    for (const id of [t2v, i2v, r2v, edit, extend]) {
      expect(listedPrice(id), id).toEqual({ actual: 0.045, origin: 0.05, discount: 90 });
      expect((videoModels[id as keyof typeof videoModels] as { cost?: unknown }).cost, id).toBeUndefined();
    }
  });

  test("HappyWan Prime validates all five routes with Prime listed pricing", () => {
    const primeRoutes = [
      ["alibaba/happywan-prime/text-to-video", { prompt: "a storm" }],
      ["alibaba/happywan-prime/image-to-video", { image: IMAGE_URL }],
      ["alibaba/happywan-prime/reference-to-video", { prompt: "a storm", reference_images: [IMAGE_URL] }],
      ["alibaba/happywan-prime/video-edit", { prompt: "relight", video: CLIP_URL }],
      ["alibaba/happywan-prime/video-extend", { prompt: "continue", video: CLIP_URL, duration: 6 }],
    ] as const;
    for (const [id, extra] of primeRoutes) {
      const r = video.safe({ model: id, ...extra } as never);
      expect(r.ok, id).toBe(true);
      if (r.ok) expect(r.warnings, id).toEqual([]);
      expect(listedPrice(id), id).toEqual({ actual: 0.065, origin: 0.068, discount: 95 });
    }
  });
});
