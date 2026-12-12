import { furnitureCatalogItem } from "../../../domain/furniture/catalog";
import {
  distance,
  getSolidIntervals,
  getWallIntervals,
  pointAlongWall,
  pointAtDistance,
  projectPointOnWall,
  wallLength,
} from "../../../domain/floorplan/geometry";
import { formatFeetLength, formatFeetNumber, gridStepFor, unitsPerFoot } from "../../../domain/floorplan/units";
import {
  DEFAULTS,
  type ActiveTool,
  type Area,
  type FloorPlanUnit,
  type Furniture,
  type Opening,
  type Vec2,
  type Wall,
} from "../../../domain/floorplan/types";
import { areaPillWidth, type WallHandleMode } from "./hitTest";
import type { Size, View } from "./viewport";

export type DrawModel = {
  size: Size;
  view: View;
  unit: FloorPlanUnit;
  walls: Wall[];
  openings: Opening[];
  furniture: Furniture[];
  showFurniture: boolean;
  activeTool: ActiveTool;
  selectedWallId: string | null;
  selectedOpeningId: string | null;
  selectedFurnitureId: string | null;
  hoveredWallId: string | null;
  hoveredOpeningId: string | null;
  hoveredFurnitureId: string | null;
  hoveredHandle: { wallId: string; mode: WallHandleMode } | null;
  draggingHandle: { wallId: string; mode: WallHandleMode } | null;
  drawStart: Vec2 | null;
  cursor: Vec2 | null;
  areas: Area[];
  selectedAreaId: string | null;
  /** Rectangle being dragged with the Name tool. */
  zoneDraft: { a: Vec2; b: Vec2 } | null;
};

const ZONE = "167, 139, 250";

function zoneRect(toScreen: Screen, a: Vec2, b: Vec2) {
  const p = toScreen({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) });
  const q = toScreen({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) });
  return { x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y };
}

function drawZones(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  const paint = (r: { x: number; y: number; w: number; h: number }, selected: boolean, draft: boolean) => {
    ctx.fillStyle = `rgba(${ZONE}, ${selected ? 0.2 : 0.1})`;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.setLineDash(draft || !selected ? [6, 4] : []);
    ctx.strokeStyle = `rgba(${ZONE}, ${selected || draft ? 0.95 : 0.55})`;
    ctx.lineWidth = selected ? 1.75 : 1.25;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
    ctx.setLineDash([]);
  };
  for (const a of m.areas) {
    if (a.type !== "zone") continue;
    paint(zoneRect(toScreen, { x: a.minX, y: a.minY }, { x: a.maxX, y: a.maxY }), a.id === m.selectedAreaId, false);
  }
  if (m.zoneDraft) paint(zoneRect(toScreen, m.zoneDraft.a, m.zoneDraft.b), false, true);
}

function drawAreaLabels(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  for (const a of m.areas) {
    const selected = a.id === m.selectedAreaId;
    if (a.type === "room") {
      const p = toScreen(a);
      pill(ctx, a.name, p.x, p.y, true);
      if (selected) {
        const w = areaPillWidth(a.name);
        roundedRect(ctx, p.x - w / 2 - 3, p.y - 13, w + 6, 26, 8);
        ctx.strokeStyle = "#bae6fd";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    } else {
      const p = toScreen({ x: a.minX, y: a.minY });
      const w = areaPillWidth(a.name);
      pill(ctx, a.name, p.x + w / 2 + 6, p.y + 16, false);
    }
  }
}

const ACCENT = "#38bdf8";
const MONO = "ui-monospace, SFMono-Regular, monospace";

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function pill(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, accent = false) {
  ctx.font = `600 10px ${MONO}`;
  const w = ctx.measureText(text).width + 14;
  roundedRect(ctx, cx - w / 2, cy - 10, w, 20, 6);
  ctx.fillStyle = "rgba(7, 11, 16, 0.92)";
  ctx.fill();
  ctx.strokeStyle = accent ? "rgba(56, 189, 248, 0.55)" : "rgba(51, 65, 85, 0.9)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = accent ? "#7dd3fc" : "#cbd5e1";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cx, cy + 0.5);
}

type Screen = (p: Vec2) => Vec2;

function drawBackground(ctx: CanvasRenderingContext2D, { size }: DrawModel) {
  const g = ctx.createRadialGradient(size.width * 0.45, size.height * 0.4, 0, size.width * 0.5, size.height * 0.5, Math.max(size.width, size.height) * 0.8);
  g.addColorStop(0, "#0d131b");
  g.addColorStop(1, "#070a0e");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size.width, size.height);
}

function drawGrid(ctx: CanvasRenderingContext2D, m: DrawModel) {
  const { size, view, unit } = m;
  const { scale, tx, ty } = view;
  const perFoot = unitsPerFoot(unit);
  const minor = gridStepFor(unit, scale / perFoot) / perFoot;
  const left = -tx / scale;
  const right = (size.width - tx) / scale;
  const top = -ty / scale;
  const bottom = (size.height - ty) / scale;
  const label = (text: string, x: number, y: number, align: CanvasTextAlign, base: CanvasTextBaseline) => {
    ctx.fillStyle = "rgba(100, 116, 139, 0.55)";
    ctx.font = `9px ${MONO}`;
    ctx.textAlign = align;
    ctx.textBaseline = base;
    ctx.fillText(text, x, y);
  };

  ctx.lineWidth = 1;
  for (let i = Math.floor(left / minor); i * minor <= right; i += 1) {
    const major = i % 5 === 0;
    const x = Math.round(i * minor * scale + tx) + 0.5;
    ctx.strokeStyle = major ? "rgba(45, 62, 82, 0.55)" : "rgba(24, 35, 48, 0.7)";
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size.height);
    ctx.stroke();
    if (major && scale > 4 && x > 26 && x < size.width - 18) label(formatFeetNumber(i * minor, unit), x, 6, "center", "top");
  }
  for (let i = Math.floor(top / minor); i * minor <= bottom; i += 1) {
    const major = i % 5 === 0;
    const y = Math.round(i * minor * scale + ty) + 0.5;
    ctx.strokeStyle = major ? "rgba(45, 62, 82, 0.55)" : "rgba(24, 35, 48, 0.7)";
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size.width, y);
    ctx.stroke();
    if (major && scale > 4 && y > 20 && y < size.height - 14) label(formatFeetNumber(i * minor, unit), 6, y, "left", "middle");
  }

  ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
  if (tx > 0 && tx < size.width) {
    ctx.beginPath();
    ctx.moveTo(Math.round(tx) + 0.5, 0);
    ctx.lineTo(Math.round(tx) + 0.5, size.height);
    ctx.stroke();
  }
  if (ty > 0 && ty < size.height) {
    ctx.beginPath();
    ctx.moveTo(0, Math.round(ty) + 0.5);
    ctx.lineTo(size.width, Math.round(ty) + 0.5);
    ctx.stroke();
  }
}

function drawFurniture(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  if (!m.showFurniture) return;
  const { scale } = m.view;
  for (const item of m.furniture) {
    const c = toScreen({ x: item.x, y: item.y });
    const w = Math.max(3, item.width * scale);
    const d = Math.max(3, item.depth * scale);
    const selected = item.id === m.selectedFurnitureId;
    const hovered = item.id === m.hoveredFurnitureId && !selected;
    const catalog = furnitureCatalogItem(item.kind);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(item.rotation);
    roundedRect(ctx, -w / 2, -d / 2, w, d, Math.min(6, w / 5, d / 5));
    ctx.fillStyle = selected ? "rgba(56, 189, 248, 0.30)" : hovered ? "rgba(226, 232, 240, 0.28)" : `${catalog.color}d9`;
    ctx.fill();
    ctx.strokeStyle = selected ? ACCENT : hovered ? "#e2e8f0" : "rgba(15, 23, 32, 0.9)";
    ctx.lineWidth = selected ? 2 : 1.25;
    ctx.stroke();
    if (w > 38 && d > 18) {
      ctx.fillStyle = "#101820";
      ctx.font = `600 ${Math.max(8, Math.min(11, d * 0.3))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(catalog.label, 0, 0, w - 8);
    }
    if (selected) {
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -d / 2);
      ctx.lineTo(0, -d / 2 - 26);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -d / 2 - 26, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#0f1720";
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ACCENT;
      for (const x of [-w / 2, w / 2]) {
        for (const y of [-d / 2, d / 2]) {
          ctx.beginPath();
          ctx.arc(x, y, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }
}

function drawWall(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen, wall: Wall) {
  const { scale } = m.view;
  const selected = wall.id === m.selectedWallId;
  const hovered = wall.id === m.hoveredWallId && !selected;
  const widthPx = Math.max(2, wall.thickness * scale);
  const color = selected ? ACCENT : hovered ? "#e2e8f0" : "#c3ced9";

  for (const seg of getSolidIntervals(wall, m.openings)) {
    const a = toScreen(pointAtDistance(wall, seg.start));
    const b = toScreen(pointAtDistance(wall, seg.end));
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = "rgba(3, 6, 9, 0.95)";
    ctx.lineWidth = widthPx + 2.5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = widthPx;
    ctx.stroke();
  }

  if (selected) {
    const mid = toScreen(pointAlongWall(wall, 0.5));
    const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
    pill(ctx, formatFeetLength(wallLength(wall), m.unit), mid.x - Math.sin(angle) * 18, mid.y + Math.cos(angle) * 18, true);
  }
}

function drawWalls(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  for (const wall of m.walls) if (wall.id !== m.selectedWallId) drawWall(ctx, m, toScreen, wall);
  const selected = m.walls.find((w) => w.id === m.selectedWallId);
  if (selected) drawWall(ctx, m, toScreen, selected);
}

function drawOpenings(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  const { scale } = m.view;
  for (const wall of m.walls) {
    if (wallLength(wall) <= 0) continue;
    const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
    const nX = -Math.sin(angle);
    const nY = Math.cos(angle);
    const widthPx = Math.max(2, wall.thickness * scale);

    for (const interval of getWallIntervals(wall, m.openings)) {
      const { opening } = interval;
      const selected = opening.id === m.selectedOpeningId;
      const hovered = opening.id === m.hoveredOpeningId && !selected;
      const color = selected ? ACCENT : hovered ? "#bae6fd" : "rgba(148, 163, 184, 0.95)";
      const s = toScreen(pointAtDistance(wall, interval.start));
      const e = toScreen(pointAtDistance(wall, interval.end));
      const jx = nX * widthPx * 0.62;
      const jy = nY * widthPx * 0.62;

      ctx.strokeStyle = color;
      ctx.lineWidth = selected ? 2 : 1.5;
      ctx.lineCap = "butt";
      for (const p of [s, e]) {
        ctx.beginPath();
        ctx.moveTo(p.x + jx, p.y + jy);
        ctx.lineTo(p.x - jx, p.y - jy);
        ctx.stroke();
      }

      if (opening.type === "window") {
        const ox = nX * widthPx * 0.2;
        const oy = nY * widthPx * 0.2;
        ctx.strokeStyle = selected ? ACCENT : "rgba(125, 211, 252, 0.8)";
        ctx.lineWidth = selected ? 2 : 1.25;
        ctx.beginPath();
        ctx.moveTo(s.x + ox, s.y + oy);
        ctx.lineTo(e.x + ox, e.y + oy);
        ctx.moveTo(s.x - ox, s.y - oy);
        ctx.lineTo(e.x - ox, e.y - oy);
        ctx.stroke();
      } else {
        const radius = opening.width * scale;
        const wallAng = Math.atan2(e.y - s.y, e.x - s.x);
        const normalAng = Math.atan2(nY, nX);
        const delta = Math.atan2(Math.sin(normalAng - wallAng), Math.cos(normalAng - wallAng));
        ctx.strokeStyle = selected ? "rgba(56, 189, 248, 0.35)" : "rgba(125, 211, 252, 0.25)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius, wallAng, wallAng + delta, delta < 0);
        ctx.stroke();
        ctx.strokeStyle = selected ? ACCENT : color;
        ctx.lineWidth = selected ? 2 : 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + nX * radius, s.y + nY * radius);
        ctx.stroke();
      }
    }
  }
}

function dot(ctx: CanvasRenderingContext2D, p: Vec2, r: number) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fillStyle = "#0b1220";
  ctx.fill();
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawWallDraft(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  if (m.activeTool !== "wall" || !m.cursor) return;
  if (!m.drawStart) {
    const p = toScreen(m.cursor);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.8)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x - 8, p.y);
    ctx.lineTo(p.x + 8, p.y);
    ctx.moveTo(p.x, p.y - 8);
    ctx.lineTo(p.x, p.y + 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
    ctx.stroke();
    return;
  }
  const a = toScreen(m.drawStart);
  const b = toScreen(m.cursor);
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
  ctx.lineWidth = Math.max(2, DEFAULTS.wallThickness * m.view.scale);
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
  const angle = Math.atan2(m.cursor.y - m.drawStart.y, m.cursor.x - m.drawStart.x);
  pill(ctx, formatFeetLength(distance(m.drawStart, m.cursor), m.unit), (a.x + b.x) / 2 - Math.sin(angle) * 18, (a.y + b.y) / 2 + Math.cos(angle) * 18, true);
  dot(ctx, a, 4);
  dot(ctx, b, 4);
}

function drawOpeningPreview(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  if ((m.activeTool !== "door" && m.activeTool !== "window") || !m.cursor) return;
  const wall = m.walls.find((w) => w.id === m.hoveredWallId);
  if (!wall) return;
  const length = wallLength(wall);
  if (length <= 0) return;
  const width = m.activeTool === "door" ? DEFAULTS.doorWidth : DEFAULTS.windowWidth;
  const half = Math.min(0.45, width / length / 2);
  const center = Math.max(half, Math.min(1 - half, projectPointOnWall(m.cursor, wall).t));
  const s = toScreen(pointAtDistance(wall, center * length - width / 2));
  const e = toScreen(pointAtDistance(wall, center * length + width / 2));
  const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
  const nX = -Math.sin(angle);
  const nY = Math.cos(angle);
  const widthPx = Math.max(2, wall.thickness * m.view.scale);

  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = widthPx + 3;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(s.x, s.y);
  ctx.lineTo(e.x, e.y);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = "#bae6fd";
  ctx.lineWidth = 1.5;
  for (const p of [s, e]) {
    ctx.beginPath();
    ctx.moveTo(p.x + nX * widthPx * 0.75, p.y + nY * widthPx * 0.75);
    ctx.lineTo(p.x - nX * widthPx * 0.75, p.y - nY * widthPx * 0.75);
    ctx.stroke();
  }
  pill(ctx, `${m.activeTool} · ${formatFeetLength(width, m.unit)}`, (s.x + e.x) / 2 - nX * 22, (s.y + e.y) / 2 - nY * 22, true);
}

function drawHandles(ctx: CanvasRenderingContext2D, m: DrawModel, toScreen: Screen) {
  const wall = m.walls.find((w) => w.id === m.selectedWallId);
  if (m.activeTool !== "select" || !wall) return;
  const handle = (p: Vec2, mode: WallHandleMode, square: boolean) => {
    const hovered = m.hoveredHandle?.wallId === wall.id && m.hoveredHandle.mode === mode;
    const active = m.draggingHandle?.wallId === wall.id && m.draggingHandle.mode === mode;
    const r = active || hovered ? 7 : 5.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(11, 18, 32, 0.92)";
    ctx.fill();
    if (square) roundedRect(ctx, p.x - r, p.y - r, r * 2, r * 2, 2);
    else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    ctx.fillStyle = active || hovered ? "#bae6fd" : ACCENT;
    ctx.fill();
    ctx.strokeStyle = "#0b1220";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  };
  const a = toScreen({ x: wall.x1, y: wall.y1 });
  const b = toScreen({ x: wall.x2, y: wall.y2 });
  handle(a, "start", false);
  handle(b, "end", false);
  if (wallLength(wall) >= 0.5) handle({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, "move", true);
}

/** Paints the whole 2D scene. Pure with respect to the model: no state is read or written here. */
export function drawScene(canvas: HTMLCanvasElement, m: DrawModel): void {
  const dpr = window.devicePixelRatio || 1;
  const pw = Math.round(m.size.width * dpr);
  const ph = Math.round(m.size.height * dpr);
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const { scale, tx, ty } = m.view;
  const toScreen: Screen = (p) => ({ x: p.x * scale + tx, y: p.y * scale + ty });

  drawBackground(ctx, m);
  drawGrid(ctx, m);
  drawZones(ctx, m, toScreen);
  drawFurniture(ctx, m, toScreen);
  drawWalls(ctx, m, toScreen);
  drawOpenings(ctx, m, toScreen);
  drawAreaLabels(ctx, m, toScreen);
  drawWallDraft(ctx, m, toScreen);
  drawOpeningPreview(ctx, m, toScreen);

  const hovered = m.walls.find((w) => w.id === m.hoveredWallId && m.activeTool === "select");
  if (hovered && hovered.id !== m.selectedWallId && m.cursor) {
    const p = toScreen(m.cursor);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(226, 232, 240, 0.75)";
    ctx.fill();
  }
  drawHandles(ctx, m, toScreen);
}
