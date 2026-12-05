import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { MAX_AREA_NAME_LENGTH, normalizeAreaName } from "../../domain/floorplan/areas";
import { furnitureCatalogItem } from "../../domain/furniture/catalog";
import { MAX_FURNITURE_SCALE_FACTOR, MIN_FURNITURE_SCALE_FACTOR } from "../../domain/floorplan/furnitureScale";
import { wallLength } from "../../domain/floorplan/geometry";
import { formatFeetLength } from "../../domain/floorplan/units";
import type { Area, Furniture, Opening, Wall } from "../../domain/floorplan/types";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { Button } from "../../shared/ui/Button";
import { LengthField } from "../../shared/ui/LengthField";
import { NumberField } from "../../shared/ui/NumberField";
import { FurnitureIcon } from "../../shared/ui/FurnitureIcon";

const radToDeg = (r: number) => (r * 180) / Math.PI;
const degToRad = (d: number) => (d * Math.PI) / 180;
const oneDecimal = (v: number) => String(Math.round(v * 10) / 10);

function WallFields({ wall }: { wall: Wall }) {
  const { updateWall, deleteWall } = useFloorPlanStore();
  const unit = useSettingsStore((s) => s.settings["floorplan.displayUnit"]);
  return (
    <>
      <h3 className="text-sm font-medium">Wall · {formatFeetLength(wallLength(wall), unit)}</h3>
      <LengthField label="Start X" feet={wall.x1} unit={unit} onCommit={(v) => updateWall(wall.id, { x1: v })} />
      <LengthField label="Start Y" feet={wall.y1} unit={unit} onCommit={(v) => updateWall(wall.id, { y1: v })} />
      <LengthField label="End X" feet={wall.x2} unit={unit} onCommit={(v) => updateWall(wall.id, { x2: v })} />
      <LengthField label="End Y" feet={wall.y2} unit={unit} onCommit={(v) => updateWall(wall.id, { y2: v })} />
      <LengthField label="Thickness" feet={wall.thickness} unit={unit} min={0.05} onCommit={(v) => updateWall(wall.id, { thickness: v })} />
      <LengthField label="Height" feet={wall.height} unit={unit} min={1} onCommit={(v) => updateWall(wall.id, { height: v })} />
      <Button onClick={() => deleteWall(wall.id)}>
        <Trash2 className="mr-1 inline h-3.5 w-3.5" />
        Delete wall
      </Button>
    </>
  );
}

function OpeningFields({ opening }: { opening: Opening }) {
  const { updateOpening, deleteOpening } = useFloorPlanStore();
  const unit = useSettingsStore((s) => s.settings["floorplan.displayUnit"]);
  return (
    <>
      <h3 className="text-sm font-medium capitalize">{opening.type}</h3>
      <label className="flex items-center justify-between gap-3 text-xs text-slate-400">
        Type
        <select
          value={opening.type}
          onChange={(e) => updateOpening(opening.id, { type: e.target.value as Opening["type"] })}
          className="rounded border border-line bg-panel-raised px-2 py-1 text-slate-100"
        >
          <option value="door">Door</option>
          <option value="window">Window</option>
        </select>
      </label>
      <LengthField label="Width" feet={opening.width} unit={unit} min={0.5} onCommit={(v) => updateOpening(opening.id, { width: v })} />
      <NumberField
        label="Position"
        suffix="%"
        value={opening.positionOnWall * 100}
        format={oneDecimal}
        onCommit={(v) => updateOpening(opening.id, { positionOnWall: Math.max(0.02, Math.min(0.98, v / 100)) })}
      />
      <Button onClick={() => deleteOpening(opening.id)}>
        <Trash2 className="mr-1 inline h-3.5 w-3.5" />
        Delete {opening.type}
      </Button>
    </>
  );
}

function FurnitureFields({ item }: { item: Furniture }) {
  const { updateFurniture, deleteFurniture } = useFloorPlanStore();
  const unit = useSettingsStore((s) => s.settings["floorplan.displayUnit"]);
  return (
    <>
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <FurnitureIcon kind={item.kind} className="h-4 w-4" style={{ color: furnitureCatalogItem(item.kind).color }} />
        {furnitureCatalogItem(item.kind).label}
      </h3>
      <p className="text-[11px] text-slate-500">
        {item.roomLabel} · {item.source}
      </p>
      <LengthField label="X" feet={item.x} unit={unit} onCommit={(v) => updateFurniture(item.id, { x: v })} />
      <LengthField label="Y" feet={item.y} unit={unit} onCommit={(v) => updateFurniture(item.id, { y: v })} />
      <LengthField label="Width" feet={item.width} unit={unit} min={0.1} onCommit={(v) => updateFurniture(item.id, { width: v })} />
      <LengthField label="Depth" feet={item.depth} unit={unit} min={0.1} onCommit={(v) => updateFurniture(item.id, { depth: v })} />
      <LengthField label="Height" feet={item.height} unit={unit} min={0.1} onCommit={(v) => updateFurniture(item.id, { height: v })} />
      <NumberField
        label="Rotation"
        suffix="°"
        value={radToDeg(item.rotation)}
        format={oneDecimal}
        onCommit={(v) => updateFurniture(item.id, { rotation: degToRad(v) })}
      />
      <Button onClick={() => deleteFurniture(item.id)}>
        <Trash2 className="mr-1 inline h-3.5 w-3.5" />
        Delete furniture
      </Button>
    </>
  );
}

function AreaFields({ area }: { area: Area }) {
  const { renameArea, deleteArea } = useFloorPlanStore();
  const unit = useSettingsStore((s) => s.settings["floorplan.displayUnit"]);
  const [name, setName] = useState(area.name);
  useEffect(() => setName(area.name), [area.id, area.name]);
  const commit = () => {
    if (normalizeAreaName(name) === "") setName(area.name);
    else renameArea(area.id, name);
  };
  return (
    <>
      <h3 className="text-sm font-medium">{area.type === "room" ? "Room name" : "Zone"}</h3>
      <label className="flex items-center justify-between gap-3 text-xs text-slate-400">
        Name
        <input
          value={name}
          maxLength={MAX_AREA_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="w-36 rounded border border-line bg-panel-raised px-2 py-1 text-slate-100"
        />
      </label>
      {area.type === "zone" && (
        <p className="text-[11px] text-slate-500">
          {formatFeetLength(area.maxX - area.minX, unit)} × {formatFeetLength(area.maxY - area.minY, unit)}
        </p>
      )}
      <Button onClick={() => deleteArea(area.id)}>
        <Trash2 className="mr-1 inline h-3.5 w-3.5" />
        {area.type === "room" ? "Clear room name" : "Delete zone"}
      </Button>
    </>
  );
}

function Summary() {
  const { doc, setFurnitureScaleFactor } = useFloorPlanStore();
  const factor = useSettingsStore((s) => s.settings["floorplan.furnitureScaleFactor"]);
  return (
    <>
      <h3 className="text-sm font-medium">{doc.name ?? "Floor plan"}</h3>
      <p className="text-xs text-slate-400">
        {doc.walls.length} walls · {doc.openings.length} openings · {(doc.furniture ?? []).length} furniture
      </p>
      <NumberField
        label="Furniture scale"
        suffix="×"
        value={factor}
        format={(v) => String(Math.round(v * 100) / 100)}
        onCommit={(v) => setFurnitureScaleFactor(Math.max(MIN_FURNITURE_SCALE_FACTOR, Math.min(MAX_FURNITURE_SCALE_FACTOR, v)))}
      />
    </>
  );
}

export function Inspector() {
  const { doc, selection } = useFloorPlanStore();
  const wall = selection?.kind === "wall" ? doc.walls.find((w) => w.id === selection.id) : undefined;
  const opening = selection?.kind === "opening" ? doc.openings.find((o) => o.id === selection.id) : undefined;
  const item = selection?.kind === "furniture" ? (doc.furniture ?? []).find((f) => f.id === selection.id) : undefined;
  const area = selection?.kind === "area" ? (doc.areas ?? []).find((a) => a.id === selection.id) : undefined;

  return (
    <section aria-label="Properties" className="flex min-h-0 flex-1 flex-col border-t border-line">
      <h3 className="px-3 pt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Properties</h3>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
      {wall ? <WallFields wall={wall} /> : opening ? <OpeningFields opening={opening} /> : item ? <FurnitureFields item={item} /> : area ? <AreaFields area={area} /> : <Summary />}
      </div>
    </section>
  );
}
