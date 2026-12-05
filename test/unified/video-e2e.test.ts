/**
 * `unmodel/video`, end to end through the ready-made pack.
 *
 * The golden matrix next door pins *what* each provider compiles to; this pins
 * what a caller gets back — that the result is the provider's own `Validated`
 * with its `.request`, its `.toSdk(…)` and its estimate intact — and the two
 * things the golden tree deliberately cannot hold:
 *
 * - **route derivation**, including the refusals. A model that has no arm for
 *   the route the inputs derive is the category's signature error, and its
 *   message (which derivation, which routes the model *does* serve, what to
 *   type instead) is a contract worth pinning.
 * - **refusals in general.** A duration a model does not offer is an error, not
 *   a warning, so it cannot live in a fixture whose whole shape is a compiled
 *   body.
 */
import { describe, expect, test } from "bun:test";
import { UnmodelValidationError } from "../../src/core/issues";
import { TranslationUnavailableError } from "../../src/core/translate/errors";
import { createVideo, video } from "../../src/unified/video";
import { video as googleAdapter } from "../../src/providers/google/unified-video";
import { video as klingAdapter } from "../../src/providers/kling/unified-video";
import { video as openaiAdapter } from "../../src/providers/openai/unified";

describe("the pack", () => {
  test("registers exactly the seventeen video providers, sorted", () => {
    expect([...video.providers]).toEqual([
      "alibaba",
      "atlascloud",
      "black-forest-labs",
      "bytedance",
      "fal",
      "google",
      "higgsfield",
      "kling",
      "lightricks",
      "luma",
      "minimax",
      "openai",
      "pixverse",
      "revana",
      "runway",
      "vidu",
      "xai",
    ]);
  });

  test("a provider outside the pack is structural, not a validation error", () => {
    expect(() => video({ model: "elevenlabs/eleven_v3", prompt: "hi" } as never)).toThrow(
      TranslationUnavailableError,
    );
    const result = video.safe({ model: "elevenlabs/eleven_v3", prompt: "hi" } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]!.meta).toMatchObject({ structural: true, provider: "elevenlabs" });
  });

  test("a model the adapter does not list warns but still compiles", () => {
    const result = video.safe({ model: "openai/sora-3", prompt: "hi" } as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Twice, and correctly so: the kernel checks the ref against the adapter's
    // `models` list, and the provider's own catalog layer checks it again.
    expect(result.warnings.map((issue) => issue.code)).toEqual(["unknown_model", "unknown_model"]);
    expect((result.params as unknown as { model: string }).model).toBe("sora-3");
  });

  test("a hand-built pack contains exactly the adapters it was given", () => {
    const pair = createVideo([openaiAdapter, googleAdapter]);
    expect([...pair.providers]).toEqual(["google", "openai"]);
    expect(() => pair({ model: "luma/ray-2", prompt: "hi" } as never)).toThrow(
      TranslationUnavailableError,
    );
  });
});

// ---------------------------------------------------------------------------
// Route derivation — the contract this category is built on
// ---------------------------------------------------------------------------

describe("route derivation", () => {
  test("a model with no text-to-video route says which route it serves", () => {
    const result = video.safe({ model: "runway/gen4_turbo", prompt: "hi", duration: 5 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({
      code: "unsupported_capability",
      path: ["prompt"],
      meta: { route: "text", routes: ["image"] },
    });
    expect(result.errors[0]!.message).toBe(
      '"gen4_turbo" has no text-to-video route; it serves image-to-video — pass `image`.',
    );
  });

  test("a model with no image-to-video route says the same, the other way round", () => {
    const result = video.safe({
      model: "runway/aleph2",
      prompt: "hi",
      image: { url: "https://example.com/frame.png" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({
      code: "unsupported_capability",
      path: ["image"],
      meta: { route: "image", routes: ["video"] },
    });
    expect(result.errors[0]!.message).toContain("it serves video-to-video — pass `video`");
  });

  test("the inputs pick the endpoint, not the caller", () => {
    const url = (params: Record<string, unknown>): string =>
      (video(params as never) as unknown as { request: { url: string } }).request.url;
    const base = { model: "vidu/viduq3-turbo", prompt: "a fox", duration: 5 };
    expect(url(base)).toBe("https://api.vidu.com/ent/v2/text2video");
    expect(url({ ...base, image: { url: "https://example.com/a.png" } })).toBe(
      "https://api.vidu.com/ent/v2/img2video",
    );
    expect(
      url({ ...base, image: [{ url: "https://example.com/a.png", role: "reference" }] }),
    ).toBe("https://api.vidu.com/ent/v2/reference2video");
  });

  test("the model id picks the route family, and the inputs pick the route in it", () => {
    const url = (model: string, extra: Record<string, unknown> = {}): string =>
      (
        video({ model, prompt: "a fox", duration: 5, ...extra } as never) as unknown as {
          request: { url: string };
        }
      ).request.url;
    const frame = { image: { url: "https://example.com/a.png" } };
    expect(url("kling/kling-v3")).toBe("https://api-singapore.klingai.com/v1/videos/text2video");
    expect(url("kling/kling-v3", frame)).toBe(
      "https://api-singapore.klingai.com/v1/videos/image2video",
    );
    expect(url("kling/kling-3.0")).toBe("https://api-singapore.klingai.com/text-to-video/kling-3.0");
    expect(url("kling/kling-3.0", frame)).toBe(
      "https://api-singapore.klingai.com/image-to-video/kling-3.0",
    );
    expect(url("kling/kling-3.0-omni", frame)).toBe(
      "https://api-singapore.klingai.com/omni-video/kling-3.0-omni",
    );
    // Kling 4.0 is on all three path routes: text and keyframes stay on their
    // own, and only what omni alone takes — references, clips — goes there.
    const reference = { image: [{ url: "https://example.com/a.png", role: "reference" }] };
    const clip = { video: { url: "https://example.com/clip.mp4" } };
    expect(url("kling/kling-4.0")).toBe("https://api-singapore.klingai.com/text-to-video/kling-4.0");
    expect(url("kling/kling-4.0", frame)).toBe(
      "https://api-singapore.klingai.com/image-to-video/kling-4.0",
    );
    expect(url("kling/kling-4.0", reference)).toBe(
      "https://api-singapore.klingai.com/omni-video/kling-4.0",
    );
    expect(url("kling/kling-4.0-flash", clip)).toBe(
      "https://api-singapore.klingai.com/omni-video/kling-4.0-flash",
    );
  });

  test("kling-4.0's omni-only settings send it to omni: `audio`, and a shape beside frames", () => {
    const compile = (model: string, extra: Record<string, unknown> = {}) =>
      video({ model, prompt: "a fox", ...extra } as never) as unknown as {
        contents?: unknown[];
        settings?: unknown;
        request: { url: string };
      };
    const host = "https://api-singapore.klingai.com";
    const frame = { image: { url: "https://example.com/a.png" } };
    // Text-to-video and image-to-video have no audio switch on either id.
    for (const model of ["kling-4.0", "kling-4.0-flash"]) {
      const audio = compile(`kling/${model}`, { audio: "native" });
      expect(audio.request.url).toBe(`${host}/omni-video/${model}`);
      expect(audio.contents).toEqual([{ type: "prompt", text: "a fox" }]);
      expect(audio.settings).toEqual({ audio: "native" });
    }
    // Image-to-video has no `settings.aspect_ratio`; omni's overrides the frame.
    const shaped = compile("kling/kling-4.0", { ...frame, aspectRatio: "16:9" });
    expect(shaped.request.url).toBe(`${host}/omni-video/kling-4.0`);
    expect(shaped.contents).toEqual([
      { type: "prompt", text: "a fox" },
      { type: "first_frame", url: "https://example.com/a.png" },
    ]);
    expect(shaped.settings).toEqual({ aspect_ratio: "16:9" });
    // Without either, text and frames stay on their own routes.
    expect(compile("kling/kling-4.0").request.url).toBe(`${host}/text-to-video/kling-4.0`);
    expect(compile("kling/kling-4.0", frame).request.url).toBe(`${host}/image-to-video/kling-4.0`);
  });

  test("kling-4.0 compiles its own shapes and durations", () => {
    const params = video({
      model: "kling/kling-4.0",
      prompt: "a fox",
      duration: 30,
      aspectRatio: "21:9",
      resolution: "1080p",
    }) as unknown as Record<string, unknown>;
    expect(params["settings"]).toEqual({ duration: 30, resolution: "1080p", aspect_ratio: "21:9" });

    const older = video.safe({ model: "kling/kling-3.0", prompt: "a fox", aspectRatio: "21:9" } as never);
    expect(older.ok).toBe(false);
    if (older.ok) return;
    expect(older.errors[0]).toMatchObject({ path: ["aspectRatio"] });

    const flash = video.safe({ model: "kling/kling-4.0-flash", prompt: "a fox", duration: 21 });
    expect(flash.ok).toBe(false);
    if (flash.ok) return;
    expect(flash.errors[0]!.path).toEqual(["duration"]);
  });

  test("a reference is a different route from a first frame, and says so where it is not one", () => {
    const result = video.safe({
      model: "luma/ray-2",
      prompt: "hi",
      image: [{ url: "https://example.com/a.png", role: "reference" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ path: ["image"], meta: { route: "reference" } });
  });

  test("the reference route is per model inside one provider (xai 1.5 vs 1.5-lite)", () => {
    const reference = { image: [{ url: "https://example.com/a.png", role: "reference" as const }] };
    expect(video.safe({ model: "xai/grok-imagine-video-1.5", prompt: "hi", ...reference }).ok).toBe(
      true,
    );
    const lite = video.safe({ model: "xai/grok-imagine-video-1.5-lite", prompt: "hi", ...reference });
    expect(lite.ok).toBe(false);
    if (lite.ok) return;
    expect(lite.errors[0]).toMatchObject({
      code: "unsupported_capability",
      path: ["image"],
      meta: { route: "reference", routes: ["text", "image"] },
    });
    expect(
      video.safe({
        model: "xai/grok-imagine-video-1.5-lite",
        prompt: "hi",
        image: { url: "https://example.com/a.png" },
      }).ok,
    ).toBe(true);
  });

  test("xai's closing frame is per model: last_frame on 1.5, refused elsewhere", () => {
    const image = [
      { url: "https://example.com/a.png" },
      { url: "https://example.com/z.png", role: "last" as const },
    ];
    const params = video({ model: "xai/grok-imagine-video-1.5", prompt: "hi", image });
    expect(JSON.parse(JSON.stringify(params))).toEqual({
      model: "grok-imagine-video-1.5",
      prompt: "hi",
      image: { url: "https://example.com/a.png" },
      last_frame: { url: "https://example.com/z.png" },
    });
    for (const model of ["xai/grok-imagine-video", "xai/grok-imagine-video-1.5-lite"] as const) {
      const refused = video.safe({ model, prompt: "hi", image });
      expect(refused.ok, model).toBe(false);
      if (refused.ok) continue;
      expect(refused.errors[0]).toMatchObject({ code: "unsupported_param", path: ["image"] });
      expect(refused.errors[0]!.message).toContain("grok-imagine-video-1.5");
    }
  });

  test("xai's inline bytes compile to a data URL, and bytes with no type are refused", () => {
    // "Accepts a public URL, a base64-encoded data URL, or a file_id from the
    // xAI Files API." — OpenAPI ImageUrl (2026-11-12).
    const params = video({
      model: "xai/grok-imagine-video-1.5",
      prompt: "hi",
      image: [{ data: "iVBORw0KGgo=", mimeType: "image/png", role: "reference" }],
    });
    expect(JSON.parse(JSON.stringify(params))).toMatchObject({
      reference_images: [{ url: "data:image/png;base64,iVBORw0KGgo=" }],
    });
    // The type requires `mimeType` beside `data`; an untyped caller can omit it.
    const untyped = video.safe({
      model: "xai/grok-imagine-video-1.5",
      prompt: "hi",
      image: { data: "iVBORw0KGgo=" },
    } as never);
    expect(untyped.ok).toBe(false);
    if (untyped.ok) return;
    expect(untyped.errors[0]).toMatchObject({ code: "invalid_shape", path: ["image"] });
  });

  test("xai's prompt is optional once the request carries an image", () => {
    const params = video({
      model: "xai/grok-imagine-video-1.5",
      image: { url: "https://example.com/a.png" },
    });
    expect(JSON.parse(JSON.stringify(params))).toEqual({
      model: "grok-imagine-video-1.5",
      image: { url: "https://example.com/a.png" },
    });
    const textOnly = video.safe({ model: "xai/grok-imagine-video-1.5" });
    expect(textOnly.ok).toBe(false);
    if (textOnly.ok) return;
    expect(textOnly.errors[0]).toMatchObject({ code: "invalid_shape", path: ["prompt"] });
  });

  test("two images claiming one keyframe is a shape error, not a last-one-wins", () => {
    const result = video.safe({
      model: "kling/kling-v3",
      prompt: "hi",
      image: [{ url: "https://example.com/a.png" }, { url: "https://example.com/b.png" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "invalid_shape", path: ["image", 1] });
  });
});

// ---------------------------------------------------------------------------
// Refusals: the half of the loss contract a fixture cannot hold
// ---------------------------------------------------------------------------

/**
 * These probes pass values the **types** now refuse, and that is the point:
 * `luma/ray-2` narrows `duration` to `5 | 9`, so `8` is a compile error before
 * it is a run-time one. The `as never` casts are how a JavaScript caller — or
 * anyone who casts — reaches this code path, and the run-time half of the
 * contract has to keep working for them. (Same idiom as
 * `test/unified/image-presets.test.ts`.)
 */
describe("a value a model cannot serve is refused, never approximated", () => {
  test("a duration outside a closed enum lists the values that exist", () => {
    const result = video.safe({ model: "luma/ray-2", prompt: "hi", duration: 8 } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({
      code: "invalid_enum_value",
      path: ["duration"],
      meta: { allowed: [5, 9], value: 8 },
    });
    expect(result.errors[0]!.message).toContain("must be one of 5, 9 seconds");
  });

  test("the same miss at a provider whose bound is the endpoint's own table", () => {
    // Nothing about kling-v2-5-turbo's 5-or-10 is copied into the adapter: the
    // capability map lives in `v1-routes.ts` and answers here, at `duration`.
    const result = video.safe({ model: "kling/kling-v2-5-turbo", prompt: "hi", duration: 7 } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ path: ["duration"], meta: { allowed: [5, 10] } });
  });

  test("a tier a model has no size for is an error, not the next one down", () => {
    const result = video.safe({ model: "openai/sora-2", prompt: "hi", resolution: "1080p" } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({
      code: "invalid_enum_value",
      path: ["resolution"],
      meta: { allowed: ["720p"] },
    });
  });

  test("a tier no provider in the category renders is refused everywhere it is asked", () => {
    for (const model of ["luma/ray-2", "google/veo-3.0-generate-001", "vidu/viduq3-pro"]) {
      const result = video.safe({ model, prompt: "hi", resolution: "1440p" } as never);
      expect(result.ok, model).toBe(false);
      if (result.ok) continue;
      expect(result.errors[0], model).toMatchObject({
        code: "invalid_enum_value",
        path: ["resolution"],
      });
    }
  });

  test("a shape outside a provider's enum names that provider's list", () => {
    const result = video.safe({
      model: "google/veo-3.0-generate-001",
      prompt: "hi",
      aspectRatio: "4:3",
    } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({
      code: "invalid_enum_value",
      path: ["aspectRatio"],
      meta: { allowed: ["16:9", "9:16"] },
    });
  });

  test("a declared gap is the kernel's uniform message, at the canonical path", () => {
    const result = video.safe({ model: "luma/ray-2", prompt: "hi", seed: 7 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "unsupported_param", path: ["seed"] });
    expect(result.errors[0]!.message).toStartWith("`seed` is not supported by \"luma/ray-2\":");
  });

  test("a model-dependent gap is refused by the adapter, at the same path", () => {
    // `negativePrompt` is a `/v1/videos/*` field, so it is not a provider-wide
    // gap — which is why kling does not declare it and refuses it per model.
    expect(klingAdapter.unsupported).not.toHaveProperty("negativePrompt");
    const ok = video.safe({ model: "kling/kling-v3", prompt: "hi", negativePrompt: "blur" });
    expect(ok.ok).toBe(true);
    const refused = video.safe({ model: "kling/kling-3.0", prompt: "hi", negativePrompt: "blur" });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.errors[0]).toMatchObject({
      code: "unsupported_param",
      path: ["negativePrompt"],
    });
  });

  test("xai's classic model: no 1080p and no voice references, while 1.5 keeps both", () => {
    // "`grok-imagine-video` supports up to 720p." and "| Voice references |
    // Yes: Up to 3 voices | Not supported | Not supported |" (2026-11-12).
    const tier = video.safe({
      model: "xai/grok-imagine-video",
      prompt: "hi",
      resolution: "1080p",
    } as never);
    expect(tier.ok).toBe(false);
    if (!tier.ok) {
      expect(tier.errors[0]).toMatchObject({ code: "unsupported_capability", path: ["resolution"] });
    }
    const voices = { reference_audios: [{ voice_id: "eve" }] };
    const classic = video.safe({
      model: "xai/grok-imagine-video",
      prompt: "<AUDIO_0> speaks",
      ...voices,
    } as never);
    expect(classic.ok).toBe(false);
    if (!classic.ok) {
      expect(classic.errors[0]).toMatchObject({ code: "unsupported_param", path: ["reference_audios"] });
    }
    const params = video({ model: "xai/grok-imagine-video-1.5", prompt: "<AUDIO_0> speaks", ...voices });
    expect(JSON.parse(JSON.stringify(params))).toMatchObject(voices);
  });

  test("inline bytes at a URL-only provider name the gap rather than smuggling a data: URI", () => {
    const result = video.safe({
      model: "luma/ray-2",
      prompt: "hi",
      image: { data: "AAAA", mimeType: "image/png" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "unsupported_param", path: ["image"] });
  });

  test("a URL at a bytes-only provider does the same, the other way round", () => {
    const result = video.safe({
      model: "google/veo-3.0-generate-001",
      prompt: "hi",
      image: { url: "https://example.com/a.png" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]!.message).toContain("`gcsUri`");
  });

  test("a required field the vocabulary can express is reported at the word for it", () => {
    const result = video.safe({ model: "minimax/MiniMax-H3", prompt: "hi" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((issue) => issue.path)).toEqual([["duration"], ["resolution"]]);
  });
});

// ---------------------------------------------------------------------------
// The result is the provider's own Validated
// ---------------------------------------------------------------------------

describe("the result is the provider's own Validated", () => {
  test("openai: JSON body, request line, toSdk and a per-second estimate", () => {
    const params = video({
      model: "openai/sora-2-pro",
      prompt: "a red fox trotting through fresh snow",
      duration: 12,
      resolution: "1080p",
      aspectRatio: "16:9",
    });
    expect(JSON.parse(JSON.stringify(params))).toEqual({
      model: "sora-2-pro",
      prompt: "a red fox trotting through fresh snow",
      seconds: "12",
      size: "1920x1080",
    });
    expect(params.request.url).toBe("https://api.openai.com/v1/videos");
    expect(params.request.method).toBe("POST");
    expect(params.toSdk("openai")).toMatchObject({ model: "sora-2-pro", seconds: "12" });

    const safe = video.safe({
      model: "openai/sora-2-pro",
      prompt: "a red fox trotting through fresh snow",
      duration: 12,
      resolution: "1080p",
      aspectRatio: "16:9",
    });
    // 12 seconds at $0.70/s — the endpoint's own per-resolution rate table.
    expect(safe.ok && safe.estimate?.costUSD).toBeCloseTo(8.4, 6);
  });

  test("google: the SDK view re-nests what the wire body nests differently", () => {
    const params = video({
      model: "google/veo-3.0-generate-001",
      prompt: "a hummingbird in slow motion",
      duration: 8,
      aspectRatio: "9:16",
      negativePrompt: "text, watermark",
      n: 1,
    });
    expect(JSON.parse(JSON.stringify(params))).toEqual({
      instances: [{ prompt: "a hummingbird in slow motion" }],
      parameters: {
        durationSeconds: 8,
        aspectRatio: "9:16",
        negativePrompt: "text, watermark",
        sampleCount: 1,
      },
    });
    expect(params.toSdk("google")).toEqual({
      model: "veo-3.0-generate-001",
      prompt: "a hummingbird in slow motion",
      config: {
        numberOfVideos: 1,
        durationSeconds: 8,
        aspectRatio: "9:16",
        negativePrompt: "text, watermark",
      },
    });
  });

  test("kling: the same request, both route families, both duration encodings", () => {
    const request = { prompt: "a fox in snow", duration: 5, resolution: "1080p" } as const;
    const v1 = video({ model: "kling/kling-v3", ...request });
    const v3 = video({ model: "kling/kling-3.0", ...request });
    expect(JSON.parse(JSON.stringify(v1))).toMatchObject({ duration: "5", mode: "pro" });
    expect(JSON.parse(JSON.stringify(v3))).toMatchObject({
      settings: { duration: 5, resolution: "1080p" },
    });
  });
});

// ---------------------------------------------------------------------------
// providerOptions
// ---------------------------------------------------------------------------

describe("providerOptions", () => {
  test("deep-merges over the compiled body before validation", () => {
    const params = video({
      model: "google/veo-3.0-generate-001",
      prompt: "a hummingbird in slow motion",
      duration: 8,
      providerOptions: {
        // A nested override merges key-by-key: `durationSeconds` survives.
        google: { parameters: { personGeneration: "allow_adult" } },
      },
    });
    expect(JSON.parse(JSON.stringify(params))).toEqual({
      instances: [{ prompt: "a hummingbird in slow motion" }],
      parameters: { durationSeconds: 8, personGeneration: "allow_adult" },
    });
  });

  test("an override wins over the compiled value, and is validated like it", () => {
    const params = video({
      model: "openai/sora-2-pro",
      prompt: "a fox",
      duration: 8,
      // The 1024p pair has no canonical tier name; this is how it is reached.
      providerOptions: { openai: { size: "1792x1024" } },
    });
    expect(JSON.parse(JSON.stringify(params))).toMatchObject({ size: "1792x1024", seconds: "8" });
  });

  test("a block for another provider is ignored", () => {
    const params = video({
      model: "luma/ray-2",
      prompt: "a fox",
      providerOptions: { google: { parameters: { personGeneration: "allow_all" } } },
    });
    expect(Object.hasOwn(params, "parameters")).toBe(false);
  });

  test("an override the provider rejects says where it came from", () => {
    const result = video.safe({
      model: "openai/sora-2",
      prompt: "a fox",
      providerOptions: { openai: { seconds: "7" } },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // `seconds` and not `duration`: the caller wrote the wire key themselves,
    // so the adapter's declared provenance for it does not apply.
    expect(result.errors[0]!.path).toEqual(["seconds"]);
    expect(result.errors[0]!.message).toEndWith("(supplied via `providerOptions`)");
  });

  test("the escape hatch reaches a wire field the vocabulary has no word for", () => {
    const params = video({
      model: "luma/ray-2",
      prompt: "a fox",
      duration: 5,
      providerOptions: { luma: { loop: true, concepts: [{ key: "orbit_left" }] } },
    });
    expect(JSON.parse(JSON.stringify(params))).toMatchObject({
      duration: "5s",
      loop: true,
      concepts: [{ key: "orbit_left" }],
    });
  });
});

// ---------------------------------------------------------------------------
// Bounds the adapter deliberately did not copy
// ---------------------------------------------------------------------------

describe("bounds the adapter did not copy surface as the provider's own finding", () => {
  test("veo's 1080p-needs-8s pairing rule, reported at `duration`", () => {
    const result = video.safe({
      model: "google/veo-3.0-generate-001",
      prompt: "a fox",
      duration: 6,
      resolution: "1080p",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]!.path).toEqual(["duration"]);
    expect(result.errors[0]!.message).toContain("must be 8 when using 1080p resolution");
    // The wire name is quoted, so the bug report writes itself.
    expect(result.errors[0]!.message).toEndWith("(compiled from `parameters.durationSeconds`)");
  });

  test("lightricks' automatic duration is a per-model capability, reported at `duration`", () => {
    // An omitted duration compiles to the documented `null`; only the 2.5
    // models have it, and the endpoint's own check says which.
    const auto = video.safe({ model: "lightricks/ltx-2-5-fast", prompt: "a fox" });
    expect(auto.ok).toBe(true);
    const explicit = video.safe({ model: "lightricks/ltx-2-3-pro", prompt: "a fox" });
    expect(explicit.ok).toBe(false);
    if (explicit.ok) return;
    expect(explicit.errors[0]).toMatchObject({
      code: "unsupported_capability",
      path: ["duration"],
    });
    expect(explicit.errors[0]!.message).toContain("needs an explicit duration");
  });

  test("vidu's per-model, per-route duration bounds, reported at `duration`", () => {
    const result = video.safe({ model: "vidu/viduq1", prompt: "a fox", duration: 8 } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]!.path).toEqual(["duration"]);
    expect(result.errors[0]!.message).toContain("5 seconds");
  });

  test("vidu's `4k` is viduq4-preview's wire `4K` on both of its routes, and no other model's", () => {
    const url = "https://example.com/a.png";
    for (const [role, route] of [
      ["first", "img2video"],
      ["reference", "reference2video"],
    ] as const) {
      const result = video.safe({
        model: "vidu/viduq4-preview",
        prompt: "a fox",
        image: { url, role },
        resolution: "4k",
      });
      expect(result.ok, role).toBe(true);
      if (!result.ok) continue;
      expect(result.warnings, role).toEqual([]);
      const params = result.params as unknown as { resolution: string; request: { url: string } };
      expect(params.request.url).toBe(`https://api.vidu.com/ent/v2/${route}`);
      expect(params.resolution, role).toBe("4K");
    }

    const q3 = video.safe({
      model: "vidu/viduq3",
      prompt: "a fox",
      image: { url, role: "reference" },
      resolution: "4k",
    } as never);
    expect(q3.ok).toBe(false);
    if (q3.ok) return;
    // The endpoint answers, naming viduq3's own tiers.
    expect(q3.errors[0]!.path).toEqual(["resolution"]);
    expect(q3.errors[0]!.message).toContain('"viduq3" on reference2video');
  });

  test("a model this snapshot has not seen keeps every route open", () => {
    // It has already drawn `unknown_model`; gating it against tables that do
    // not describe it would be a guess dressed as a check.
    for (const model of ["runway/gen5", "vidu/viduq4", "kling/kling-9.9"]) {
      const result = video.safe({
        model,
        prompt: "a fox",
        image: { url: "https://example.com/a.png" },
      } as never);
      expect(result.ok, model).toBe(true);
    }
  });

  test("a tier with no shape beside it is refused where `ratio` carries the size", () => {
    // Runway's `ratio` members are pixel pairs, so a tier only picks between
    // entries of a shape — with no shape there is nothing to pick, and the
    // adapter says so instead of dropping the tier.
    const result = video.safe({ model: "runway/seedance2", prompt: "a fox", resolution: "1080p" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "unsupported_param", path: ["resolution"] });
    expect(result.errors[0]!.message).toContain("Pass `aspectRatio` alongside `resolution`");
  });

  test("a tier with no shape compiles to the model's own auto_<tier> token, exactly", () => {
    const result = video.safe({
      model: "runway/wan3",
      prompt: "a fox",
      resolution: "720p",
      image: { url: "https://example.com/a.png" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.params as unknown as Record<string, unknown>)["ratio"]).toBe("auto_720p");
    expect(result.params.warnings).toEqual([]);
  });

  test("Runway's documented tiers pick the pair: kling_4's 1080p square is 1440:1440", () => {
    const params = video({
      model: "runway/kling_4",
      prompt: "a fox",
      resolution: "1080p",
      aspectRatio: "1:1",
    }) as unknown as Record<string, unknown>;
    expect(params["ratio"]).toBe("1440:1440");
  });

  test("seedance2_fast / mini split their twelve sizes into 480p and 720p, and serve no 1080p", () => {
    for (const model of ["runway/seedance2_fast", "runway/seedance2_mini"] as const) {
      const square = (resolution: "480p" | "720p"): unknown =>
        (video({ model, prompt: "a fox", resolution, aspectRatio: "1:1" }) as unknown as Record<string, unknown>)[
          "ratio"
        ];
      expect(square("480p"), model).toBe("640:640");
      expect(square("720p"), model).toBe("960:960");
      const fullHd = video.safe({ model, prompt: "a fox", resolution: "1080p", aspectRatio: "1:1" } as never);
      expect(fullHd.ok, model).toBe(false);
      if (!fullHd.ok) {
        expect(fullHd.errors[0]).toMatchObject({ code: "invalid_enum_value", path: ["resolution"] });
      }
    }
  });

  test("Gemini Omni Flash 1.x's 360p sizes have no canonical tier and are never picked", () => {
    const plain = video({
      model: "runway/gemini_omni_flash_1.2",
      prompt: "a fox",
      aspectRatio: "16:9",
    }) as unknown as Record<string, unknown>;
    expect(plain["ratio"]).toBe("1280:720");
    const low = video.safe({
      model: "runway/gemini_omni_flash_1.2",
      prompt: "a fox",
      resolution: "480p",
      aspectRatio: "16:9",
    } as never);
    expect(low.ok).toBe(false);
    if (low.ok) return;
    expect(low.errors[0]).toMatchObject({ code: "invalid_enum_value", path: ["resolution"] });
  });

  test("h3_max's 768p answers a 720p request, and says so", () => {
    const result = video.safe({ model: "runway/h3_max", prompt: "a fox", resolution: "720p" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.params as unknown as Record<string, unknown>)["resolution"]).toBe("768p");
    expect(result.params.warnings.map((issue) => issue.code)).toEqual(["approximated_param"]);
  });

  test("a canonical-space failure stops before the provider validator runs", () => {
    const result = video.safe({
      model: "pixverse/v6",
      prompt: "a fox",
      image: { url: "https://example.com/a.png" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((issue) => issue.code)).toEqual(["unsupported_param"]);
    expect(result.errors[0]!.path).toEqual(["image"]);
    expect(result.errors[0]!.message).toContain("POST /openapi/v2/image/upload");
  });
});

// ---------------------------------------------------------------------------
// revana — one url, one id per model, and the validator owns the combination
// ---------------------------------------------------------------------------

describe("revana: the adapter compiles and `revana.video` decides", () => {
  const FRAME = "https://example.com/frame.png";
  const CLIP = "https://example.com/clip.mp4";
  const body = (params: Record<string, unknown>): unknown =>
    JSON.parse(JSON.stringify(video(params as never)));

  test("every input lands on the field of the same meaning, under `input`", () => {
    expect(
      body({
        model: "revana/kling-4.0",
        prompt: "a fox",
        image: [{ url: FRAME }, { url: FRAME, role: "last" }],
        duration: 8,
        resolution: "1080p",
        aspectRatio: "21:9",
        seed: 7,
        audio: true,
      }),
    ).toEqual({
      model: "kling-4.0",
      input: {
        prompt: "a fox",
        image_url: FRAME,
        end_image_url: FRAME,
        duration: 8,
        resolution: "1080p",
        aspect_ratio: "21:9",
        seed: 7,
        audio: true,
      },
    });
  });

  test("a combination the model does not offer is the API's own sentence, at `image`", () => {
    const result = video.safe({
      model: "revana/veo-3.1",
      prompt: "a fox",
      image: [{ url: FRAME, role: "reference" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ code: "unsupported_capability", path: ["image"] });
    expect(result.errors[0]!.message).toContain(
      '"veo-3.1" cannot take this combination of inputs. It takes: a prompt alone; `input.image_url`; ' +
        "`input.image_url` with `input.end_image_url`.",
    );
  });

  test("a picture rides along with a clip — the adapter does not forbid what the API takes", () => {
    // The motion-control models' `tasks` list only `video_to_video`, and their
    // routes need the character picture beside the clip. A per-field refusal in
    // the adapter would make that request unsayable.
    expect(
      body({
        model: "revana/kling-3.0-motion-control",
        prompt: "she waves",
        video: { url: CLIP },
        image: { url: FRAME },
      }),
    ).toEqual({
      model: "kling-3.0-motion-control",
      input: { prompt: "she waves", image_url: FRAME, video_url: CLIP },
    });
  });

  test("a tier is sent in the catalog's spelling", () => {
    expect(body({ model: "revana/veo-3.1", prompt: "a fox", resolution: "4k" })).toEqual({
      model: "veo-3.1",
      input: { prompt: "a fox", resolution: "4K" },
    });
  });

  test("a tier the model lacks is refused, and says where its other sizes are", () => {
    // `1440p` reaches no Revana model. `ltx-2.5-fast` lists a `2K`, but Revana
    // does not publish how many lines that is, so the two are not mapped.
    const result = video.safe({
      model: "revana/veo-3.1",
      prompt: "a fox",
      resolution: "1440p",
    } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({
      code: "invalid_enum_value",
      path: ["resolution"],
      meta: { allowed: ["720p", "1080p", "4k"], value: "1440p" },
    });
    expect(result.errors[0]!.message).toContain("providerOptions.revana.input.resolution");
  });

  test("a model with no resolutions answers in the API's words", () => {
    const result = video.safe({
      model: "revana/kling-2.1-master",
      prompt: "a fox",
      resolution: "720p",
    } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "unsupported_param", path: ["resolution"] });
    expect(result.errors[0]!.message).toContain('"kling-2.1-master" takes no `input.resolution`.');
  });

  test("a model that sets its own length refuses `duration`, at `duration`", () => {
    const result = video.safe({
      model: "revana/kling-3.0-motion-control",
      video: { url: CLIP },
      image: { url: FRAME },
      duration: 5,
    } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "unsupported_param", path: ["duration"] });
    expect(result.errors[0]!.message).toContain("sets its own length");
  });

  test("inline bytes are refused with the upload route that makes a URL", () => {
    const result = video.safe({
      model: "revana/veo-3.1",
      prompt: "a fox",
      image: { data: "iVBORw0KGgo=", mimeType: "image/png" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((issue) => issue.code)).toEqual(["unsupported_param"]);
    expect(result.errors[0]!.path).toEqual(["image"]);
    expect(result.errors[0]!.message).toContain("POST https://api.revana.si/v1/uploads");
  });

  test("a `data:` URL is refused too — by the validator's own https rule, at `image`", () => {
    const result = video.safe({
      model: "revana/veo-3.1",
      prompt: "a fox",
      image: { url: "data:image/png;base64,iVBORw0KGgo=" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "invalid_shape", path: ["image"] });
    expect(result.errors[0]!.message).toContain("must be a public https URL");
  });

  test("`negativePrompt` is sent and WARNED about — a route fact is never an error", () => {
    const result = video.safe({ model: "revana/veo-3.1", prompt: "a fox", negativePrompt: "blur" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(JSON.stringify(result.params))).toEqual({
      model: "veo-3.1",
      input: { prompt: "a fox", negative_prompt: "blur" },
    });
    expect(result.warnings.map((issue) => [issue.code, issue.path])).toEqual([
      ["unsupported_param", ["negativePrompt"]],
    ]);
    // …and on one of the two models whose routes took it, nothing at all.
    const taken = video.safe({
      model: "revana/kling-2.5-turbo-pro",
      prompt: "a fox",
      negativePrompt: "blur",
    });
    expect(taken.ok && taken.warnings).toEqual([]);
  });

  test("seedance-2.5 takes `SeedanceInput`: the same compile, and no `seed`", () => {
    expect(
      body({
        model: "revana/seedance-2.5",
        prompt: "a fox",
        duration: 30,
        resolution: "480p",
        aspectRatio: "21:9",
        audio: true,
      }),
    ).toEqual({
      model: "seedance-2.5",
      input: { prompt: "a fox", duration: 30, resolution: "480p", aspect_ratio: "21:9", audio: true },
    });
    const result = video.safe({ model: "revana/seedance-2.5", prompt: "a fox", seed: 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "unsupported_param", path: ["seed"] });
    expect(result.errors[0]!.message).toContain("`SeedanceInput`, which has no `seed`");
  });

  test("nemesis takes `NemesisInput`: a clip and its references are a canonical request", () => {
    expect(
      body({
        model: "revana/nemesis",
        video: { url: CLIP },
        image: [{ url: FRAME, role: "reference" }],
        resolution: "720p",
        roles: ["product"],
        guide: "scene",
      }),
    ).toEqual({
      model: "nemesis",
      input: {
        image_urls: [FRAME],
        video_url: CLIP,
        resolution: "720p",
        guide: "scene",
        roles: ["product"],
      },
    });
  });

  test("nemesis has no `duration`, no first frame and no shape — each refused at its own word", () => {
    const paths = (extra: Record<string, unknown>): unknown => {
      const result = video.safe({
        model: "revana/nemesis",
        video: { url: CLIP },
        image: [{ url: FRAME, role: "reference" }],
        ...extra,
      } as never);
      return result.ok ? "accepted" : result.errors.map((issue) => [issue.code, issue.path]);
    };
    expect(paths({ duration: 5 })).toEqual([["unsupported_param", ["duration"]]]);
    expect(paths({ aspectRatio: "16:9" })).toEqual([["unsupported_param", ["aspectRatio"]]]);
    expect(paths({ seed: 1 })).toEqual([["unsupported_param", ["seed"]]]);
    expect(paths({ image: [{ url: FRAME }, { url: FRAME, role: "reference" }] })).toEqual([
      ["unsupported_param", ["image"]],
    ]);
  });

  test("a lip-sync model is not in this roster: it warns, and `revana.video` names what it needs", () => {
    const result = video.safe({ model: "revana/bytedance-lipsync", video: { url: CLIP } } as never);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.warnings.map((issue) => issue.code)).toEqual(["unknown_model"]);
    expect(result.errors[0]!.message).toContain("needs `input.audio_url`");
  });

  test("a model this snapshot has not seen is sent as written", () => {
    const result = video.safe({
      model: "revana/veo-9",
      prompt: "a fox",
      duration: 9,
      resolution: "4k",
      aspectRatio: "16:9",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(JSON.stringify(result.params))).toEqual({
      model: "veo-9",
      input: { prompt: "a fox", duration: 9, resolution: "4k", aspect_ratio: "16:9" },
    });
  });

  test("`providerOptions.revana` reaches both levels of the body", () => {
    expect(
      body({
        model: "revana/pixverse-v6",
        prompt: "a fox",
        providerOptions: { revana: { max_cost_usd: 4, input: { resolution: "540p" } } },
      }),
    ).toEqual({
      model: "pixverse-v6",
      input: { prompt: "a fox", resolution: "540p" },
      max_cost_usd: 4,
    });
  });

  test("the result is `revana.video`'s Validated: request line, SDK view, listed price", () => {
    const request = {
      model: "revana/veo-3.1",
      prompt: "a fox",
      duration: 8,
      resolution: "4k",
      audio: true,
    } as const;
    const params = video(request);
    expect(params.request.url).toBe("https://api.revana.si/v1/generations");
    expect(params.request.method).toBe("POST");
    expect(params.toSdk("revana")).toEqual(JSON.parse(JSON.stringify(params)));
    // 8 seconds at the listed `4K+audio` rate.
    const safe = video.safe(request);
    expect(safe.ok && safe.estimate?.costUSD).toBeCloseTo(4.64, 6);
  });
});

// ---------------------------------------------------------------------------
// higgsfield — a route for a ref, and the route's row is the dispatch
// ---------------------------------------------------------------------------

describe("higgsfield: the roles on the route's row are the dispatch", () => {
  const FRAME = "https://example.com/frame.png";
  const LAST = "https://example.com/last.png";
  const CLIP = "https://example.com/clip.mp4";
  const body = (params: Record<string, unknown>): unknown =>
    JSON.parse(JSON.stringify(video(params as never)));
  const refused = (params: Record<string, unknown>): { code: string; path: unknown[]; message: string } => {
    const result = video.safe(params as never);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected a refusal");
    expect(result.errors.length).toBe(1);
    return result.errors[0]!;
  };

  test("text-to-video: the words Higgsfield spells one way, and the route id as the path", () => {
    const params = video({
      model: "higgsfield/bytedance/seedance-2.5/text-to-video",
      prompt: "a fox",
      duration: 5,
      resolution: "720p",
      aspectRatio: "16:9",
    });
    expect(JSON.parse(JSON.stringify(params))).toEqual({
      prompt: "a fox",
      duration: 5,
      aspect_ratio: "16:9",
      resolution: "720p",
    });
    expect(params.request.url).toBe("https://api.higgsfield.ai/bytedance/seedance-2.5/text-to-video");
    expect(params.toSdk("higgsfield")).toEqual({ input: JSON.parse(JSON.stringify(params)) });
  });

  test("the opening and closing frames land on whichever spelling the route has", () => {
    const image = [{ url: FRAME }, { url: LAST, role: "last" }];
    expect(body({ model: "higgsfield/alibaba/wan-3.0/image-to-video", prompt: "a fox", image })).toEqual({
      prompt: "a fox",
      image_url: FRAME,
      end_image_url: LAST,
    });
    expect(body({ model: "higgsfield/kling-video/v3.0/pro/image-to-video", image })).toEqual({
      image_url: FRAME,
      last_image_url: LAST,
    });
    expect(body({ model: "higgsfield/kling-video/omni/first-last-frame", prompt: "a fox", image })).toEqual({
      prompt: "a fox",
      first_frame_url: FRAME,
      last_frame_url: LAST,
    });
  });

  test("Genjutsu motion transfer: a clip and reference pictures, on the same generic path", () => {
    expect(
      body({
        model: "higgsfield/higgsfield/genjutsu/motion-transfer/v1.0",
        video: { url: CLIP },
        image: [{ url: FRAME, role: "reference" }],
        resolution: "720p",
      }),
    ).toEqual({ video_url: CLIP, image_urls: [FRAME], resolution: "720p" });
  });

  test("the two bodies docs/surfaces.md prints: a clip and a picture, with no route-specific call", () => {
    expect(
      body({
        model: "higgsfield/higgsfield/genjutsu/motion-transfer/v1.0",
        video: { url: CLIP },
        image: [{ url: FRAME, role: "reference" }],
      }),
    ).toEqual({ video_url: CLIP, image_urls: [FRAME] });
    expect(
      body({
        model: "higgsfield/kling-video/v3/motion-control/pro",
        video: { url: CLIP },
        image: { url: FRAME },
      }),
    ).toEqual({ video_url: CLIP, image_url: FRAME });
  });

  test("Kling motion control: a clip and the character's picture", () => {
    expect(
      body({
        model: "higgsfield/kling-video/v3/motion-control/pro",
        video: { url: CLIP },
        image: { url: FRAME },
        character_orientation: "video",
      }),
    ).toEqual({ video_url: CLIP, image_url: FRAME, character_orientation: "video" });
  });

  test("a route with only the list takes the clip as a one-element `video_urls`", () => {
    expect(
      body({ model: "higgsfield/higgsfield/cinema-studio/4.0", prompt: "a fox", video: { url: CLIP } }),
    ).toEqual({ prompt: "a fox", video_urls: [CLIP] });
  });

  test("a route with both takes the clip in `video_url`; `video_urls` stays its extra", () => {
    expect(
      body({
        model: "higgsfield/bytedance/seedance-2.5/video-edit",
        prompt: "make it dusk",
        video: { url: CLIP },
        video_urls: ["https://example.com/reference.mp4"],
      }),
    ).toEqual({
      prompt: "make it dusk",
      video_url: CLIP,
      video_urls: ["https://example.com/reference.mp4"],
    });
  });

  test("Genjutsu Restyle's required `preset_id` has no canonical word: the route reports it by its own name", () => {
    const model = "higgsfield/higgsfield/genjutsu/restyle/v1.0";
    const issue = refused({ model, video: { url: CLIP } });
    expect(issue).toMatchObject({ code: "invalid_shape", path: ["preset_id"] });
    expect(issue.message).toBe("`preset_id` is required by higgsfield/genjutsu/restyle/v1.0.");
    expect(body({ model, video: { url: CLIP }, preset_id: "229b2a75-05e4-4580-85f9-b47ee521a00d" })).toEqual({
      video_url: CLIP,
      preset_id: "229b2a75-05e4-4580-85f9-b47ee521a00d",
    });
  });

  test("a required picture that is missing is reported at `image`, not at a wire name", () => {
    const issue = refused({ model: "higgsfield/alibaba/wan-3.0/image-to-video", prompt: "a fox" });
    expect(issue).toMatchObject({ code: "invalid_shape", path: ["image"] });
    expect(issue.message).toContain("`image_url` is required by alibaba/wan-3.0/image-to-video");
  });

  test("a role the route has no parameter for is refused, naming the roles it serves", () => {
    const first = refused({
      model: "higgsfield/bytedance/seedance-2.5/text-to-video",
      prompt: "a fox",
      image: { url: FRAME },
    });
    expect(first).toMatchObject({ code: "unsupported_param", path: ["image"] });
    expect(first.message).toContain("It takes no picture at all");

    const unlabelled = refused({
      model: "higgsfield/alibaba/happy-horse/reference-to-video",
      prompt: "a fox",
      image: { url: FRAME },
    });
    expect(unlabelled.message).toContain("an image with no `role` is the opening frame");
    expect(unlabelled.message).toContain('It takes reference pictures (`role: "reference"`)');

    const reference = refused({
      model: "higgsfield/kling-video/v2.6/pro/image-to-video",
      prompt: "a fox",
      image: [{ url: FRAME }, { url: FRAME, role: "reference" }],
    });
    expect(reference.message).toContain('It takes an opening frame (`role: "first"`)');
  });

  test("a clip at a route that generates one is refused", () => {
    const issue = refused({
      model: "higgsfield/bytedance/seedance-2.5/text-to-video",
      prompt: "a fox",
      video: { url: CLIP },
    });
    expect(issue).toMatchObject({ code: "unsupported_param", path: ["video"] });
    expect(issue.message).toContain("declares no source-clip parameter");
  });

  test("inline bytes are refused with the upload route, for a picture and for a clip", () => {
    const picture = refused({
      model: "higgsfield/alibaba/wan-3.0/image-to-video",
      prompt: "a fox",
      image: { data: "aVZCT1J3MEtHZ28=", mimeType: "image/png" },
    });
    expect(picture).toMatchObject({ code: "unsupported_param", path: ["image"] });
    expect(picture.message).toContain("POST https://api.higgsfield.ai/files/generate-upload-url");

    const clip = refused({
      model: "higgsfield/higgsfield/genjutsu/restyle/v1.0",
      video: { data: "AAAA" },
      preset_id: "229b2a75-05e4-4580-85f9-b47ee521a00d",
    });
    expect(clip).toMatchObject({ code: "unsupported_param", path: ["video"] });
  });

  test("a tier is sent in the route's capitals, and one it cannot express is refused", () => {
    const model = "higgsfield/minimax/h3-lite/text-to-video";
    expect(body({ model, prompt: "a fox", resolution: "480p" })).toEqual({ prompt: "a fox", resolution: "480P" });
    const issue = refused({ model, prompt: "a fox", resolution: "720p" });
    expect(issue).toMatchObject({ code: "invalid_enum_value", path: ["resolution"] });
    expect(issue.message).toContain('`resolution` must be "480p" on `minimax/h3-lite/text-to-video`');
    // `768P` is the route's own size and not a canonical tier.
    expect(body({ model, prompt: "a fox", providerOptions: { higgsfield: { resolution: "768P" } } })).toEqual({
      prompt: "a fox",
      resolution: "768P",
    });
  });

  test("a route whose one size is not a tier refuses every tier", () => {
    const issue = refused({ model: "higgsfield/minimax/h3/text-to-video", prompt: "a fox", resolution: "1080p" });
    expect(issue).toMatchObject({ code: "invalid_enum_value", path: ["resolution"] });
    expect(issue.message).toContain("none of its values is a canonical tier");
  });

  test("a shape is sent in the route's own spelling, and one it does not list is refused", () => {
    const model = "higgsfield/bytedance/seedance-2.5/text-to-video";
    expect(body({ model, prompt: "a fox", aspectRatio: "32:18" })).toEqual({ prompt: "a fox", aspect_ratio: "16:9" });
    expect(refused({ model, prompt: "a fox", aspectRatio: "5:4" })).toMatchObject({
      code: "invalid_enum_value",
      path: ["aspectRatio"],
    });
  });

  test("a length outside the route's list or range is the route's own finding, at `duration`", () => {
    const listed = refused({ model: "higgsfield/kling-video/v2.6/pro/text-to-video", prompt: "a fox", duration: 7 });
    expect(listed).toMatchObject({ code: "invalid_enum_value", path: ["duration"] });
    expect(listed.message).toBe("`duration` must be 5 or 10 on kling-video/v2.6/pro/text-to-video; got 7.");

    const ranged = refused({ model: "higgsfield/bytedance/seedance-2.5/text-to-video", prompt: "a fox", duration: 99 });
    expect(ranged).toMatchObject({ code: "invalid_shape", path: ["duration"] });
    expect(ranged.message).toContain("at most 30");
  });

  test("a word the route has no parameter for is refused, counting the routes that have one", () => {
    const seed = refused({ model: "higgsfield/bytedance/seedance-2.5/text-to-video", prompt: "a fox", seed: 7 });
    expect(seed).toMatchObject({ code: "unsupported_param", path: ["seed"] });
    expect(seed.message).toContain("22 of the 86 Higgsfield video routes do take it");

    const ratio = refused({
      model: "higgsfield/bytedance/seedance-2.5/image-to-video",
      image: { url: FRAME },
      aspectRatio: "16:9",
    });
    expect(ratio).toMatchObject({ code: "unsupported_param", path: ["aspectRatio"] });
  });

  test("`n` is declared: no video route has a count", () => {
    const issue = refused({ model: "higgsfield/bytedance/seedance-2.5/text-to-video", prompt: "a fox", n: 2 });
    expect(issue).toMatchObject({ code: "unsupported_param", path: ["n"] });
  });

  test("the estimate is `higgsfield.video`'s, at the rate the request selects", () => {
    const result = video.safe({
      model: "higgsfield/bytedance/seedance-2.5/text-to-video",
      prompt: "a fox",
      duration: 5,
      resolution: "720p",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.estimate.costUSD).toBeCloseTo(1.3235, 4);
  });

  test("a route with no row: one-spelling words are sent on, a picture and a tier are not guessed", () => {
    const model = "higgsfield/some/newer-route";
    const result = video.safe({ model, prompt: "a fox", duration: 6, aspectRatio: "16:9", seed: 7 } as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(JSON.stringify(result.params))).toEqual({
      prompt: "a fox",
      seed: 7,
      duration: 6,
      aspect_ratio: "16:9",
    });
    expect(result.warnings.map((warning) => warning.code)).toContain("unknown_model");
    for (const [word, extra] of [
      ["image", { image: { url: FRAME } }],
      ["video", { video: { url: CLIP } }],
      ["resolution", { resolution: "720p" }],
    ] as const) {
      const issue = refused({ model, prompt: "a fox", ...extra });
      expect(issue).toMatchObject({ code: "unsupported_param", path: [word] });
      expect(issue.message).toContain("`providerOptions.higgsfield`");
    }
  });

  test("`finalize-draft` takes no canonical word and is not a ref", () => {
    const result = video.safe({ model: "higgsfield/bytedance/seedance-2.5/finalize-draft", prompt: "a fox" });
    expect(result.warnings.map((issue) => issue.code)).toContain("unknown_model");
  });
});

describe("the throwing form", () => {
  test("throws UnmodelValidationError labelled with the category", () => {
    expect(() => video({ model: "luma/ray-2", prompt: "hi", seed: 3 })).toThrow(
      UnmodelValidationError,
    );
    try {
      video({ model: "luma/ray-2", prompt: "hi", seed: 3 });
    } catch (error) {
      expect((error as Error).message).toContain("unmodel/video");
      expect((error as UnmodelValidationError).issues[0]!.path).toEqual(["seed"]);
    }
  });
});
