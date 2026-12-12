import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes } from "../infra/ipc/fake";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { saveHfToken } from "../services/hfImageProvider";
import { useFloorPlanStore } from "./floorPlanStore";
import { currentRoomState, parseMaxSpend, useRoomDesignStore } from "./roomDesignStore";

function loadRoom() {
  const doc = createDefaultScene();
  doc.furniture = [{ id: "bed-1", roomId: 0, kind: "bed", source: "geometry", roomLabel: "Bedroom", x: 10, y: 6, width: 5.2, depth: 6.8, height: 2.4, rotation: 0, confidence: 1 }];
  useFloorPlanStore.getState().replaceDoc(doc);
}

describe("roomDesignStore", () => {
  beforeEach(() => {
    resetFakes();
    loadRoom();
    useRoomDesignStore.setState({ roomId: null, suggestion: null, preview: null, report: null, frames: [], error: null, busy: "idle" });
  });

  it("parses max spend", () => {
    expect(parseMaxSpend("0.25")).toBe(0.25);
    expect(parseMaxSpend("")).toBeUndefined();
    expect(parseMaxSpend("abc")).toBeUndefined();
    expect(parseMaxSpend("-1")).toBeUndefined();
  });

  it("derives the room state from the document", () => {
    expect(currentRoomState(null)?.items.map((i) => i.id)).toEqual(["bed-1"]);
  });

  it("previews a suggestion and applies it as a single undoable edit", () => {
    const st = useRoomDesignStore;
    st.setState({ suggestion: { summary: "", circulationNotes: [], lighting: [], materials: [], moves: [{ id: "bed-1", x: 14, y: 6, rotationDeg: 90, reason: "against the east wall" }] } });
    st.getState().previewSuggestion();
    expect(st.getState().preview?.applied).toHaveLength(1);
    // Preview alone never touches the plan.
    expect(useFloorPlanStore.getState().doc.furniture![0]!.x).toBe(10);

    const pastBefore = useFloorPlanStore.getState().past.length;
    st.getState().applyPreview();
    const f = useFloorPlanStore.getState().doc.furniture![0]!;
    expect(f.x).toBe(14);
    expect(f.rotation).toBeCloseTo(Math.PI / 2);
    expect(useFloorPlanStore.getState().past.length).toBe(pastBefore + 1);
    useFloorPlanStore.getState().undo();
    expect(useFloorPlanStore.getState().doc.furniture![0]!.x).toBe(10);
  });

  it("discard leaves the plan alone", () => {
    useRoomDesignStore.setState({ suggestion: { summary: "", circulationNotes: [], lighting: [], materials: [], moves: [{ id: "bed-1", x: 14, y: 6, reason: "" }] } });
    useRoomDesignStore.getState().previewSuggestion();
    useRoomDesignStore.getState().discardPreview();
    expect(useRoomDesignStore.getState().preview).toBeNull();
    expect(useFloorPlanStore.getState().doc.furniture![0]!.x).toBe(10);
  });

  it("reports availability of both image models", async () => {
    await useRoomDesignStore.getState().refreshAvailability();
    expect(useRoomDesignStore.getState().availability).toEqual({ huggingface: false, gemini: false });
    await saveHfToken("hf_abc");
    await useRoomDesignStore.getState().refreshAvailability();
    expect(useRoomDesignStore.getState().availability?.huggingface).toBe(true);
  });

  it("reports a failed dry run for an unfurnished room without calling an image API", async () => {
    useFloorPlanStore.getState().replaceDoc(createDefaultScene());
    await useRoomDesignStore.getState().dryRun();
    const r = useRoomDesignStore.getState().report!;
    expect(r.ok).toBe(false);
    expect(r.issues.join(" ")).toMatch(/no furniture/);
  });

  it("generate fails cleanly when the image model is not configured", async () => {
    // jsdom-free tests have no canvas, so the dry run fails at the reference step and nothing is spent.
    await useRoomDesignStore.getState().run();
    const s = useRoomDesignStore.getState();
    expect(s.frames).toHaveLength(0);
    expect(s.error).toBeTruthy();
    expect(s.busy).toBe("idle");
  });
});
