import { useEffect, useState } from 'react';
import { Cloud, Film, FolderOpen, Upload } from 'lucide-react';
import {
  formatRelativeTime,
  importGuestProjects,
  listProjects,
  type ProjectRecord,
} from '../subtitle-tool/utils/projectStorage';

const secondary =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-steel px-3 text-sm text-bone hover:border-amber-400/50';

export default function MyStudio({
  onNewVideo,
  onOpenProject,
  onOpenCloud,
  onManageProjects,
  onTryDemo,
  onResume,
}: {
  onNewVideo: (file: File) => void;
  onOpenProject: (id: string) => void;
  onOpenCloud: () => void;
  onManageProjects: () => void;
  onTryDemo: () => void;
  onResume?: () => void;
}) {
  const [projects, setProjects] = useState<ProjectRecord[]>();
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void listProjects().then((data) => {
      if (active) setProjects(data);
    });
    return () => {
      active = false;
    };
  }, []);

  async function importDrafts() {
    setImporting(true);
    setResult('');
    setError('');
    try {
      const count = await importGuestProjects();
      setProjects(await listProjects());
      setResult(
        count
          ? `Imported ${count} guest ${count === 1 ? 'project' : 'projects'}.`
          : 'No new guest projects found in this browser.',
      );
    } catch {
      setError('Could not import guest projects. Check your browser storage and try again.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="studio-surface-scroll h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-10 sm:px-10 sm:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-serif text-5xl text-bone">My Studio</h1>
            <p className="mt-2 text-sm text-mist">Open a recent project or start a new video.</p>
          </div>
          <label className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 text-sm font-semibold text-ink focus-within:ring-2 focus-within:ring-amber-400">
            <Upload className="size-4" /> New Video
            <input
              type="file"
              className="sr-only"
              aria-label="New Video"
              accept="video/*,audio/*,.mp4,.mov,.m4v,.webm,.mkv"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) onNewVideo(file);
              }}
            />
          </label>
        </div>
        <div className="mt-7 flex flex-wrap gap-2">
          {onResume && (
            <button type="button" className={secondary} onClick={onResume}>
              Resume Editing
            </button>
          )}
          <button type="button" className={secondary} onClick={onManageProjects}>
            <FolderOpen className="size-4" /> Manage Projects
          </button>
          <button type="button" className={secondary} onClick={onOpenCloud}>
            <Cloud className="size-4" /> Account Backups
          </button>
          <button type="button" className={secondary} onClick={onTryDemo}>
            <Film className="size-4" /> Try Demo
          </button>
        </div>
        <div className="mt-10 space-y-3">
          <h2 className="text-lg font-semibold text-bone">Recent projects</h2>
          {!projects && (
            <p role="status" className="text-sm text-mist">
              Loading projects…
            </p>
          )}
          {projects?.length === 0 && (
            <p className="rounded-xl border border-dashed border-steel p-6 text-sm text-mist">
              Projects saved on this device will appear here.
            </p>
          )}
          {projects?.slice(0, 12).map((project) => (
            <button
              key={project.id}
              type="button"
              onClick={() => onOpenProject(project.id)}
              className="flex w-full items-center gap-3 rounded-xl border border-steel bg-ink-2 p-4 text-left hover:border-amber-400/60"
            >
              <FolderOpen className="size-5 shrink-0 text-amber-400" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-bone">
                  {project.name}
                </span>
                <span className="block truncate text-xs text-mist">
                  {project.segmentCount} captions · {project.videoName}
                </span>
              </span>
              <span className="shrink-0 text-xs text-mist">
                {formatRelativeTime(project.updatedAt)}
              </span>
            </button>
          ))}
        </div>
        <div className="mt-8 border-t border-steel pt-4">
          <button
            type="button"
            disabled={importing}
            className={secondary}
            onClick={() => {
              void importDrafts();
            }}
          >
            {importing ? 'Importing…' : 'Import guest projects from this browser'}
          </button>
          {result && (
            <p role="status" className="mt-2 text-xs text-mist">
              {result}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-2 text-xs text-crimson-2">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
