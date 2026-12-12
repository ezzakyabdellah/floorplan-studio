import { itemExtents, type RoomState } from "./roomState";

const PX_PER_FT = 40;
const MARGIN_FT = 1.5;
const r = (v: number) => Math.round(v * 100) / 100;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type LayoutReferenceOptions = { showLabels?: boolean; pxPerFt?: number };

export function layoutReferenceSize(state: RoomState, pxPerFt = PX_PER_FT) {
  const w = state.bounds.maxX - state.bounds.minX + MARGIN_FT * 2;
  const d = state.bounds.maxY - state.bounds.minY + MARGIN_FT * 2;
  return { width: Math.round(w * pxPerFt), height: Math.round(d * pxPerFt) };
}

/** Deterministic top-down schematic: walls dark, doors green, windows blue, furniture as labeled blocks. */
export function renderLayoutSvg(state: RoomState, opts: LayoutReferenceOptions = {}): string {
  const k = opts.pxPerFt ?? PX_PER_FT;
  const ox = state.bounds.minX - MARGIN_FT;
  const oy = state.bounds.minY - MARGIN_FT;
  const X = (x: number) => r((x - ox) * k);
  const Y = (y: number) => r((y - oy) * k);
  const { width, height } = layoutReferenceSize(state, k);
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="sans-serif">`,
    `<rect width="${width}" height="${height}" fill="#ffffff"/>`,
    `<rect x="${X(state.bounds.minX)}" y="${Y(state.bounds.minY)}" width="${r((state.bounds.maxX - state.bounds.minX) * k)}" height="${r((state.bounds.maxY - state.bounds.minY) * k)}" fill="#f4f1ea"/>`,
  ];
  for (const w of [...state.walls].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    out.push(`<line x1="${X(w.x1)}" y1="${Y(w.y1)}" x2="${X(w.x2)}" y2="${Y(w.y2)}" stroke="#222" stroke-width="${r(w.thickness * k)}" stroke-linecap="square"/>`);
  }
  for (const o of [...state.openings].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const wall = state.walls.find((w) => w.id === o.wallId);
    if (!wall) continue;
    const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) || 1;
    const ux = (wall.x2 - wall.x1) / len;
    const uy = (wall.y2 - wall.y1) / len;
    const hx = (ux * o.width) / 2;
    const hy = (uy * o.width) / 2;
    const color = o.type === "door" ? "#2e9e5b" : "#3b82f6";
    out.push(`<line x1="${X(o.x - hx)}" y1="${Y(o.y - hy)}" x2="${X(o.x + hx)}" y2="${Y(o.y + hy)}" stroke="${color}" stroke-width="${r((wall.thickness + 0.1) * k)}"/>`);
  }
  for (const i of [...state.items].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    out.push(
      `<g transform="translate(${X(i.x)} ${Y(i.y)}) rotate(${r(i.rotationDeg)})"><rect x="${r((-i.width / 2) * k)}" y="${r((-i.depth / 2) * k)}" width="${r(i.width * k)}" height="${r(i.depth * k)}" fill="#e8c27a" stroke="#7a5a1c" stroke-width="1.5"/></g>`,
    );
    if (opts.showLabels !== false) {
      const { hd } = itemExtents(i);
      out.push(`<text x="${X(i.x)}" y="${Y(i.y + hd) - 3}" font-size="11" text-anchor="middle" fill="#333">${esc(i.label)}</text>`);
    }
  }
  out.push("</svg>");
  return out.join("\n");
}

/** Browser/Tauri only: rasterize the SVG to PNG bytes for an image API. */
export async function rasterizeSvgToPng(svg: string, width: number, height: number): Promise<Uint8Array> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not render the layout reference."));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
    if (!blob) throw new Error("Could not encode the layout reference.");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
