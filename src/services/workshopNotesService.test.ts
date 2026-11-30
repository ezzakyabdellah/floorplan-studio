import { beforeEach, describe, expect, it } from "vitest";
import { defaultWorkshopNotes } from "../domain/production/shopSheet/defaultNotes";
import { createDefaultProjectState } from "../domain/stairs/normalize";
import { aiLogList } from "../infra/ipc/ai";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior, setFakeAiStatus } from "../infra/ipc/fakeAi";
import { generateWorkshopNotes } from "./workshopNotesService";

const online = () => setFakeAiStatus({ provider: "ollama", online: true, models: ["llama3.2"], baseUrl: null });
const reply = (value: unknown) => () => ({ text: JSON.stringify(value), provider: "ollama" as const, model: "llama3.2" });

async function run() {
  const r = await generateWorkshopNotes(createDefaultProjectState());
  if (!r.ok) throw r.error;
  return r.value;
}

beforeEach(() => resetFakes());

describe("default notes", () => {
  it("are deterministic and tied to the current metrics", () => {
    const project = createDefaultProjectState();
    const notes = defaultWorkshopNotes(project);
    expect(notes.assemblyNotes.length).toBeGreaterThanOrEqual(3);
    expect(notes.cuttingInstructions.join(" ")).toContain(`${project.calculatedMetrics.stepCount}`);
    expect(notes.cuttingInstructions.join(" ")).toContain(project.calculatedMetrics.pitchAngleDegrees.toString());
  });
});

describe("generateWorkshopNotes", () => {
  it("offline: returns the default notes", async () => {
    const result = await run();
    expect(result.source).toBe("offline-default");
    expect(result.notes).toEqual(defaultWorkshopNotes(createDefaultProjectState()));
  });

  it("uses valid structured model output and sends the safety boundary prompt", async () => {
    online();
    const generated = {
      assemblyNotes: ["Verify the 108 in rise and 132 in run onsite before laying out.", "Lay out 14 equal risers and 13 treads from the supplied metrics.", "Check bearing and attachments against the approved plan."],
      cuttingInstructions: ["Mark 14 riser positions over the full rise; average rise is 7.714 in.", "Lay out 13 tread notches using the 10 1/8 in unit run and 39.29 degree pitch.", "Distribute 31 balusters with a 3 7/8 in clear gap."],
    };
    let prompt = "";
    setFakeAiBehavior((request) => {
      prompt = JSON.stringify(request);
      return reply(generated)();
    });
    const result = await run();
    expect(result.source).toBe("local-model");
    expect(result.notes).toEqual(generated);
    expect(prompt).toContain("rounded to at most three decimal places");
    expect(prompt).toContain("Deterministic calculated metrics");
  });

  it("rejects an invented number, keeps the default notes and logs the validation failure", async () => {
    online();
    setFakeAiBehavior(
      reply({
        assemblyNotes: ["Verify site measurements.", "Dry-fit the stringer.", "Check bearing."],
        cuttingInstructions: ["Cut the stringer at 42 degrees.", "Use the dimension labels.", "Verify all cuts before assembly."],
      }),
    );
    const result = await run();
    expect(result.source).toBe("offline-default");
    const log = await aiLogList(50);
    expect(JSON.stringify(log)).toContain("workshop-notes-output-validation");
  });

  it("rejects over-long lines, code citations and malformed JSON", async () => {
    online();
    const ok3 = ["ok", "ok", "ok"];
    for (const bad of [
      { assemblyNotes: ok3, cuttingInstructions: ["x".repeat(361), "ok", "ok"] },
      { assemblyNotes: ["Meets IRC requirements.", "ok", "ok"], cuttingInstructions: ok3 },
      { assemblyNotes: ok3 },
    ]) {
      setFakeAiBehavior(reply(bad));
      expect((await run()).source).toBe("offline-default");
    }
    setFakeAiBehavior(() => ({ text: "not json", provider: "ollama", model: "llama3.2" }));
    expect((await run()).source).toBe("offline-default");
  });
});
