import { useEffect, useState, type ComponentType } from "react";
import { Copy, FileUp, Footprints, LayoutDashboard, Pencil, Plus, Trash2 } from "lucide-react";
import type { ProjectKind, ProjectSummary } from "../../domain/projects/project.schema";
import { useProjectStore } from "../../state/projectStore";

const KIND_LABEL: Record<ProjectKind, string> = { floorplan: "Floor plan", stair: "Stair / ladder" };
const KIND_ICON: Record<ProjectKind, ComponentType<{ className?: string }>> = { floorplan: LayoutDashboard, stair: Footprints };

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days} d ago` : new Date(iso).toLocaleDateString();
}

function ProjectCard({ project, index, onOpened }: { project: ProjectSummary; index: number; onOpened: (kind: ProjectKind) => void }) {
  const { open, rename, duplicate, remove } = useProjectStore();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const Icon = KIND_ICON[project.kind];

  const commitRename = async () => {
    setEditing(false);
    if (name.trim() !== project.name) await rename(project.id, name);
  };

  return (
    <li style={{ "--i": index } as React.CSSProperties} className="animate-rise lift group relative rounded-xl border border-line bg-panel-raised p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
          <Icon className="h-5 w-5" />
        </span>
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
              className="block max-w-full truncate text-left text-sm font-medium after:absolute after:inset-0 after:content-[''] group-hover:text-accent"
              onClick={async () => (await open(project.id)) && onOpened(project.kind)}
            >
              {project.name}
            </button>
          )}
          <p className="mt-0.5 text-[11px] text-slate-500">
            {KIND_LABEL[project.kind]} · {project.revisionCount} revision{project.revisionCount === 1 ? "" : "s"}
          </p>
          <p className="text-[11px] text-slate-500" title={new Date(project.updatedAt).toLocaleString()}>
            Updated {timeAgo(project.updatedAt)}
          </p>
        </div>
      </div>
      <div className="relative z-10 mt-3 flex justify-end gap-1 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
        <button type="button" className="rounded p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-100" aria-label={`Rename ${project.name}`} onClick={() => setEditing(true)}>
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button type="button" className="rounded p-1.5 text-slate-400 hover:bg-white/5 hover:text-slate-100" aria-label={`Duplicate ${project.name}`} onClick={() => void duplicate(project.id)}>
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className="rounded p-1.5 text-red-300/80 hover:bg-red-500/10 hover:text-red-300"
          aria-label={`Delete ${project.name}`}
          onClick={() => {
            if (window.confirm(`Delete "${project.name}" and all of its revisions? This cannot be undone.`)) {
              void remove(project.id);
            }
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}

function StartCard({ index, Icon, title, hint, onClick }: { index: number; Icon: ComponentType<{ className?: string }>; title: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ "--i": index } as React.CSSProperties}
      className="animate-rise lift flex items-center gap-3 rounded-xl border border-line bg-panel/80 p-4 text-left backdrop-blur"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-accent text-shell">
        <Icon className="h-5 w-5" />
      </span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-[11px] text-slate-500">{hint}</span>
      </span>
    </button>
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
    <div className="mx-auto max-w-5xl space-y-8">
      <section className="relative overflow-hidden rounded-2xl border border-line bg-panel px-8 py-10">
        <div className="bg-blueprint pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-accent/20 blur-3xl" />
        <div className="relative space-y-2">
          <h1 className="animate-rise text-shimmer text-3xl font-semibold tracking-tight pb-2">Design it. Check it. Build it.</h1>
          <p className="animate-rise max-w-xl text-sm text-slate-400" style={{ "--i": 1 } as React.CSSProperties}>
            Draw floor plans, size stairs, and get an AI assistant to lay out and furnish rooms.
          </p>
        </div>
        <div className="relative mt-6 grid gap-3 sm:grid-cols-3">
          <StartCard index={2} Icon={Plus} title="New floor plan" hint="Walls, openings, furniture" onClick={() => void start("floorplan")} />
          <StartCard index={3} Icon={Footprints} title="New stair / ladder" hint="Geometry, audit, 3D" onClick={() => void start("stair")} />
          <StartCard index={4} Icon={FileUp} title="Open scene file…" hint="Import a saved JSON scene" onClick={async () => (await importScene()) && onOpened("floorplan")} />
        </div>
        {error ? <p className="relative mt-3 text-xs text-red-300">{error}</p> : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Recent projects</h2>
        {projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-slate-500">
            No projects yet. Start one above.
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p, i) => (
              <ProjectCard key={p.id} project={p} index={i} onOpened={onOpened} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
