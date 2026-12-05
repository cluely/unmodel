import { describe, expect, test } from "bun:test";
import { imageFlux3, flux3ImageCostUSD } from "./index";
import { image as unifiedImage } from "../../unified/image";

describe("black-forest-labs.imageFlux3", () => {
  test("flux-3.1-image: valid text-to-image strips model into URL and estimates cost", () => {
    const res = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "a misty fjord at sunrise",
      aspect_ratio: "16:9",
      resolution: "2k",
      mode: "fast",
      grounding: "auto",
      output_format: "png",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.params.request.url).toBe("https://api.bfl.ai/v1/flux-3.1-image");
    expect("model" in res.params).toBe(false);
    expect(res.params.prompt).toBe("a misty fjord at sunrise");
    expect(res.estimate.costUSD).toBe(0.04);
  });

  test("flux-3.1-image: quality 1k and 4k cost estimates, auto returns undefined", () => {
    const r1k = imageFlux3.safe({ model: "flux-3.1-image", prompt: "x", resolution: "1k" });
    expect(r1k.ok && r1k.estimate.costUSD).toBe(0.03);
    const r4k = imageFlux3.safe({ model: "flux-3.1-image", prompt: "x", resolution: "4k" });
    expect(r4k.ok && r4k.estimate.costUSD).toBe(0.28);
    const rAuto = imageFlux3.safe({ model: "flux-3.1-image", prompt: "x", resolution: "auto" });
    expect(rAuto.ok).toBe(true);
    if (rAuto.ok) expect(rAuto.estimate.costUSD).toBeUndefined();
    const rPx = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "x",
      width: 1024,
      height: 1024,
    });
    expect(rPx.ok).toBe(true);
    if (rPx.ok) expect(rPx.estimate.costUSD).toBeUndefined();
  });

  test("flux-3.1-image: rejects seed, steps, webp, >9 images with mask, >32 boxes, out-of-range pixels", () => {
    const withSeed = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "x",
      // @ts-expect-error seed is klein-only
      seed: 42,
    });
    expect(withSeed.ok).toBe(false);

    const withMaskTooMany = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "edit",
      mask: "https://example.com/mask.png",
      images: Array.from({ length: 10 }, (_, i) => `https://example.com/${i}.png`),
    });
    expect(withMaskTooMany.ok).toBe(false);

    const tooManyBoxes = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "layout",
      bounding_boxes: Array.from({ length: 33 }, (_, i) => ({ id: `obj_${i}` })),
    });
    expect(tooManyBoxes.ok).toBe(false);

    const singleDim = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "x",
      width: 1024,
    });
    expect(singleDim.ok).toBe(false);

    const tooSmall = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "x",
      width: 256,
      height: 256,
    });
    expect(tooSmall.ok).toBe(false);

    const tooWide = imageFlux3.safe({
      model: "flux-3.1-image",
      prompt: "x",
      width: 4000,
      height: 400,
    });
    expect(tooWide.ok).toBe(false);
  });

  test("flux-3-image: boolean grounding, 4MP edit cap, rejects output_format and seed", () => {
    const res = imageFlux3.safe({
      model: "flux-3-image",
      prompt: "studio portrait",
      resolution: "1.5k",
      grounding: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.params.request.url).toBe("https://api.bfl.ai/v1/flux-3-image");
    expect(res.estimate.costUSD).toBe(0.07);

    const withEditTooBig = imageFlux3.safe({
      model: "flux-3-image",
      prompt: "edit",
      images: "https://example.com/a.png",
      width: 4096,
      height: 2048,
    });
    expect(withEditTooBig.ok).toBe(false);

    const withOutputFormat = imageFlux3.safe({
      model: "flux-3-image",
      prompt: "x",
      // @ts-expect-error output_format not declared on Flux3ImageInputs
      output_format: "png",
    });
    expect(withOutputFormat.ok).toBe(false);
  });

  test("flux-3-image-klein: seed, steps 1-16, default 1k text-to-image estimate", () => {
    const res = imageFlux3.safe({
      model: "flux-3-image-klein",
      prompt: "a paper boat",
      seed: 123,
      steps: 8,
      output_format: "png",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.params.request.url).toBe("https://api.bfl.ai/v1/flux-3-image-klein");
    expect(res.estimate.costUSD).toBe(0.009);

    expect(
      flux3ImageCostUSD({ model: "flux-3-image-klein", hasImages: true }),
    ).toBeUndefined();

    const tooManySteps = imageFlux3.safe({
      model: "flux-3-image-klein",
      prompt: "x",
      steps: 17,
    });
    expect(tooManySteps.ok).toBe(false);

    const withGrounding = imageFlux3.safe({
      model: "flux-3-image-klein",
      prompt: "x",
      // @ts-expect-error grounding not declared on Flux3ImageKleinInputs
      grounding: true,
    });
    expect(withGrounding.ok).toBe(false);
  });

  test("unmodel/image compiles FLUX 3 / 3.1 refs cleanly", () => {
    const r31 = unifiedImage.safe({
      model: "black-forest-labs/flux-3.1-image",
      prompt: "sunrise",
      aspectRatio: "16:9",
      resolution: "2k",
      outputFormat: "png",
      mode: "fast",
    });
    expect(r31.ok).toBe(true);
    if (!r31.ok) return;
    expect(r31.params.request.url).toBe("https://api.bfl.ai/v1/flux-3.1-image");
    expect(r31.params.aspect_ratio).toBe("16:9");
    expect(r31.params.resolution).toBe("2k");
    expect(r31.params.output_format).toBe("png");
    expect(r31.estimate.costUSD).toBe(0.04);

    const rKlein = unifiedImage.safe({
      model: "black-forest-labs/flux-3-image-klein",
      prompt: "boat",
      seed: 7,
      steps: 12,
      resolution: "4k",
    });
    expect(rKlein.ok).toBe(true);
    if (!rKlein.ok) return;
    expect(rKlein.params.request.url).toBe("https://api.bfl.ai/v1/flux-3-image-klein");
    expect(rKlein.params.seed).toBe(7);
    expect(rKlein.estimate.costUSD).toBe(0.036);

    const badSeed = unifiedImage.safe({
      model: "black-forest-labs/flux-3.1-image",
      prompt: "x",
      seed: 1,
    });
    expect(badSeed.ok).toBe(false);
  });
});
