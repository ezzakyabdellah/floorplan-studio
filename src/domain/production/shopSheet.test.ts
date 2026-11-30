import { describe, expect, it } from "vitest";
import { createDefaultProjectState } from "../stairs/normalize";
import { calculateStairGeometry } from "../stairs/stairGeometry";
import { defaultWorkshopNotes } from "./shopSheet/defaultNotes";
import { createShopSheetDocument } from "./shopSheet/document";
import { buildShopSheetPdf } from "./shopSheet/pdf";
import { renderShopSheetSvg } from "./shopSheet/svg";
import type { ShopSheetDocument } from "./shopSheet/types";

describe("dynamic 2D shop sheet", () => {
  it("draws all requested views and preserves project dimensions in annotations", () => {
    const project = createDefaultProjectState();
    const svg = renderShopSheetSvg(
      createShopSheetDocument(project, defaultWorkshopNotes(project)),
    );
    expect(svg).toContain("SIDE ELEVATION");
    expect(svg).toContain("TOP PLAN");
    expect(svg).toContain("FRONT ELEVATION");
    expect(svg).toContain("STRINGER NOTCH LAYOUT");
    expect(svg).toContain("LADDER SETUP");
    expect(svg).toContain("RUN 132 in");
    expect(svg).toContain("RISE 108 in");
    expect(svg).toContain("WIDTH 36 in");
    expect(svg).toContain("RAILING 170 9/16 in");
    expect(svg).toContain("14 equal risers");
    expect(svg).toContain("BALUSTERS");
    expect(svg).toContain("#0891b2");
  });

  it("uses updated project state for dimensions and workshop notes", () => {
    const project = createDefaultProjectState();
    const updated = {
      ...project,
      stairParams: {
        ...project.stairParams,
        totalRun: 120,
        width: 42,
      },
    };
    const notes = defaultWorkshopNotes(updated);
    const svg = renderShopSheetSvg(createShopSheetDocument(updated, notes));
    expect(svg).toContain("RUN 120 in");
    expect(svg).toContain("WIDTH 42 in");
    expect(notes.assemblyNotes.join(" ")).toContain("120 in");
  });

  it("starts the pitched handrail at the stair's first tread in X", () => {
    const project = createDefaultProjectState();
    const document = createShopSheetDocument(
      project,
      defaultWorkshopNotes(project),
    );
    const handrail = document.commands.find(
      (command) =>
        command.kind === "line" &&
        command.color === "#0e7490" &&
        command.width === 2.2,
    );
    expect(handrail?.kind).toBe("line");
    if (!handrail || handrail.kind !== "line") return;
    expect(handrail.x1).toBe(40 + 62);
    expect((handrail.y2 - handrail.y1) / (handrail.x2 - handrail.x1)).toBeCloseTo(
      -project.stairParams.totalRise / project.stairParams.totalRun,
      5,
    );
  });

  it("renders distinct L, U, and spiral plan geometry", () => {
    const base = createDefaultProjectState();
    const lShape = {
      ...base,
      stairParams: { ...base.stairParams, style: "l-shaped" as const },
    };
    const uShape = {
      ...base,
      stairParams: { ...base.stairParams, style: "u-shaped" as const },
    };
    const spiral = {
      ...base,
      stairParams: {
        ...base.stairParams,
        style: "spiral" as const,
        spiralRadius: 40,
        spiralTurns: 1.5,
      },
    };
    const render = (project: typeof base) =>
      renderShopSheetSvg(
        createShopSheetDocument(project, defaultWorkshopNotes(project)),
      );
    const lSvg = render(lShape);
    const uSvg = render(uShape);
    const spiralSvg = render(spiral);
    expect(lSvg).toContain("L-SHAPED");
    expect(lSvg).toContain("FLIGHT 1");
    expect(lSvg).toContain("LANDING");
    expect(uSvg).toContain("U-SHAPED");
    expect(uSvg).toContain("FLIGHT 2");
    expect(spiralSvg).toContain("RADIAL TREAD PLAN");
    expect(spiralSvg).toContain("R 40 in");
    expect(spiralSvg).toContain("1.5 turns");
    expect(calculateStairGeometry(spiral.stairParams, spiral.units).totalWalkingRun)
      .toBeCloseTo(2 * Math.PI * 40 * 1.5, 6);
  });

  it("produces a valid vector PDF with a consistent cross-reference table", () => {
    const project = createDefaultProjectState();
    const pdf = buildShopSheetPdf(
      createShopSheetDocument(project, defaultWorkshopNotes(project)),
    );
    const source = new TextDecoder().decode(pdf);
    expect(source.startsWith("%PDF-1.4")).toBe(true);
    expect(source.endsWith("%%EOF")).toBe(true);
    const xrefOffset = Number(source.match(/startxref\n(\d+)/)?.[1]);
    expect(source.slice(xrefOffset).startsWith("xref")).toBe(true);
    expect(source).toContain("SIDE ELEVATION");
    expect(source).toContain("SCHEMATIC ONLY");
  });

  it("writes exact xref offsets for every PDF object on one A3 landscape page", () => {
    const project = createDefaultProjectState();
    const pdf = buildShopSheetPdf(createShopSheetDocument(project, defaultWorkshopNotes(project)));
    const source = new TextDecoder().decode(pdf);
    expect(source).toContain("/MediaBox [0 0 1191 842]");
    expect(source).toContain("/BaseFont /Helvetica-Bold");
    const xref = Number(source.match(/startxref\n(\d+)/)?.[1]);
    const entries = source.slice(xref).split("\n").slice(3, 9);
    expect(entries).toHaveLength(6);
    entries.forEach((entry, index) => {
      const offset = Number(entry.slice(0, 10));
      expect(source.slice(offset).startsWith(`${index + 1} 0 obj`)).toBe(true);
    });
  });

  it("escapes markup in SVG text and parentheses in PDF text", () => {
    const doc: ShopSheetDocument = {
      width: 1400,
      height: 1180,
      commands: [{ kind: "text", x: 10, y: 10, text: `<b>"A" & 'B'</b> (x)` }],
    };
    const svg = renderShopSheetSvg(doc);
    expect(svg).toContain("&lt;b&gt;&quot;A&quot; &amp; &apos;B&apos;&lt;/b&gt; (x)");
    expect(svg).not.toContain("<b>");
    expect(new TextDecoder().decode(buildShopSheetPdf(doc))).toContain(String.fromCharCode(92) + "(x" + String.fromCharCode(92) + ")");
  });

  it("states the header on a 1400 x 1180 sheet", () => {
    const project = createDefaultProjectState();
    const doc = createShopSheetDocument(project, defaultWorkshopNotes(project));
    expect([doc.width, doc.height]).toEqual([1400, 1180]);
    const svg = renderShopSheetSvg(doc);
    expect(svg).toContain("STAIR &amp; LADDER SHOP SHEET");
    expect(svg).toContain("REV 1");
  });
});
