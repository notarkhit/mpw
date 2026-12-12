import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Captions,
  Edit3,
  FolderKey,
  Heart,
  ListPlus,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { DirectorySource, MediaItem, Playlist } from '../types/media';
import {
  resolvePlayableFile,
  resolveSubtitleTrackUrl,
  srtToVtt,
} from '../services/fileSystem';
import { formatBytes, formatResolution, formatTimecode } from '../utils/format';

interface LoadedSubtitle {
  id: string;
  label: string;
  url: string;
}

interface VideoWatchViewProps {
  item: MediaItem;
  serverMode: boolean;
  sourceDir?: DirectorySource;
  queue: MediaItem[];
  playlists: Playlist[];
  autoResume: boolean;
  initialVolume: number;
  reloadToken: number;
  onBack: () => void;
  onSelectMedia: (item: MediaItem) => void;
  onSaveProgress: (itemId: string, position: number, duration?: number) => void;
  onToggleFavorite: (id: string) => void;
  onEditMetadata: (item: MediaItem) => void;
  onAddToPlaylist: (playlistId: string, itemId: string) => void;
  onAuthorizeSource: (item: MediaItem) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function VideoWatchView({
  item,
  serverMode,
  sourceDir,
  queue,
  playlists,
  autoResume,
  initialVolume,
  reloadToken,
  onBack,
  onSelectMedia,
  onSaveProgress,
  onToggleFavorite,
  onEditMetadata,
  onAddToPlaylist,
  onAuthorizeSource,
}: VideoWatchViewProps) {
  const playerShellRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [streamOffset, setStreamOffset] = useState(0);
  const [missingAccess, setMissingAccess] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.duration ?? 0);
  const [volume, setVolume] = useState(initialVolume);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);

  const [subtitles, setSubtitles] = useState<LoadedSubtitle[]>([]);
  const [activeSubIndex, setActiveSubIndex] = useState<number>(-1);

  const bumpControls = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setShowControls(false);
    }, 2500);
  }, []);

  const isRemuxStream = Boolean(serverMode && item.needsStreamSeek);
  const totalDuration = item.duration && item.duration > 0 ? item.duration : duration;
  const displayTime = isRemuxStream ? streamOffset + currentTime : currentTime;

  const buildServerStreamUrl = useCallback(
    (startSec: number) => {
      const base = `/api/stream/${encodeURIComponent(item.id)}`;
      return startSec > 0 ? `${base}?t=${Math.floor(startSec)}` : base;
    },
    [item.id]
  );

  // Load media URL (HTTP Range stream or ffmpeg remux in server mode, Blob URL in browser-only mode)
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const subUrls: string[] = [];

    setMissingAccess(false);
    setLoadError(null);
    setVideoUrl(null);
    setIsPlaying(false);
    setCurrentTime(0);

    if (serverMode) {
      const initialStart =
        item.needsStreamSeek &&
        autoResume &&
        item.resumePosition &&
        item.resumePosition > 3 &&
        (!item.duration || item.resumePosition < item.duration - 5)
          ? Math.floor(item.resumePosition)
          : 0;
      setStreamOffset(initialStart);
      setVideoUrl(buildServerStreamUrl(initialStart));
      const serverSubs: LoadedSubtitle[] = item.subtitles.map((ref) => ({
        id: ref.id,
        label: ref.label,
        url: `/api/subtitle/${encodeURIComponent(ref.id)}`,
      }));
      setSubtitles(serverSubs);
      setActiveSubIndex(serverSubs.length > 0 ? 0 : -1);
      return;
    }

    setStreamOffset(0);

    (async () => {
      try {
        const file = await resolvePlayableFile(item);
        if (!active) return;

        if (!file) {
          setMissingAccess(true);
          return;
        }

        objectUrl = URL.createObjectURL(file);
        setVideoUrl(objectUrl);

        const loadedSubs: LoadedSubtitle[] = [];
        for (const ref of item.subtitles) {
          const url = await resolveSubtitleTrackUrl(ref);
          if (url) {
            subUrls.push(url);
            loadedSubs.push({ id: ref.id, label: ref.label, url });
          }
        }
        if (active) {
          setSubtitles(loadedSubs);
          setActiveSubIndex(loadedSubs.length > 0 ? 0 : -1);
        }
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to read video file.'
          );
        }
      }
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      subUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [autoResume, buildServerStreamUrl, item, reloadToken, serverMode]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      const track = v.textTracks[i];
      if (track) {
        track.mode = i === activeSubIndex ? 'showing' : 'hidden';
      }
    }
  }, [activeSubIndex, subtitles, videoUrl]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const v = videoRef.current;
      const absTime = isRemuxStream ? streamOffset + (v?.currentTime ?? 0) : (v?.currentTime ?? 0);
      if (v && absTime > 2) {
        onSaveProgress(item.id, absTime, totalDuration || undefined);
      }
    }, 4000);
    return () => {
      window.clearInterval(interval);
      const v = videoRef.current;
      const absTime = isRemuxStream ? streamOffset + (v?.currentTime ?? 0) : (v?.currentTime ?? 0);
      if (v && absTime > 1) {
        onSaveProgress(item.id, absTime, totalDuration || undefined);
      }
    };
  }, [isRemuxStream, item.id, onSaveProgress, streamOffset, totalDuration]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const queueIndex = useMemo(
    () => queue.findIndex((q) => q.id === item.id),
    [queue, item.id]
  );

  const playPrev = useCallback(() => {
    if (queueIndex > 0) {
      const prev = queue[queueIndex - 1];
      if (prev) onSelectMedia(prev);
    }
  }, [queue, queueIndex, onSelectMedia]);

  const playNext = useCallback(() => {
    if (queueIndex >= 0 && queueIndex < queue.length - 1) {
      const next = queue[queueIndex + 1];
      if (next) onSelectMedia(next);
    }
  }, [queue, queueIndex, onSelectMedia]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => undefined);
    } else {
      v.pause();
    }
    bumpControls();
  }, [bumpControls]);

  const seekTo = useCallback(
    (targetSeconds: number) => {
      const clamped = Math.max(0, Math.min(totalDuration || 999999, targetSeconds));
      if (isRemuxStream) {
        setStreamOffset(clamped);
        setCurrentTime(0);
        setVideoUrl(buildServerStreamUrl(clamped));
      } else if (videoRef.current) {
        videoRef.current.currentTime = clamped;
        setCurrentTime(clamped);
      }
      bumpControls();
    },
    [buildServerStreamUrl, bumpControls, isRemuxStream, totalDuration]
  );

  const seekBy = useCallback(
    (delta: number) => {
      seekTo(displayTime + delta);
    },
    [displayTime, seekTo]
  );

  const toggleFullscreen = useCallback(async () => {
    const shell = playerShellRef.current;
    if (!shell) return;
    if (!document.fullscreenElement) {
      await shell.requestFullscreen().catch(() => undefined);
    } else {
      await document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'j':
          e.preventDefault();
          seekBy(-10);
          break;
        case 'l':
          e.preventDefault();
          seekBy(10);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          seekBy(-5);
          break;
        case 'ArrowRight':
          e.preventDefault();
          seekBy(5);
          break;
        case 'ArrowUp':
          e.preventDefault();
          setVolume((vol) => {
            const next = Math.min(1, vol + 0.05);
            if (videoRef.current) videoRef.current.volume = next;
            return next;
          });
          break;
        case 'ArrowDown':
          e.preventDefault();
          setVolume((vol) => {
            const next = Math.max(0, vol - 0.05);
            if (videoRef.current) videoRef.current.volume = next;
            return next;
          });
          break;
        case 'm':
          e.preventDefault();
          setMuted((m) => {
            const next = !m;
            if (videoRef.current) videoRef.current.muted = next;
            return next;
          });
          break;
        case 'f':
          e.preventDefault();
          void toggleFullscreen();
          break;
        case 'c':
          e.preventDefault();
          if (subtitles.length > 0) {
            setActiveSubIndex((idx) =>
              idx + 1 >= subtitles.length ? -1 : idx + 1
            );
          }
          break;
        case 'Escape':
          if (!document.fullscreenElement) onBack();
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack, seekBy, subtitles.length, toggleFullscreen, togglePlay]);

  const handleLoadSubtitleFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const text = await file.text();
    const vtt = ext === 'srt' ? srtToVtt(text) : text;
    const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt;charset=utf-8' }));
    const nextIdx = subtitles.length;
    setSubtitles((prev) => [
      ...prev,
      { id: `ext-${Date.now()}`, label: file.name, url },
    ]);
    setActiveSubIndex(nextIdx);
  };

  const progressPct =
    totalDuration > 0 ? Math.min(100, (displayTime / totalDuration) * 100) : 0;
  const res = formatResolution(item.width, item.height);
  const showSidebar = queue.length > 1;

  return (
    <div className="flex-1 overflow-y-auto bg-[#0a0a0d] px-4 py-4 md:px-8">
      <input
        ref={subInputRef}
        type="file"
        accept=".srt,.vtt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleLoadSubtitleFile(f);
          e.target.value = '';
        }}
      />

      <div className="mx-auto max-w-[1400px] space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        <div className={`grid grid-cols-1 gap-6 ${showSidebar ? 'lg:grid-cols-12' : ''}`}>
          <div className={`${showSidebar ? 'lg:col-span-8' : ''} space-y-4`}>
            {/* Video Stage */}
            <div
              ref={playerShellRef}
              onMouseMove={bumpControls}
              onMouseLeave={() => isPlaying && setShowControls(false)}
              className="relative aspect-video w-full overflow-hidden rounded-xl bg-black ring-1 ring-white/10 shadow-2xl select-none"
            >
              {missingAccess ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center bg-zinc-950/90">
                  <FolderKey className="h-9 w-9 text-zinc-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-white">
                      Folder permission needed
                    </p>
                    <p className="max-w-sm text-xs text-zinc-400">
                      {sourceDir?.handle
                        ? `Re-authorize "${sourceDir.name}" to resume playback.`
                        : 'Select the folder again to reconnect local file access.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAuthorizeSource(item)}
                    className="rounded-full bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-500 transition"
                  >
                    {sourceDir?.handle ? `Authorize "${sourceDir.name}"` : 'Select Folder'}
                  </button>
                </div>
              ) : loadError ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center bg-zinc-950">
                  <p className="max-w-md text-sm text-zinc-200">{loadError}</p>
                </div>
              ) : videoUrl ? (
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  className="h-full w-full object-contain bg-black"
                  onClick={togglePlay}
                  onDoubleClick={() => void toggleFullscreen()}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (!isRemuxStream && Number.isFinite(v.duration) && v.duration > 0) {
                      setDuration(v.duration);
                    }
                    v.volume = volume;
                    v.muted = muted;
                    v.playbackRate = playbackRate;
                    if (
                      !isRemuxStream &&
                      autoResume &&
                      item.resumePosition &&
                      item.resumePosition > 3 &&
                      item.resumePosition < (v.duration || 0) - 5
                    ) {
                      v.currentTime = item.resumePosition;
                    }
                    void v.play().catch(() => setIsPlaying(false));
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onEnded={() => {
                    onSaveProgress(item.id, 0, totalDuration);
                    playNext();
                  }}
                  onError={(e) => {
                    const err = e.currentTarget.error;
                    setLoadError(
                      err?.code === 4
                        ? `${item.extension.toUpperCase()} codec not supported by this browser.`
                        : 'Playback error occurred while decoding this video.'
                    );
                  }}
                >
                  {subtitles.map((sub, idx) => (
                    <track
                      key={sub.id}
                      kind="subtitles"
                      label={sub.label}
                      src={sub.url}
                      default={idx === activeSubIndex}
                    />
                  ))}
                </video>
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xs text-zinc-500">
                  Loading...
                </div>
              )}

              {/* Center Play Button */}
              {videoUrl && !loadError && !missingAccess && !isPlaying && (
                <button
                  type="button"
                  onClick={togglePlay}
                  className="absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full bg-black/75 text-white backdrop-blur-sm hover:bg-red-600 transition"
                  aria-label="Play video"
                >
                  <Play className="h-6 w-6 ml-0.5" fill="currentColor" />
                </button>
              )}

              {/* Controls */}
              {videoUrl && !loadError && !missingAccess && (
                <div
                  className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-4 pb-3 pt-8 transition-opacity duration-200 ${
                    showControls || !isPlaying
                      ? 'opacity-100'
                      : 'opacity-0 pointer-events-none'
                  }`}
                >
                  <input
                    type="range"
                    min={0}
                    max={totalDuration || 100}
                    step={0.5}
                    value={displayTime}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, #e50914 ${progressPct}%, rgba(255,255,255,0.28) ${progressPct}%)`,
                    }}
                    className="mpw-slider mb-2.5 w-full h-1 rounded-full"
                  />

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5">
                      {queue.length > 1 && (
                        <button
                          type="button"
                          onClick={playPrev}
                          disabled={queueIndex <= 0}
                          className="rounded p-1.5 text-zinc-200 hover:bg-white/10 disabled:opacity-30"
                        >
                          <SkipBack className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={togglePlay}
                        className="rounded p-1.5 text-white hover:bg-white/10"
                      >
                        {isPlaying ? (
                          <Pause className="h-5 w-5" />
                        ) : (
                          <Play className="h-5 w-5" />
                        )}
                      </button>
                      {queue.length > 1 && (
                        <button
                          type="button"
                          onClick={playNext}
                          disabled={queueIndex < 0 || queueIndex >= queue.length - 1}
                          className="rounded p-1.5 text-zinc-200 hover:bg-white/10 disabled:opacity-30"
                        >
                          <SkipForward className="h-4 w-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setMuted((m) => {
                            const next = !m;
                            if (videoRef.current) videoRef.current.muted = next;
                            return next;
                          })
                        }
                        className="rounded p-1.5 text-zinc-200 hover:bg-white/10"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="h-4 w-4" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={muted ? 0 : volume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setVolume(v);
                          setMuted(false);
                          if (videoRef.current) {
                            videoRef.current.muted = false;
                            videoRef.current.volume = v;
                          }
                        }}
                        className="w-16 accent-white"
                      />

                      <span className="ml-2 font-mono text-xs text-zinc-300">
                        {formatTimecode(displayTime)} / {formatTimecode(totalDuration)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (subtitles.length > 0) {
                            setActiveSubIndex((idx) =>
                              idx + 1 >= subtitles.length ? -1 : idx + 1
                            );
                          } else {
                            subInputRef.current?.click();
                          }
                        }}
                        className={`rounded p-1.5 transition ${
                          activeSubIndex >= 0
                            ? 'bg-white/20 text-white'
                            : 'text-zinc-300 hover:bg-white/10'
                        }`}
                        title="Subtitles"
                      >
                        <Captions className="h-4 w-4" />
                      </button>

                      <select
                        value={playbackRate}
                        onChange={(e) => {
                          const r = Number(e.target.value);
                          setPlaybackRate(r);
                          if (videoRef.current) videoRef.current.playbackRate = r;
                        }}
                        className="rounded bg-black/60 px-1.5 py-1 text-xs text-zinc-200"
                      >
                        {SPEEDS.map((s) => (
                          <option key={s} value={s} className="bg-zinc-900">
                            {s}x
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => {
                          const v = videoRef.current;
                          if (v && document.pictureInPictureEnabled) {
                            if (document.pictureInPictureElement) {
                              void document.exitPictureInPicture();
                            } else {
                              void v.requestPictureInPicture().catch(() => undefined);
                            }
                          }
                        }}
                        className="rounded p-1.5 text-zinc-200 hover:bg-white/10"
                        title="Picture-in-Picture"
                      >
                        <PictureInPicture2 className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className="rounded p-1.5 text-zinc-200 hover:bg-white/10"
                        title="Fullscreen (f)"
                      >
                        {isFullscreen ? (
                          <Minimize className="h-4 w-4" />
                        ) : (
                          <Maximize className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Clean Info Header */}
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 min-w-0 flex-1">
                  <h1 className="text-lg font-semibold text-white">{item.title}</h1>
                  <p className="text-xs text-zinc-400">
                    {[
                      item.seriesName || item.folderPath,
                      item.extension.toUpperCase(),
                      res,
                      formatBytes(item.size),
                      item.year,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(item.id)}
                    className={`rounded-full p-2 transition ${
                      item.favorite
                        ? 'bg-rose-500/15 text-rose-400'
                        : 'bg-white/[0.06] text-zinc-300 hover:bg-white/10'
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
                    onClick={() => subInputRef.current?.click()}
                    className="rounded-full bg-white/[0.06] p-2 text-zinc-300 hover:bg-white/10 transition"
                    title="Load Subtitle File (.srt / .vtt)"
                  >
                    <Captions className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditMetadata(item)}
                    className="rounded-full bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 transition flex items-center gap-1.5"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Metadata
                  </button>

                  {playlists.length > 0 && (
                    <div className="flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-2 text-xs text-zinc-200">
                      <ListPlus className="h-3.5 w-3.5 text-zinc-400" />
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) {
                            onAddToPlaylist(e.target.value, item.id);
                            e.target.value = '';
                          }
                        }}
                        className="bg-transparent focus:outline-none"
                      >
                        <option value="" disabled className="bg-zinc-900">
                          Playlist
                        </option>
                        {playlists.map((pl) => (
                          <option key={pl.id} value={pl.id} className="bg-zinc-900">
                            {pl.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {item.overview && (
                <p className="rounded-xl bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-zinc-300">
                  {item.overview}
                </p>
              )}
            </div>
          </div>

          {/* Up Next Queue */}
          {showSidebar && (
            <aside className="lg:col-span-4 space-y-2">
              <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Up Next
              </h3>
              <div className="space-y-1.5 max-h-[680px] overflow-y-auto pr-1">
                {queue.map((q) => {
                  const active = q.id === item.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onSelectMedia(q)}
                      className={`w-full flex gap-3 rounded-lg p-2 text-left transition ${
                        active
                          ? 'bg-white/[0.09] text-white'
                          : 'hover:bg-white/[0.04] text-zinc-300'
                      }`}
                    >
                      <div className="relative h-18 w-32 shrink-0 overflow-hidden rounded-md bg-zinc-900">
                        {q.posterUrl && (
                          <img
                            src={q.posterUrl}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        )}
                        {q.duration ? (
                          <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] text-white">
                            {formatTimecode(q.duration)}
                          </span>
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1 py-0.5">
                        <p className="line-clamp-2 text-xs font-medium">{q.title}</p>
                        <p className="mt-1 truncate text-[11px] text-zinc-500">
                          {q.seriesName || q.folderPath}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
