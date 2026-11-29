import { useEffect, useState } from "react";
import { Copy, FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import type { ProjectKind, ProjectSummary } from "../../domain/projects/project.schema";
import { useProjectStore } from "../../state/projectStore";
import { Button } from "../../shared/ui/Button";
import { Panel } from "../../shared/ui/Panel";

const KIND_LABEL: Record<ProjectKind, string> = { floorplan: "Floor plan", stair: "Stair / ladder" };

function ProjectRow({ project, onOpened }: { project: ProjectSummary; onOpened: (kind: ProjectKind) => void }) {
  const { open, rename, duplicate, remove } = useProjectStore();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);

  const commitRename = async () => {
    setEditing(false);
    if (name.trim() !== project.name) await rename(project.id, name);
  };

  return (
    <li className="flex items-center gap-3 rounded-md border border-line bg-panel-raised px-3 py-2">
      <div className="min-w-0 flex-1">
        {editing ? (
          <input
            autoFocus
            value={name}
            aria-label="Project name"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void commitRename()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitRename();
              if (e.key === "Escape") setEditing(false);
            }}
            className="w-full rounded border border-line bg-panel px-2 py-0.5 text-sm"
          />
        ) : (
          <button
            type="button"
            className="block max-w-full truncate text-left text-sm font-medium hover:text-accent"
            onClick={async () => (await open(project.id)) && onOpened(project.kind)}
          >
            {project.name}
          </button>
        )}
        <p className="text-[11px] text-slate-500">
          {KIND_LABEL[project.kind]} · {project.revisionCount} revision{project.revisionCount === 1 ? "" : "s"} · updated{" "}
          {new Date(project.updatedAt).toLocaleString()}
        </p>
      </div>
      <button type="button" aria-label={`Rename ${project.name}`} onClick={() => setEditing(true)}>
        <Pencil className="h-4 w-4" />
      </button>
      <button type="button" aria-label={`Duplicate ${project.name}`} onClick={() => void duplicate(project.id)}>
        <Copy className="h-4 w-4" />
      </button>
      <button
        type="button"
        aria-label={`Delete ${project.name}`}
        onClick={() => {
          if (window.confirm(`Delete "${project.name}" and all of its revisions? This cannot be undone.`)) {
            void remove(project.id);
          }
        }}
      >
        <Trash2 className="h-4 w-4 text-red-300" />
      </button>
    </li>
  );
}

export function HomeScreen({ onOpened }: { onOpened: (kind: ProjectKind) => void }) {
  const { projects, error, refresh, create, importScene } = useProjectStore();

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const start = async (kind: ProjectKind) => {
    if (await create(kind, "")) onOpened(kind);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Panel className="space-y-3">
        <h2 className="text-base font-semibold">Start</h2>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void start("floorplan")}>
            <Plus className="mr-1 inline h-4 w-4" />
            New floor plan
          </Button>
          <Button onClick={() => void start("stair")}>
            <Plus className="mr-1 inline h-4 w-4" />
            New stair / ladder
          </Button>
          <Button onClick={async () => (await importScene()) && onOpened("floorplan")}>
            <FileUp className="mr-1 inline h-4 w-4" />
            Open scene file…
          </Button>
        </div>
        {error ? <p className="text-xs text-red-300">{error}</p> : null}
      </Panel>

      <Panel className="space-y-2">
        <h2 className="text-base font-semibold">Projects</h2>
        {projects.length === 0 ? (
          <p className="text-sm text-slate-500">No projects yet.</p>
        ) : (
          <ul className="space-y-2">
            {projects.map((p) => (
              <ProjectRow key={p.id} project={p} onOpened={onOpened} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
