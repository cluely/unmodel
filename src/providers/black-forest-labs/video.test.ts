import { describe, expect, test } from "bun:test";
import { video, videoEdit, videoUpscale, flux3VideoCostUSD } from "./index";
import { video as unifiedVideo } from "../../unified/video";
import { upscale as unifiedUpscale } from "../../unified/upscale";

describe("black-forest-labs.video (FLUX 3 Video)", () => {
  test("t2v: validates and estimates exact cost", () => {
    const res = video.safe({
      mode: "t2v",
      prompt: "waves crashing on basalt cliffs",
      aspect_ratio: "16:9",
      duration: 10,
      resolution: "fhd",
      generate_audio: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.params.request.url).toBe("https://api.bfl.ai/v1/flux-3-video");
    expect(res.estimate.costUSD).toBeCloseTo(2.4, 6);
  });

  test("draft mode estimates $0.06/s; auto duration returns undefined", () => {
    const draft = video.safe({ mode: "t2v", prompt: "x", duration: 5, draft: true });
    expect(draft.ok).toBe(true);
    if (draft.ok) expect(draft.estimate.costUSD).toBeCloseTo(0.3, 6);

    const auto = video.safe({ mode: "t2v", prompt: "x", duration: "auto" });
    expect(auto.ok).toBe(true);
    if (auto.ok) expect(auto.estimate.costUSD).toBeUndefined();
  });

  test("i2v: supports single, pair, timed keyframes, and requires concrete duration for >=3 plain images", () => {
    const single = video.safe({
      mode: "i2v",
      prompt: "camera pushes in",
      keyframes: "https://example.com/start.png",
      duration: 6,
    });
    expect(single.ok).toBe(true);
    if (single.ok) expect(single.estimate.costUSD).toBeCloseTo(0.9, 6);

    const timed = video.safe({
      mode: "i2v",
      prompt: "morph",
      keyframes: [
        [0, "https://example.com/a.png"],
        [5.5, "https://example.com/b.png"],
      ],
    });
    expect(timed.ok).toBe(true);
    if (timed.ok) expect(timed.estimate.costUSD).toBeUndefined();

    const threeAuto = video.safe({
      mode: "i2v",
      prompt: "story",
      keyframes: [
        "https://example.com/1.png",
        "https://example.com/2.png",
        "https://example.com/3.png",
      ],
      duration: "auto",
    });
    expect(threeAuto.ok).toBe(false);

    const threeExplicit = video.safe({
      mode: "i2v",
      prompt: "story",
      keyframes: [
        "https://example.com/1.png",
        "https://example.com/2.png",
        "https://example.com/3.png",
      ],
      duration: 10,
    });
    expect(threeExplicit.ok).toBe(true);
  });

  test("v2v: caps duration at 15s and uses v2v pricing", () => {
    const res = video.safe({
      mode: "v2v",
      prompt: "continue smoothly",
      start_video: "https://example.com/clip.mp4",
      duration: 10,
      resolution: "uhd",
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.estimate.costUSD).toBeCloseTo(4.5, 6);

    const tooLong = video.safe({
      mode: "v2v",
      prompt: "continue",
      start_video: "https://example.com/clip.mp4",
      duration: 16,
    });
    expect(tooLong.ok).toBe(false);
  });

  test("draft_enhance: accepts draft_cache and rejects prompt", () => {
    const ok = video.safe({
      mode: "draft_enhance",
      draft_cache: "https://example.com/bundle.bin",
      resolution: "qhd",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.estimate.costUSD).toBeUndefined();
    expect(flux3VideoCostUSD({ mode: "draft_enhance", duration: 10 })).toBeUndefined();

    // @ts-expect-error prompt is not accepted in draft_enhance
    const bad = video.safe({
      mode: "draft_enhance",
      draft_cache: "https://example.com/bundle.bin",
      prompt: "nope",
    });
    expect(bad.ok).toBe(false);
  });

  test("unmodel/video compiles black-forest-labs/flux-3-video across t2v, i2v, v2v", () => {
    const t2v = unifiedVideo.safe({
      model: "black-forest-labs/flux-3-video",
      prompt: "aurora over mountains",
      duration: 8,
      resolution: "1080p",
      aspectRatio: "16:9",
      generate_audio: false,
    });
    expect(t2v.ok).toBe(true);
    if (!t2v.ok) return;
    expect(t2v.params.request.url).toBe("https://api.bfl.ai/v1/flux-3-video");
    expect(t2v.params.mode).toBe("t2v");
    expect(t2v.params.resolution).toBe("fhd");
    expect(t2v.estimate.costUSD).toBeCloseTo(1.92, 6);

    const i2v = unifiedVideo.safe({
      model: "black-forest-labs/flux-3-video",
      prompt: "transition",
      image: [
        { role: "first", url: "https://example.com/a.png" },
        { role: "last", url: "https://example.com/b.png" },
      ],
      duration: 5,
      resolution: "4k",
    });
    expect(i2v.ok).toBe(true);
    if (!i2v.ok) return;
    expect(i2v.params.mode).toBe("i2v");
    expect(i2v.params.keyframes).toEqual(["https://example.com/a.png", "https://example.com/b.png"]);
    expect(i2v.params.resolution).toBe("uhd");

    const v2v = unifiedVideo.safe({
      model: "black-forest-labs/flux-3-video",
      prompt: "extend",
      video: { url: "https://example.com/in.mp4" },
      duration: 6,
      resolution: "720p",
    });
    expect(v2v.ok).toBe(true);
    if (!v2v.ok) return;
    expect(v2v.params.mode).toBe("v2v");
    expect(v2v.params.start_video).toBe("https://example.com/in.mp4");
    expect(v2v.estimate.costUSD).toBeCloseTo(1.26, 6);
  });
});

describe("black-forest-labs.videoEdit & videoUpscale", () => {
  test("videoEdit validates /v1/flux-tools/video-edit-v1", () => {
    const res = videoEdit.safe({
      video: "https://example.com/clip.mp4",
      prompt: "change the sky to dusk",
      safety_tolerance: 3,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.params.request.url).toBe("https://api.bfl.ai/v1/flux-tools/video-edit-v1");
      expect(res.estimate.costUSD).toBeUndefined();
    }

    expect(videoEdit.safe({ video: "https://example.com/a.mp4", prompt: "" }).ok).toBe(false);
  });

  test("videoUpscale validates /v1/flux-tools/video-upscale-v1 and compiles via unmodel/upscale", () => {
    const res = videoUpscale.safe({
      input_video: "https://example.com/clip.mp4",
      prompt: "crisp foliage",
      creativity: 0,
      upscale_factor: 2.5,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.params.request.url).toBe("https://api.bfl.ai/v1/flux-tools/video-upscale-v1");
      expect(res.estimate.costUSD).toBeUndefined();
    }

    expect(
      videoUpscale.safe({ input_video: "https://example.com/clip.mp4", upscale_factor: 4 }).ok,
    ).toBe(false);

    const unified = unifiedUpscale.safe({
      model: "black-forest-labs/flux-tools/video-upscale-v1",
      source: { url: "https://example.com/clip.mp4" },
      factor: 2,
      prompt: "sharp details",
      creativity: 1,
    });
    expect(unified.ok).toBe(true);
    if (!unified.ok) return;
    expect(unified.params.request.url).toBe("https://api.bfl.ai/v1/flux-tools/video-upscale-v1");
    expect(unified.params.input_video).toBe("https://example.com/clip.mp4");
    expect(unified.params.upscale_factor).toBe(2);
  });
});
