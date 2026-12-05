/**
 * The compile step, end to end: one request, three dialects, byte-for-byte.
 *
 * `golden.test.ts` proves the *encoder* lands on the right IR and
 * `test/interop/golden.test.ts` proves the decoders land on the right bodies —
 * so what is left to assert here is the join: that `chat()` produces exactly
 * the body a hand-written request to that provider would have, at exactly the
 * right URL, with the right headers, and with an honest `warnings` list.
 *
 * The first two cases are the design's own worked example: the same request
 * object, with only `model` changed, has to come out as Anthropic's
 * `max_tokens` + `thinking` and as OpenAI's `max_completion_tokens` +
 * `reasoning_effort`. If that is not true the feature has no reason to exist.
 */
import { describe, expect, test } from "bun:test";

import { chat } from "../../src/chat/index";

const PROMPT = "Explain retargeting.";

/**
 * The enumerable half of a result — i.e. the fetch body.
 *
 * Taking `object` rather than the result type is what erases the declared
 * non-enumerable members (`toSdk`, `request`, `warnings`, …) from the spread's
 * *type*. They are already absent at runtime; this keeps `toEqual` comparing
 * the same thing the type checker thinks it is comparing.
 */
const body = (result: object): Record<string, unknown> => ({ ...result });

describe("the worked example", () => {
  test("anthropic/claude-sonnet-4-6 compiles to the /v1/messages body, warning-free", () => {
    // Sonnet 4.6 rather than a 4.7+ id: a thinking budget compiles to
    // `thinking.type "enabled"` only on a model that still takes one; Claude
    // 4.7+ gets adaptive thinking and an effort level (see "reasoning is
    // spelled per target model" below).
    const result = chat({
      model: "anthropic/claude-sonnet-4-6",
      messages: [{ role: "user", content: PROMPT }],
      reasoning: { budgetTokens: 2048 },
      maxOutputTokens: 4096,
    });

    // Enumerable properties ARE the wire body — `toSdk`, `request`, `warnings`,
    // `target` and `modelId` are all non-enumerable, so this deep-equals the
    // JSON that goes on the wire.
    expect(body(result)).toEqual({
      model: "claude-sonnet-4-6",
      max_tokens: 4096,
      messages: [{ role: "user", content: [{ type: "text", text: PROMPT }] }],
      thinking: { type: "enabled", budget_tokens: 2048 },
    });
    expect(result.request.url).toBe("https://api.anthropic.com/v1/messages");
    expect(result.request.method).toBe("POST");
    expect(result.request.headers["anthropic-version"]).toBe("2023-06-01");
    // A token budget is exactly what Anthropic's thinking takes, so nothing was
    // approximated and nothing was dropped.
    expect(result.warnings).toEqual([]);
    expect(result.target).toBe("anthropic");
    expect(result.modelId).toBe("claude-sonnet-4-6");
  });

  test("the same params with openai/gpt-5.2 compile to chat-completions", () => {
    const result = chat({
      model: "openai/gpt-5.2",
      messages: [{ role: "user", content: PROMPT }],
      reasoning: { budgetTokens: 2048 },
      maxOutputTokens: 4096,
    });

    expect(body(result)).toEqual({
      model: "gpt-5.2",
      messages: [{ role: "user", content: PROMPT }],
      max_completion_tokens: 4096,
      reasoning_effort: "low",
    });
    expect(result.request.url).toBe("https://api.openai.com/v1/chat/completions");
    // chat-completions has no token budget, so bucketing 2048 tokens into an
    // effort level is a real loss and must be named.
    expect(result.warnings.map((w) => w.code)).toEqual(["approximated_param"]);
    expect(result.warnings[0]?.message).toContain("reasoning_effort");
  });
});

/**
 * One dialect, two thinking vocabularies: Claude 4.7 and later refuse a token
 * budget (`thinking.type "enabled"`) and take adaptive thinking plus
 * `output_config.effort`, and Sonnet 5.5 refuses `disabled`. Every request
 * below compiles to a body the provider validator accepts — a unified request
 * the API would fulfil must never be refused on the way down.
 */
describe("reasoning is spelled per target model", () => {
  const messages = [{ role: "user" as const, content: PROMPT }];
  function codes(result: { warnings: ReadonlyArray<{ code: string; path: unknown[] }> }): unknown[] {
    return result.warnings.map((w) => ({ code: w.code, path: w.path }));
  }

  // Opus 4.7 runs with thinking OFF when `thinking` is absent, so an effort
  // alone would not think there: adaptive has to be sent explicitly.
  test.each(["claude-opus-4-7", "claude-opus-5", "claude-sonnet-5-5"])(
    "{ effort, budgetTokens } on %s is adaptive thinking at that effort, warning-free",
    (model) => {
      const result = chat({
        model: `anthropic/${model}`,
        messages,
        maxOutputTokens: 4096,
        reasoning: { effort: "high", budgetTokens: 2048 },
      });
      expect(body(result)["thinking"]).toEqual({ type: "adaptive" });
      expect(body(result)["output_config"]).toEqual({ effort: "high" });
      expect(result.warnings).toEqual([]);
    },
  );

  test.each(["claude-opus-4-7", "claude-opus-5"])(
    "a bare budget on %s is bucketed to an effort level, and says so",
    (model) => {
      const result = chat({
        model: `anthropic/${model}`,
        messages,
        maxOutputTokens: 32_000,
        reasoning: { budgetTokens: 16_000 },
      });
      expect(body(result)["thinking"]).toEqual({ type: "adaptive" });
      expect(body(result)["output_config"]).toEqual({ effort: "high" });
      expect(codes(result)).toEqual([{ code: "approximated_param", path: ["thinking", "budget_tokens"] }]);
      expect(result.warnings[0]?.meta).toEqual({ budgetTokens: 16_000, effort: "high" });
    },
  );

  test("a model that still takes a budget gets the budget, and the effort is not sent", () => {
    const result = chat({
      model: "anthropic/claude-opus-4-5",
      messages,
      maxOutputTokens: 4096,
      reasoning: { effort: "high", budgetTokens: 2048 },
    });
    expect(body(result)["thinking"]).toEqual({ type: "enabled", budget_tokens: 2048 });
    expect(body(result)["output_config"]).toBeUndefined();
    expect(result.warnings).toEqual([]);
  });

  test.each(["off", false] as const)(
    "reasoning %p on claude-sonnet-5-5 is between_tools, its lowest setting",
    (reasoning) => {
      const result = chat({ model: "anthropic/claude-sonnet-5-5", messages, maxOutputTokens: 64, reasoning });
      expect(body(result)["thinking"]).toEqual({ type: "between_tools" });
      expect(codes(result)).toEqual([{ code: "approximated_param", path: ["thinking"] }]);
      expect(result.warnings[0]?.message).toContain("progress updates between tool calls");
    },
  );

  test.each(["claude-haiku-5-5", "claude-sonnet-5"])(
    "reasoning off on %s is still `disabled`, warning-free",
    (model) => {
      const result = chat({ model: `anthropic/${model}`, messages, maxOutputTokens: 64, reasoning: "off" });
      expect(body(result)["thinking"]).toEqual({ type: "disabled" });
      expect(result.warnings).toEqual([]);
    },
  );

  test("reasoning off is still refused where thinking cannot be turned off", () => {
    const outcome = chat.safe({
      model: "anthropic/claude-opus-5-5",
      messages,
      maxOutputTokens: 64,
      reasoning: "off",
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.errors.map((e) => ({ code: e.code, path: e.path }))).toEqual([
      { code: "unsupported_param", path: ["reasoning"] },
    ]);
  });
});

describe("the wire body is the whole body", () => {
  test("JSON.stringify is the fetch body on every dialect", () => {
    for (const model of ["anthropic/claude-opus-5", "openai/gpt-5.2", "google/gemini-2.5-flash"]) {
      const result = chat({ model, messages: [{ role: "user", content: "hi" }] });
      const parsed = JSON.parse(JSON.stringify(result)) as Record<string, unknown>;
      for (const hidden of ["toSdk", "request", "warnings", "target", "modelId"]) {
        expect(Object.keys(parsed), `${model} leaked ${hidden}`).not.toContain(hidden);
      }
      expect(Object.keys(parsed).length).toBeGreaterThan(0);
    }
  });

  test("gemini carries no `model` — it lives in the URL", () => {
    const result = chat({
      model: "google/gemini-2.5-flash",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(Object.keys(body(result))).not.toContain("model");
    expect(result.request.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    );
    // …and `modelId` is the only way to read it back.
    expect(result.modelId).toBe("gemini-2.5-flash");
  });

  /**
   * The retarget surface is the *reason* this entry composes concrete provider
   * validators rather than a slim table — it is what the budget increase from
   * 600 KiB to 1800 KiB buys. Asserting only that the key exists, or that an
   * identity hop succeeds, would pass with cross-dialect retargeting from
   * `unmodel/chat` completely broken. These cross a dialect boundary and read
   * the body.
   */
  describe("the provider's own retarget surface survives", () => {
    test("the members are there and the identity hop works", () => {
      const result = chat({
        model: "groq/llama-3.1-8b-instant",
        messages: [{ role: "user", content: "hi" }],
      });
      expect("toApi" in result).toBe(true);
      expect("toApiSafe" in result).toBe(true);
      expect(result.toApiSafe("groq").ok).toBe(true);
    });

    test("anthropic-messages → openrouter respells the model and the output cap", () => {
      const result = chat({
        model: "anthropic/claude-opus-5",
        messages: [{ role: "user", content: "hi" }],
        maxOutputTokens: 16,
      });
      const retargeted = result.toApi("openrouter");
      expect(retargeted.request.url).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect(body(retargeted)).toEqual({
        model: "anthropic/claude-opus-5",
        messages: [{ role: "user", content: "hi" }],
        max_completion_tokens: 16,
      });
    });

    test("gemini → openrouter crosses from a URL-carried model to a body one", () => {
      const result = chat({
        model: "google/gemini-2.5-flash-lite",
        messages: [{ role: "user", content: "hi" }],
      });
      const retargeted = result.toApi("openrouter");
      expect(retargeted.request.url).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect(body(retargeted)).toEqual({
        model: "google/gemini-2.5-flash-lite",
        messages: [{ role: "user", content: "hi" }],
      });
    });

    test("a target that does not serve the model fails, naming the ones that do", () => {
      const result = chat({
        model: "anthropic/claude-opus-5",
        messages: [{ role: "user", content: "hi" }],
        maxOutputTokens: 16,
      });
      const outcome = (result.toApiSafe as (t: string) => { ok: boolean; errors?: unknown[] })(
        "groq",
      );
      expect(outcome.ok).toBe(false);
      const message = (outcome.errors?.[0] as { message: string } | undefined)?.message ?? "";
      expect(message).toContain("openrouter");
    });
  });
});

describe("toSdk", () => {
  test("the identity dialects hand back the wire body itself", () => {
    const anthropic = chat({
      model: "anthropic/claude-opus-5",
      messages: [{ role: "user", content: "hi" }],
      maxOutputTokens: 16,
    });
    expect(anthropic.toSdk("anthropic")).toEqual(body(anthropic) as never);

    const openai = chat({
      model: "openai/gpt-5.2",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(openai.toSdk("openai")).toEqual(body(openai) as never);
  });

  test("gemini reshapes into @google/genai's { model, contents, config }", () => {
    const result = chat({
      model: "google/gemini-2.5-flash",
      messages: [{ role: "user", content: "hi" }],
      maxOutputTokens: 128,
      system: "Be brief.",
    });
    expect(result.toSdk("google")).toEqual({
      model: "gemini-2.5-flash",
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
      config: {
        maxOutputTokens: 128,
        systemInstruction: { parts: [{ text: "Be brief." }] },
      },
    });
  });

  test("ai-sdk is on every dialect and carries its own warnings", () => {
    const result = chat({
      // A budget needs a model that still takes one (Claude 4.7+ refuse `enabled`).
      model: "anthropic/claude-sonnet-4-6",
      messages: [{ role: "user", content: "hi" }],
      maxOutputTokens: 2048,
      reasoning: { budgetTokens: 1024 },
    });
    const options = result.toSdk("ai-sdk");
    expect(options.messages).toEqual([{ role: "user", content: [{ type: "text", text: "hi" }] }]);
    expect(options.maxOutputTokens).toBe(2048);
    expect(options.providerOptions).toEqual({
      anthropic: { thinking: { type: "enabled", budgetTokens: 1024 } },
    });
    // Spreading the options into `generateText` must carry the options only.
    expect(Object.keys({ ...options })).not.toContain("warnings");
    expect(options.warnings).toEqual([]);
  });

  test("an unknown target names the ones that exist", () => {
    const result = chat({
      model: "openai/gpt-5.2",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(() => (result.toSdk as (t: string) => unknown)("anthropic")).toThrow(
      /is not an SDK target/,
    );
  });
});
