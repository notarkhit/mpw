import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Disc,
  Film,
  Folder,
  Play,
  RefreshCw,
  ShieldAlert,
  Shuffle,
  Sparkles,
  Trash2,
  Tv,
  User,
} from 'lucide-react';
import type { DirectorySource, MediaItem } from '../types/media';
import { formatDuration } from '../utils/format';
import { MediaCards } from './MediaCards';

export interface SeriesGroup {
  name: string;
  episodes: MediaItem[];
  seasons: number[];
  poster?: string;
  backdrop?: string;
  overview?: string;
  year?: number;
}

export interface AlbumGroup {
  key: string;
  album: string;
  artist: string;
  year?: number;
  posterUrl?: string;
  tracks: MediaItem[];
  totalDuration: number;
}

export function buildSeriesGroups(items: MediaItem[]): SeriesGroup[] {
  const map = new Map<string, SeriesGroup>();
  for (const item of items) {
    if (item.kind !== 'video' || !item.seriesName) continue;
    const existing = map.get(item.seriesName);
    if (existing) {
      existing.episodes.push(item);
      if (!existing.poster && item.posterUrl) existing.poster = item.posterUrl;
      if (!existing.backdrop && item.backdropUrl) existing.backdrop = item.backdropUrl;
      if (!existing.overview && item.overview) existing.overview = item.overview;
      if (!existing.year && item.year) existing.year = item.year;
      if (item.season !== undefined && !existing.seasons.includes(item.season)) {
        existing.seasons.push(item.season);
      }
    } else {
      map.set(item.seriesName, {
        name: item.seriesName,
        episodes: [item],
        seasons: item.season !== undefined ? [item.season] : [],
        poster: item.posterUrl,
        backdrop: item.backdropUrl,
        overview: item.overview,
        year: item.year,
      });
    }
  }
  for (const g of map.values()) {
    g.seasons.sort((a, b) => a - b);
    g.episodes.sort(
      (a, b) =>
        (a.season ?? 0) * 1000 +
        (a.episode ?? 0) -
        ((b.season ?? 0) * 1000 + (b.episode ?? 0))
    );
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function buildAlbumGroups(items: MediaItem[]): AlbumGroup[] {
  const map = new Map<string, AlbumGroup>();
  for (const item of items) {
    if (item.kind !== 'music') continue;
    const album = item.album || 'Singles';
    const artist = item.albumArtist || item.artist || 'Unknown Artist';
    const key = `${album}::${artist}`;
    const existing = map.get(key);
    if (existing) {
      existing.tracks.push(item);
      existing.totalDuration += item.duration ?? 0;
      if (!existing.posterUrl && item.posterUrl) existing.posterUrl = item.posterUrl;
      if (!existing.year && item.year) existing.year = item.year;
    } else {
      map.set(key, {
        key,
        album,
        artist,
        year: item.year,
        posterUrl: item.posterUrl,
        tracks: [item],
        totalDuration: item.duration ?? 0,
      });
    }
  }
  for (const g of map.values()) {
    g.tracks.sort((a, b) => (a.trackNumber ?? 999) - (b.trackNumber ?? 999));
  }
  return Array.from(map.values()).sort((a, b) => a.album.localeCompare(b.album));
}

export function SeriesDetailView({
  series,
  onBack,
  onPlay,
  onToggleFavorite,
  onEditMetadata,
  onFetchBatch,
}: {
  series: SeriesGroup;
  onBack: () => void;
  onPlay: (item: MediaItem, queue: MediaItem[]) => void;
  onToggleFavorite: (id: string) => void;
  onEditMetadata: (item: MediaItem) => void;
  onFetchBatch: (items: MediaItem[]) => void;
}) {
  const [selectedSeason, setSelectedSeason] = useState<number | 'all'>(
    series.seasons[0] ?? 'all'
  );

  const visibleEpisodes = useMemo(() => {
    if (selectedSeason === 'all') return series.episodes;
    return series.episodes.filter((ep) => ep.season === selectedSeason);
  }, [series.episodes, selectedSeason]);

  const resumeEp =
    series.episodes.find((ep) => (ep.resumePosition ?? 0) > 3) ??
    series.episodes[0];

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>

      <div className="flex flex-col sm:flex-row gap-6 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6">
        <div className="h-48 w-36 shrink-0 overflow-hidden rounded-xl bg-zinc-900">
          {series.poster ? (
            <img
              src={series.poster}
              alt={series.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-600">
              <Tv className="h-10 w-10" />
            </div>
          )}
        </div>

        <div className="flex-1 space-y-3 min-w-0">
          <div>
            <h2 className="text-2xl font-bold text-white">{series.name}</h2>
            <p className="mt-1 text-xs text-zinc-400">
              {[
                series.year,
                `${series.seasons.length || 1} Season${series.seasons.length === 1 ? '' : 's'}`,
                `${series.episodes.length} Episodes`,
              ]
                .filter(Boolean)
                .join(' • ')}
            </p>
          </div>

          {series.overview && (
            <p className="max-w-2xl text-xs leading-relaxed text-zinc-300 line-clamp-3">
              {series.overview}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {resumeEp && (
              <button
                type="button"
                onClick={() => onPlay(resumeEp, series.episodes)}
                className="flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200 transition"
              >
                <Play className="h-3.5 w-3.5" fill="currentColor" />
                {(resumeEp.resumePosition ?? 0) > 3
                  ? `Resume S${String(resumeEp.season ?? 1).padStart(2, '0')}E${String(resumeEp.episode ?? 1).padStart(2, '0')}`
                  : 'Play from Start'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onFetchBatch(series.episodes)}
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-xs text-zinc-200 hover:bg-white/10 transition"
            >
              <Sparkles className="h-3.5 w-3.5 text-red-400" />
              Fetch Episode Info
            </button>
          </div>
        </div>
      </div>

      {series.seasons.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedSeason('all')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              selectedSeason === 'all'
                ? 'bg-white text-black'
                : 'bg-white/[0.05] text-zinc-400 hover:text-white'
            }`}
          >
            All Seasons
          </button>
          {series.seasons.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSelectedSeason(s)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                selectedSeason === s
                  ? 'bg-white text-black'
                  : 'bg-white/[0.05] text-zinc-400 hover:text-white'
              }`}
            >
              Season {s}
            </button>
          ))}
        </div>
      )}

      <MediaCards
        items={visibleEpisodes}
        viewMode="grid"
        onPlay={(ep) => onPlay(ep, series.episodes)}
        onToggleFavorite={onToggleFavorite}
        onEditMetadata={onEditMetadata}
      />
    </div>
  );
}

export function AlbumDetailView({
  album,
  currentPlayingId,
  onBack,
  onPlay,
  onToggleFavorite,
  onEditMetadata,
  onFetchBatch,
}: {
  album: AlbumGroup;
  currentPlayingId?: string;
  onBack: () => void;
  onPlay: (item: MediaItem, queue: MediaItem[]) => void;
  onToggleFavorite: (id: string) => void;
  onEditMetadata: (item: MediaItem) => void;
  onFetchBatch: (items: MediaItem[]) => void;
}) {
  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>

      <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6">
        <div className="h-36 w-36 shrink-0 overflow-hidden rounded-xl bg-zinc-900">
          {album.posterUrl ? (
            <img
              src={album.posterUrl}
              alt={album.album}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-600">
              <Disc className="h-12 w-12" />
            </div>
          )}
        </div>

        <div className="space-y-2 flex-1 min-w-0">
          <h2 className="text-2xl font-bold text-white truncate">{album.album}</h2>
          <p className="text-sm text-zinc-400">
            {album.artist}
            {album.year ? ` • ${album.year}` : ''} • {album.tracks.length} tracks •{' '}
            {formatDuration(album.totalDuration)}
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (album.tracks[0]) onPlay(album.tracks[0], album.tracks);
              }}
              className="flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200"
            >
              <Play className="h-3.5 w-3.5" fill="currentColor" />
              Play Album
            </button>
            <button
              type="button"
              onClick={() => {
                const shuffled = [...album.tracks].sort(() => Math.random() - 0.5);
                if (shuffled[0]) onPlay(shuffled[0], shuffled);
              }}
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-xs text-zinc-200 hover:bg-white/10"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Shuffle
            </button>
            <button
              type="button"
              onClick={() => onFetchBatch(album.tracks)}
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-xs text-zinc-200 hover:bg-white/10"
            >
              <Sparkles className="h-3.5 w-3.5 text-red-400" />
              Fetch Info
            </button>
          </div>
        </div>
      </div>

      <MediaCards
        items={album.tracks}
        viewMode="list"
        currentPlayingId={currentPlayingId}
        onPlay={(t) => onPlay(t, album.tracks)}
        onToggleFavorite={onToggleFavorite}
        onEditMetadata={onEditMetadata}
      />
    </div>
  );
}

export function OrganizedHome({
  media,
  directories,
  currentPlayingId,
  onPlay,
  onOpenSeries,
  onOpenAlbum,
  onOpenFolderView,
  onToggleFavorite,
  onEditMetadata,
}: {
  media: MediaItem[];
  directories: DirectorySource[];
  currentPlayingId?: string;
  onPlay: (item: MediaItem, queue: MediaItem[]) => void;
  onOpenSeries: (seriesName: string) => void;
  onOpenAlbum: (albumKey: string) => void;
  onOpenFolderView: () => void;
  onToggleFavorite: (id: string) => void;
  onEditMetadata: (item: MediaItem) => void;
}) {
  const continueWatching = useMemo(
    () =>
      media
        .filter((m) => m.kind === 'video' && (m.resumePosition ?? 0) > 3)
        .slice(0, 8),
    [media]
  );

  const seriesGroups = useMemo(() => buildSeriesGroups(media), [media]);
  const movies = useMemo(
    () => media.filter((m) => m.kind === 'video' && !m.seriesName),
    [media]
  );
  const albumGroups = useMemo(() => buildAlbumGroups(media), [media]);

  // Featured item for clean Netflix-style spotlight (prefers continue watching or first series/movie with art)
  const featured = useMemo(() => {
    return (
      continueWatching[0] ??
      media.find((m) => m.kind === 'video' && (m.backdropUrl || m.posterUrl)) ??
      media[0]
    );
  }, [continueWatching, media]);

  return (
    <div className="space-y-8 pb-4">
      {/* Subtle Featured Banner */}
      {featured && (
        <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950 min-h-[220px] flex items-end">
          {(featured.backdropUrl || featured.posterUrl) && (
            <img
              src={featured.backdropUrl || featured.posterUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover opacity-35"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0d] via-[#0a0a0d]/70 to-transparent" />
          <div className="relative z-10 p-6 md:p-8 max-w-2xl space-y-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-red-400">
              {(featured.resumePosition ?? 0) > 3
                ? 'Resume Watching'
                : featured.seriesName
                  ? 'Featured Series'
                  : featured.kind === 'video'
                    ? 'Featured Video'
                    : 'Featured Track'}
            </span>
            <h2 className="text-2xl font-bold text-white">
              {featured.seriesName || featured.title}
            </h2>
            {featured.overview && (
              <p className="text-xs leading-relaxed text-zinc-300 line-clamp-2">
                {featured.overview}
              </p>
            )}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  onPlay(
                    featured,
                    media.filter((m) => m.kind === featured.kind)
                  )
                }
                className="flex items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200 transition"
              >
                <Play className="h-3.5 w-3.5" fill="currentColor" />
                {(featured.resumePosition ?? 0) > 3 ? 'Resume' : 'Play'}
              </button>
              {featured.seriesName && (
                <button
                  type="button"
                  onClick={() => onOpenSeries(featured.seriesName!)}
                  className="rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition"
                >
                  Episodes
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Continue Watching */}
      {continueWatching.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-zinc-200">
            Continue Watching
          </h3>
          <MediaCards
            items={continueWatching}
            viewMode="grid"
            currentPlayingId={currentPlayingId}
            onPlay={(item) =>
              onPlay(
                item,
                media.filter((m) => m.kind === 'video')
              )
            }
            onToggleFavorite={onToggleFavorite}
            onEditMetadata={onEditMetadata}
          />
        </section>
      )}

      {/* TV Series (Grouped) */}
      {seriesGroups.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-zinc-200">TV Shows</h3>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {seriesGroups.map((ser) => (
              <button
                key={ser.name}
                type="button"
                onClick={() => onOpenSeries(ser.name)}
                className="group flex flex-col gap-2 text-left"
              >
                <div className="aspect-[2/3] w-full overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/[0.06] group-hover:ring-white/25 transition">
                  {ser.poster ? (
                    <img
                      src={ser.poster}
                      alt={ser.name}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Tv className="h-10 w-10" />
                    </div>
                  )}
                </div>
                <div className="px-0.5">
                  <p className="truncate text-sm font-medium text-zinc-100 group-hover:text-white">
                    {ser.name}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {ser.episodes.length} episode{ser.episodes.length === 1 ? '' : 's'}
                    {ser.year ? ` • ${ser.year}` : ''}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Standalone Videos / Movies */}
      {movies.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-zinc-200">Movies & Videos</h3>
          <MediaCards
            items={movies.slice(0, 10)}
            viewMode="grid"
            currentPlayingId={currentPlayingId}
            onPlay={(item) => onPlay(item, movies)}
            onToggleFavorite={onToggleFavorite}
            onEditMetadata={onEditMetadata}
          />
        </section>
      )}

      {/* Music Albums (Grouped) */}
      {albumGroups.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-zinc-200">Music Albums</h3>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {albumGroups.slice(0, 12).map((alb) => (
              <button
                key={alb.key}
                type="button"
                onClick={() => onOpenAlbum(alb.key)}
                className="group flex flex-col gap-2 text-left"
              >
                <div className="aspect-square w-full overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/[0.06] group-hover:ring-white/25 transition">
                  {alb.posterUrl ? (
                    <img
                      src={alb.posterUrl}
                      alt={alb.album}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Disc className="h-10 w-10" />
                    </div>
                  )}
                </div>
                <div className="px-0.5">
                  <p className="truncate text-sm font-medium text-zinc-100 group-hover:text-white">
                    {alb.album}
                  </p>
                  <p className="truncate text-xs text-zinc-400">
                    {alb.artist} • {alb.tracks.length} tracks
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Quick Folders */}
      {directories.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-200">Collections</h3>
            <button
              type="button"
              onClick={onOpenFolderView}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Browse folders →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {directories.map((dir) => (
              <button
                key={dir.id}
                type="button"
                onClick={onOpenFolderView}
                className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left hover:border-white/20 transition"
              >
                <Folder className="h-6 w-6 shrink-0 text-zinc-400" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-white">
                    {dir.name}
                  </p>
                  <p className="text-[11px] text-zinc-500">{dir.itemCount} items</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function ArtistsGrid({
  items,
  onPlay,
}: {
  items: MediaItem[];
  onPlay: (item: MediaItem, queue: MediaItem[]) => void;
}) {
  const artists = useMemo(() => {
    const map = new Map<string, { name: string; tracks: MediaItem[]; poster?: string }>();
    for (const item of items) {
      if (item.kind !== 'music') continue;
      const name = item.artist || 'Unknown Artist';
      const entry = map.get(name);
      if (entry) {
        entry.tracks.push(item);
        if (!entry.poster && item.posterUrl) entry.poster = item.posterUrl;
      } else {
        map.set(name, { name, tracks: [item], poster: item.posterUrl });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {artists.map((art) => (
        <button
          key={art.name}
          type="button"
          onClick={() => {
            if (art.tracks[0]) onPlay(art.tracks[0], art.tracks);
          }}
          className="group flex flex-col items-center rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 text-center hover:border-white/20 transition"
        >
          <div className="mb-3 h-20 w-20 overflow-hidden rounded-full bg-zinc-900">
            {art.poster ? (
              <img src={art.poster} alt={art.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-600">
                <User className="h-7 w-7" />
              </div>
            )}
          </div>
          <p className="w-full truncate text-xs font-medium text-white">
            {art.name}
          </p>
          <p className="text-[11px] text-zinc-500">{art.tracks.length} tracks</p>
        </button>
      ))}
    </div>
  );
}

interface FolderBrowserProps {
  items: MediaItem[];
  directories: DirectorySource[];
  directoryPermissions: Record<string, boolean>;
  serverMode: boolean;
  viewMode: 'grid' | 'list';
  currentPlayingId?: string;
  onPlay: (item: MediaItem) => void;
  onPlayQueue: (items: MediaItem[]) => void;
  onToggleFavorite: (id: string) => void;
  onEditMetadata: (item: MediaItem) => void;
  onFetchBatch: (items: MediaItem[]) => void;
  onRescanDirectory: (dir: DirectorySource) => void;
  onRemoveDirectory: (dirId: string) => void;
}

export function FolderBrowser({
  items,
  directories,
  directoryPermissions,
  serverMode,
  viewMode,
  currentPlayingId,
  onPlay,
  onPlayQueue,
  onToggleFavorite,
  onEditMetadata,
  onFetchBatch,
  onRescanDirectory,
  onRemoveDirectory,
}: FolderBrowserProps) {
  const [currentPath, setCurrentPath] = useState<string>('');

  const { subfolders, directItems, allSubtreeItems } = useMemo(() => {
    const subMap = new Map<string, number>();
    const direct: MediaItem[] = [];
    const subtree: MediaItem[] = [];

    for (const item of items) {
      const fp = item.folderPath;
      if (!currentPath) {
        subtree.push(item);
        const top = fp.split('/')[0] || fp;
        subMap.set(top, (subMap.get(top) ?? 0) + 1);
      } else if (fp === currentPath) {
        direct.push(item);
        subtree.push(item);
      } else if (fp.startsWith(`${currentPath}/`)) {
        subtree.push(item);
        const rest = fp.slice(currentPath.length + 1);
        const nextSeg = rest.split('/')[0];
        if (nextSeg) {
          const fullSub = `${currentPath}/${nextSeg}`;
          subMap.set(fullSub, (subMap.get(fullSub) ?? 0) + 1);
        }
      }
    }

    return {
      subfolders: Array.from(subMap.entries())
        .map(([path, count]) => ({
          path,
          name: path.split('/').pop() || path,
          count,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      directItems: direct,
      allSubtreeItems: subtree,
    };
  }, [items, currentPath]);

  const breadcrumbs = currentPath ? currentPath.split('/') : [];

  return (
    <div className="space-y-6">
      {directories.length > 0 && !currentPath && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Mounted Directories
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {directories.map((dir) => {
              const hasAccess = serverMode || (directoryPermissions[dir.id] ?? false);
              return (
                <div
                  key={dir.id}
                  className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.02] px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">
                      {dir.name}
                    </p>
                    <p className="text-xs text-zinc-400">
                      {dir.itemCount} items •{' '}
                      {serverMode
                        ? 'Permanent'
                        : hasAccess
                          ? 'Connected'
                          : dir.handle
                            ? 'Click item or authorize to reconnect'
                            : 'Session only'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRescanDirectory(dir)}
                      className={`rounded-lg p-2 transition ${
                        hasAccess
                          ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
                          : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                      }`}
                      title={hasAccess ? 'Rescan folder' : 'Authorize folder access'}
                    >
                      {hasAccess ? (
                        <RefreshCw className="h-4 w-4" />
                      ) : (
                        <ShieldAlert className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveDirectory(dir.id)}
                      className="rounded-lg p-2 text-zinc-500 hover:bg-white/10 hover:text-red-400"
                      title="Remove folder"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => setCurrentPath('')}
            className={`rounded-lg px-2.5 py-1 font-medium transition ${
              !currentPath
                ? 'bg-white/10 text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Folders
          </button>
          {breadcrumbs.map((seg, idx) => {
            const pathUpTo = breadcrumbs.slice(0, idx + 1).join('/');
            return (
              <div key={pathUpTo} className="flex items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5 text-zinc-600" />
                <button
                  type="button"
                  onClick={() => setCurrentPath(pathUpTo)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    pathUpTo === currentPath
                      ? 'bg-white/10 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {seg}
                </button>
              </div>
            );
          })}
        </div>

        {allSubtreeItems.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onFetchBatch(allSubtreeItems)}
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
            >
              <Sparkles className="h-3.5 w-3.5 text-red-400" />
              Fetch Metadata
            </button>
            <button
              type="button"
              onClick={() => onPlayQueue(allSubtreeItems)}
              className="flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-500"
            >
              <Play className="h-3.5 w-3.5" fill="currentColor" />
              Play Folder
            </button>
          </div>
        )}
      </div>

      {subfolders.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {subfolders.map((folder) => (
            <button
              key={folder.path}
              type="button"
              onClick={() => setCurrentPath(folder.path)}
              className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left hover:border-white/20 transition"
            >
              <Folder className="h-7 w-7 shrink-0 text-zinc-400" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-white">
                  {folder.name}
                </p>
                <p className="text-[11px] text-zinc-500">{folder.count} items</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {directItems.length > 0 && (
        <MediaCards
          items={directItems}
          viewMode={viewMode}
          currentPlayingId={currentPlayingId}
          onPlay={onPlay}
          onToggleFavorite={onToggleFavorite}
          onEditMetadata={onEditMetadata}
        />
      )}

      {subfolders.length === 0 && directItems.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-xs text-zinc-500">
          <Film className="mx-auto mb-2 h-6 w-6 text-zinc-600" />
          No media inside this folder.
        </div>
      )}
    </div>
  );
}
