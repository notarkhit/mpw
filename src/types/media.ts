export type MediaKind = 'video' | 'music';

export type MetadataSource =
  | 'filename'
  | 'local'
  | 'itunes'
  | 'musicbrainz'
  | 'tvmaze'
  | 'omdb'
  | 'tmdb'
  | 'manual';

export interface SubtitleTrackRef {
  id: string;
  label: string;
  relativePath: string;
  directoryId: string;
  ext: string;
}

export interface MediaItem {
  id: string;
  directoryId: string;
  relativePath: string;
  folderPath: string;
  fileName: string;
  extension: string;
  kind: MediaKind;
  size: number;
  lastModified: number;

  // Core metadata
  title: string;
  cleanTitle: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  genre?: string;

  // TV / Movie metadata
  seriesName?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  overview?: string;
  rating?: number;

  // Technical properties
  duration?: number;
  width?: number;
  height?: number;
  codec?: string;
  audioCodec?: string;
  needsStreamSeek?: boolean;
  bitrate?: number;
  sampleRate?: number;
  channels?: number;
  technicalTags: string[];

  // Artwork & subtitles
  posterUrl?: string;
  backdropUrl?: string;
  subtitles: SubtitleTrackRef[];

  // Organization & playback state
  metadataSource: MetadataSource;
  metadataFetched: boolean;
  resumePosition?: number;
  playCount: number;
  lastPlayedAt?: number;
  addedAt: number;
  favorite: boolean;
  tags: string[];
}

export interface DirectorySource {
  id: string;
  name: string;
  handle?: FileSystemDirectoryHandle;
  addedAt: number;
  lastScannedAt: number;
  itemCount: number;
  sessionOnly?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  itemIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface PlayerSettings {
  omdbApiKey: string;
  tmdbApiKey: string;
  autoFetchMetadata: boolean;
  autoResumeVideo: boolean;
  defaultVolume: number;
}

export type LibraryView =
  | 'home'
  | 'videos'
  | 'music'
  | 'folders'
  | 'playlists'
  | 'favorites';

export type SortField =
  | 'addedAt'
  | 'title'
  | 'artist'
  | 'year'
  | 'duration'
  | 'size';

export type SortOrder = 'asc' | 'desc';

export type RepeatMode = 'off' | 'all' | 'one';

export interface OnlineMetadataCandidate {
  id: string;
  source: MetadataSource;
  title: string;
  subtitle?: string;
  artist?: string;
  album?: string;
  year?: number;
  genre?: string;
  overview?: string;
  rating?: number;
  posterUrl?: string;
  backdropUrl?: string;
  seriesName?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
}
