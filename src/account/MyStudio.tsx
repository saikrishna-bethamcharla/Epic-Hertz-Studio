import { useEffect, useState } from 'react';
import { ChevronRight, Cloud, Film, FolderOpen, Upload } from 'lucide-react';
import {
  formatRelativeTime,
  importGuestProjects,
  listProjects,
  type ProjectRecord,
} from '../subtitle-tool/utils/projectStorage';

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

  const latest = projects?.slice(0, 12);

  return (
    <div className="studio-surface-scroll h-full overflow-y-auto px-4 sm:px-6">
      <div className="mx-auto max-w-6xl py-8 sm:py-12">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-5">
          <div>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-bone sm:text-4xl">
              My Studio
            </h1>
            <p className="mt-1 text-base text-mist">Open a recent project or start a new video.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {onResume && (
              <button type="button" className="btn" onClick={onResume}>
                Resume Editing
              </button>
            )}
            <label className="btn btn-primary focus-within:ring-2 focus-within:ring-amber-200">
              <Upload className="size-4" aria-hidden="true" /> New Video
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
        </div>

        <section aria-labelledby="recent-projects" className="panel mt-8 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-steel px-5 py-4">
            <h2 id="recent-projects" className="text-lg font-semibold text-bone">
              Recent projects
            </h2>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-sm" onClick={onManageProjects}>
                <FolderOpen className="size-4" aria-hidden="true" /> Manage Projects
              </button>
              <button type="button" className="btn btn-sm" onClick={onOpenCloud}>
                <Cloud className="size-4" aria-hidden="true" /> Account Backups
              </button>
            </div>
          </div>
          {!latest && (
            <p role="status" className="px-5 py-10 text-[15px] text-mist">
              Loading projects…
            </p>
          )}
          {latest?.length === 0 && (
            <div className="px-5 py-12 sm:py-16">
              <p className="text-xl font-semibold text-bone">No projects on this device yet</p>
              <p className="mt-1.5 max-w-prose text-base text-mist">
                Add a video to create your first one. Projects from another device are under Account
                Backups.
              </p>
            </div>
          )}
          {latest && latest.length > 0 && (
            <ul className="divide-y divide-steel">
              {latest.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="grid w-full cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-x-4 px-5 py-3 text-left transition-colors hover:bg-ink-3 focus-visible:-outline-offset-2 sm:grid-cols-[auto_1fr_8rem_8rem_auto]"
                  >
                    <span className="grid h-12 w-16 place-items-center overflow-hidden rounded-md bg-ink">
                      {project.thumbnail ? (
                        <img src={project.thumbnail} alt="" className="size-full object-cover" />
                      ) : (
                        <Film className="size-5 text-smoke" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-base font-semibold text-bone">
                        {project.name}
                      </span>
                      <span className="block truncate text-sm text-mist">{project.videoName}</span>
                    </span>
                    <span className="hidden text-sm tabular-nums text-mist sm:block">
                      {project.segmentCount} captions
                    </span>
                    <span className="hidden text-sm text-mist sm:block">
                      {formatRelativeTime(project.updatedAt)}
                    </span>
                    <ChevronRight className="size-5 text-smoke" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px]">
          <button type="button" className="text-link min-h-10" onClick={onTryDemo}>
            Try Demo
          </button>
          <button
            type="button"
            disabled={importing}
            className="text-link min-h-10"
            onClick={() => {
              void importDrafts();
            }}
          >
            {importing ? 'Importing…' : 'Import guest projects from this browser'}
          </button>
        </div>
        {result && (
          <p role="status" className="mt-2 text-sm text-mist">
            {result}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-crimson-2">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
