import { useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MediaItem, RepeatMode } from '../types/media';
import { formatTimecode } from '../utils/format';

interface MusicBarProps {
  currentTrack: MediaItem | null;
  streamUrl: string | null;
  playSignal: number;
  pausedByVideo: boolean;
  queue: MediaItem[];
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  needsAuth: boolean;
  onEnded: () => void;
  onPrev: (currentTime: number) => void;
  onNext: () => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onToggleFavorite: (id: string) => void;
  onSelectTrack: (item: MediaItem) => void;
  onRemoveFromQueue: (id: string) => void;
  onAuthorizeSource: (item: MediaItem) => void;
}

export function MusicBar({
  currentTrack,
  streamUrl,
  playSignal,
  pausedByVideo,
  queue,
  volume,
  muted,
  shuffle,
  repeatMode,
  needsAuth,
  onEnded,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onCycleRepeat,
  onToggleShuffle,
  onToggleFavorite,
  onSelectTrack,
  onRemoveFromQueue,
  onAuthorizeSource,
}: MusicBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showQueue, setShowQueue] = useState(false);

  // Load & play whenever streamUrl or playSignal changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !streamUrl) return;
    setError(null);
    setCurrentTime(0);
    audio.src = streamUrl;
    audio.volume = muted ? 0 : volume;
    void audio
      .play()
      .then(() => setIsPlaying(true))
      .catch((err) => {
        setIsPlaying(false);
        setError(err instanceof Error ? err.message : 'Unable to play audio.');
      });
  }, [streamUrl, playSignal]);

  // Sync volume & mute without restarting track
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = muted;
    audio.volume = muted ? 0 : volume;
  }, [muted, volume]);

  // Pause music if a video starts playing
  useEffect(() => {
    if (pausedByVideo && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, [pausedByVideo]);

  if (!currentTrack) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => {
          if (repeatMode === 'one' && audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play();
            return;
          }
          onEnded();
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          setIsPlaying(false);
          setError('Audio codec not supported by browser.');
        }}
      />

      {showQueue && (
        <div className="fixed bottom-20 right-4 z-40 w-80 max-h-96 flex flex-col rounded-xl border border-white/10 bg-[#121216]/98 shadow-2xl backdrop-blur-xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
            <span className="text-xs font-semibold text-zinc-200">
              Queue ({queue.length})
            </span>
            <button
              type="button"
              onClick={() => setShowQueue(false)}
              className="text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {queue.map((track, idx) => {
              const active = track.id === currentTrack.id;
              return (
                <div
                  key={`${track.id}-${idx}`}
                  className={`flex items-center gap-2 rounded-lg p-2 text-xs ${
                    active ? 'bg-white/10 text-white' : 'hover:bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectTrack(track)}
                    className="flex flex-1 min-w-0 items-center gap-2.5 text-left"
                  >
                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded bg-zinc-800">
                      {track.posterUrl && (
                        <img
                          src={track.posterUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{track.title}</p>
                      <p className="truncate text-[11px] text-zinc-500">
                        {track.artist || 'Unknown Artist'}
                      </p>
                    </div>
                  </button>
                  {!active && (
                    <button
                      type="button"
                      onClick={() => onRemoveFromQueue(track.id)}
                      className="rounded p-1 text-zinc-500 hover:text-red-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <footer className="h-20 shrink-0 border-t border-white/10 bg-[#0e0e12]/95 px-4 backdrop-blur-xl flex items-center justify-between gap-4 z-30">
        <div className="flex items-center gap-3 min-w-0 w-72">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-zinc-900 flex items-center justify-center">
            {currentTrack.posterUrl ? (
              <img
                src={currentTrack.posterUrl}
                alt={currentTrack.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <Disc3 className={`h-5 w-5 text-zinc-500 ${isPlaying ? 'animate-spin' : ''}`} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">
              {currentTrack.title}
            </p>
            {needsAuth ? (
              <button
                type="button"
                onClick={() => onAuthorizeSource(currentTrack)}
                className="text-xs font-medium text-amber-400 hover:text-amber-300"
              >
                Click to authorize folder →
              </button>
            ) : (
              <p className="truncate text-xs text-zinc-400">
                {error ? (
                  <span className="text-red-400">{error}</span>
                ) : (
                  [currentTrack.artist || 'Unknown Artist', currentTrack.album]
                    .filter(Boolean)
                    .join(' • ')
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onToggleFavorite(currentTrack.id)}
            className={`rounded-lg p-1.5 transition ${
              currentTrack.favorite ? 'text-rose-500' : 'text-zinc-500 hover:text-white'
            }`}
          >
            <Heart
              className="h-4 w-4"
              fill={currentTrack.favorite ? 'currentColor' : 'none'}
            />
          </button>
        </div>

        <div className="flex flex-1 max-w-xl flex-col items-center gap-1.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleShuffle}
              className={`rounded p-1.5 transition ${
                shuffle ? 'text-red-500' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (currentTime > 4 && audioRef.current) {
                  audioRef.current.currentTime = 0;
                  return;
                }
                onPrev(currentTime);
              }}
              className="rounded p-1.5 text-zinc-300 hover:text-white"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const a = audioRef.current;
                if (!a) return;
                if (a.paused) void a.play();
                else a.pause();
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black hover:scale-105 transition"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" fill="currentColor" />
              ) : (
                <Play className="h-4 w-4 ml-0.5" fill="currentColor" />
              )}
            </button>
            <button
              type="button"
              onClick={onNext}
              className="rounded p-1.5 text-zinc-300 hover:text-white"
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onCycleRepeat}
              className={`rounded p-1.5 transition ${
                repeatMode !== 'off' ? 'text-red-500' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-4 w-4" />
              ) : (
                <Repeat className="h-4 w-4" />
              )}
            </button>
          </div>

          <div className="flex w-full items-center gap-2.5">
            <span className="font-mono text-[11px] text-zinc-400 w-10 text-right">
              {formatTimecode(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const t = Number(e.target.value);
                setCurrentTime(t);
                if (audioRef.current) audioRef.current.currentTime = t;
              }}
              style={{
                background: `linear-gradient(to right, #e50914 ${progressPct}%, #27272a ${progressPct}%)`,
              }}
              className="mpw-slider h-1 flex-1 rounded-full"
            />
            <span className="font-mono text-[11px] text-zinc-500 w-10">
              {formatTimecode(duration)}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 w-72">
          {queue.length > 1 && (
            <button
              type="button"
              onClick={() => setShowQueue((q) => !q)}
              className={`rounded-lg p-2 transition ${
                showQueue ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-white'
              }`}
              title="Queue"
            >
              <ListMusic className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            className="rounded p-1.5 text-zinc-400 hover:text-white"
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
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="w-20 accent-white"
          />
        </div>
      </footer>
    </>
  );
}
