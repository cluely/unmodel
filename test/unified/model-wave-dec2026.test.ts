import { describe, expect, test } from "bun:test";
import { chat } from "../../src/chat";
import { image } from "../../src/unified/image";
import { imageEdit } from "../../src/unified/image-edit";
import { video } from "../../src/unified/video";
import { upscale } from "../../src/unified/upscale";
import { tts } from "../../src/unified/tts";
import { threeD } from "../../src/unified/3d";
import {
  imageFlux3 as bflImageFlux3,
  video as bflVideo,
  videoEdit as bflVideoEdit,
  videoUpscale as bflVideoUpscale,
} from "../../src/providers/black-forest-labs";
import {
  image as bytedanceImage,
  video as bytedanceVideo,
  tts as bytedanceTts,
  checkTts as checkBytedanceTts,
} from "../../src/providers/bytedance";
import { video as atlasVideo } from "../../src/providers/atlascloud";
import {
  image as falImage,
  imageEdit as falImageEdit,
  video as falVideo,
  tts as falTts,
  threeD as falThreeD,
} from "../../src/providers/fal";

describe("December 2026 model wave", () => {
  test("OpenAI healthcare models validate via unmodel/chat", () => {
    const req = chat.safe({
      model: "openai/gpt-6.2-astra-healthcare",
      messages: [{ role: "user", content: "Summarize clinical notes." }],
    });
    expect(req.ok).toBe(true);
    if (req.ok) expect(req.warnings).toEqual([]);
  });

  test("ByteDance: Seedance 2.5 4K, Seedream 5.5 2880x2880 ultra tier, and native Seed Audio 1.5", () => {
    const v4k = bytedanceVideo.safe({
      model: "dreamina-seedance-2-5-260628",
      content: [{ type: "text", text: "aerial alpine shot" }],
      resolution: "4k",
      duration: 5,
    });
    expect(v4k.ok).toBe(true);
    if (v4k.ok) expect(v4k.estimate.costUSD).toBeCloseTo(0.914 * 5, 6);

    const imgUltra = bytedanceImage.safe({
      model: "dola-seedream-5-5-261028",
      prompt: "architectural sketch",
      size: "2880x2880",
    });
    expect(imgUltra.ok).toBe(true);
    if (imgUltra.ok) expect(imgUltra.estimate.costUSD).toBeCloseTo(0.079, 6);

    const audio = bytedanceTts.safe({
      model: "dola-seed-audio-1-5-261128",
      content: [{ type: "text", text: "Rain on cobblestones." }],
    });
    expect(audio.ok).toBe(true);
    if (audio.ok) {
      expect(audio.params.request.url).toBe(
        "https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations",
      );
    }

    const report = checkBytedanceTts({
      content: { audios: [{ url: "https://example.com/a.wav" }] },
      usage: { duration_ms: 60_000 },
    });
    expect(report.costUSD).toBeCloseTo(0.15, 6);

    const unifiedSpeech = tts.safe({
      model: "bytedance/dola-seed-audio-1-5-261128",
      text: "Hello world.",
    });
    expect(unifiedSpeech.ok).toBe(true);
  });

  test("AtlasCloud: Seedance 2.5 Flash / US, 2.0 US, and 2.0 Fast 1080p-esr", () => {
    const esr = atlasVideo.safe({
      model: "bytedance/seedance-2.0-fast/image-to-video",
      image: "https://example.com/frame.png",
      prompt: "slow pan",
      resolution: "1080p-esr",
    });
    expect(esr.ok).toBe(true);

    for (const ref of [
      "atlascloud/bytedance/seedance-2.5-flash/text-to-video",
      "atlascloud/bytedance/seedance-2.5-us/text-to-video",
      "atlascloud/bytedance/seedance-2.0-us/text-to-video",
    ] as const) {
      const res = video.safe({ model: ref, prompt: "waves at dusk", duration: 5 });
      expect(res.ok).toBe(true);
    }
  });

  test("Black Forest Labs: native FLUX 3 / 3.1 image, video, video edit, and video upscale", () => {
    const f31 = bflImageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "editorial portrait",
      resolution: "2k",
      mode: "quality",
    });
    expect(f31.ok).toBe(true);
    if (f31.ok) expect(f31.estimate.costUSD).toBe(0.06);

    const unifiedImg = image.safe({
      model: "black-forest-labs/flux-3.1-image",
      prompt: "editorial portrait",
      resolution: "1k",
      aspectRatio: "16:9",
    });
    expect(unifiedImg.ok).toBe(true);

    const f3v = bflVideo.safe({
      mode: "t2v",
      prompt: "glacier timelapse",
      resolution: "uhd",
      duration: 5,
    });
    expect(f3v.ok).toBe(true);
    if (f3v.ok) expect(f3v.estimate.costUSD).toBeCloseTo(2.05, 6);

    const unifiedVid = video.safe({
      model: "black-forest-labs/flux-3-video",
      prompt: "glacier timelapse",
      resolution: "1080p",
      duration: 5,
    });
    expect(unifiedVid.ok).toBe(true);

    expect(
      bflVideoEdit.safe({ video: "https://example.com/in.mp4", prompt: "add snow" }).ok,
    ).toBe(true);
    expect(
      bflVideoUpscale.safe({ input_video: "https://example.com/in.mp4", upscale_factor: 2 }).ok,
    ).toBe(true);
    expect(
      upscale.safe({
        model: "black-forest-labs/flux-tools/video-upscale-v1",
        source: { url: "https://example.com/in.mp4" },
        factor: 2,
      }).ok,
    ).toBe(true);
  });

  test("fal.ai: FLUX 3.1, Seed TTS v3, Seed Audio 1.5, Hunyuan 3D v3.6, and Seedance US/Mini/Fast/draft", () => {
    expect(
      falImage.safe({ endpoint: "blackforestlabs/flux-3.1/text-to-image", prompt: "sunrise" }).ok,
    ).toBe(true);
    expect(
      falImageEdit.safe({
        endpoint: "blackforestlabs/flux-3.1/fast/edit-image",
        prompt: "make it night",
        image_urls: ["https://example.com/a.png"],
      }).ok,
    ).toBe(true);
    expect(
      imageEdit.safe({
        model: "fal/blackforestlabs/flux-3.1/edit-image",
        operation: "edit",
        prompt: "warm light",
        image: { url: "https://example.com/a.png" },
      }).ok,
    ).toBe(true);

    const seedTts = falTts.safe({ endpoint: "bytedance/seed-tts/v3", text: "Hello".repeat(200) });
    expect(seedTts.ok).toBe(true);
    if (seedTts.ok) expect(seedTts.estimate.costUSD).toBeCloseTo(0.02, 6);

    expect(
      falTts.safe({ endpoint: "bytedance/seed-audio-1.5/text-to-audio", prompt: "Gentle jazz." })
        .ok,
    ).toBe(true);

    expect(
      falThreeD.safe({
        endpoint: "hunyuan-3d/v3.6/image-to-3d",
        image_url: "https://example.com/chair.png",
      }).ok,
    ).toBe(true);
    expect(
      threeD.safe({
        model: "fal/hunyuan-3d/v3.6/image-to-3d",
        image: { url: "https://example.com/chair.png" },
      }).ok,
    ).toBe(true);

    expect(
      falVideo.safe({
        endpoint: "bytedance/seedance-2.5/us/text-to-video",
        prompt: "city rain",
        resolution: "4k",
      }).ok,
    ).toBe(true);
    expect(
      falVideo.safe({
        endpoint: "bytedance/seedance-2.5/us/draft/complete",
        draft_id: "draft-123",
        resolution: "4k",
      }).ok,
    ).toBe(true);
    expect(
      video.safe({
        model: "fal/bytedance/seedance-2.0/mini/text-to-video",
        prompt: "ocean tide",
        resolution: "720p",
      }).ok,
    ).toBe(true);
  });
});
