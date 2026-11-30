import { buildLadder3DLayout, buildStair3DLayout } from "../../stairs/layout3d";
import type { ProjectState } from "../../stairs/types";
import { nativePerFoot } from "./nativeUnits";

function dxfLine(
  layer: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  return [
    "0", "LINE", "8", layer,
    "10", String(Number(x1.toFixed(4))),
    "20", String(Number(y1.toFixed(4))),
    "30", "0",
    "11", String(Number(x2.toFixed(4))),
    "21", String(Number(y2.toFixed(4))),
    "31", "0",
  ].join("\n");
}

function dxfArc(layer: string, radius: number, startDegrees: number, endDegrees: number) {
  return [
    "0", "ARC", "8", layer,
    "10", "0", "20", "0", "30", "0",
    "40", String(Number(radius.toFixed(4))),
    "50", String(Number(startDegrees.toFixed(4))),
    "51", String(Number(endDegrees.toFixed(4))),
  ].join("\n");
}

function dxfArcSegments(layer: string, radius: number, start: number, end: number) {
  const degreesPerRadian = 180 / Math.PI;
  const startDegrees = start * degreesPerRadian;
  const spanDegrees = (end - start) * degreesPerRadian;
  const normalizedStart = ((startDegrees % 360) + 360) % 360;
  const normalizedEnd = normalizedStart + spanDegrees;
  if (normalizedEnd <= 360) {
    return [dxfArc(layer, radius, normalizedStart, normalizedEnd)];
  }
  return [
    dxfArc(layer, radius, normalizedStart, 360),
    dxfArc(layer, radius, 0, normalizedEnd - 360),
  ];
}

function dxfText(layer: string, x: number, y: number, value: string) {
  return [
    "0", "TEXT", "8", layer,
    "10", String(Number(x.toFixed(4))),
    "20", String(Number(y.toFixed(4))),
    "30", "0", "40", "6",
    "1", value.replace(/[^\x20-\x7e]/g, " "),
  ].join("\n");
}

/** Deterministic ASCII DXF with plan and elevation geometry in project units. */
export function buildDxf(project: ProjectState): string {
  const entities: string[] = [];
  const scale = nativePerFoot(project);
  const labelUnit = project.units === "imperial" ? "in" : "mm";

  if (project.projectType === "staircase") {
    const layout = buildStair3DLayout(project);
    const planOffsetY =
      (layout.bounds.maxZ - layout.bounds.minZ) * scale + scale * 2;
    if (layout.style === "spiral") {
      for (const tread of layout.spiralTreads) {
        entities.push(
          ...dxfArcSegments(
            "TREADS",
            tread.innerRadius * scale,
            tread.startAngle,
            tread.endAngle,
          ),
          ...dxfArcSegments(
            "TREADS",
            tread.outerRadius * scale,
            tread.startAngle,
            tread.endAngle,
          ),
        );
        const innerStart = {
          x: tread.innerRadius * Math.cos(tread.startAngle) * scale,
          y: tread.innerRadius * Math.sin(tread.startAngle) * scale,
        };
        const outerStart = {
          x: tread.outerRadius * Math.cos(tread.startAngle) * scale,
          y: tread.outerRadius * Math.sin(tread.startAngle) * scale,
        };
        const innerEnd = {
          x: tread.innerRadius * Math.cos(tread.endAngle) * scale,
          y: tread.innerRadius * Math.sin(tread.endAngle) * scale,
        };
        const outerEnd = {
          x: tread.outerRadius * Math.cos(tread.endAngle) * scale,
          y: tread.outerRadius * Math.sin(tread.endAngle) * scale,
        };
        entities.push(
          dxfLine("TREADS", innerStart.x, innerStart.y, outerStart.x, outerStart.y),
          dxfLine("TREADS", innerEnd.x, innerEnd.y, outerEnd.x, outerEnd.y),
        );
      }
    } else {
      for (const flight of layout.flights) {
        const direction = flight.direction;
        const across = { x: -direction.z, z: direction.x };
        const start = { x: flight.start.x, z: flight.start.z };
        const end = {
          x: flight.start.x + direction.x * flight.run,
          z: flight.start.z + direction.z * flight.run,
        };
        const corners = [
          { x: start.x - across.x * flight.width / 2, z: start.z - across.z * flight.width / 2 },
          { x: start.x + across.x * flight.width / 2, z: start.z + across.z * flight.width / 2 },
          { x: end.x + across.x * flight.width / 2, z: end.z + across.z * flight.width / 2 },
          { x: end.x - across.x * flight.width / 2, z: end.z - across.z * flight.width / 2 },
        ].map((point) => ({ x: point.x * scale, y: point.z * scale }));
        corners.forEach((point, index) => {
          const next = corners[(index + 1) % corners.length];
          entities.push(dxfLine("PLAN", point.x, point.y, next.x, next.y));
        });
        for (let index = 1; index < flight.treadCount; index += 1) {
          const progress = index / flight.treadCount;
          const center = {
            x: (start.x + direction.x * flight.run * progress) * scale,
            y: (start.z + direction.z * flight.run * progress) * scale,
          };
          const half = (flight.width * scale) / 2;
          entities.push(
            dxfLine(
              "TREADS",
              center.x - across.x * half,
              center.y - across.z * half,
              center.x + across.x * half,
              center.y + across.z * half,
            ),
          );
        }
      }
      for (const landing of layout.landings) {
        const left = (landing.center.x - landing.length / 2) * scale;
        const right = (landing.center.x + landing.length / 2) * scale;
        const bottom = (landing.center.z - landing.width / 2) * scale;
        const top = (landing.center.z + landing.width / 2) * scale;
        entities.push(
          dxfLine("LANDING", left, bottom, right, bottom),
          dxfLine("LANDING", right, bottom, right, top),
          dxfLine("LANDING", right, top, left, top),
          dxfLine("LANDING", left, top, left, bottom),
        );
      }
    }

    const rise = project.stairParams.totalRise;
    const run =
      layout.style === "spiral"
        ? project.calculatedMetrics.totalWalkingRun
        : project.stairParams.totalRun;
    const stepCount = Math.max(1, project.calculatedMetrics.stepCount);
    const treadCount = Math.max(1, project.calculatedMetrics.treadCount);
    let x = 0;
    let y = -planOffsetY;
    const stepRun = run / treadCount;
    const stepRise = rise / stepCount;
    for (let index = 0; index < treadCount; index += 1) {
      const nextX = x + stepRun;
      entities.push(
        dxfLine("ELEVATION", x, y, nextX, y),
        dxfLine("ELEVATION", nextX, y, nextX, y + stepRise),
      );
      x = nextX;
      y += stepRise;
    }
    entities.push(
      dxfText("NOTES", 0, -planOffsetY - rise - scale, `STAIR ${layout.style} | ${labelUnit}`),
    );
  } else {
    const layout = buildLadder3DLayout(project);
    for (const rail of layout.rails) {
      entities.push(
        dxfLine(
          "RAILS",
          rail.start.x * scale,
          rail.start.y * scale,
          rail.end.x * scale,
          rail.end.y * scale,
        ),
      );
    }
    for (const rung of layout.rungs) {
      entities.push(
        dxfLine(
          "RUNGS",
          rung.start.x * scale,
          rung.start.y * scale,
          rung.end.x * scale,
          rung.end.y * scale,
        ),
      );
    }
    entities.push(
      dxfText("NOTES", 0, -scale, `LADDER ${project.ladderParams.ladderType} | ${labelUnit}`),
    );
  }

  const layers = ["0", "PLAN", "TREADS", "LANDING", "ELEVATION", "RAILS", "RUNGS", "NOTES"];
  const layerTable = [
    "0", "SECTION", "2", "TABLES",
    "0", "TABLE", "2", "LAYER", "70", String(layers.length),
    ...layers.flatMap((layer) => [
      "0", "LAYER", "2", layer, "70", "0", "62", layer === "0" ? "7" : "4", "6", "CONTINUOUS",
    ]),
    "0", "ENDTAB", "0", "ENDSEC",
  ].join("\n");
  return [
    "0", "SECTION", "2", "HEADER",
    "9", "$ACADVER", "1", "AC1015",
    "9", "$INSUNITS", "70", project.units === "imperial" ? "1" : "4",
    "0", "ENDSEC",
    layerTable,
    "0", "SECTION", "2", "ENTITIES",
    ...entities,
    "0", "ENDSEC",
    "0", "EOF",
  ].join("\n");
}
