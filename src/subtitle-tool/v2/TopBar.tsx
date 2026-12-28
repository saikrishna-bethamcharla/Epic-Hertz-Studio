import type { ReactNode } from 'react';
// ─── Workspace TopBar — Epic Hertz Studio v2 ──────────────────────────────────
import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CloudOff,
  Undo2,
  Redo2,
  Keyboard,
  ChevronDown,
  CheckCircle2,
  Loader2,
  Edit2,
  Check,
  FileVideo,
  FolderOpen,
} from 'lucide-react';
import { AstryxTooltip } from '../astryx';

interface TopBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  backupStatus?: 'idle' | 'saved' | 'error';
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  lastSavedAt: number | null;
  onGoHome?: () => void;
  homeLabel?: string;
  onNewVideo?: () => void;
  onOpenProjects?: () => void;
  onOpenShortcuts: () => void;
  onOpenExport: () => void;
  accountControl?: ReactNode;
}

export default function TopBar({
  projectName,
  onProjectNameChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  saveStatus,
  backupStatus,
  lastSavedAt,
  onGoHome,
  homeLabel = 'Home',
  onNewVideo,
  onOpenProjects,
  onOpenShortcuts,
  onOpenExport,
  accountControl,
}: TopBarProps) {
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(projectName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNameInput(projectName);
  }, [projectName]);

  useEffect(() => {
    if (isEditingName && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditingName]);

  const commitName = () => {
    const trimmed = nameInput.trim() || 'Untitled Video';
    setNameInput(trimmed);
    onProjectNameChange(trimmed);
    setIsEditingName(false);
  };

  const formattedSaveTime = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <header className="h-13 w-full bg-ink-2 border-b border-steel px-3 sm:px-4 flex items-center justify-between select-none z-40 shrink-0 gap-2">
      {/* ── Left Side: Brand Logo, Editable Project Name, Undo/Redo & Save Status ── */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {/* Back to Home Button */}
        {onGoHome && (
          <AstryxTooltip content={`Back to ${homeLabel}`} position="bottom">
            <button
              type="button"
              onClick={onGoHome}
              aria-label={`Back to ${homeLabel}`}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-mist hover:text-white hover:bg-white/10 rounded-lg border border-white/10 transition-all cursor-pointer group"
              title={`Back to ${homeLabel}`}
            >
              <ArrowLeft className="w-3.5 h-3.5 text-mist group-hover:text-amber-400 group-hover:-translate-x-0.5 transition-transform" />
              <span className="hidden sm:inline font-medium">{homeLabel}</span>
            </button>
          </AstryxTooltip>
        )}

        {/* Brand Logo & Studio title (Clickable to Go Home) */}
        {onGoHome ? (
          <button
            type="button"
            onClick={onGoHome}
            aria-label={`Epic Hertz Studio — Back to ${homeLabel}`}
            className="hidden sm:flex items-center gap-2 shrink-0 text-left hover:opacity-90 transition-opacity cursor-pointer group"
            title={`Epic Hertz Studio — Back to ${homeLabel}`}
          >
            <div className="w-7 h-7 rounded-md border border-amber-400/45 bg-ink text-amber-400 flex items-center justify-center font-bold text-[11px] tracking-wider shrink-0">
              EH
            </div>
            <span className="text-xs font-semibold text-bone tracking-tight hidden sm:inline">
              Epic Hertz <span className="text-mist font-normal">Studio</span>
            </span>
          </button>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-md border border-amber-400/45 bg-ink text-amber-400 flex items-center justify-center font-bold text-[11px] tracking-wider shrink-0">
              EH
            </div>
            <span className="text-xs font-semibold text-bone tracking-tight hidden sm:inline">
              Epic Hertz <span className="text-mist font-normal">Studio</span>
            </span>
          </div>
        )}

        <div className="h-4 w-px bg-white/10 mx-0.5 shrink-0 hidden sm:block" />

        {/* Project Name Editor & Project Manager Button */}
        <div className="flex items-center min-w-0 gap-1 overflow-hidden">
          {onOpenProjects && (
            <AstryxTooltip content="Manage Projects" position="bottom">
              <button
                type="button"
                onClick={onOpenProjects}
                aria-label="Manage Projects"
                className="w-7 h-7 flex items-center justify-center text-mist hover:text-amber-400 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
            </AstryxTooltip>
          )}

          {isEditingName ? (
            <div className="flex items-center gap-1">
              <input
                ref={inputRef}
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitName();
                  if (e.key === 'Escape') {
                    setNameInput(projectName);
                    setIsEditingName(false);
                  }
                }}
                onBlur={commitName}
                maxLength={60}
                className="bg-ink-3 text-bone text-xs font-semibold px-2 py-1 rounded-md border border-amber-400/60 focus:outline-none focus:ring-1 focus:ring-amber-400 w-36 sm:w-56"
              />
              <button
                type="button"
                onClick={commitName}
                className="p-1 rounded text-amber-400 hover:bg-white/10 cursor-pointer"
                title="Save name"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsEditingName(true)}
              className="group flex items-center gap-1.5 text-xs font-semibold text-bone hover:text-amber-300 px-2 py-1 rounded-md hover:bg-white/5 transition-colors max-w-[140px] sm:max-w-[240px] md:max-w-[300px] truncate cursor-pointer"
              title="Click to rename project"
            >
              <span className="truncate">{projectName || 'Untitled Video'}</span>
              <Edit2 className="w-3 h-3 text-smoke group-hover:text-amber-300 opacity-60 group-hover:opacity-100 shrink-0" />
            </button>
          )}
        </div>

        <div className="h-4 w-px bg-white/10 mx-0.5 shrink-0 hidden md:block" />

        {/* History Undo / Redo */}
        <div className="flex items-center gap-0.5 bg-ink-3 rounded-lg p-0.5 border border-white/5 shrink-0">
          <AstryxTooltip content="Undo" shortcut="Ctrl+Z" position="bottom">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                canUndo
                  ? 'text-mist hover:text-bone hover:bg-white/10 active:scale-95'
                  : 'text-smoke/30 cursor-not-allowed'
              }`}
              aria-label="Undo last change"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
          </AstryxTooltip>
          <AstryxTooltip content="Redo" shortcut="Ctrl+Shift+Z" position="bottom">
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                canRedo
                  ? 'text-mist hover:text-bone hover:bg-white/10 active:scale-95'
                  : 'text-smoke/30 cursor-not-allowed'
              }`}
              aria-label="Redo last undone change"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </AstryxTooltip>
        </div>

        {/* Autosave Status Indicator with smooth micro-badge */}
        <div className="hidden lg:flex items-center gap-1.5 text-[12px] text-smoke tabular-nums shrink-0 pl-1">
          {saveStatus === 'saving' ? (
            <span className="flex items-center gap-1 text-amber-300">
              <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
              <span>Saving…</span>
            </span>
          ) : saveStatus === 'error' ? (
            <span className="text-rose-400 font-semibold">Error saving</span>
          ) : formattedSaveTime ? (
            <span className="flex items-center gap-1.5 text-emerald-400/90">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>Saved {formattedSaveTime}</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-smoke">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-xs" />
              <span>Saved</span>
            </span>
          )}
        </div>
      </div>

      {/* ── Right Side: Top Strip Options (New Video, Shortcuts, Export) ── */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {onNewVideo && (
          <AstryxTooltip content="New Video" position="bottom">
            <button
              type="button"
              onClick={onNewVideo}
              aria-label="New Video"
              className="w-8 h-8 flex items-center justify-center text-mist hover:text-bone hover:bg-white/10 rounded-lg border border-white/10 transition-colors cursor-pointer"
            >
              <FileVideo className="w-4 h-4 text-mist group-hover/tip:text-bone transition-colors" />
            </button>
          </AstryxTooltip>
        )}

        <AstryxTooltip content="Shortcuts" shortcut="?" position="bottom">
          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts (?)"
            className="w-8 h-8 flex items-center justify-center text-mist hover:text-bone hover:bg-white/10 rounded-lg border border-white/10 transition-colors cursor-pointer"
          >
            <Keyboard className="w-4 h-4 text-amber-400" />
          </button>
        </AstryxTooltip>

        {backupStatus === 'error' && (
          <span
            role="status"
            className="flex shrink-0 items-center gap-1 rounded border border-crimson/30 p-1 text-crimson-2"
            title="Cloud backup pending. Local changes are saved."
          >
            <CloudOff className="size-3.5" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only sm:text-[11px]">Cloud backup pending</span>
          </span>
        )}
        {accountControl}
        <motion.button
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.97 }}
          type="button"
          onClick={onOpenExport}
          className="px-3.5 sm:px-4 h-8 rounded-md bg-amber-400 hover:bg-amber-300 text-ink font-semibold text-xs tracking-wide transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <span>Export</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </motion.button>
      </div>
    </header>
  );
}
