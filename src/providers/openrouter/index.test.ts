import { describe, expect, test } from "bun:test";
import { chat, checkChat, CHAT_COMPLETIONS_URL, models } from "./index";

describe("unmodel/openrouter", () => {
  test("chat URL comes from the catalog's api field", () => {
    expect(CHAT_COMPLETIONS_URL).toBe("https://openrouter.ai/api/v1/chat/completions");
  });

  test("a catalog model validates ok and the result is wire-pure", () => {
    const params = {
      model: "openai/gpt-4o-mini" as const,
      messages: [{ role: "user" as const, content: "hi" }],
    };
    const r = chat.safe(params);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings).toEqual([]);
      expect(Object.keys(r.params)).toEqual(["model", "messages"]);
      expect(JSON.parse(JSON.stringify(r.params))).toEqual(params);
      expect(r.params.request.url).toBe(CHAT_COMPLETIONS_URL);
      expect(r.params.request.method).toBe("POST");
    }
  });

  test("unknown model warns and names the openrouter catalog", () => {
    const r = chat.safe({
      model: "acme/unlisted-model",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings.map((w) => w.code)).toEqual(["unknown_model"]);
      expect(r.warnings[0]?.message).toContain("openrouter");
    }
  });

  test("OpenRouter routing extensions pass through as unknown_param warnings", () => {
    const params = {
      model: "openai/gpt-4o-mini",
      messages: [{ role: "user" as const, content: "hi" }],
      provider: { order: ["openai"] },
    } as unknown as Parameters<typeof chat.safe>[0];
    const r = chat.safe(params);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings.map((w) => w.code)).toEqual(["unknown_param"]);
      expect(r.warnings[0]?.path).toEqual(["provider"]);
      // The extension still reaches the wire body untouched.
      expect(JSON.parse(JSON.stringify(r.params)).provider).toEqual({ order: ["openai"] });
    }
  });

  test("checkChat maps usage from a minimal response", () => {
    const report = checkChat({
      model: "openai/gpt-4o-mini",
      choices: [{ finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
    expect(report.usage).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });
    expect(report.finishReason).toBe("stop");
    expect(report.warnings).toEqual([]);
  });

  test("checkChat prices prompt_tokens_details.audio_tokens at the inputAudio rate", () => {
    const cost = models["google/gemini-3-flash-preview"].cost!;
    expect(cost.inputAudio).toBeDefined();
    expect(cost.inputAudio).not.toBe(cost.input);
    const report = checkChat({
      model: "google/gemini-3-flash-preview",
      choices: [{ finish_reason: "stop" }],
      usage: {
        prompt_tokens: 1_000_000,
        completion_tokens: 0,
        prompt_tokens_details: { cached_tokens: 0, audio_tokens: 800_000 },
      },
    });
    const expected = (200_000 * cost.input! + 800_000 * cost.inputAudio!) / 1_000_000;
    expect(report.costUSD).toBeCloseTo(expected, 10);
  });

  test("checkChat bills cache_write_tokens at the input rate when the row has no cacheWrite rate", () => {
    const cost = models["deepseek/deepseek-v4-flash"].cost!;
    expect("cacheWrite" in cost).toBe(false);
    const report = checkChat({
      model: "deepseek/deepseek-v4-flash",
      choices: [{ finish_reason: "stop" }],
      usage: {
        prompt_tokens: 1_000_000,
        completion_tokens: 0,
        prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 400_000 },
      },
    });
    expect(report.costUSD).toBeCloseTo((1_000_000 * cost.input!) / 1_000_000, 10);
  });
});
