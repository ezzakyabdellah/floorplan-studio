import { displayLengthToFeet, formatFeetNumber } from "../../domain/floorplan/units";
import type { FloorPlanUnit } from "../../domain/floorplan/types";
import { NumberField } from "./NumberField";

type Props = {
  label: string;
  /** Always feet; the display unit is a view preference only. */
  feet: number;
  unit: FloorPlanUnit;
  onCommit: (feet: number) => void;
  min?: number;
};

export function LengthField({ label, feet, unit, onCommit, min }: Props) {
  return (
    <NumberField
      label={label}
      value={feet}
      suffix={unit}
      format={(v) => formatFeetNumber(v, unit)}
      parse={(text) => displayLengthToFeet(Number(text), unit)}
      onCommit={(v) => onCommit(min === undefined ? v : Math.max(min, v))}
    />
  );
}
