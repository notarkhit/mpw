import { memo } from 'react';
import { Edit3, Film, Heart, Music, Play } from 'lucide-react';
import type { MediaItem } from '../types/media';
import { formatDuration, formatResolution } from '../utils/format';

interface MediaCardsProps {
  items: MediaItem[];
  viewMode: 'grid' | 'list';
  currentPlayingId?: string;
  onPlay: (item: MediaItem) => void;
  onToggleFavorite: (id: string) => void;
  onEditMetadata: (item: MediaItem) => void;
}

export const MediaCards = memo(function MediaCards({
  items,
  viewMode,
  currentPlayingId,
  onPlay,
  onToggleFavorite,
  onEditMetadata,
}: MediaCardsProps) {
  if (viewMode === 'list') {
    return (
      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
        {items.map((item, idx) => {
          const playing = currentPlayingId === item.id;
          return (
            <div
              key={item.id}
              className={`group flex items-center gap-3 px-4 py-2.5 transition ${
                playing ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
              }`}
            >
              <span className="w-6 text-right font-mono text-xs text-zinc-500">
                {idx + 1}
              </span>
              <button
                type="button"
                onClick={() => onPlay(item)}
                className="flex flex-1 min-w-0 items-center gap-3 text-left"
              >
                <div className="h-10 w-14 shrink-0 overflow-hidden rounded bg-zinc-900 flex items-center justify-center">
                  {item.posterUrl ? (
                    <img
                      src={item.posterUrl}
                      alt=""
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="h-full w-full object-cover"
                    />
                  ) : item.kind === 'video' ? (
                    <Film className="h-4 w-4 text-zinc-600" />
                  ) : (
                    <Music className="h-4 w-4 text-zinc-600" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-sm font-medium ${
                      playing ? 'text-red-400' : 'text-zinc-100'
                    }`}
                  >
                    {item.title}
                  </p>
                  <p className="truncate text-xs text-zinc-400">
                    {item.artist || item.seriesName || item.folderPath}
                    {item.album ? ` • ${item.album}` : ''}
                  </p>
                </div>
              </button>

              <span className="hidden sm:inline font-mono text-xs text-zinc-500">
                {formatDuration(item.duration)}
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onToggleFavorite(item.id)}
                  className={`rounded-full p-1.5 transition ${
                    item.favorite ? 'text-rose-500' : 'text-zinc-500 hover:text-white'
                  }`}
                  title="Favorite"
                >
                  <Heart
                    className="h-4 w-4"
                    fill={item.favorite ? 'currentColor' : 'none'}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onEditMetadata(item)}
                  className="rounded-full p-1.5 text-zinc-500 hover:text-white"
                  title="Edit / Fetch Metadata"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((item) => {
        const playing = currentPlayingId === item.id;
        const res = formatResolution(item.width, item.height);
        const resumePct =
          item.resumePosition && item.duration && item.duration > 0
            ? Math.min(100, (item.resumePosition / item.duration) * 100)
            : 0;

        return (
          <div key={item.id} className="group flex flex-col gap-2">
            <div
              className={`relative w-full overflow-hidden rounded-xl bg-zinc-900 ${
                item.kind === 'video' ? 'aspect-video' : 'aspect-square'
              } ${playing ? 'ring-2 ring-red-600' : ''}`}
            >
              {item.posterUrl ? (
                <img
                  src={item.posterUrl}
                  alt={item.title}
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-zinc-900 text-zinc-600">
                  {item.kind === 'video' ? (
                    <Film className="h-7 w-7" />
                  ) : (
                    <Music className="h-7 w-7" />
                  )}
                  <span className="text-[10px] uppercase tracking-wider">
                    {item.extension}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => onPlay(item)}
                className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 group-hover:opacity-100 transition"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-red-600 text-white shadow-xl">
                  <Play className="h-5 w-5 ml-0.5" fill="currentColor" />
                </div>
              </button>

              {res && (
                <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200">
                  {res}
                </span>
              )}

              {item.duration ? (
                <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] text-white">
                  {formatDuration(item.duration)}
                </span>
              ) : null}

              {resumePct > 2 && (
                <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-700/80">
                  <div
                    className="h-full bg-red-600"
                    style={{ width: `${resumePct}%` }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-start justify-between gap-2 px-0.5">
              <button
                type="button"
                onClick={() => onPlay(item)}
                className="min-w-0 flex-1 text-left"
              >
                <p className="line-clamp-2 text-sm font-medium leading-snug text-zinc-100 group-hover:text-white">
                  {item.title}
                </p>
                <p className="mt-0.5 truncate text-xs text-zinc-400">
                  {item.artist || item.seriesName || item.folderPath}
                  {item.year ? ` • ${item.year}` : ''}
                </p>
              </button>

              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleFavorite(item.id)}
                  className={`rounded-full p-1 transition ${
                    item.favorite ? 'text-rose-500 opacity-100' : 'text-zinc-400 hover:text-white'
                  }`}
                  title="Favorite"
                >
                  <Heart
                    className="h-3.5 w-3.5"
                    fill={item.favorite ? 'currentColor' : 'none'}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onEditMetadata(item)}
                  className="rounded-full p-1 text-zinc-400 hover:text-white"
                  title="Edit / Fetch Metadata"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
});
