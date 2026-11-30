import { INK, ShopSheetDocument } from "./types";

const fixed = (value: number) => Number(value.toFixed(2));
const escapeXml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export function renderShopSheetSvg(document: ShopSheetDocument): string {
  const body = document.commands
    .map((command) => {
      switch (command.kind) {
        case "line":
          return `<line x1="${fixed(command.x1)}" y1="${fixed(command.y1)}" x2="${fixed(command.x2)}" y2="${fixed(command.y2)}" stroke="${command.color ?? INK}" stroke-width="${command.width ?? 1}"${command.dash ? ` stroke-dasharray="${command.dash}"` : ""}/>`;
        case "rect":
          return `<rect x="${fixed(command.x)}" y="${fixed(command.y)}" width="${fixed(command.width)}" height="${fixed(command.height)}" stroke="${command.stroke ?? INK}" fill="${command.fill ?? "none"}" stroke-width="${command.lineWidth ?? 1}"/>`;
        case "polyline":
          return `<polyline points="${command.points.map(([x, y]) => `${fixed(x)},${fixed(y)}`).join(" ")}" stroke="${command.color ?? INK}" fill="${command.fill ?? "none"}" stroke-width="${command.width ?? 1}" stroke-linejoin="round" stroke-linecap="round"/>`;
        case "text":
          return `<text x="${fixed(command.x)}" y="${fixed(command.y)}" font-family="Arial, Helvetica, sans-serif" font-size="${command.size ?? 12}" font-weight="${command.weight === "bold" ? "700" : "400"}" fill="${command.color ?? INK}" text-anchor="${command.anchor ?? "start"}">${escapeXml(command.text)}</text>`;
      }
    })
    .join("\n");
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${document.width}" height="${document.height}" viewBox="0 0 ${document.width} ${document.height}">`,
    `<title>Stair and ladder shop sheet</title>`,
    `<desc>Dimensioned schematic generated from deterministic project geometry.</desc>`,
    `<g shape-rendering="geometricPrecision">${body}</g>`,
    `</svg>`,
  ].join("\n");
}

