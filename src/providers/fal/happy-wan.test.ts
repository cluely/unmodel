/**
 * HappyWan on fal — ten endpoints, five route shapes, two price tiers.
 *
 * Standard (`alibaba/happy-wan/*`) and Prime (`alibaba/happy-wan/prime/*`)
 * publish byte-identical request schemas per route, so every case below runs
 * against BOTH tiers. What differs per route is exactly what the cases pin:
 *
 * - `duration` is `anyOf[integer 2..45, null]` — `null` is a real value (the
 *   model picks the length), not an absent one.
 * - `edit-video` has no `duration` and no `aspect_ratio` (the output follows the
 *   source clip); `extend-video` has `duration` but no `aspect_ratio`.
 * - `reference-to-video`'s clip list is `reference_video_urls` — the canonical
 *   `video` lands there — while edit/extend take the subject clip in
 *   `video_url` and keep `reference_video_urls` (max 9, not 10) as an extra.
 */

import { describe, expect, test } from "bun:test";
import { video as unified } from "../../unified/video";
import { video } from "./video";
import { FAL_RATES } from "./gen/pricing.gen";
import { falCostUSD, falPriceNote } from "./pricing";

const PROMPT = "a paper boat drifting down a rain gutter";
const CLIP = "https://example.com/clip.mp4";
const FRAME = "https://example.com/frame.png";
const VOICE = "https://example.com/voice.mp3";

type Tier = "alibaba/happy-wan" | "alibaba/happy-wan/prime";

const TIERS: Tier[] = ["alibaba/happy-wan", "alibaba/happy-wan/prime"];

function id(tier: Tier, route: string): string {
  return `${tier}/${route}`;
}

function errorsAt(result: { ok: boolean; errors?: readonly { path?: readonly unknown[] }[] }): unknown[] {
  return result.ok ? [] : (result.errors ?? []).map((error) => error.path?.[0]);
}

describe("wire — `fal.video`", () => {
  test.each(TIERS)("%s: every route routes to its published id from a minimal body", (tier) => {
    for (const route of ["text-to-video", "image-to-video", "reference-to-video"]) {
      const result = video.safe({ endpoint: id(tier, route), prompt: PROMPT } as never);
      expect(result.ok, route).toBe(true);
      if (result.ok) expect(result.params.request.url).toBe(`https://queue.fal.run/${id(tier, route)}`);
    }
    for (const route of ["edit-video", "extend-video"]) {
      const result = video.safe({ endpoint: id(tier, route), prompt: PROMPT, video_url: CLIP } as never);
      expect(result.ok, route).toBe(true);
      if (result.ok) expect(result.params.request.url).toBe(`https://queue.fal.run/${id(tier, route)}`);
    }
  });

  test.each(TIERS)("%s: `duration` is a whole number of seconds in 2..45, or null", (tier) => {
    for (const route of ["text-to-video", "extend-video"]) {
      const body = { endpoint: id(tier, route), prompt: PROMPT, video_url: CLIP };
      for (const duration of [2, 45, null]) {
        expect(video.safe({ ...body, duration } as never).ok, `${route} ${duration}`).toBe(true);
      }
      for (const duration of [1, 46, 5.5, "5"]) {
        const result = video.safe({ ...body, duration } as never);
        expect(errorsAt(result), `${route} ${duration}`).toEqual(["duration"]);
      }
    }
  });

  test.each(TIERS)("%s: edit-video declares no `duration` — a warning naming the endpoint", (tier) => {
    const result = video.safe({ endpoint: id(tier, "edit-video"), prompt: PROMPT, video_url: CLIP, duration: 5 } as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const warning = result.warnings.find((issue) => issue.code === "unknown_param");
    expect(warning?.path).toEqual(["duration"]);
    expect(warning?.message).toContain(id(tier, "edit-video"));
  });

  test.each(TIERS)("%s: edit and extend require the source clip", (tier) => {
    for (const route of ["edit-video", "extend-video"]) {
      expect(errorsAt(video.safe({ endpoint: id(tier, route), prompt: PROMPT } as never)), route).toEqual(["video_url"]);
    }
  });

  test.each(TIERS)("%s: reference clips cap at 10 on reference-to-video and 9 beside a source clip", (tier) => {
    const ten = Array.from({ length: 10 }, () => CLIP);
    expect(video.safe({ endpoint: id(tier, "reference-to-video"), prompt: PROMPT, reference_video_urls: ten } as never).ok).toBe(true);
    for (const route of ["edit-video", "extend-video"]) {
      const result = video.safe({ endpoint: id(tier, route), prompt: PROMPT, video_url: CLIP, reference_video_urls: ten } as never);
      expect(errorsAt(result), route).toEqual(["reference_video_urls"]);
    }
  });

  test.each(TIERS)("%s: image-to-video takes either frame, both, or neither", (tier) => {
    const endpoint = id(tier, "image-to-video");
    for (const frames of [{}, { start_image_url: FRAME }, { end_image_url: FRAME }, { start_image_url: null, end_image_url: null }]) {
      expect(video.safe({ endpoint, prompt: PROMPT, ...frames } as never).ok, JSON.stringify(frames)).toBe(true);
    }
  });
});

describe("unified — `unmodel/video`", () => {
  test.each(TIERS)("%s: text-to-video compiles duration, tier and shape verbatim", (tier) => {
    const result = unified.safe({
      model: `fal/${id(tier, "text-to-video")}`,
      prompt: PROMPT,
      duration: 10,
      resolution: "720p",
      aspectRatio: "16:9",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([]);
    const { request, ...body } = result.params as unknown as { request: { url: string } } & Record<string, unknown>;
    expect(body).toEqual({ prompt: PROMPT, duration: 10, resolution: "720p", aspect_ratio: "16:9" });
    expect(request.url).toBe(`https://queue.fal.run/${id(tier, "text-to-video")}`);
  });

  test.each(TIERS)("%s: a duration outside 2..45 is refused at `duration` with the bounds", (tier) => {
    const result = unified.safe({ model: `fal/${id(tier, "text-to-video")}`, prompt: PROMPT, duration: 60 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: "invalid_shape", path: ["duration"], meta: { min: 2, max: 45 } });
  });

  test.each(TIERS)("%s: image-to-video maps first and last frames onto start/end_image_url", (tier) => {
    const result = unified.safe({
      model: `fal/${id(tier, "image-to-video")}`,
      prompt: PROMPT,
      image: [{ url: FRAME }, { url: FRAME, role: "last" }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.params).toMatchObject({ start_image_url: FRAME, end_image_url: FRAME });
  });

  test.each(TIERS)("%s: reference-to-video takes the clip as a one-element reference_video_urls", (tier) => {
    const result = unified.safe({
      model: `fal/${id(tier, "reference-to-video")}`,
      prompt: PROMPT,
      image: [{ url: FRAME, role: "reference" }],
      video: { url: CLIP },
      reference_audio_urls: [VOICE],
    } as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.params).toMatchObject({
      reference_image_urls: [FRAME],
      reference_video_urls: [CLIP],
      reference_audio_urls: [VOICE],
    });
  });

  test.each(TIERS)("%s: edit-video takes the subject clip, refuses length and shape, keeps extra clips", (tier) => {
    const model = `fal/${id(tier, "edit-video")}`;
    const ok = unified.safe({ model, prompt: PROMPT, video: { url: CLIP }, reference_video_urls: [CLIP] } as never);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.params).toMatchObject({ video_url: CLIP, reference_video_urls: [CLIP] });

    const refused = unified.safe({ model, prompt: PROMPT, video: { url: CLIP }, duration: 5, aspectRatio: "16:9" });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.errors.map((error) => [error.code, error.path?.[0]])).toEqual([
      ["unsupported_param", "duration"],
      ["unsupported_param", "aspectRatio"],
    ]);
  });

  test.each(TIERS)("%s: extend-video takes the clip and a length, and refuses a shape", (tier) => {
    const model = `fal/${id(tier, "extend-video")}`;
    const ok = unified.safe({ model, prompt: PROMPT, video: { url: CLIP }, duration: 8, resolution: "1080p" });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.params).toMatchObject({ video_url: CLIP, duration: 8, resolution: "1080p" });

    const refused = unified.safe({ model, prompt: PROMPT, video: { url: CLIP }, aspectRatio: "16:9" });
    expect(errorsAt(refused)).toEqual(["aspectRatio"]);
  });
});

describe("pricing", () => {
  const LIST = {
    "alibaba/happy-wan": [0.05, 0.1, 0.2],
    "alibaba/happy-wan/prime": [0.068, 0.14, 0.28],
  } as const;

  test.each(TIERS)("%s: list rates per output second at 480p/720p/1080p, never the launch discount", (tier) => {
    for (const route of ["text-to-video", "image-to-video", "reference-to-video", "edit-video", "extend-video"]) {
      const rate = FAL_RATES[id(tier, route) as keyof typeof FAL_RATES] as { unit?: string; tiers?: readonly { usd: number }[] };
      expect(rate.unit, route).toBe("conditional");
      expect(rate.tiers?.slice(0, 3).map((row) => row.usd), route).toEqual([...LIST[tier]]);
    }
  });

  test("Prime bills input video at its own rate; standard bills it at the output rate", () => {
    const prime = FAL_RATES["alibaba/happy-wan/prime/edit-video"] as { tiers?: readonly { usd: number }[] };
    expect(prime.tiers?.slice(3).map((row) => row.usd)).toEqual([0.0408, 0.084, 0.168]);
    expect(falPriceNote("alibaba/happy-wan/edit-video")).toContain("input video seconds are billed too, at the same rate");
    expect(falPriceNote("alibaba/happy-wan/prime/edit-video")).toContain("$0.168 per input video second at 1080p output");
  });

  test("a conditional rate is never an estimate; the note carries the tiers instead", () => {
    expect(falCostUSD("alibaba/happy-wan/text-to-video", { prompt: PROMPT, duration: 5, resolution: "720p" })).toBeUndefined();
    expect(falPriceNote("alibaba/happy-wan/text-to-video")).toContain("$0.1 per second at 720p");
  });
});
