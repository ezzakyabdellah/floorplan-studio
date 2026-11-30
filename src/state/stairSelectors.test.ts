import { describe, expect, it } from "vitest";
import { applyParametersPatch, createDefaultProjectState } from "../domain/stairs/normalize";
import { selectProduction } from "./stairSelectors";

describe("selectProduction", () => {
  it("is memoized on the design object and recomputes when it changes", () => {
    const design = createDefaultProjectState();
    const first = selectProduction(design);
    expect(selectProduction(design)).toBe(first);

    const changed = applyParametersPatch(design, { stairParams: { width: 42 } });
    const second = selectProduction(changed);
    expect(second).not.toBe(first);
    expect(second.materials.find((l) => l.id === "treads")?.cutLength).toBe(42);
    expect(selectProduction(changed)).toBe(second);
  });

  it("derives materials, the cut plan and the cost range from one manifest", () => {
    const plan = selectProduction(createDefaultProjectState());
    const cuts = plan.cuts.groups.flatMap((g) => g.patterns).reduce((n, p) => n + p.cuts.length, 0);
    expect(cuts).toBe(plan.materials.filter((l) => l.cutLength !== null && l.stockProfile !== null).reduce((n, l) => n + l.quantity, 0));
    expect(plan.cost.high).toBeGreaterThan(plan.cost.low);
  });
});
