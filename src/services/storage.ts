import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  DirectorySource,
  MediaItem,
  PlayerSettings,
  Playlist,
} from '../types/media';
import { DEFAULT_SETTINGS } from '../utils/mediaConstants';

export { DEFAULT_SETTINGS };

interface MpwDB extends DBSchema {
  directories: {
    key: string;
    value: DirectorySource;
  };
  media: {
    key: string;
    value: MediaItem;
    indexes: {
      'by-directory': string;
      'by-kind': string;
    };
  };
  playlists: {
    key: string;
    value: Playlist;
  };
  settings: {
    key: string;
    value: PlayerSettings;
  };
}

let dbPromise: Promise<IDBPDatabase<MpwDB>> | null = null;

function getDb(): Promise<IDBPDatabase<MpwDB>> {
  if (!dbPromise) {
    dbPromise = openDB<MpwDB>('mpw-library-db', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('directories')) {
          db.createObjectStore('directories', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('media')) {
          const mediaStore = db.createObjectStore('media', { keyPath: 'id' });
          mediaStore.createIndex('by-directory', 'directoryId');
          mediaStore.createIndex('by-kind', 'kind');
        }
        if (!db.objectStoreNames.contains('playlists')) {
          db.createObjectStore('playlists', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      },
    });
  }
  return dbPromise;
}

export async function loadInitialState(): Promise<{
  directories: DirectorySource[];
  media: MediaItem[];
  playlists: Playlist[];
  settings: PlayerSettings;
}> {
  const db = await getDb();
  const [directories, media, playlists, savedSettings] = await Promise.all([
    db.getAll('directories'),
    db.getAll('media'),
    db.getAll('playlists'),
    db.get('settings', 'player'),
  ]);

  return {
    directories: directories.sort((a, b) => b.addedAt - a.addedAt),
    media: media.sort((a, b) => b.addedAt - a.addedAt),
    playlists: playlists.sort((a, b) => b.updatedAt - a.updatedAt),
    settings: { ...DEFAULT_SETTINGS, ...(savedSettings ?? {}) },
  };
}

export async function saveDirectory(dir: DirectorySource): Promise<void> {
  const db = await getDb();
  await db.put('directories', dir);
}

export async function deleteDirectoryAndMedia(directoryId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['directories', 'media'], 'readwrite');
  await tx.objectStore('directories').delete(directoryId);
  const index = tx.objectStore('media').index('by-directory');
  let cursor = await index.openCursor(directoryId);
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function saveMediaBatch(items: MediaItem[]): Promise<void> {
  if (items.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('media', 'readwrite');
  for (const item of items) {
    await tx.store.put(item);
  }
  await tx.done;
}

export async function saveMediaItem(item: MediaItem): Promise<void> {
  const db = await getDb();
  await db.put('media', item);
}

export async function deleteMediaItems(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('media', 'readwrite');
  for (const id of ids) {
    await tx.store.delete(id);
  }
  await tx.done;
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  const db = await getDb();
  await db.put('playlists', playlist);
}

export async function deletePlaylist(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('playlists', id);
}

export async function saveSettings(settings: PlayerSettings): Promise<void> {
  const db = await getDb();
  await db.put('settings', settings, 'player');
}

export async function clearAllData(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['directories', 'media', 'playlists'], 'readwrite');
  await Promise.all([
    tx.objectStore('directories').clear(),
    tx.objectStore('media').clear(),
    tx.objectStore('playlists').clear(),
  ]);
  await tx.done;
}
