import { describe, expect, it, vi } from "vitest";
import { saveFile, savePng, type CaptureSource } from "./exportService";

const canvasWith = (blob: Blob | null): CaptureSource => ({
  toBlob: (callback, type) => {
    expect(type).toBe("image/png");
    callback(blob);
  },
});

describe("savePng", () => {
  it("saves the captured PNG bytes under the given name and returns the saved path", async () => {
    const save = vi.fn(async () => "C:/out/view.png");
    const r = await savePng(canvasWith(new Blob([new Uint8Array([137, 80, 78, 71])])), "stairs-ladders-3d-view.png", save);
    expect(r).toEqual({ ok: true, value: "C:/out/view.png" });
    const [bytes, name, filter, mime] = save.mock.calls[0] as unknown as [Uint8Array, string, { extensions: string[] }, string];
    expect(Array.from(bytes)).toEqual([137, 80, 78, 71]);
    expect(name).toBe("stairs-ladders-3d-view.png");
    expect(filter.extensions).toEqual(["png"]);
    expect(mime).toBe("image/png");
  });

  it("reports a failed capture with the documented message and never opens the save dialog", async () => {
    const save = vi.fn();
    const r = await savePng(canvasWith(null), "x.png", save);
    expect(!r.ok && r.error.message).toBe("Could not capture the 3D viewport.");
    expect(save).not.toHaveBeenCalled();
  });

  it("treats a cancelled save dialog as success with no path", async () => {
    const r = await savePng(canvasWith(new Blob([new Uint8Array([1])])), "x.png", async () => null);
    expect(r).toEqual({ ok: true, value: null });
  });

  it("maps a write failure to an error result", async () => {
    const r = await savePng(canvasWith(new Blob([new Uint8Array([1])])), "x.png", async () => {
      throw new Error("disk full");
    });
    expect(!r.ok && r.error.message).toBe("disk full");
  });
});

describe("saveFile", () => {
  it("encodes text as UTF-8 and offers the matching file type", async () => {
    const save = vi.fn(async () => "C:/out/bom.csv");
    const r = await saveFile("bom.csv", "csv", '"é","b"', save);
    expect(r).toEqual({ ok: true, value: "C:/out/bom.csv" });
    const [bytes, name, filter, mime] = save.mock.calls[0] as unknown as [Uint8Array, string, { name: string; extensions: string[] }, string];
    expect(new TextDecoder().decode(bytes)).toBe('"é","b"');
    expect(name).toBe("bom.csv");
    expect(filter).toEqual({ name: "CSV file", extensions: ["csv"] });
    expect(mime).toBe("text/csv;charset=utf-8");
  });

  it("passes binary data through untouched", async () => {
    const save = vi.fn(async () => "x.pdf");
    const data = new Uint8Array([37, 80, 68, 70]);
    await saveFile("x.pdf", "pdf", data, save);
    expect((save.mock.calls[0] as unknown as [Uint8Array])[0]).toBe(data);
    expect((save.mock.calls[0] as unknown as [unknown, unknown, unknown, string])[3]).toBe("application/pdf");
  });

  it("a cancelled dialog is success with no path, a failed write is an error", async () => {
    expect(await saveFile("x.stl", "stl", "solid", async () => null)).toEqual({ ok: true, value: null });
    const failed = await saveFile("x.dxf", "dxf", "0", async () => {
      throw new Error("read-only folder");
    });
    expect(!failed.ok && failed.error.message).toBe("read-only folder");
  });
});
