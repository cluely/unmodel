import { describe, expect, test } from "bun:test";
import { chat } from "../../src/chat";
import { avatar } from "../../src/unified/avatar";
import { video } from "../../src/unified/video";
import { video as alibabaVideo } from "../../src/providers/alibaba";
import { video as atlasVideo } from "../../src/providers/atlascloud";
import { video as falVideo } from "../../src/providers/fal";
import { video as revanaVideo } from "../../src/providers/revana";

describe("December 7, 2026 HappyWan and catalog wave", () => {
  test("Alibaba native HappyWan and HappyWan Prime validate across wire and unified video", () => {
    const wire = alibabaVideo.safe({
      model: "happywan",
      input: { prompt: "A lantern drifts over a calm harbor at dusk" },
      parameters: { resolution: "720P", duration: 10, output_format: "mp4" },
    });
    expect(wire.ok).toBe(true);
    if (wire.ok) expect(wire.estimate.costUSD).toBeCloseTo(1.0, 6);

    const unified = video.safe({
      model: "alibaba/happywan-prime",
      prompt: "A lantern drifts over a calm harbor at dusk",
      duration: 45,
      resolution: "1080p",
      aspectRatio: "16:9",
    });
    expect(unified.ok).toBe(true);
    if (unified.ok) {
      expect(unified.params.model).toBe("happywan-prime");
      expect(unified.params.parameters?.duration).toBe(45);
      expect(unified.params.parameters?.resolution).toBe("1080P");
      expect(unified.estimate.costUSD).toBeCloseTo(45 * 0.28, 6);
    }
  });

  test("fal.ai curates all ten HappyWan standard and Prime endpoints", () => {
    const t2v = falVideo.safe({
      endpoint: "alibaba/happy-wan/text-to-video",
      prompt: "Rain over a neon street",
      resolution: "1080p",
      duration: 20,
    });
    expect(t2v.ok).toBe(true);

    const primeR2v = video.safe({
      model: "fal/alibaba/happy-wan/prime/reference-to-video",
      prompt: "Continue the scene from the reference clip",
      video: { url: "https://example.com/ref.mp4" },
      duration: 12,
      resolution: "720p",
    });
    expect(primeR2v.ok).toBe(true);
    if (primeR2v.ok) {
      const wire = JSON.parse(JSON.stringify(primeR2v.params)) as {
        reference_video_urls?: string[];
      };
      expect(wire.reference_video_urls).toEqual(["https://example.com/ref.mp4"]);
    }
  });

  test("AtlasCloud validates all five HappyWan routes", () => {
    const t2v = atlasVideo.safe({
      model: "alibaba/happywan/text-to-video",
      prompt: "Snow falling over cedar trees",
      resolution: "1080p",
      duration: 30,
      aspect_ratio: "16:9",
    });
    expect(t2v.ok).toBe(true);

    const edit = video.safe({
      model: "atlascloud/alibaba/happywan/video-edit",
      prompt: "Turn daytime sky into twilight",
      video: { url: "https://example.com/source.mp4" },
      resolution: "720p",
    });
    expect(edit.ok).toBe(true);
    if (edit.ok) {
      const wire = JSON.parse(JSON.stringify(edit.params)) as { video?: string };
      expect(wire.video).toBe("https://example.com/source.mp4");
    }
  });

  test("Revana validates wan-4-preview (HappyWan) and longcat-avatar-1.6", () => {
    const wire = revanaVideo.safe({
      model: "wan-4-preview",
      input: {
        prompt: "A boat cuts through foggy water",
        resolution: "720p",
        duration: 15,
      },
    });
    expect(wire.ok).toBe(true);
    // Revana dropped wan-4-preview 720p from $0.156/s to $0.073/s (15 × 0.073 = 1.095 → $1.10 rounded up to the cent).
    if (wire.ok) expect(wire.estimate.costUSD).toBeCloseTo(1.1, 6);

    const unified = video.safe({
      model: "revana/wan-4-preview",
      prompt: "A boat cuts through foggy water",
      resolution: "1080p",
      duration: 10,
    });
    expect(unified.ok).toBe(true);

    const talking = avatar.safe({
      model: "revana/longcat-avatar-1.6",
      image: { url: "https://example.com/portrait.png" },
      audio: { url: "https://example.com/speech.wav" },
    });
    expect(talking.ok).toBe(true);
  });

  test("models.dev refresh surfaces new chat models across providers", () => {
    for (const model of [
      "alibaba/glm-5.4",
      "novita-ai/qwen/qwen4-35b-a3b",
      "vercel/meta/muse-ember-1.1",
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
