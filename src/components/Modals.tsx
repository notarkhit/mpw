import { useState } from 'react';
import { Check, Search, Sparkles, Trash2, X } from 'lucide-react';
import type {
  MediaItem,
  OnlineMetadataCandidate,
  PlayerSettings,
} from '../types/media';
import {
  applyMetadataCandidate,
  searchOnlineMetadata,
} from '../services/onlineMetadata';
import { formatBytes, formatDuration, formatResolution } from '../utils/format';

export function MetadataEditorModal({
  item,
  settings,
  onClose,
  onSave,
}: {
  item: MediaItem;
  settings: PlayerSettings;
  onClose: () => void;
  onSave: (updated: MediaItem) => void;
}) {
  const [draft, setDraft] = useState<MediaItem>({ ...item });
  const [query, setQuery] = useState(
    item.kind === 'music'
      ? [item.artist, item.cleanTitle || item.title].filter(Boolean).join(' ')
      : item.seriesName || item.cleanTitle || item.title
  );
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<OnlineMetadataCandidate[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [keepExistingArt, setKeepExistingArt] = useState(Boolean(item.posterUrl));

  const runSearch = async () => {
    setSearching(true);
    setSearchError(null);
    try {
      const results = await searchOnlineMetadata(draft, settings, query);
      setCandidates(results);
      if (results.length === 0) {
        setSearchError('No online matches found. Try editing the query.');
      }
    } catch {
      setSearchError('Network error while fetching online metadata.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#141418] shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Edit & Fetch Metadata
            </h3>
            <p className="font-mono text-[11px] text-zinc-500 truncate max-w-xl">
              {item.relativePath}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex gap-4">
              <div className="h-28 w-24 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
                {draft.posterUrl ? (
                  <img
                    src={draft.posterUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[10px] text-zinc-600">
                    No Art
                  </div>
                )}
              </div>
              <div className="flex-1 space-y-2 text-xs">
                <label className="block">
                  <span className="text-zinc-400">Title</span>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-zinc-400">
                      {draft.kind === 'music' ? 'Artist' : 'Director / Creator'}
                    </span>
                    <input
                      type="text"
                      value={draft.artist ?? ''}
                      onChange={(e) =>
                        setDraft({ ...draft, artist: e.target.value || undefined })
                      }
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-zinc-400">
                      {draft.kind === 'music' ? 'Album' : 'Series Name'}
                    </span>
                    <input
                      type="text"
                      value={
                        draft.kind === 'music'
                          ? draft.album ?? ''
                          : draft.seriesName ?? ''
                      }
                      onChange={(e) =>
                        draft.kind === 'music'
                          ? setDraft({ ...draft, album: e.target.value || undefined })
                          : setDraft({
                              ...draft,
                              seriesName: e.target.value || undefined,
                            })
                      }
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <label className="block">
                <span className="text-zinc-400">Year</span>
                <input
                  type="number"
                  value={draft.year ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      year: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
                />
              </label>
              <label className="block col-span-2">
                <span className="text-zinc-400">Genre</span>
                <input
                  type="text"
                  value={draft.genre ?? ''}
                  onChange={(e) =>
                    setDraft({ ...draft, genre: e.target.value || undefined })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="text-zinc-400">Poster / Cover URL</span>
              <input
                type="url"
                value={draft.posterUrl ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, posterUrl: e.target.value || undefined })
                }
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="text-zinc-400">Description / Notes</span>
              <textarea
                rows={3}
                value={draft.overview ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, overview: e.target.value || undefined })
                }
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
              />
            </label>

            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 font-mono text-[11px] text-zinc-400 grid grid-cols-2 gap-2">
              <div>Duration: {formatDuration(draft.duration)}</div>
              <div>Size: {formatBytes(draft.size)}</div>
              <div>
                {draft.kind === 'video'
                  ? `Resolution: ${formatResolution(draft.width, draft.height) ?? 'Unknown'}`
                  : `Bitrate: ${draft.bitrate ? `${draft.bitrate} kbps` : 'Unknown'}`}
              </div>
              <div>Source: {draft.metadataSource}</div>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Sparkles className="h-4 w-4 text-red-400" />
                Fetch Online Metadata
              </div>
              {draft.posterUrl && (
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keepExistingArt}
                    onChange={(e) => setKeepExistingArt(e.target.checked)}
                    className="h-3.5 w-3.5 accent-red-600"
                  />
                  Keep art
                </label>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runSearch();
                }}
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-red-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void runSearch()}
                disabled={searching}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50 flex items-center gap-1"
              >
                <Search className="h-3.5 w-3.5" />
                {searching ? '...' : 'Search'}
              </button>
            </div>

            {searchError && <p className="text-xs text-amber-400">{searchError}</p>}

            <div className="flex-1 overflow-y-auto space-y-2 max-h-80">
              {candidates.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() =>
                    setDraft((prev) =>
                      applyMetadataCandidate(prev, cand, {
                        preserveExistingArt: keepExistingArt,
                        preserveExistingTags: false,
                      })
                    )
                  }
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 p-2.5 text-left hover:border-red-500/60 transition flex gap-3"
                >
                  <div className="h-14 w-12 shrink-0 overflow-hidden rounded bg-zinc-800">
                    {cand.posterUrl && (
                      <img
                        src={cand.posterUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-zinc-100">
                        {cand.title}
                      </p>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[9px] uppercase text-zinc-300">
                        {cand.source}
                      </span>
                    </div>
                    {cand.subtitle && (
                      <p className="truncate text-[11px] text-zinc-400">
                        {cand.subtitle}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 px-4 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onSave({
                ...draft,
                metadataSource:
                  draft.metadataSource === item.metadataSource
                    ? 'manual'
                    : draft.metadataSource,
              })
            }
            className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-red-500 flex items-center gap-1.5"
          >
            <Check className="h-3.5 w-3.5" />
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

export function SettingsModal({
  settings,
  onClose,
  onSave,
  onClearLibrary,
}: {
  settings: PlayerSettings;
  onClose: () => void;
  onSave: (s: PlayerSettings) => void;
  onClearLibrary: () => void;
}) {
  const [draft, setDraft] = useState<PlayerSettings>({ ...settings });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#141418] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-white">Settings</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <label className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
            <div>
              <p className="font-medium text-zinc-200">Auto-resume videos</p>
              <p className="text-[11px] text-zinc-500">
                Continue where you left off
              </p>
            </div>
            <input
              type="checkbox"
              checked={draft.autoResumeVideo}
              onChange={(e) =>
                setDraft({ ...draft, autoResumeVideo: e.target.checked })
              }
              className="h-4 w-4 accent-red-600"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
            <div>
              <p className="font-medium text-zinc-200">
                Auto-fetch metadata on import
              </p>
              <p className="text-[11px] text-zinc-500">
                Look up posters & details automatically
              </p>
            </div>
            <input
              type="checkbox"
              checked={draft.autoFetchMetadata}
              onChange={(e) =>
                setDraft({ ...draft, autoFetchMetadata: e.target.checked })
              }
              className="h-4 w-4 accent-red-600"
            />
          </label>

          <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
            <p className="font-medium text-zinc-200">
              Optional Movie / TV API Keys
            </p>
            <input
              type="password"
              value={draft.tmdbApiKey}
              onChange={(e) => setDraft({ ...draft, tmdbApiKey: e.target.value })}
              placeholder="TMDB v3 API key (optional)"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
            />
            <input
              type="password"
              value={draft.omdbApiKey}
              onChange={(e) => setDraft({ ...draft, omdbApiKey: e.target.value })}
              placeholder="OMDb API key (optional)"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-100 focus:border-red-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-red-500/20 bg-red-500/5 p-3">
            <div>
              <p className="font-medium text-red-300">Clear Library</p>
              <p className="text-[11px] text-zinc-500">
                Clears indexed metadata & playlists (files stay on disk)
              </p>
            </div>
            <button
              type="button"
              onClick={onClearLibrary}
              className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-red-200 hover:bg-red-500/25 flex items-center gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 px-4 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-red-500"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
