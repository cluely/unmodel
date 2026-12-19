import { chatModels as revanaChatModels } from "../src/providers/revana/gen/models-chat.gen";
import { describe, expect, test } from "bun:test";
import { generate, sortKeysDeep } from "./codegen";
import { catalog, getModel } from "../src/catalog/index";
import { computeCostUSD } from "../src/core/cost";
import { chatProfiles } from "../src/catalog/chat-profiles.gen";
import type { ChatModelProfile } from "../src/catalog/chat-profiles.gen";

const miniSnapshot = {
  "beta-ai": {
    id: "beta-ai",
    name: "Beta AI",
    env: ["BETA_API_KEY"],
    api: "https://api.beta.example/v1",
    models: {
      "beta-video": {
        id: "beta-video",
        name: "Beta Video",
        attachment: false,
        reasoning: false,
        tool_call: false,
        open_weights: true,
        modalities: { input: ["text", "image"], output: ["video"] },
        limit: { context: 8000 },
        // no cost, no output limit — both optional upstream
      },
    },
  },
  "acme": {
    id: "acme",
    name: "Acme",
    env: ["ACME_API_KEY", "ACME_KEY"],
    doc: "https://docs.acme.example",
    models: {
      "acme-chat-2": {
        id: "acme-chat-2",
        name: "Acme Chat 2",
        family: "acme-chat",
        attachment: true,
        reasoning: true,
        tool_call: true,
        structured_output: true,
        temperature: false,
        open_weights: false,
        release_date: "2026-01-01",
        last_updated: "2026-02-01",
        knowledge: "2025-12-31",
        status: "beta",
        modalities: { input: ["text", "image", "pdf"], output: ["text"] },
        limit: { context: 200000, output: 64000 },
        cost: { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
        some_future_field: { anything: true },
      },
      "acme-image-1": {
        id: "acme-image-1",
        name: "Acme Image 1",
        attachment: false,
        reasoning: false,
        tool_call: false,
        open_weights: false,
        modalities: { input: ["text"], output: ["image"] },
        limit: { context: 4000, output: 0 },
        cost: { input: 5 },
      },
    },
  },
};

describe("codegen", () => {
  test("is deterministic — two runs are byte-identical", () => {
    const a = generate(miniSnapshot);
    const b = generate(structuredClone(miniSnapshot));
    expect([...a.keys()]).toEqual([...b.keys()]);
    for (const [name, content] of a) {
      expect(b.get(name)).toBe(content);
    }
  });

  test("emits one file per provider plus the two registry files, providers sorted", () => {
    const files = generate(miniSnapshot);
    expect([...files.keys()]).toEqual([
      "acme.gen.ts",
      "beta-ai.gen.ts",
      "index.ts",
      "typed.gen.ts",
    ]);
  });

  test("provider file: camelCase normalization, unions, satisfies contract", () => {
    const acme = generate(miniSnapshot).get("acme.gen.ts")!;
    expect(acme).toContain("as const satisfies Record<string, ModelInfo>");
    expect(acme).toContain("toolCall: true");
    expect(acme).toContain("structuredOutput: true");
    expect(acme).toContain("openWeights: false");
    expect(acme).toContain("cacheRead: 0.3");
    expect(acme).toContain('status: "beta"');
    // Pre-split modality unions.
    expect(acme).toContain('export type AcmeTextModelId = "acme-chat-2";');
    expect(acme).toContain('export type AcmeImageModelId = "acme-image-1";');
    expect(acme).toContain("export type AcmeVideoModelId = never;");
    // Unknown upstream fields are ignored, not emitted.
    expect(acme).not.toContain("some_future_field");
  });

  test("optional fields are omitted, not emitted as undefined", () => {
    const beta = generate(miniSnapshot).get("beta-ai.gen.ts")!;
    expect(beta).not.toContain("undefined");
    expect(beta).not.toContain("cost:");
    expect(beta).toContain("limit: { context: 8000 },");
  });

  test("index aggregates all providers with a ProviderId union and getModel", () => {
    const index = generate(miniSnapshot).get("index.ts")!;
    expect(index).toContain('| "acme"');
    expect(index).toContain('| "beta-ai"');
    expect(index).toContain("export function getModel(");
    // The registry object itself lives in `typed.gen.ts` and is re-exported
    // WIDENED here — one runtime object, two declarations. The annotation is
    // what keeps every `.gen` namespace out of `dist/catalog/index.d.ts`
    // (~4 KiB against ~3.6 MB); test/bundle-budget.test.ts pins both numbers.
    expect(index).toContain('import { catalogTyped } from "./typed.gen";');
    expect(index).toContain("export const catalog: Record<ProviderId, ProviderCatalog> = catalogTyped;");
    expect(index).not.toContain('import * as acmeGen from "./acme.gen";');
  });

  test("Kunavo uses the published input threshold for the entire request, including cache writes", () => {
    const haiku = getModel("kunavo", "claude-haiku-5-5")?.cost;
    const sol = getModel("kunavo", "gpt-6-2-sol")?.cost;
    expect(computeCostUSD(haiku, { inputTokens: 100_000, outputTokens: 1_000 })).toBeCloseTo(0.00735, 10);
    expect(computeCostUSD(haiku, {
      inputTokens: 100_000, cachedInputTokens: 50_000, cacheWriteTokens: 1, outputTokens: 1_000,
    })).toBeCloseTo(0.0210004375, 10);
    expect(computeCostUSD(sol, { inputTokens: 272_000, outputTokens: 1_000 })).toBeCloseTo(0.2216, 10);
    expect(computeCostUSD(sol, { inputTokens: 272_001, outputTokens: 1_000 })).toBeCloseTo(0.4412016, 10);
    expect(getModel("kunavo", "claude-sonnet-5")?.cost?.longContext).toBeUndefined();
  });

  test("typed.gen keeps the literals the index throws away", () => {
    const typed = generate(miniSnapshot).get("typed.gen.ts")!;
    expect(typed).toContain('import * as acmeGen from "./acme.gen";');
    expect(typed).toContain('import * as betaAiGen from "./beta-ai.gen";');
    // `satisfies`, never an annotation: the annotation is what erased the
    // per-provider model ids in the first place.
    expect(typed).toContain("} satisfies Record<ProviderId, ProviderCatalog>;");
    expect(typed).not.toContain("export const catalogTyped: Record<");
    expect(typed).toContain("export type Catalog = typeof catalogTyped;");
    expect(typed).toContain("export type ModelIdFor<P extends ProviderId>");
    // Both helpers keep a loose overload, so an id known only at run time
    // still degrades honestly to `| undefined`.
    expect(typed).toContain("export function getModelTyped<P extends ProviderId, M extends ModelIdFor<P>>(");
    expect(typed).toContain("): ModelInfo | undefined;");
  });

  test("rejects a snapshot with a broken known field, naming the path", () => {
    const broken = structuredClone(miniSnapshot) as Record<string, { models: Record<string, { limit: unknown }> }>;
    broken["acme"]!.models["acme-chat-2"]!.limit = { context: "lots" };
    expect(() => generate(broken)).toThrow(/acme.*limit.*context/s);
  });

  test("no chat tables without overrides — their scope is the overrides file", () => {
    const files = generate(miniSnapshot);
    expect(files.has("chat-refs.gen.ts")).toBe(false);
    expect(files.has("chat-profiles.gen.ts")).toBe(false);
  });

  test("sortKeysDeep sorts recursively without touching arrays", () => {
    expect(JSON.stringify(sortKeysDeep({ b: { d: 1, c: 2 }, a: [3, { z: 1, y: 2 }] }))).toBe(
      '{"a":[3,{"y":2,"z":1}],"b":{"c":2,"d":1}}',
    );
  });
});

/**
 * The two `unmodel/chat` tables.
 *
 * The scope rule is the interesting part and the only one that can silently go
 * wrong: `providers` minus `targetOnly` minus the factory-configured targets,
 * intersected with models that *output text*. Get it wrong in the permissive
 * direction and `ChatModelRef` promises refs `chat()` cannot serve; get it
 * wrong in the restrictive direction and a real model becomes unaddressable
 * with no error anywhere. Both are asserted below against a mini snapshot
 * where every row is visible at once.
 */
describe("codegen: chat tables", () => {
  const miniOverrides = { providers: ["acme", "beta-ai"], targetOnly: [], deny: [], force: [] };

  const chatFiles = () => generate(miniSnapshot, miniOverrides);

  test("both files are emitted when overrides supply the scope", () => {
    const files = chatFiles();
    expect(files.has("chat-refs.gen.ts")).toBe(true);
    expect(files.has("chat-profiles.gen.ts")).toBe(true);
  });

  test("is deterministic — two runs are byte-identical", () => {
    const a = generate(miniSnapshot, miniOverrides);
    const b = generate(structuredClone(miniSnapshot), structuredClone(miniOverrides));
    for (const name of ["chat-refs.gen.ts", "chat-profiles.gen.ts"]) {
      expect(b.get(name)).toBe(a.get(name));
    }
  });

  test("refs: one arm per text model, and the file is type-only", () => {
    const refs = chatFiles().get("chat-refs.gen.ts") as string;
    expect(refs).toContain('export type ChatProviderId =\n  | "acme";');
    expect(refs).toContain('export type ChatModelRef =\n  | "acme/acme-chat-2";');
    // beta-ai's only model outputs video, so the provider drops out entirely;
    // acme-image-1 outputs images, so it is not a chat ref.
    expect(refs).not.toContain("beta-ai");
    expect(refs).not.toContain("acme-image-1");
    // Type-only: no `export const`, no runtime import, so the file costs zero
    // bytes in any bundle that pulls `ChatModelRef` in.
    expect(refs).not.toContain("export const");
    expect(refs).not.toContain("import ");
  });

  test("profiles: the slim subset only, with modality signatures hoisted", () => {
    const profiles = chatFiles().get("chat-profiles.gen.ts") as string;
    expect(profiles).toContain("export const chatProfiles: ChatCatalog = {");
    expect(profiles).toContain(
      'const M_TEXT_IMAGE_PDF__TEXT = { input: ["text", "image", "pdf"], output: ["text"] } as const;',
    );
    expect(profiles).toContain(
      '"acme-chat-2": { attachment: true, reasoning: true, toolCall: true, structuredOutput: true, ' +
        'temperature: false, status: "beta", modalities: M_TEXT_IMAGE_PDF__TEXT, ' +
        "limit: { context: 200000, output: 64000 }, " +
        "cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } },",
    );
    // The fields the slim subset deliberately drops.
    for (const dropped of ["name:", "family:", "openWeights:", "releaseDate:", "lastUpdated:", "knowledge:"]) {
      expect(profiles, `chat profiles must not carry \`${dropped}\``).not.toContain(dropped);
    }
    expect(profiles).not.toContain("acme-image-1");
  });

  /**
   * The drift assertion, and the reason the profile emitter writes `false`
   * out rather than omitting it: every profile row must be *exactly* its
   * provider-catalog row narrowed to the slim keys. Anything weaker (subset
   * matching, equality-modulo-defaults) would pass while a codegen bug flips
   * `toolCall` or loses `cacheWrite`.
   */
  test("every committed profile row deep-equals its provider-catalog row", () => {
    const KEYS: ReadonlyArray<keyof ChatModelProfile> = [
      "attachment",
      "reasoning",
      "toolCall",
      "structuredOutput",
      "temperature",
      "status",
      "modalities",
      "limit",
      "cost",
    ];
    const slim = (model: Record<string, unknown>): Record<string, unknown> =>
      Object.fromEntries(KEYS.filter((key) => model[key] !== undefined).map((key) => [key, model[key]]));

    let rows = 0;
    for (const [providerId, models] of Object.entries(chatProfiles)) {
      const source = ({ ...catalog, revana: { models: revanaChatModels } } as Record<string, { models: Record<string, unknown> } | undefined>)[providerId];
      expect(source, `chatProfiles names provider "${providerId}"`).toBeDefined();
      for (const [modelId, profile] of Object.entries(models)) {
        const catalogRow = (source as { models: Record<string, unknown> }).models[modelId];
        expect(catalogRow, `${providerId}/${modelId} must exist in the provider catalog`).toBeDefined();
        expect(profile, `${providerId}/${modelId}`).toEqual(
          slim(catalogRow as Record<string, unknown>) as never,
        );
        rows += 1;
      }
    }
    // A vacuous sweep would be worse than no sweep.
    expect(rows).toBeGreaterThan(1000);
  });

  /**
   * Text-output *minus* the rows `chatScopeExclude` names.
   *
   * The subtraction is the whole point of that field: models.dev records a
   * modality signature, not a route, so "text out" admitted nine openai rows
   * OpenAI's own chat endpoint refuses (codex on `/v1/responses`, embeddings,
   * image generation, realtime). This assertion is what stops the table
   * regrowing them, and the `expected` set is computed from the same data file
   * codegen reads so the two cannot drift.
   */
  test("the committed table covers every text model of every in-scope provider", async () => {
    const overrides = (await Bun.file(
      new URL("../data/availability-overrides.json", import.meta.url).pathname,
    ).json()) as { chatScopeExclude: string[] };
    const excluded = overrides.chatScopeExclude.map((ref) => {
      const colon = ref.indexOf(":");
      const glob = (part: string): RegExp =>
        new RegExp(
          `^${part
            .split("*")
            .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join(".*")}$`,
        );
      return { provider: glob(ref.slice(0, colon)), id: glob(ref.slice(colon + 1)) };
    });
    const isExcluded = (providerId: string, modelId: string): boolean =>
      excluded.some((entry) => entry.provider.test(providerId) && entry.id.test(modelId));

    let removed = 0;
    for (const [providerId, models] of Object.entries(chatProfiles)) {
      type TextRows = { models: Record<string, { modalities: { output: readonly string[] } }> };
      const source = ({ ...catalog, revana: { models: revanaChatModels } } as unknown as Record<string, TextRows | undefined>)[providerId];
      expect(source, providerId).toBeDefined();
      const textOut = Object.entries((source as TextRows).models)
        .filter(([, model]) => model.modalities.output.includes("text"))
        .map(([id]) => id);
      const expected = textOut.filter((id) => !isExcluded(providerId, id)).sort();
      removed += textOut.length - expected.length;
      expect(Object.keys(models).sort(), providerId).toEqual(expected);
    }
    expect(Object.keys(chatProfiles).length).toBe(33);
    // A vacuous exclusion list would make the filter above a no-op and this
    // test a weaker version of what it replaced. Seventeen openai rows: codex ×2,
    // pro ×6, Daybreak ×2, embeddings ×3, image ×3, realtime ×1; two mistral
    // rows: mistral-embed, voxtral-mini-latest; inception's mercury-edit-2
    // (FIM/edit only); and stepfun's stepaudio-2.5-asr (POST /v1/audio/asr/sse).
    // Plus two groq Whisper rows (speech-to-text routes only).
    expect(removed).toBe(17);
  });
});
