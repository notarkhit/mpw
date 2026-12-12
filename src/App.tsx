import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc,
  FilePlus2,
  FolderKey,
  FolderPlus,
  Grid2x2,
  List,
  Loader2,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Tv,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  DirectorySource,
  LibraryView,
  MediaItem,
  PlayerSettings,
  Playlist,
  RepeatMode,
  SortField,
  SortOrder,
} from './types/media';
import {
  DEFAULT_SETTINGS,
  clearAllData,
  deleteDirectoryAndMedia,
  deletePlaylist,
  loadInitialState,
  saveDirectory,
  saveMediaBatch,
  saveMediaItem,
  savePlaylist,
  saveSettings,
} from './services/storage';
import {
  batchSaveServerMedia,
  checkServerHealth,
  clearServerLibrary,
  deleteServerPlaylist,
  fetchServerLibrary,
  importServerDirectory,
  patchServerMedia,
  pickNativeServerDirectory,
  removeServerDirectory,
  rescanServerDirectory,
  saveServerPlaylist,
  saveServerSettings,
} from './services/api';
import {
  ensureDirectoryPermission,
  hasPlayableSource,
  pickDirectoryAndScan,
  resolvePlayableFile,
  scanDirectoryHandle,
  scanFileList,
  supportsFileSystemAccess,
  verifyDirectoryPermissionQuiet,
  type ScanResult,
} from './services/fileSystem';
import { enrichLocalItemMetadata } from './services/localMetadata';
import {
  applyMetadataCandidate,
  searchOnlineMetadata,
} from './services/onlineMetadata';
import { stableId } from './utils/format';
import { MediaCards } from './components/MediaCards';
import {
  AlbumDetailView,
  ArtistsGrid,
  FolderBrowser,
  OrganizedHome,
  SeriesDetailView,
  buildAlbumGroups,
  buildSeriesGroups,
} from './components/OrganizedViews';
import { VideoWatchView } from './components/VideoWatchView';
import { MusicBar } from './components/MusicBar';
import { MetadataEditorModal, SettingsModal } from './components/Modals';
import { FolderPickerModal } from './components/FolderPickerModal';

export function App() {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const [serverMode, setServerMode] = useState(false);
  const [showFolderPicker, setShowFolderPicker] = useState(false);

  const [directories, setDirectories] = useState<DirectorySource[]>([]);
  const [directoryPermissions, setDirectoryPermissions] = useState<
    Record<string, boolean>
  >({});
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [settings, setSettings] = useState<PlayerSettings>(DEFAULT_SETTINGS);
  const [loadingDb, setLoadingDb] = useState(true);

  const [activeView, setActiveView] = useState<LibraryView>('home');
  const [selectedSeriesName, setSelectedSeriesName] = useState<string | null>(null);
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null);
  const [videoSubTab, setVideoSubTab] = useState<'organized' | 'all'>('organized');
  const [musicSubTab, setMusicSubTab] = useState<'albums' | 'artists' | 'all'>('albums');
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('addedAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [isScanning, setIsScanning] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(null);
  const [videoQueue, setVideoQueue] = useState<MediaItem[]>([]);

  const [musicQueue, setMusicQueue] = useState<MediaItem[]>([]);
  const [currentMusic, setCurrentMusic] = useState<MediaItem | null>(null);
  const [musicStreamUrl, setMusicStreamUrl] = useState<string | null>(null);
  const [musicPlaySignal, setMusicPlaySignal] = useState(0);
  const [musicVolume, setMusicVolume] = useState(DEFAULT_SETTINGS.defaultVolume);
  const [musicMuted, setMusicMuted] = useState(false);
  const [musicShuffle, setMusicShuffle] = useState(false);
  const [musicRepeat, setMusicRepeat] = useState<RepeatMode>('off');

  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  // Hydrate library: prefer persistent local Bun server, fallback to IndexedDB
  useEffect(() => {
    (async () => {
      try {
        const health = await checkServerHealth();
        if (health) {
          setServerMode(true);
          const data = await fetchServerLibrary();
          setDirectories(data.directories);
          setMedia(data.media);
          setPlaylists(data.playlists);
          setSettings(data.settings);
          setMusicVolume(data.settings.defaultVolume);
          const permMap: Record<string, boolean> = {};
          for (const d of data.directories) permMap[d.id] = true;
          setDirectoryPermissions(permMap);
          return;
        }

        const data = await loadInitialState();
        setDirectories(data.directories);
        setMedia(data.media);
        setPlaylists(data.playlists);
        setSettings(data.settings);
        setMusicVolume(data.settings.defaultVolume);

        const permMap: Record<string, boolean> = {};
        for (const dir of data.directories) {
          if (dir.sessionOnly || !dir.handle) {
            permMap[dir.id] = false;
          } else {
            const granted = await verifyDirectoryPermissionQuiet(dir.handle);
            permMap[dir.id] = granted;
            if (granted) {
              const existingForDir = data.media.filter(
                (m) => m.directoryId === dir.id
              );
              const rescan = await scanDirectoryHandle(
                dir.handle,
                existingForDir,
                dir.id
              );
              setMedia((prev) => [
                ...rescan.items,
                ...prev.filter((m) => m.directoryId !== dir.id),
              ]);
            }
          }
        }
        setDirectoryPermissions(permMap);
      } finally {
        setLoadingDb(false);
      }
    })();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const persistMediaPatch = useCallback(
    (item: MediaItem, patch: Partial<MediaItem>) => {
      if (serverMode) {
        void patchServerMedia(item.id, patch);
      } else {
        void saveMediaItem({ ...item, ...patch });
      }
    },
    [serverMode]
  );

  const runLocalEnrichment = useCallback(
    async (
      items: MediaItem[],
      folderArtMap?: Map<string, FileSystemFileHandle | File>,
      autoOnline?: boolean
    ) => {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item) continue;
        setStatusBanner(`Analyzing (${i + 1}/${items.length}): ${item.title}`);
        let next = await enrichLocalItemMetadata(item, folderArtMap);
        if (autoOnline && !next.metadataFetched) {
          try {
            const candidates = await searchOnlineMetadata(next, settings);
            if (candidates[0]) {
              next = applyMetadataCandidate(next, candidates[0]);
            }
          } catch {
            // ignore background network errors
          }
        }
        await saveMediaItem(next);
        setMedia((prev) => prev.map((m) => (m.id === next.id ? next : m)));
      }
      setStatusBanner(null);
    },
    [settings]
  );

  const ingestScanResult = useCallback(
    async (result: ScanResult) => {
      await saveDirectory(result.directory);
      await saveMediaBatch(result.items);

      setDirectories((prev) => [
        result.directory,
        ...prev.filter((d) => d.id !== result.directory.id),
      ]);
      setDirectoryPermissions((prev) => ({
        ...prev,
        [result.directory.id]: true,
      }));
      setMedia((prev) => [
        ...result.items,
        ...prev.filter((m) => m.directoryId !== result.directory.id),
      ]);
      setReloadToken((t) => t + 1);

      const needsLocal = result.items.filter(
        (item) => item.metadataSource === 'filename' || !item.duration
      );
      if (needsLocal.length > 0) {
        void runLocalEnrichment(
          needsLocal,
          result.folderArtMap,
          settings.autoFetchMetadata
        );
      }
    },
    [runLocalEnrichment, settings.autoFetchMetadata]
  );

  const handleServerImport = async (dirPath: string) => {
    setShowFolderPicker(false);
    setIsScanning(true);
    setStatusBanner(`Scanning ${dirPath}...`);
    try {
      const result = await importServerDirectory(dirPath);
      setDirectories((prev) => [
        result.directory,
        ...prev.filter((d) => d.id !== result.directory.id),
      ]);
      setDirectoryPermissions((prev) => ({
        ...prev,
        [result.directory.id]: true,
      }));
      setMedia((prev) => [
        ...result.items,
        ...prev.filter((m) => m.directoryId !== result.directory.id),
      ]);

      if (settings.autoFetchMetadata) {
        const toFetch = result.items.filter((m) => !m.metadataFetched);
        if (toFetch.length > 0) {
          void handleFetchOnlineBatch(toFetch);
        }
      }
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Import failed');
      window.setTimeout(() => setStatusBanner(null), 3500);
    } finally {
      setIsScanning(false);
      setStatusBanner(null);
    }
  };

  const handleImportFolder = async () => {
    if (serverMode) {
      setIsScanning(true);
      setStatusBanner('Opening system folder picker...');
      try {
        const picked = await pickNativeServerDirectory();
        if (!picked.supported) {
          setShowFolderPicker(true);
          return;
        }
        if (picked.cancelled || !picked.directory || !picked.items) {
          return;
        }
        const { directory, items } = picked;
        setDirectories((prev) => [
          directory,
          ...prev.filter((d) => d.id !== directory.id),
        ]);
        setDirectoryPermissions((prev) => ({ ...prev, [directory.id]: true }));
        setMedia((prev) => [
          ...items,
          ...prev.filter((m) => m.directoryId !== directory.id),
        ]);
        if (settings.autoFetchMetadata) {
          const toFetch = items.filter((m) => !m.metadataFetched);
          if (toFetch.length > 0) void handleFetchOnlineBatch(toFetch);
        }
      } catch (err) {
        setStatusBanner(err instanceof Error ? err.message : 'Folder import failed');
        window.setTimeout(() => setStatusBanner(null), 3000);
      } finally {
        setIsScanning(false);
        setStatusBanner(null);
      }
      return;
    }
    if (supportsFileSystemAccess()) {
      try {
        setIsScanning(true);
        setStatusBanner('Scanning directory...');
        const result = await pickDirectoryAndScan(media, directories);
        if (result) await ingestScanResult(result);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          folderInputRef.current?.click();
        }
      } finally {
        setIsScanning(false);
        setStatusBanner(null);
      }
    } else {
      folderInputRef.current?.click();
    }
  };

  const handleFallbackFiles = async (files: FileList | null, label?: string) => {
    if (!files || files.length === 0) return;
    setIsScanning(true);
    setStatusBanner(`Importing ${files.length} files...`);
    try {
      const result = scanFileList(files, media, directories, label);
      await ingestScanResult(result);
    } finally {
      setIsScanning(false);
      setStatusBanner(null);
    }
  };

  const handleRescanDirectory = useCallback(
    async (dir: DirectorySource): Promise<boolean> => {
      if (serverMode) {
        setIsScanning(true);
        setStatusBanner(`Rescanning "${dir.name}"...`);
        try {
          const res = await rescanServerDirectory(dir.id);
          setDirectories((prev) => [
            res.directory,
            ...prev.filter((d) => d.id !== res.directory.id),
          ]);
          setMedia((prev) => [
            ...res.items,
            ...prev.filter((m) => m.directoryId !== res.directory.id),
          ]);
          return true;
        } finally {
          setIsScanning(false);
          setStatusBanner(null);
        }
      }

      if (!dir.handle) return false;
      setIsScanning(true);
      setStatusBanner(`Connecting "${dir.name}"...`);
      try {
        const ok = await ensureDirectoryPermission(dir.handle);
        setDirectoryPermissions((prev) => ({ ...prev, [dir.id]: ok }));
        if (!ok) return false;

        const existing = media.filter((m) => m.directoryId === dir.id);
        const result = await scanDirectoryHandle(dir.handle, existing, dir.id);
        await ingestScanResult(result);
        return true;
      } finally {
        setIsScanning(false);
        setStatusBanner(null);
      }
    },
    [ingestScanResult, media, serverMode]
  );

  const handleReconnectAll = async () => {
    for (const dir of directories) {
      if (directoryPermissions[dir.id] === false && dir.handle) {
        await handleRescanDirectory(dir);
      }
    }
  };

  const handleRemoveDirectory = async (dirId: string) => {
    if (serverMode) {
      await removeServerDirectory(dirId);
    } else {
      await deleteDirectoryAndMedia(dirId);
    }
    setDirectories((prev) => prev.filter((d) => d.id !== dirId));
    setMedia((prev) => prev.filter((m) => m.directoryId !== dirId));
    if (activeVideo?.directoryId === dirId) setActiveVideo(null);
    if (currentMusic?.directoryId === dirId) {
      setCurrentMusic(null);
      setMusicStreamUrl(null);
    }
  };

  const playMusicTrack = useCallback(
    async (track: MediaItem, queueOverride?: MediaItem[]) => {
      if (queueOverride) {
        setMusicQueue(queueOverride);
      } else if (!musicQueue.some((q) => q.id === track.id)) {
        setMusicQueue((prev) => [track, ...prev]);
      }

      setCurrentMusic(track);

      let srcUrl: string | null = null;
      if (serverMode) {
        srcUrl = `/api/stream/${encodeURIComponent(track.id)}`;
      } else {
        const file = await resolvePlayableFile(track);
        if (!file) {
          setMusicStreamUrl(null);
          return;
        }
        if (audioObjectUrlRef.current) {
          URL.revokeObjectURL(audioObjectUrlRef.current);
        }
        srcUrl = URL.createObjectURL(file);
        audioObjectUrlRef.current = srcUrl;
      }

      setMusicStreamUrl(srcUrl);
      setMusicPlaySignal((s) => s + 1);

      const patch = {
        playCount: track.playCount + 1,
        lastPlayedAt: Date.now(),
      };
      setMedia((prev) =>
        prev.map((m) => (m.id === track.id ? { ...m, ...patch } : m))
      );
      persistMediaPatch(track, patch);
    },
    [musicQueue, persistMediaPatch, serverMode]
  );

  const handlePlayItem = useCallback(
    async (item: MediaItem, contextQueue?: MediaItem[]) => {
      if (!serverMode && !hasPlayableSource(item.id)) {
        const dir = directories.find((d) => d.id === item.directoryId);
        if (dir?.handle) {
          await handleRescanDirectory(dir);
        }
      }

      if (item.kind === 'video') {
        const vidList =
          contextQueue?.filter((m) => m.kind === 'video') ??
          media.filter((m) => m.kind === 'video');
        setVideoQueue(vidList);
        setActiveVideo(item);

        const patch = {
          playCount: item.playCount + 1,
          lastPlayedAt: Date.now(),
        };
        setMedia((prev) =>
          prev.map((m) => (m.id === item.id ? { ...m, ...patch } : m))
        );
        persistMediaPatch(item, patch);
      } else {
        const audList =
          contextQueue?.filter((m) => m.kind === 'music') ??
          media.filter((m) => m.kind === 'music');
        void playMusicTrack(item, audList);
      }
    },
    [
      directories,
      handleRescanDirectory,
      media,
      persistMediaPatch,
      playMusicTrack,
      serverMode,
    ]
  );

  const handleAuthorizeItemSource = async (item: MediaItem) => {
    const dir = directories.find((d) => d.id === item.directoryId);
    if (dir?.handle) {
      const ok = await handleRescanDirectory(dir);
      if (ok && item.kind === 'music') {
        void playMusicTrack(item, musicQueue);
      }
    } else {
      await handleImportFolder();
    }
  };

  const playNextMusic = useCallback(() => {
    if (!currentMusic || musicQueue.length === 0) return;
    if (musicShuffle && musicQueue.length > 1) {
      const candidates = musicQueue.filter((t) => t.id !== currentMusic.id);
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      if (pick) void playMusicTrack(pick, musicQueue);
      return;
    }
    const idx = musicQueue.findIndex((t) => t.id === currentMusic.id);
    if (idx >= 0 && idx < musicQueue.length - 1) {
      const next = musicQueue[idx + 1];
      if (next) void playMusicTrack(next, musicQueue);
    } else if (musicRepeat === 'all' && musicQueue[0]) {
      void playMusicTrack(musicQueue[0], musicQueue);
    }
  }, [currentMusic, musicQueue, musicRepeat, musicShuffle, playMusicTrack]);

  const playPrevMusic = useCallback(() => {
    if (!currentMusic || musicQueue.length === 0) return;
    const idx = musicQueue.findIndex((t) => t.id === currentMusic.id);
    if (idx > 0) {
      const prev = musicQueue[idx - 1];
      if (prev) void playMusicTrack(prev, musicQueue);
    }
  }, [currentMusic, musicQueue, playMusicTrack]);

  const handleToggleFavorite = useCallback(
    (id: string) => {
      setMedia((prev) =>
        prev.map((m) => {
          if (m.id !== id) return m;
          const patch = { favorite: !m.favorite };
          persistMediaPatch(m, patch);
          return { ...m, ...patch };
        })
      );
      setActiveVideo((prev) =>
        prev && prev.id === id ? { ...prev, favorite: !prev.favorite } : prev
      );
      setCurrentMusic((prev) =>
        prev && prev.id === id ? { ...prev, favorite: !prev.favorite } : prev
      );
    },
    [persistMediaPatch]
  );

  const handleSaveProgress = useCallback(
    (itemId: string, position: number, duration?: number) => {
      setMedia((prev) =>
        prev.map((m) => {
          if (m.id !== itemId) return m;
          const patch = {
            resumePosition: position,
            duration: duration ?? m.duration,
          };
          persistMediaPatch(m, patch);
          return { ...m, ...patch };
        })
      );
    },
    [persistMediaPatch]
  );

  const handleFetchOnlineBatch = async (targets: MediaItem[]) => {
    if (targets.length === 0) return;
    const updatedBatch: MediaItem[] = [];
    for (let i = 0; i < targets.length; i++) {
      const item = targets[i];
      if (!item) continue;
      setStatusBanner(`Fetching metadata (${i + 1}/${targets.length})...`);
      try {
        const candidates = await searchOnlineMetadata(item, settings);
        if (candidates[0]) {
          const updated = applyMetadataCandidate(item, candidates[0]);
          updatedBatch.push(updated);
          setMedia((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m))
          );
        }
      } catch {
        // continue
      }
    }
    if (updatedBatch.length > 0) {
      if (serverMode) {
        await batchSaveServerMedia(updatedBatch);
      } else {
        await saveMediaBatch(updatedBatch);
      }
    }
    setStatusBanner(`Updated metadata for ${updatedBatch.length} items.`);
    window.setTimeout(() => setStatusBanner(null), 3000);
  };

  const handleCreatePlaylist = async (name: string) => {
    const pl: Playlist = {
      id: stableId(`pl::${name}::${Date.now()}`),
      name,
      itemIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (serverMode) await saveServerPlaylist(pl);
    else await savePlaylist(pl);
    setPlaylists((prev) => [pl, ...prev]);
    setActivePlaylistId(pl.id);
  };

  const handleAddToPlaylist = async (playlistId: string, itemId: string) => {
    const target = playlists.find((p) => p.id === playlistId);
    if (!target || target.itemIds.includes(itemId)) return;
    const updated: Playlist = {
      ...target,
      itemIds: [...target.itemIds, itemId],
      updatedAt: Date.now(),
    };
    if (serverMode) await saveServerPlaylist(updated);
    else await savePlaylist(updated);
    setPlaylists((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setStatusBanner(`Added to "${target.name}"`);
    window.setTimeout(() => setStatusBanner(null), 2000);
  };

  const filteredMedia = useMemo(() => {
    let list = media;
    if (activeView === 'videos') list = list.filter((m) => m.kind === 'video');
    else if (activeView === 'music') list = list.filter((m) => m.kind === 'music');
    else if (activeView === 'favorites') list = list.filter((m) => m.favorite);
    else if (activeView === 'playlists' && activePlaylistId) {
      const pl = playlists.find((p) => p.id === activePlaylistId);
      if (pl) {
        const set = new Set(pl.itemIds);
        list = list.filter((m) => set.has(m.id));
      }
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.fileName.toLowerCase().includes(q) ||
          (m.artist ?? '').toLowerCase().includes(q) ||
          (m.album ?? '').toLowerCase().includes(q) ||
          (m.seriesName ?? '').toLowerCase().includes(q) ||
          m.folderPath.toLowerCase().includes(q)
      );
    }

    const dir = sortOrder === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'title':
          return a.title.localeCompare(b.title) * dir;
        case 'artist':
          return (a.artist ?? '').localeCompare(b.artist ?? '') * dir;
        case 'year':
          return ((a.year ?? 0) - (b.year ?? 0)) * dir;
        case 'duration':
          return ((a.duration ?? 0) - (b.duration ?? 0)) * dir;
        case 'size':
          return (a.size - b.size) * dir;
        case 'addedAt':
        default:
          return (a.addedAt - b.addedAt) * dir;
      }
    });
  }, [
    media,
    activeView,
    activePlaylistId,
    playlists,
    searchQuery,
    sortField,
    sortOrder,
  ]);

  const allSeries = useMemo(() => buildSeriesGroups(media), [media]);
  const allAlbums = useMemo(() => buildAlbumGroups(media), [media]);
  const activeSeries = useMemo(
    () => allSeries.find((s) => s.name === selectedSeriesName) ?? null,
    [allSeries, selectedSeriesName]
  );
  const activeAlbum = useMemo(
    () => allAlbums.find((a) => a.key === selectedAlbumKey) ?? null,
    [allAlbums, selectedAlbumKey]
  );

  const needsHandleReconnect = useMemo(
    () =>
      serverMode
        ? 0
        : directories.filter(
            (d) => !d.sessionOnly && d.handle && directoryPermissions[d.id] === false
          ).length,
    [directories, directoryPermissions, serverMode]
  );

  const missingMetaTargets = useMemo(
    () => filteredMedia.filter((m) => !m.metadataFetched),
    [filteredMedia]
  );

  const navTabs: { id: LibraryView; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'videos', label: 'Videos' },
    { id: 'music', label: 'Music' },
    { id: 'folders', label: 'Folders' },
    { id: 'playlists', label: 'Playlists' },
    { id: 'favorites', label: 'Favorites' },
  ];

  const selectTab = (tab: LibraryView) => {
    setActiveVideo(null);
    setSelectedSeriesName(null);
    setSelectedAlbumKey(null);
    setActiveView(tab);
  };

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#0a0a0d] text-zinc-100"
      onDragOver={(e) => {
        if (serverMode) return;
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        if (serverMode) return;
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          void handleFallbackFiles(e.dataTransfer.files, 'Dropped Files');
        }
      }}
    >
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFallbackFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept="video/*,audio/*,.mkv,.flac,.srt,.vtt,.opus"
        className="hidden"
        onChange={(e) => {
          void handleFallbackFiles(e.target.files, 'Imported Files');
          e.target.value = '';
        }}
      />

      {/* Minimal Top Navbar */}
      <header className="shrink-0 border-b border-white/[0.07] bg-[#0d0d11]/95 px-4 md:px-6 h-14 flex items-center justify-between gap-4 z-20">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => selectTab('home')}
            className="flex items-center shrink-0 hover:opacity-90 transition"
            title="mpw Home"
          >
            <img
              src={`${import.meta.env.BASE_URL}mpw-logo.svg`}
              alt="mpw"
              className="h-6 w-auto"
            />
          </button>

          <nav className="hidden md:flex items-center gap-1">
            {navTabs.map((tab) => {
              const active = !activeVideo && activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-white text-black'
                      : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            ref={searchRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search library..."
            className="w-full rounded-full border border-white/[0.08] bg-white/[0.04] pl-9 pr-8 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {needsHandleReconnect > 0 && (
            <button
              type="button"
              onClick={() => void handleReconnectAll()}
              className="flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition"
              title="Re-authorize folder access after browser reload"
            >
              <FolderKey className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Reconnect</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleImportFolder()}
            disabled={isScanning}
            className="flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50 transition"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Import Folder</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="rounded-full p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white transition"
            title="Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Mobile Nav */}
      <div className="flex md:hidden items-center gap-1 overflow-x-auto border-b border-white/[0.06] bg-[#0d0d11] px-3 py-2 shrink-0">
        {navTabs.map((tab) => {
          const active = !activeVideo && activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                active ? 'bg-white text-black' : 'text-zinc-400'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeVideo ? (
        <VideoWatchView
          item={activeVideo}
          serverMode={serverMode}
          sourceDir={directories.find((d) => d.id === activeVideo.directoryId)}
          queue={videoQueue}
          playlists={playlists}
          autoResume={settings.autoResumeVideo}
          initialVolume={settings.defaultVolume}
          reloadToken={reloadToken}
          onBack={() => setActiveVideo(null)}
          onSelectMedia={(next) => void handlePlayItem(next, videoQueue)}
          onSaveProgress={handleSaveProgress}
          onToggleFavorite={handleToggleFavorite}
          onEditMetadata={(item) => setEditingItem(item)}
          onAddToPlaylist={(plId, itemId) => void handleAddToPlaylist(plId, itemId)}
          onAuthorizeSource={(item) => void handleAuthorizeItemSource(item)}
        />
      ) : (
        <main className="flex-1 overflow-y-auto px-4 py-5 md:px-8 space-y-6">
          {statusBanner && (
            <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs text-zinc-300 flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-red-500" />
              {statusBanner}
            </div>
          )}

          {loadingDb ? (
            <div className="flex h-64 items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin text-red-500" />
              Loading library...
            </div>
          ) : media.length === 0 ? (
            <div className="mx-auto mt-16 max-w-md rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-10 text-center space-y-4">
              <h2 className="text-lg font-semibold text-white">
                Add your local media
              </h2>
              <p className="text-xs leading-relaxed text-zinc-400">
                {serverMode
                  ? 'Select any folder on your device. Directories stay permanently mounted across reloads with instant streaming.'
                  : 'Import a video or music folder from your device to organize into shows, albums, and folders.'}
              </p>
              <div className="flex justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => void handleImportFolder()}
                  className="flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-500 transition"
                >
                  <FolderPlus className="h-4 w-4" />
                  Import Folder
                </button>
                {!serverMode && (
                  <button
                    type="button"
                    onClick={() => filesInputRef.current?.click()}
                    className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-5 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10 transition"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    Pick Files
                  </button>
                )}
              </div>
            </div>
          ) : activeSeries ? (
            <SeriesDetailView
              series={activeSeries}
              onBack={() => setSelectedSeriesName(null)}
              onPlay={(ep, q) => void handlePlayItem(ep, q)}
              onToggleFavorite={handleToggleFavorite}
              onEditMetadata={(item) => setEditingItem(item)}
              onFetchBatch={(items) => void handleFetchOnlineBatch(items)}
            />
          ) : activeAlbum ? (
            <AlbumDetailView
              album={activeAlbum}
              currentPlayingId={currentMusic?.id}
              onBack={() => setSelectedAlbumKey(null)}
              onPlay={(track, q) => void handlePlayItem(track, q)}
              onToggleFavorite={handleToggleFavorite}
              onEditMetadata={(item) => setEditingItem(item)}
              onFetchBatch={(items) => void handleFetchOnlineBatch(items)}
            />
          ) : searchQuery.trim() ? (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-zinc-300">
                Results for "{searchQuery.trim()}" ({filteredMedia.length})
              </h2>
              {filteredMedia.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-xs text-zinc-500">
                  No matching media.
                </div>
              ) : (
                <MediaCards
                  items={filteredMedia}
                  viewMode={viewMode}
                  currentPlayingId={currentMusic?.id}
                  onPlay={(item) => void handlePlayItem(item, filteredMedia)}
                  onToggleFavorite={handleToggleFavorite}
                  onEditMetadata={(item) => setEditingItem(item)}
                />
              )}
            </div>
          ) : activeView === 'home' ? (
            <OrganizedHome
              media={media}
              directories={directories}
              currentPlayingId={currentMusic?.id}
              onPlay={(item, q) => void handlePlayItem(item, q)}
              onOpenSeries={(name) => setSelectedSeriesName(name)}
              onOpenAlbum={(key) => setSelectedAlbumKey(key)}
              onOpenFolderView={() => selectTab('folders')}
              onToggleFavorite={handleToggleFavorite}
              onEditMetadata={(item) => setEditingItem(item)}
            />
          ) : activeView === 'folders' ? (
            <FolderBrowser
              items={filteredMedia}
              directories={directories}
              directoryPermissions={directoryPermissions}
              serverMode={serverMode}
              viewMode={viewMode}
              currentPlayingId={currentMusic?.id}
              onPlay={(item) => void handlePlayItem(item, filteredMedia)}
              onPlayQueue={(list) => {
                if (list[0]) void handlePlayItem(list[0], list);
              }}
              onToggleFavorite={handleToggleFavorite}
              onEditMetadata={(item) => setEditingItem(item)}
              onFetchBatch={(list) => void handleFetchOnlineBatch(list)}
              onRescanDirectory={(d) => void handleRescanDirectory(d)}
              onRemoveDirectory={(id) => void handleRemoveDirectory(id)}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-semibold text-white capitalize">
                    {activeView}
                  </h2>

                  {activeView === 'videos' && (
                    <div className="flex rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setVideoSubTab('organized')}
                        className={`rounded-full px-3 py-1 transition ${
                          videoSubTab === 'organized'
                            ? 'bg-white text-black font-medium'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Shows & Movies
                      </button>
                      <button
                        type="button"
                        onClick={() => setVideoSubTab('all')}
                        className={`rounded-full px-3 py-1 transition ${
                          videoSubTab === 'all'
                            ? 'bg-white text-black font-medium'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        All Files
                      </button>
                    </div>
                  )}

                  {activeView === 'music' && (
                    <div className="flex rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs">
                      {(['albums', 'artists', 'all'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setMusicSubTab(tab)}
                          className={`rounded-full px-3 py-1 capitalize transition ${
                            musicSubTab === tab
                              ? 'bg-white text-black font-medium'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {tab === 'all' ? 'All Tracks' : tab}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={`${sortField}:${sortOrder}`}
                    onChange={(e) => {
                      const [f, o] = e.target.value.split(':');
                      if (f) setSortField(f as SortField);
                      if (o) setSortOrder(o as SortOrder);
                    }}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none"
                  >
                    <option value="addedAt:desc" className="bg-zinc-900">Recently Added</option>
                    <option value="title:asc" className="bg-zinc-900">Title (A–Z)</option>
                    <option value="year:desc" className="bg-zinc-900">Newest Year</option>
                    <option value="duration:desc" className="bg-zinc-900">Longest</option>
                    <option value="size:desc" className="bg-zinc-900">Largest Size</option>
                  </select>

                  <div className="flex rounded-lg border border-white/10 bg-white/[0.04] p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      className={`rounded p-1.5 ${
                        viewMode === 'grid'
                          ? 'bg-white/15 text-white'
                          : 'text-zinc-400'
                      }`}
                    >
                      <Grid2x2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      className={`rounded p-1.5 ${
                        viewMode === 'list'
                          ? 'bg-white/15 text-white'
                          : 'text-zinc-400'
                      }`}
                    >
                      <List className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {missingMetaTargets.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleFetchOnlineBatch(missingMetaTargets.slice(0, 20))
                      }
                      className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-red-400" />
                      Fetch Metadata
                    </button>
                  )}
                </div>
              </div>

              {activeView === 'playlists' && (
                <div className="flex flex-wrap items-center gap-2">
                  {playlists.map((pl) => (
                    <div
                      key={pl.id}
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition ${
                        activePlaylistId === pl.id
                          ? 'border-white bg-white text-black font-medium'
                          : 'border-white/10 bg-white/[0.04] text-zinc-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActivePlaylistId(pl.id)}
                      >
                        {pl.name} ({pl.itemIds.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (serverMode) void deleteServerPlaylist(pl.id);
                          else void deletePlaylist(pl.id);
                          setPlaylists((prev) => prev.filter((p) => p.id !== pl.id));
                          if (activePlaylistId === pl.id) setActivePlaylistId(null);
                        }}
                        className="opacity-60 hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (newPlaylistName.trim()) {
                        void handleCreatePlaylist(newPlaylistName.trim());
                        setNewPlaylistName('');
                      }
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={newPlaylistName}
                      onChange={(e) => setNewPlaylistName(e.target.value)}
                      placeholder="New playlist..."
                      className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-white focus:border-white/25 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-full bg-white/10 p-1.5 text-zinc-200 hover:bg-white/20"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              )}

              {activeView === 'videos' && videoSubTab === 'organized' ? (
                <div className="space-y-8">
                  {allSeries.length > 0 && (
                    <section className="space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        TV Shows
                      </h3>
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {allSeries.map((ser) => (
                          <button
                            key={ser.name}
                            type="button"
                            onClick={() => setSelectedSeriesName(ser.name)}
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
                            <div>
                              <p className="truncate text-sm font-medium text-zinc-100">
                                {ser.name}
                              </p>
                              <p className="text-xs text-zinc-400">
                                {ser.episodes.length} episodes
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {filteredMedia.filter((m) => !m.seriesName).length > 0 && (
                    <section className="space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Movies & Videos
                      </h3>
                      <MediaCards
                        items={filteredMedia.filter((m) => !m.seriesName)}
                        viewMode={viewMode}
                        onPlay={(item) => void handlePlayItem(item, filteredMedia)}
                        onToggleFavorite={handleToggleFavorite}
                        onEditMetadata={(item) => setEditingItem(item)}
                      />
                    </section>
                  )}
                </div>
              ) : activeView === 'music' && musicSubTab === 'albums' ? (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {allAlbums.map((alb) => (
                    <button
                      key={alb.key}
                      type="button"
                      onClick={() => setSelectedAlbumKey(alb.key)}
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
                      <div>
                        <p className="truncate text-sm font-medium text-zinc-100">
                          {alb.album}
                        </p>
                        <p className="truncate text-xs text-zinc-400">
                          {alb.artist} • {alb.tracks.length} tracks
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              ) : activeView === 'music' && musicSubTab === 'artists' ? (
                <ArtistsGrid
                  items={filteredMedia}
                  onPlay={(item, q) => void handlePlayItem(item, q)}
                />
              ) : filteredMedia.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-xs text-zinc-500">
                  No matching media.
                </div>
              ) : (
                <MediaCards
                  items={filteredMedia}
                  viewMode={viewMode}
                  currentPlayingId={currentMusic?.id}
                  onPlay={(item) => void handlePlayItem(item, filteredMedia)}
                  onToggleFavorite={handleToggleFavorite}
                  onEditMetadata={(item) => setEditingItem(item)}
                />
              )}
            </>
          )}
        </main>
      )}

      <MusicBar
        currentTrack={currentMusic}
        streamUrl={musicStreamUrl}
        playSignal={musicPlaySignal}
        pausedByVideo={Boolean(activeVideo)}
        queue={musicQueue}
        volume={musicVolume}
        muted={musicMuted}
        shuffle={musicShuffle}
        repeatMode={musicRepeat}
        needsAuth={Boolean(
          !serverMode && currentMusic && !hasPlayableSource(currentMusic.id)
        )}
        onEnded={playNextMusic}
        onPrev={() => playPrevMusic()}
        onNext={playNextMusic}
        onVolumeChange={(v) => {
          setMusicVolume(v);
          setMusicMuted(false);
        }}
        onToggleMute={() => setMusicMuted((m) => !m)}
        onCycleRepeat={() =>
          setMusicRepeat((r) =>
            r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'
          )
        }
        onToggleShuffle={() => setMusicShuffle((s) => !s)}
        onToggleFavorite={handleToggleFavorite}
        onSelectTrack={(track) => void playMusicTrack(track, musicQueue)}
        onRemoveFromQueue={(id) =>
          setMusicQueue((prev) => prev.filter((t) => t.id !== id))
        }
        onAuthorizeSource={(item) => void handleAuthorizeItemSource(item)}
      />

      {showFolderPicker && (
        <FolderPickerModal
          onClose={() => setShowFolderPicker(false)}
          onSelectFolder={(path) => void handleServerImport(path)}
        />
      )}

      {editingItem && (
        <MetadataEditorModal
          item={editingItem}
          settings={settings}
          onClose={() => setEditingItem(null)}
          onSave={(updated) => {
            if (serverMode) void patchServerMedia(updated.id, updated);
            else void saveMediaItem(updated);
            setMedia((prev) =>
              prev.map((m) => (m.id === updated.id ? updated : m))
            );
            if (activeVideo?.id === updated.id) setActiveVideo(updated);
            if (currentMusic?.id === updated.id) setCurrentMusic(updated);
            setEditingItem(null);
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={(s) => {
            setSettings(s);
            if (serverMode) void saveServerSettings(s);
            else void saveSettings(s);
          }}
          onClearLibrary={() => {
            if (serverMode) void clearServerLibrary();
            else void clearAllData();
            setDirectories([]);
            setMedia([]);
            setPlaylists([]);
            setCurrentMusic(null);
            setMusicQueue([]);
            setActiveVideo(null);
            setShowSettings(false);
          }}
        />
      )}

      {isDraggingOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm border-4 border-dashed border-red-600">
          <div className="rounded-2xl bg-[#141418] px-8 py-6 text-center shadow-2xl border border-white/15 space-y-2">
            <UploadCloud className="mx-auto h-10 w-10 text-red-500" />
            <p className="text-sm font-semibold text-white">
              Drop video or audio files to import
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
