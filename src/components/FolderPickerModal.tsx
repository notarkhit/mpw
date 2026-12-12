import { useEffect, useState } from 'react';
import { ArrowUp, Folder, Loader2, X } from 'lucide-react';
import { listServerFolders, type FsListResponse } from '../services/api';

interface FolderPickerModalProps {
  onClose: () => void;
  onSelectFolder: (path: string) => void;
}

export function FolderPickerModal({
  onClose,
  onSelectFolder,
}: FolderPickerModalProps) {
  const [data, setData] = useState<FsListResponse | null>(null);
  const [pathInput, setPathInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPath = async (target?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await listServerFolders(target);
      setData(res);
      setPathInput(res.currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot browse directory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPath();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121216] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Add Media Directory
            </h3>
            <p className="text-[11px] text-zinc-400">
              Saved permanently on disk — never requires re-authorization.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Path input & Up button */}
        <div className="border-b border-white/[0.06] px-4 py-3 space-y-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (pathInput.trim()) void loadPath(pathInput.trim());
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              disabled={!data?.parentPath || loading}
              onClick={() => data?.parentPath && void loadPath(data.parentPath)}
              className="rounded-lg border border-white/10 bg-white/[0.04] p-2 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
              title="Parent directory"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="/path/to/media"
              className="flex-1 rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-white/25 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
            >
              Go
            </button>
          </form>

          {data && data.bookmarks.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {data.bookmarks.map((b) => (
                <button
                  key={b.path}
                  type="button"
                  onClick={() => void loadPath(b.path)}
                  className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                    data.currentPath === b.path
                      ? 'bg-white text-black font-medium'
                      : 'bg-white/[0.05] text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Directory List */}
        <div className="flex-1 overflow-y-auto p-3 min-h-[240px]">
          {loading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin text-red-500" />
              Reading folders...
            </div>
          ) : error ? (
            <div className="p-6 text-center text-xs text-red-400">{error}</div>
          ) : !data || data.directories.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No subdirectories here. You can still import this folder.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {data.directories.map((dir) => (
                <button
                  key={dir.path}
                  type="button"
                  onClick={() => void loadPath(dir.path)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.06] transition"
                >
                  <Folder className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">{dir.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.08] px-5 py-3">
          <span className="truncate font-mono text-[11px] text-zinc-400 max-w-md">
            {data?.currentPath}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-4 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!data?.currentPath}
              onClick={() => data?.currentPath && onSelectFolder(data.currentPath)}
              className="rounded-full bg-red-600 px-5 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              Import This Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
