import { describe, expect, test } from "bun:test";
import { chat } from "../../src/chat";
import { image } from "../../src/unified/image";
import { imageEdit } from "../../src/unified/image-edit";
import { threeD } from "../../src/unified/3d";
import { video } from "../../src/unified/video";
import { chat as googleChat, checkChat as googleCheckChat } from "../../src/providers/google";
import { createGoogleVertex } from "../../src/providers/google-vertex";
import { chat as metaChat } from "../../src/providers/meta";
import { threeD as tripoThreeD } from "../../src/providers/tripo3d";
import {
  image as falImage,
  imageEdit as falImageEdit,
  upscale as falUpscale,
  threeD as falThreeD,
} from "../../src/providers/fal";
import { video as atlasVideo } from "../../src/providers/atlascloud";
import { video as revanaVideo, videoQueue as revanaQueue } from "../../src/providers/revana";

const vertex = createGoogleVertex({ project: "test-proj", location: "global" });

describe("December 8, 2026 model sweep", () => {
  test("Google Nano Banana 3 validates on native Google and Google Vertex", () => {
    const g = googleChat.safe({
      model: "gemini-nano-banana-3",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" },
              imageMetadata: { referenceType: "BASE_IMAGE" },
            },
            {
              inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" },
              imageMetadata: { referenceType: "MASK" },
            },
            { text: "Swap the vase for a ceramic pitcher" },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: "16:9", imageSize: "8K", background: "TRANSPARENT" },
      },
      tools: [{ googleSearch: {} }],
    });
    expect(g.ok).toBe(true);
    if (g.ok) expect(g.warnings).toEqual([]);

    const v = vertex.chat.safe({
      model: "gemini-nano-banana-3",
      contents: [{ role: "user", parts: [{ text: "A studio icon on transparent background" }] }],
      generationConfig: {
        responseModalities: ["IMAGE"],
        imageConfig: { imageSize: "8K", background: "TRANSPARENT", task: "SVG_LAYERING" },
      },
    });
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.warnings).toEqual([]);
  });

  test("fal curates Nano Banana 3 (all 8 routes), Nano Banana 2.1, and Tripo H3.5", () => {
    // Unified image + image-edit for Nano Banana 3 & 2.1
    const nb3Img = image.safe({
      model: "fal/google/nano-banana-3",
      prompt: "Isometric brass telescope",
      aspectRatio: "16:9",
      resolution: "4k",
    });
    expect(nb3Img.ok).toBe(true);

    const nb3Edit = imageEdit.safe({
      model: "fal/google/nano-banana-3/edit",
      operation: "edit",
      prompt: "Isolate the telescope onto a transparent background",
      image: { url: "https://example.com/telescope.png" },
    });
    expect(nb3Edit.ok).toBe(true);

    const nb21 = falImage.safe({
      endpoint: "google/nano-banana-2.1",
      prompt: "A minimalist poster",
      resolution: "2K",
    });
    expect(nb21.ok).toBe(true);

    // Provider-native Nano Banana 3 specialized routes
    expect(
      falUpscale.safe({
        endpoint: "google/nano-banana-3/upsample",
        image_urls: ["https://example.com/a.png"],
        resolution: "8K",
      }).ok,
    ).toBe(true);
    expect(
      falImageEdit.safe({
        endpoint: "google/nano-banana-3/layer-decomposition",
        image_url: "https://example.com/poster.png",
        num_layers: 4,
      }).ok,
    ).toBe(true);
    expect(
      falImageEdit.safe({
        endpoint: "google/nano-banana-3/segment",
        image_url: "https://example.com/room.png",
        placement: "original",
      }).ok,
    ).toBe(true);
    expect(
      falImageEdit.safe({
        endpoint: "google/nano-banana-3/dense-perception",
        image_url: "https://example.com/room.png",
        task: "metric_depth",
      }).ok,
    ).toBe(true);
    expect(
      falImageEdit.safe({
        endpoint: "google/nano-banana-3/svg-layering",
        prompt: "A flat vector badge with editable text",
      }).ok,
    ).toBe(true);
    expect(
      falImageEdit.safe({
        endpoint: "google/nano-banana-3/video-to-image",
        prompt: "Extract a keyframe poster",
        video_url: "https://example.com/clip.mp4",
      }).ok,
    ).toBe(true);

    // Tripo H3.5 on fal (wire + unified 3D)
    const h35Fal = threeD.safe({
      model: "fal/tripo3d/h3.5/text-to-3d",
      prompt: "A brass astrolabe",
    });
    expect(h35Fal.ok).toBe(true);
    expect(
      falThreeD.safe({
        endpoint: "tripo3d/h3.5/image-to-3d",
        image_url: "https://example.com/astrolabe.png",
        upscale: true,
      }).ok,
    ).toBe(true);
  });

  test("Tripo H3.5 (v3.5-20261108) validates natively and through unmodel/3d", () => {
    const wire = tripoThreeD.safe({
      model: "v3.5-20261108",
      prompt: "A brass astrolabe",
      upscale: true,
      geometry_quality: "detailed",
      face_limit: 5_000_000,
    });
    expect(wire.ok).toBe(true);
    if (wire.ok) expect(wire.estimate.costUSD).toBeCloseTo(0.55, 8);

    const unified = threeD.safe({
      model: "tripo3d/v3.5-20261108",
      prompt: "A brass astrolabe",
    });
    expect(unified.ok).toBe(true);
  });

  test("Meta Muse Ember 1.1 validates natively with flat pricing", () => {
    const r = metaChat.safe({
      model: "muse-ember-1.1",
      messages: [{ role: "user", content: "hello world!" }],
      max_completion_tokens: 100,
      reasoning_effort: "max",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings).toEqual([]);
      expect(r.estimate.costUSD).toBeCloseTo((7 * 0.07 + 100 * 0.35) / 1e6, 12);
    }
  });

  test("HappyWan Prime validates on AtlasCloud and Revana", () => {
    const atlas = atlasVideo.safe({
      model: "alibaba/happywan-prime/text-to-video",
      prompt: "Waves breaking against basalt cliffs",
      resolution: "1080p",
      duration: 15,
    });
    expect(atlas.ok).toBe(true);

    const atlasUnified = video.safe({
      model: "atlascloud/alibaba/happywan-prime/video-extend",
      prompt: "Continue the camera glide",
      video: { url: "https://example.com/clip.mp4" },
      duration: 8,
    });
    expect(atlasUnified.ok).toBe(true);

    const revWire = revanaVideo.safe({
      model: "happywan-prime",
      input: { prompt: "Waves breaking against basalt cliffs", resolution: "720p", duration: 10 },
    });
    expect(revWire.ok).toBe(true);

    const revUnified = video.safe({
      model: "revana/happywan-prime",
      prompt: "Waves breaking against basalt cliffs",
      resolution: "1080p",
      duration: 10,
    });
    expect(revUnified.ok).toBe(true);

    // Reference video_urls bill at +video_input (clip length unknown), so costUSD is declined.
    const revRefVideo = revanaVideo.safe({
      model: "happywan-prime",
      input: {
        prompt: "Waves",
        video_urls: ["https://example.com/a.mp4"],
        resolution: "720p",
        duration: 10,
      },
    });
    expect(revRefVideo.ok).toBe(true);
    if (revRefVideo.ok) expect(revRefVideo.estimate.costUSD).toBeUndefined();

    const revRefQueue = revanaQueue.safe({
      model: "happywan-prime",
      prompt: "Waves",
      video_urls: ["https://example.com/a.mp4"],
      resolution: "720p",
      duration: 10,
    });
    expect(revRefQueue.ok).toBe(true);
    if (revRefQueue.ok) expect(revRefQueue.estimate.costUSD).toBeUndefined();
  });

  test("google.checkChat prices gemini-nano-banana-3 and fal/google/nano-banana-2.1 types thinking_level medium", () => {
    const report = googleCheckChat({
      modelVersion: "gemini-nano-banana-3",
      candidates: [{ finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 1120 },
    });
    expect(report.costUSD).toBeCloseTo(0.0351, 8);

    const nb21 = image.safe({
      model: "fal/google/nano-banana-2.1",
      prompt: "A red bicycle",
      thinking_level: "medium",
    });
    expect(nb21.ok).toBe(true);
    if (nb21.ok) expect(nb21.warnings).toEqual([]);
  });

  test("models.dev refresh exposes December 2026 models through unmodel/chat", () => {
    for (const model of [
      "openrouter/google/gemini-nano-banana-3",
      "openrouter/meta/muse-ember-1.1:free",
      "vercel/meta/muse-ember-1.1",
      "upstage/solar-mini-4-5",
    ] as const) {
      const outcome = chat.safe({
        model,
        messages: [{ role: "user", content: "Hello" }],
      });
      expect(outcome.ok).toBe(true);
      if (outcome.ok) expect(outcome.warnings).toEqual([]);
    }
  });
});
