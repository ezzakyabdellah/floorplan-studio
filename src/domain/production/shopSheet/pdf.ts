import { INK, SheetCommand, ShopSheetDocument } from "./types";

function pdfEscape(value: string): string {
  return value
    .replace(/°/g, " deg")
    .replace(/[–—]/g, "-")
    .replace(/·/g, "|")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function pdfColor(value: string): [number, number, number] {
  const hex = value.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return [0, 0, 0];
  return [
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255,
  ];
}

function pdfNumber(value: number) {
  return Number(value.toFixed(3)).toString();
}

function drawPdfCommand(
  command: SheetCommand,
  document: ShopSheetDocument,
  scale: number,
  offsetX: number,
  offsetY: number,
): string {
  const xy = (x: number, y: number) => [
    offsetX + x * scale,
    offsetY + (document.height - y) * scale,
  ];
  if (command.kind === "text") {
    const [x, y] = xy(command.x, command.y);
    const [r, g, b] = pdfColor(command.color ?? INK);
    const font = command.weight === "bold" ? "F2" : "F1";
    let alignedX = x;
    if (command.anchor === "middle") alignedX -= command.text.length * (command.size ?? 12) * scale * 0.25;
    if (command.anchor === "end") alignedX -= command.text.length * (command.size ?? 12) * scale * 0.5;
    return `${r} ${g} ${b} rg BT /${font} ${pdfNumber((command.size ?? 12) * scale)} Tf 1 0 0 1 ${pdfNumber(alignedX)} ${pdfNumber(y)} Tm (${pdfEscape(command.text)}) Tj ET`;
  }
  if (command.kind === "line" || command.kind === "polyline") {
    const [r, g, b] = pdfColor(command.kind === "line" ? command.color ?? INK : command.color ?? INK);
    const strokeWidth = (command.width ?? 1) * scale;
    const dash = command.kind === "line" && command.dash
      ? `[${command.dash.split(/\s+/).map((part) => pdfNumber(Number(part) * scale)).join(" ")}] 0 d`
      : "[] 0 d";
    const points =
      command.kind === "line"
        ? [[command.x1, command.y1], [command.x2, command.y2]] as Array<[number, number]>
        : command.points;
    const [firstX, firstY] = xy(points[0][0], points[0][1]);
    const path = [
      `${pdfNumber(firstX)} ${pdfNumber(firstY)} m`,
      ...points.slice(1).map(([x, y]) => {
        const [px, py] = xy(x, y);
        return `${pdfNumber(px)} ${pdfNumber(py)} l`;
      }),
      "S",
    ].join(" ");
    return `${r} ${g} ${b} RG ${pdfNumber(strokeWidth)} w ${dash} ${path}`;
  }
  const [strokeR, strokeG, strokeB] = pdfColor(command.stroke ?? INK);
  const [fillR, fillG, fillB] = pdfColor(command.fill ?? "#ffffff");
  const [x, y] = xy(command.x, command.y + command.height);
  const rect = `${pdfNumber(x)} ${pdfNumber(y)} ${pdfNumber(command.width * scale)} ${pdfNumber(command.height * scale)} re`;
  if (command.fill && command.fill !== "none") {
    return `${fillR} ${fillG} ${fillB} rg ${rect} f ${strokeR} ${strokeG} ${strokeB} RG ${pdfNumber((command.lineWidth ?? 1) * scale)} w ${rect} S`;
  }
  return `${strokeR} ${strokeG} ${strokeB} RG ${pdfNumber((command.lineWidth ?? 1) * scale)} w ${rect} S`;
}

export function buildShopSheetPdf(document: ShopSheetDocument): Uint8Array {
  const pageWidth = 1191;
  const pageHeight = 842;
  const scale = Math.min(pageWidth / document.width, pageHeight / document.height);
  const offsetX = (pageWidth - document.width * scale) / 2;
  const offsetY = (pageHeight - document.height * scale) / 2;
  const content = document.commands
    .map((command) => drawPdfCommand(command, document, scale, offsetX, offsetY))
    .join("\n");
  const encoder = new TextEncoder();
  const stream = `${content}\n`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    `<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(encoder.encode(pdf).length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return encoder.encode(pdf);
}

