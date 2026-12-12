import type {
  DirectorySource,
  MediaItem,
  PlayerSettings,
  Playlist,
} from '../types/media';

export interface ServerHealth {
  ok: boolean;
  mode: string;
  homeDir: string;
  hasFfmpeg: boolean;
}

export interface FsListResponse {
  currentPath: string;
  parentPath: string | null;
  directories: Array<{ name: string; path: string }>;
  bookmarks: Array<{ name: string; path: string }>;
}

export async function checkServerHealth(): Promise<ServerHealth | null> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return null;
    const data = (await res.json()) as ServerHealth;
    return data.ok ? data : null;
  } catch {
    return null;
  }
}

export async function fetchServerLibrary(): Promise<{
  directories: DirectorySource[];
  media: MediaItem[];
  playlists: Playlist[];
  settings: PlayerSettings;
}> {
  const res = await fetch('/api/library');
  if (!res.ok) throw new Error('Failed to load library from server');
  return (await res.json()) as {
    directories: DirectorySource[];
    media: MediaItem[];
    playlists: Playlist[];
    settings: PlayerSettings;
  };
}

export async function listServerFolders(path?: string): Promise<FsListResponse> {
  const query = path ? `?path=${encodeURIComponent(path)}` : '';
  const res = await fetch(`/api/fs/list${query}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to browse directory');
  }
  return (await res.json()) as FsListResponse;
}

export async function pickNativeServerDirectory(): Promise<{
  supported: boolean;
  cancelled?: boolean;
  directory?: DirectorySource;
  items?: MediaItem[];
}> {
  const res = await fetch('/api/pick-directory', { method: 'POST' });
  if (!res.ok) throw new Error('Failed to open system folder picker');
  return (await res.json()) as {
    supported: boolean;
    cancelled?: boolean;
    directory?: DirectorySource;
    items?: MediaItem[];
  };
}

export async function importServerDirectory(path: string): Promise<{
  directory: DirectorySource;
  items: MediaItem[];
}> {
  const res = await fetch('/api/directories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to import directory');
  }
  return (await res.json()) as {
    directory: DirectorySource;
    items: MediaItem[];
  };
}

export async function rescanServerDirectory(dirId: string): Promise<{
  directory: DirectorySource;
  items: MediaItem[];
}> {
  const res = await fetch(`/api/directories/${encodeURIComponent(dirId)}`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Failed to rescan directory');
  return (await res.json()) as {
    directory: DirectorySource;
    items: MediaItem[];
  };
}

export async function removeServerDirectory(dirId: string): Promise<void> {
  await fetch(`/api/directories/${encodeURIComponent(dirId)}`, {
    method: 'DELETE',
  });
}

export async function patchServerMedia(
  id: string,
  patch: Partial<MediaItem>
): Promise<void> {
  await fetch(`/api/media/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function batchSaveServerMedia(items: MediaItem[]): Promise<void> {
  if (items.length === 0) return;
  await fetch('/api/media/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
}

export async function saveServerPlaylist(playlist: Playlist): Promise<void> {
  await fetch('/api/playlists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(playlist),
  });
}

export async function deleteServerPlaylist(id: string): Promise<void> {
  await fetch(`/api/playlists/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function saveServerSettings(settings: PlayerSettings): Promise<void> {
  await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
}

export async function clearServerLibrary(): Promise<void> {
  await fetch('/api/library/clear', { method: 'POST' });
}
