import { describe, expect, test } from "bun:test";
import { checkChat } from "./check";

// anthropic.claude-sonnet-4-5-20250929-v1:0 catalog rates (USD per 1M):
//   input 3.3, output 16.5, cacheRead 0.33, cacheWrite 4.125
const SONNET = "anthropic.claude-sonnet-4-5-20250929-v1:0";

describe("amazon-bedrock.checkChat", () => {
  test("clean response: usage mapped, no warnings, cost from catalog", () => {
    const report = checkChat(
      {
        stopReason: "end_turn",
        usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
      },
      SONNET,
    );
    expect(report.warnings).toEqual([]);
    expect(report.finishReason).toBe("end_turn");
    expect(report.usage).toEqual({ inputTokens: 100, outputTokens: 50, totalTokens: 150 });
    // 100 * $3.3/M + 50 * $16.5/M
    expect(report.costUSD).toBeCloseTo(0.001155, 8);
  });

  test("max_tokens stopReason warns over_output_limit", () => {
    const report = checkChat({ stopReason: "max_tokens" });
    expect(report.warnings.map((w) => w.code)).toEqual(["over_output_limit"]);
    expect(report.finishReason).toBe("max_tokens");
  });

  test("guardrail_intervened and content_filtered warn", () => {
    expect(checkChat({ stopReason: "guardrail_intervened" }).warnings[0]?.code).toBe(
      "unsupported_capability",
    );
    expect(checkChat({ stopReason: "content_filtered" }).warnings[0]?.code).toBe(
      "unsupported_capability",
    );
  });

  test("model_context_window_exceeded warns over_context", () => {
    const report = checkChat({ stopReason: "model_context_window_exceeded" });
    expect(report.warnings[0]?.code).toBe("over_context");
  });

  test("malformed output stopReasons warn invalid_shape", () => {
    expect(checkChat({ stopReason: "malformed_model_output" }).warnings[0]?.code).toBe(
      "invalid_shape",
    );
    expect(checkChat({ stopReason: "malformed_tool_use" }).warnings[0]?.code).toBe(
      "invalid_shape",
    );
  });

  test("cache reads are folded back into inputTokens and re-rated", () => {
    const report = checkChat(
      {
        stopReason: "end_turn",
        usage: {
          // Bedrock's inputTokens is the NON-cached remainder only.
          inputTokens: 100,
          cacheReadInputTokens: 700,
          cacheWriteInputTokens: 200,
          outputTokens: 50,
          totalTokens: 1050,
        },
      },
      SONNET,
    );
    expect(report.usage).toEqual({
      inputTokens: 800,
      outputTokens: 50,
      cachedInputTokens: 700,
      cacheWriteTokens: 200,
      totalTokens: 1050,
    });
    // 100*$3.3/M fresh + 700*$0.33/M cacheRead + 200*$4.125/M cacheWrite + 50*$16.5/M output
    expect(report.costUSD).toBeCloseTo((330 + 231 + 825 + 825) / 1_000_000, 10);
  });

  test("regional-prefix and ARN model ids still price via resolution", () => {
    const report = checkChat(
      { usage: { inputTokens: 1_000_000, outputTokens: 0, totalTokens: 1_000_000 } },
      `arn:aws:bedrock:us-east-1::foundation-model/${SONNET}`,
    );
    expect(report.costUSD).toBeCloseTo(3.3, 6);
  });

  test("Claude Opus 5.5 prices from its global row and its geo profile's", () => {
    const usage = { inputTokens: 1_000_000, outputTokens: 0, totalTokens: 1_000_000 };
    expect(checkChat({ usage }, "global.anthropic.claude-opus-5-5").costUSD).toBeCloseTo(4, 6);
    expect(checkChat({ usage }, "us.anthropic.claude-opus-5-5").costUSD).toBeCloseTo(4.4, 6);
  });

  test("Haiku 5.5 prices up to 100,000 prompt tokens and withholds costUSD above", () => {
    const below = checkChat(
      { usage: { inputTokens: 50_000, outputTokens: 1000 } },
      "us.anthropic.claude-haiku-5-5",
    );
    // 50k * $0.11/M + 1k * $0.55/M
    expect(below.costUSD).toBeCloseTo(0.0055 + 0.00055, 10);

    // 90k fresh + 5k cache reads + 10k cache writes = a 105k-token prompt.
    const above = checkChat(
      {
        usage: {
          inputTokens: 90_000,
          cacheReadInputTokens: 5_000,
          cacheWriteInputTokens: 10_000,
          outputTokens: 1000,
        },
      },
      "us.anthropic.claude-haiku-5-5",
    );
    expect(above.costUSD).toBeUndefined();
    expect(above.usage.inputTokens).toBe(95_000);
  });

  test("GPT-6 Sol prices up to 272,000 prompt tokens and withholds costUSD above", () => {
    const model = "global.openai.gpt-6-sol";
    // 272k * $2/M
    expect(checkChat({ usage: { inputTokens: 272_000, outputTokens: 0 } }, model).costUSD).toBeCloseTo(0.544, 10);
    expect(checkChat({ usage: { inputTokens: 272_001, outputTokens: 0 } }, model).costUSD).toBeUndefined();
  });

  test("no modelId → usage but no costUSD; never throws on junk", () => {
    const report = checkChat({ usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } });
    expect(report.costUSD).toBeUndefined();
    expect(checkChat({}).usage).toEqual({});
    expect(checkChat({ stopReason: null, usage: null }).warnings).toEqual([]);
  });
});
