export type SheetCommand =
  | {
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color?: string;
      width?: number;
      dash?: string;
    }
  | {
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      stroke?: string;
      fill?: string;
      lineWidth?: number;
    }
  | {
      kind: "polyline";
      points: Array<[number, number]>;
      color?: string;
      width?: number;
      fill?: string;
    }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      size?: number;
      color?: string;
      weight?: "normal" | "bold";
      anchor?: "start" | "middle" | "end";
    };

export type ShopSheetDocument = {
  width: number;
  height: number;
  commands: SheetCommand[];
};

export type WorkshopNotes = {
  assemblyNotes: string[];
  cuttingInstructions: string[];
};

export const INK = "#17212b";
export const MUTED = "#475569";
export const ACCENT = "#0e7490";
