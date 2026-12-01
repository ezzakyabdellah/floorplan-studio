import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes } from "../../infra/ipc/fake";
import { setFakeAiStatus } from "../../infra/ipc/fakeAi";
import { loadModelCatalog } from "./aiAdminService";

beforeEach(() => resetFakes());

describe("loadModelCatalog", () => {
  it("lists the installed local models and explains why Gemini has none without a key", async () => {
    setFakeAiStatus({ provider: "ollama", online: true, models: ["llama3.2:latest", "gemma3:1b"], baseUrl: null });
    const r = await loadModelCatalog();
    if (!r.ok) throw r.error;
    expect(r.value.ollama).toEqual(["llama3.2:latest", "gemma3:1b"]);
    expect(r.value.gemini).toEqual([]);
    expect(r.value.geminiError).toContain("Gemini API key");
  });
});
