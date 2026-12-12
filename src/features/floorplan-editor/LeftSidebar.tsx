import { FurniturePalette } from "./FurniturePalette";
import { Inspector } from "./Inspector";

/** Furniture library on the top half, properties of the selected object on the bottom half. */
export function LeftSidebar() {
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-panel">
      <FurniturePalette />
      <Inspector />
    </aside>
  );
}
