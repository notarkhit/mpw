import type { MediaKind, PlayerSettings } from '../types/media';

export const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'mkv',
  'webm',
  'mov',
  'm4v',
  'avi',
  'ogv',
  'ts',
  'm2ts',
  'flv',
  '3gp',
]);

export const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'flac',
  'wav',
  'ogg',
  'm4a',
  'aac',
  'opus',
  'wma',
  'alac',
  'aiff',
]);

export const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt']);
export const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export const COVER_BASENAMES = new Set([
  'cover',
  'folder',
  'poster',
  'front',
  'album',
  'albumart',
  'thumb',
]);

export const DEFAULT_SETTINGS: PlayerSettings = {
  omdbApiKey: '',
  tmdbApiKey: '',
  autoFetchMetadata: false,
  autoResumeVideo: true,
  defaultVolume: 0.9,
};

export function classifyMediaExtension(ext: string): MediaKind | null {
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (AUDIO_EXTENSIONS.has(ext)) return 'music';
  return null;
}
