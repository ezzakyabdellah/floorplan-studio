import { Armchair, Archive, BedDouble, Coffee, DoorClosed, LampDesk, Monitor, Sofa, Table2, Tv, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { FurnitureKind } from "../../domain/floorplan/types";

const ICONS: Record<FurnitureKind, LucideIcon> = {
  bed: BedDouble,
  nightstand: LampDesk,
  wardrobe: DoorClosed,
  sofa: Sofa,
  "coffee-table": Coffee,
  "media-console": Tv,
  "dining-table": UtensilsCrossed,
  chair: Armchair,
  desk: Monitor,
  "desk-chair": Archive,
};

export function FurnitureIcon({ kind, className, style }: { kind: FurnitureKind; className?: string; style?: React.CSSProperties }) {
  const Icon = ICONS[kind] ?? Table2;
  return <Icon className={className} style={style} aria-hidden="true" />;
}
