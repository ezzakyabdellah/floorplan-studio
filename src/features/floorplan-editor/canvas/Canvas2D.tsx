import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { Eye, EyeOff, Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { FURNITURE_CATALOG } from "../../../domain/furniture/catalog";
import { projectPointOnWall, snapPoint } from "../../../domain/floorplan/geometry";
import { roomAtPoint } from "../../../domain/furniture/roomInference";
import { formatFeetLength, unitsPerFoot } from "../../../domain/floorplan/units";
import { DEFAULTS, type Area, type FurnitureKind, type Vec2 } from "../../../domain/floorplan/types";
import { useFloorPlanStore } from "../../../state/floorPlanStore";
import { useSettingsStore } from "../../../state/settingsStore";
import { cn } from "../../../shared/ui/cn";
import { AreaNamePopover } from "../AreaNamePopover";
import { drawScene, type DrawModel } from "./draw";
import { hitTestArea, hitTestFurniture, hitTestFurnitureCorner, hitTestFurnitureRotate, rotationToward, resizeFurnitureFromCorner, hitTestOpening, hitTestWall, hitTestWallHandle, nearestWall, type WallHandleMode } from "./hitTest";
import { dragWallEndpoint, isTypingTarget, keyAction, snapWallTranslation, wallDrawClick } from "./interaction";
import { fitView, pan, screenToWorld, wheelZoomFactor, zoomAt, type Size, type View } from "./viewport";

import { FURNITURE_DRAG_TYPE } from "../../../shared/dnd";

export { FURNITURE_DRAG_TYPE };

type Drag =
  | { type: "pan"; pointerId: number; startX: number; startY: number; startView: View }
  | { type: "furniture"; pointerId: number; id: string; offsetX: number; offsetY: number }
  | { type: "furniture-rotate"; pointerId: number; id: string }
  | { type: "furniture-resize"; pointerId: number; id: string; corner: { sx: 1 | -1; sy: 1 | -1 }; start: { x: number; y: number; width: number; depth: number; rotation: number } }
  | { type: "zone"; pointerId: number; start: Vec2; startX: number; startY: number }
  | { type: "wall-endpoint"; pointerId: number; wallId: string; mode: "start" | "end" }
  | { type: "wall-move"; pointerId: number; wallId: string; startX: number; startY: number; x1: number; y1: number; x2: number; y2: number };

type Hover = { wallId: string | null; openingId: string | null; furnitureId: string | null; handle: { wallId: string; mode: WallHandleMode } | null; furnitureCorner?: boolean };
const NO_HOVER: Hover = { wallId: null, openingId: null, furnitureId: null, handle: null };

/** What the name popover is editing. `screen` is relative to the canvas. */
type Namer = { screen: Vec2 } & (
  | { kind: "room"; point: Vec2; guess: string; current: string }
  | { kind: "zone-new"; a: Vec2; b: Vec2 }
  | { kind: "area"; area: Area }
);

const NO_AREAS: Area[] = [];
/** Pointer travel (px) below which a Name-tool press counts as a click, not a zone drag. */
const CLICK_SLOP = 6;

const isFurnitureKind = (v: string): v is FurnitureKind => FURNITURE_CATALOG.some((i) => i.kind === v);

export function Canvas2D() {
  const store = useFloorPlanStore();
  const { doc, activeTool, selection, revision } = store;
  const unit = useSettingsStore((s) => s.settings["floorplan.displayUnit"]);
  const showFurniture = useSettingsStore((s) => s.settings["floorplan.showFurniture"]);
  const furniture = doc.furniture ?? [];

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<View | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const spaceRef = useRef(false);
  const lastRevision = useRef(revision);

  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<View | null>(null);
  const [drawStart, setDrawStart] = useState<Vec2 | null>(null);
  const [cursor, setCursor] = useState<Vec2 | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [hover, setHover] = useState<Hover>(NO_HOVER);
  const [zoneDraft, setZoneDraft] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [namer, setNamer] = useState<Namer | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<DrawModel["draggingHandle"]>(null);

  const applyView = useCallback((next: View) => {
    viewRef.current = next;
    setView(next);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ width: r.width, height: r.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fit = useCallback(() => {
    const next = fitView(useFloorPlanStore.getState().doc.walls, size);
    if (next) applyView(next);
  }, [size, applyView]);

  // Fit once when the canvas first has a size, and again whenever a plan is loaded/imported/reset.
  const fitted = useRef(false);
  useEffect(() => {
    if (size.width <= 0 || size.height <= 0) return;
    if (!fitted.current || lastRevision.current !== revision) {
      fitted.current = true;
      lastRevision.current = revision;
      fit();
    }
  }, [size.width, size.height, revision, fit]);

  const toWorld = useCallback((clientX: number, clientY: number): Vec2 | null => {
    const canvas = canvasRef.current;
    const v = viewRef.current;
    if (!canvas || !v) return null;
    const rect = canvas.getBoundingClientRect();
    return screenToWorld(v, clientX - rect.left, clientY - rect.top);
  }, []);

  // Wheel must be non-passive to prevent page scroll.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      if (!v) return;
      const rect = canvas.getBoundingClientRect();
      applyView(zoomAt(v, wheelZoomFactor(e.deltaY), e.clientX - rect.left, e.clientY - rect.top));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [applyView]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = keyAction(e, isTypingTarget(e.target as HTMLElement | null));
      if (!action) return;
      const s = useFloorPlanStore.getState();
      if (action === "pan-start") {
        e.preventDefault();
        spaceRef.current = true;
        setSpaceDown(true);
      } else if (action === "cancel-draft") {
        setDrawStart(null);
        setCursor(null);
      } else if (action === "delete") {
        if (s.deleteSelection()) e.preventDefault();
      } else if (action === "undo") {
        e.preventDefault();
        s.undo();
      } else if (action === "redo") {
        e.preventDefault();
        s.redo();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spaceRef.current = false;
        setSpaceDown(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Changing tool abandons a half-drawn wall and any open name editor.
  useEffect(() => {
    setDrawStart(null);
    setNamer(null);
    setZoneDraft(null);
    setNotice(null);
  }, [activeTool]);

  const areas = doc.areas ?? NO_AREAS;

  const selectedId = (kind: "wall" | "opening" | "furniture" | "area") => (selection?.kind === kind ? selection.id : null);

  const model = useMemo<DrawModel | null>(
    () =>
      view && size.width > 0 && size.height > 0
        ? {
            size,
            view,
            unit,
            walls: doc.walls,
            openings: doc.openings,
            furniture,
            showFurniture,
            activeTool,
            selectedWallId: selectedId("wall"),
            selectedOpeningId: selectedId("opening"),
            selectedFurnitureId: selectedId("furniture"),
            hoveredWallId: hover.wallId,
            hoveredOpeningId: hover.openingId,
            hoveredFurnitureId: hover.furnitureId,
            hoveredHandle: hover.handle,
            draggingHandle,
            drawStart,
            cursor,
            areas,
            selectedAreaId: selectedId("area"),
            zoneDraft,
          }
        : null,
    [view, size, unit, doc, areas, showFurniture, activeTool, selection, hover, draggingHandle, drawStart, cursor, zoneDraft],
  );

  useEffect(() => {
    if (canvasRef.current && model) drawScene(canvasRef.current, model);
  }, [model]);

  const releaseDrag = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDraggingHandle(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (drag.type === "zone") finishNameDrag(drag, e);
  };

  /** Name tool: a short press names the room under it; a drag proposes a named zone. */
  const finishNameDrag = (drag: Extract<Drag, { type: "zone" }>, e: PointerEvent<HTMLCanvasElement>) => {
    setZoneDraft(null);
    const end = toWorld(e.clientX, e.clientY);
    const rect = e.currentTarget.getBoundingClientRect();
    const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (!end) return;
    const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (moved >= CLICK_SLOP) {
      setNotice(null);
      setNamer({ kind: "zone-new", a: drag.start, b: end, screen });
      return;
    }
    const { walls, openings, areas: docAreas } = useFloorPlanStore.getState().doc;
    const room = roomAtPoint(walls, openings, docAreas ?? [], drag.start.x, drag.start.y);
    if (!room) {
      setNamer(null);
      setNotice("No closed room here. Click inside walls, or drag to draw a zone.");
      return;
    }
    setNotice(null);
    setNamer({ kind: "room", point: drag.start, guess: room.label, current: room.named ? room.label : "", screen });
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const wantsPan = e.button === 1 || (e.button === 0 && (spaceRef.current || e.altKey));
    if (wantsPan) {
      e.preventDefault();
      const v = viewRef.current;
      if (!v) return;
      dragRef.current = { type: "pan", pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, startView: v };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const point = toWorld(e.clientX, e.clientY);
    const v = viewRef.current;
    if (!point || !v) return;
    const s = useFloorPlanStore.getState();
    const { walls, openings } = s.doc;
    const items = s.doc.furniture ?? [];

    if (s.activeTool === "wall") {
      const r = wallDrawClick(drawStart, point, walls);
      setDrawStart(r.draft);
      setCursor(r.draft ?? snapPoint(point, walls));
      if (r.commit) s.addWall(r.commit.x1, r.commit.y1, r.commit.x2, r.commit.y2);
      return;
    }

    if (s.activeTool === "door" || s.activeTool === "window") {
      const wall = nearestWall(point, walls);
      if (wall) s.addOpening(wall.id, s.activeTool, projectPointOnWall(point, wall).t);
      return;
    }

    if (s.activeTool === "label") {
      setNotice(null);
      const hit = hitTestArea(point, s.doc.areas ?? [], v.scale);
      const bounds = canvas.getBoundingClientRect();
      if (hit) {
        s.select({ kind: "area", id: hit.id });
        setNamer({ kind: "area", area: hit, screen: { x: e.clientX - bounds.left, y: e.clientY - bounds.top } });
        return;
      }
      setNamer(null);
      s.clearSelection();
      dragRef.current = { type: "zone", pointerId: e.pointerId, start: point, startX: e.clientX, startY: e.clientY };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // select tool
    const selectedWall = s.selection?.kind === "wall" ? walls.find((w) => w.id === s.selection?.id) : undefined;
    const mode = hitTestWallHandle(point, selectedWall, v.scale);
    if (mode && selectedWall) {
      s.checkpoint();
      dragRef.current =
        mode === "move"
          ? { type: "wall-move", pointerId: e.pointerId, wallId: selectedWall.id, startX: point.x, startY: point.y, x1: selectedWall.x1, y1: selectedWall.y1, x2: selectedWall.x2, y2: selectedWall.y2 }
          : { type: "wall-endpoint", pointerId: e.pointerId, wallId: selectedWall.id, mode };
      setDraggingHandle({ wallId: selectedWall.id, mode });
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    const selectedItem = showFurniture && s.selection?.kind === "furniture" ? items.find((f) => f.id === s.selection?.id) : undefined;
    if (selectedItem && hitTestFurnitureRotate(point, selectedItem, v.scale)) {
      s.checkpoint();
      dragRef.current = { type: "furniture-rotate", pointerId: e.pointerId, id: selectedItem.id };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    const corner = hitTestFurnitureCorner(point, selectedItem, v.scale);
    if (corner && selectedItem) {
      s.checkpoint();
      const { x, y, width, depth, rotation } = selectedItem;
      dragRef.current = { type: "furniture-resize", pointerId: e.pointerId, id: selectedItem.id, corner, start: { x, y, width, depth, rotation } };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    const opening = hitTestOpening(point, walls, openings);
    if (opening) return s.select({ kind: "opening", id: opening.id });
    const item = showFurniture ? hitTestFurniture(point, items) : null;
    if (item) {
      s.select({ kind: "furniture", id: item.id });
      s.checkpoint();
      dragRef.current = { type: "furniture", pointerId: e.pointerId, id: item.id, offsetX: item.x - point.x, offsetY: item.y - point.y };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    const wall = hitTestWall(point, walls, v.scale);
    if (wall) return s.select({ kind: "wall", id: wall.id });
    const area = hitTestArea(point, s.doc.areas ?? [], v.scale);
    if (area) return s.select({ kind: "area", id: area.id });
    s.clearSelection();
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag?.type === "pan") {
      applyView(pan(drag.startView, e.clientX - drag.startX, e.clientY - drag.startY));
      return;
    }
    const point = toWorld(e.clientX, e.clientY);
    const v = viewRef.current;
    if (!point || !v) return;
    const s = useFloorPlanStore.getState();
    const { walls, openings } = s.doc;

    if (drag?.type === "wall-move" || drag?.type === "wall-endpoint") {
      const wall = walls.find((w) => w.id === drag.wallId);
      if (!wall) return void (dragRef.current = null);
      if (drag.type === "wall-move") {
        const d = snapWallTranslation({ x: point.x - drag.startX, y: point.y - drag.startY });
        s.updateWall(wall.id, { x1: drag.x1 + d.x, y1: drag.y1 + d.y, x2: drag.x2 + d.x, y2: drag.y2 + d.y }, false);
        setCursor(point);
      } else {
        const patch = dragWallEndpoint(point, wall, drag.mode, walls.filter((w) => w.id !== wall.id));
        if (patch) s.updateWall(wall.id, patch, false);
        setCursor(snapPoint(point, walls.filter((w) => w.id !== wall.id)));
      }
      return;
    }
    if (drag?.type === "zone") {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= CLICK_SLOP) setZoneDraft({ a: drag.start, b: point });
      setCursor(point);
      return;
    }
    if (drag?.type === "furniture-rotate") {
      const item = (s.doc.furniture ?? []).find((f) => f.id === drag.id);
      if (item) s.updateFurniture(drag.id, { rotation: rotationToward(item, point, e.shiftKey) }, false);
      setCursor(point);
      return;
    }
    if (drag?.type === "furniture-resize") {
      s.updateFurniture(drag.id, resizeFurnitureFromCorner(drag.start, drag.corner, point, e.shiftKey), false);
      setCursor(point);
      return;
    }
    if (drag?.type === "furniture") {
      s.updateFurniture(drag.id, { x: point.x + drag.offsetX, y: point.y + drag.offsetY }, false);
      setCursor(point);
      setHover({ ...NO_HOVER, furnitureId: drag.id });
      return;
    }

    if (s.activeTool === "wall") return setCursor(snapPoint(point, walls));
    setCursor(point);
    if (s.activeTool === "label") return;

    if (s.activeTool === "door" || s.activeTool === "window") {
      return setHover({ ...NO_HOVER, wallId: nearestWall(point, walls)?.id ?? null });
    }
    const selectedWall = s.selection?.kind === "wall" ? walls.find((w) => w.id === s.selection?.id) : undefined;
    const mode = hitTestWallHandle(point, selectedWall, v.scale);
    if (mode && selectedWall) return setHover({ ...NO_HOVER, handle: { wallId: selectedWall.id, mode } });
    const selItem = showFurniture && s.selection?.kind === "furniture" ? (s.doc.furniture ?? []).find((f) => f.id === s.selection?.id) : undefined;
    if (selItem && (hitTestFurnitureRotate(point, selItem, v.scale) || hitTestFurnitureCorner(point, selItem, v.scale))) return setHover({ ...NO_HOVER, furnitureId: selItem.id, furnitureCorner: true });
    const item = showFurniture ? hitTestFurniture(point, s.doc.furniture ?? []) : null;
    if (item) return setHover({ ...NO_HOVER, furnitureId: item.id });
    const opening = hitTestOpening(point, walls, openings);
    if (opening) return setHover({ ...NO_HOVER, openingId: opening.id });
    setHover({ ...NO_HOVER, wallId: hitTestWall(point, walls, v.scale)?.id ?? null });
  };

  const onPointerLeave = () => {
    if (dragRef.current) return;
    setCursor(null);
    setHover(NO_HOVER);
  };

  const onDragOver = (e: DragEvent<HTMLCanvasElement>) => {
    if (e.dataTransfer.types.includes(FURNITURE_DRAG_TYPE)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const onDrop = (e: DragEvent<HTMLCanvasElement>) => {
    const kind = e.dataTransfer.getData(FURNITURE_DRAG_TYPE);
    if (!isFurnitureKind(kind)) return;
    e.preventDefault();
    const point = toWorld(e.clientX, e.clientY);
    if (!point) return;
    store.setShowFurniture(true);
    store.addFurniture(kind, point.x, point.y);
    store.setActiveTool("select");
    setCursor(point);
  };

  const zoomBy = (factor: number) => {
    const v = viewRef.current;
    if (v && size.width > 0) applyView(zoomAt(v, factor, size.width / 2, size.height / 2));
  };

  const hint =
    activeTool === "wall"
      ? drawStart
        ? "Click to place the wall endpoint · Esc to cancel"
        : `Click to start a wall · snap is ${formatFeetLength(0.5, unit)}`
      : activeTool === "door"
        ? `Click a wall to place a ${formatFeetLength(DEFAULTS.doorWidth, unit)} door`
        : activeTool === "window"
          ? `Click a wall to place a ${formatFeetLength(DEFAULTS.windowWidth, unit)} window`
          : activeTool === "label"
            ? (notice ?? "Click inside a room to name it · drag to draw a named zone · click a name to edit")
            : "Click a wall, opening or furniture · drag wall handles to resize or move · Delete to remove";

  const cursorClass = spaceDown
    ? "cursor-grab"
    : activeTool === "wall" || activeTool === "label"
      ? "cursor-crosshair"
      : activeTool === "select" && (hover.handle || hover.furnitureCorner)
        ? "cursor-move"
        : activeTool === "select" && hover.furnitureId
          ? "cursor-grab"
          : activeTool === "door" || activeTool === "window"
            ? "cursor-copy"
            : "cursor-default";

  const iconButton = "rounded-md p-1.5 text-slate-400 transition hover:bg-white/5 hover:text-slate-100";

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        className={cn("block h-full w-full touch-none select-none", cursorClass)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={releaseDrag}
        onPointerCancel={releaseDrag}
        onPointerLeave={onPointerLeave}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onContextMenu={(e) => {
          e.preventDefault();
          setDrawStart(null);
        }}
      />

      {namer && <NamePopover namer={namer} size={size} onClose={() => setNamer(null)} />}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3">
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-line bg-panel/90 p-0.5 shadow-lg shadow-black/30">
          <button type="button" onClick={() => zoomBy(0.8)} className={iconButton} aria-label="Zoom out">
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[64px] px-1 text-center font-mono text-[9px] text-slate-500">
            {view ? `${Math.round(view.scale / unitsPerFoot(unit))} px/${unit}` : "—"}
          </span>
          <button type="button" onClick={() => zoomBy(1.25)} className={iconButton} aria-label="Zoom in">
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-line" />
          <button type="button" onClick={fit} className={iconButton} aria-label="Fit plan to view">
            <Maximize className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-line" />
          <button
            type="button"
            onClick={store.toggleFurnitureVisibility}
            className={cn(iconButton, !showFurniture && "text-amber-200")}
            aria-pressed={showFurniture}
            aria-label={showFurniture ? "Hide furniture" : "Show furniture"}
          >
            {showFurniture ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
        </div>
        <div className="pointer-events-none rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-[10px] text-slate-400 shadow-lg shadow-black/30">
          {hint}
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-[9px] text-slate-500 shadow-lg shadow-black/30">
        <span className="font-mono text-slate-400">2D</span>
        <span className="h-3 w-px bg-line" />
        <span>Middle-drag or Space to pan</span>
        <span className="h-3 w-px bg-line" />
        <span>Scroll to zoom</span>
      </div>
    </div>
  );
}

function NamePopover({ namer, size, onClose }: { namer: Namer; size: Size; onClose: () => void }) {
  const { nameRoomAt, addZone, renameArea, deleteArea } = useFloorPlanStore.getState();
  const common = { x: namer.screen.x, y: namer.screen.y, bounds: size, onCancel: onClose };

  if (namer.kind === "room") {
    return (
      <AreaNamePopover
        {...common}
        key={`room-${namer.screen.x}-${namer.screen.y}`}
        title="Name this room"
        initial={namer.current}
        placeholder={namer.guess}
        onSave={(name) => {
          nameRoomAt(namer.point, name);
          onClose();
        }}
        onDelete={
          namer.current
            ? () => {
                nameRoomAt(namer.point, "");
                onClose();
              }
            : undefined
        }
        deleteLabel="Clear name"
      />
    );
  }
  if (namer.kind === "zone-new") {
    return (
      <AreaNamePopover
        {...common}
        key={`zone-${namer.screen.x}-${namer.screen.y}`}
        title="Name this zone"
        placeholder="e.g. Dining area"
        initial=""
        saveLabel="Add zone"
        onSave={(name) => {
          addZone(namer.a, namer.b, name);
          onClose();
        }}
      />
    );
  }
  const { area } = namer;
  return (
    <AreaNamePopover
      {...common}
      key={area.id}
      title={area.type === "room" ? "Rename room" : "Rename zone"}
      initial={area.name}
      onSave={(name) => {
        renameArea(area.id, name);
        onClose();
      }}
      onDelete={() => {
        deleteArea(area.id);
        onClose();
      }}
      deleteLabel={area.type === "room" ? "Clear name" : "Delete zone"}
    />
  );
}
