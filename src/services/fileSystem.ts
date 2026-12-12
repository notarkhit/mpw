import type {
  DirectorySource,
  MediaItem,
  SubtitleTrackRef,
} from '../types/media';
import { getExtension, srtToVtt, stableId, stripExtension } from '../utils/format';
import {
  COVER_BASENAMES,
  IMAGE_EXTENSIONS,
  SUBTITLE_EXTENSIONS,
  classifyMediaExtension,
} from '../utils/mediaConstants';
import { parseMediaFilename } from './filenameParser';

export { srtToVtt };

type FileSourceRef = FileSystemFileHandle | File;

const mediaFileRegistry = new Map<string, FileSourceRef>();
const subtitleFileRegistry = new Map<string, FileSourceRef>();

export function supportsFileSystemAccess(): boolean {
  return (
    typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
  );
}

export function registerMediaSource(id: string, ref: FileSourceRef): void {
  mediaFileRegistry.set(id, ref);
}

export function hasPlayableSource(id: string): boolean {
  return mediaFileRegistry.has(id);
}

export async function resolvePlayableFile(item: MediaItem): Promise<File | null> {
  const ref = mediaFileRegistry.get(item.id);
  if (!ref) return null;
  if (ref instanceof File) return ref;
  try {
    return await ref.getFile();
  } catch {
    return null;
  }
}

export async function resolveSubtitleTrackUrl(
  sub: SubtitleTrackRef
): Promise<string | null> {
  const ref = subtitleFileRegistry.get(sub.id);
  if (!ref) return null;
  const file = ref instanceof File ? ref : await ref.getFile().catch(() => null);
  if (!file) return null;
  const raw = await file.text();
  const vttContent = sub.ext === 'srt' ? srtToVtt(raw) : raw;
  const blob = new Blob([vttContent], { type: 'text/vtt;charset=utf-8' });
  return URL.createObjectURL(blob);
}

export async function fileToThumbDataUrl(
  file: File,
  maxDim = 420
): Promise<string | undefined> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to load image'));
        el.src = url;
      });
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return undefined;
  }
}

interface ScannedEntry {
  relativePath: string;
  folderPath: string;
  fileName: string;
  ext: string;
  ref: FileSourceRef;
  fileMeta?: { size: number; lastModified: number };
}

export interface ScanResult {
  directory: DirectorySource;
  items: MediaItem[];
  folderArtMap: Map<string, FileSourceRef>;
}

function buildItemsFromEntries(
  directoryId: string,
  rootName: string,
  entries: ScannedEntry[],
  existingMap: Map<string, MediaItem>
): { items: MediaItem[]; folderArtMap: Map<string, FileSourceRef> } {
  const mediaEntries: ScannedEntry[] = [];
  const subtitleEntries: ScannedEntry[] = [];
  const folderArtMap = new Map<string, FileSourceRef>();

  for (const entry of entries) {
    if (classifyMediaExtension(entry.ext)) {
      mediaEntries.push(entry);
    } else if (SUBTITLE_EXTENSIONS.has(entry.ext)) {
      subtitleEntries.push(entry);
    } else if (IMAGE_EXTENSIONS.has(getExtension(entry.fileName))) {
      const baseLower = stripExtension(entry.fileName).toLowerCase();
      if (COVER_BASENAMES.has(baseLower) && !folderArtMap.has(entry.folderPath)) {
        folderArtMap.set(entry.folderPath, entry.ref);
      }
    }
  }

  const subsByFolder = new Map<string, { ref: SubtitleTrackRef; base: string }[]>();
  for (const sub of subtitleEntries) {
    const subId = stableId(`${directoryId}::sub::${sub.relativePath}`);
    subtitleFileRegistry.set(subId, sub.ref);
    const list = subsByFolder.get(sub.folderPath) ?? [];
    list.push({
      ref: {
        id: subId,
        label: stripExtension(sub.fileName),
        relativePath: sub.relativePath,
        directoryId,
        ext: sub.ext,
      },
      base: stripExtension(sub.fileName).toLowerCase(),
    });
    subsByFolder.set(sub.folderPath, list);
  }

  const now = Date.now();
  const items: MediaItem[] = [];

  for (const entry of mediaEntries) {
    const kind = classifyMediaExtension(entry.ext);
    if (!kind) continue;

    const id = stableId(`${directoryId}::${entry.relativePath}`);
    registerMediaSource(id, entry.ref);

    const prev = existingMap.get(id);
    const parsed = parseMediaFilename(entry.fileName, entry.relativePath, kind);
    const mediaBase = stripExtension(entry.fileName).toLowerCase();

    const folderSubs = subsByFolder.get(entry.folderPath) ?? [];
    const matchedSubs =
      kind === 'video'
        ? folderSubs
            .filter(
              (s) =>
                s.base === mediaBase ||
                s.base.startsWith(`${mediaBase}.`) ||
                s.base.startsWith(`${mediaBase} `) ||
                folderSubs.length <= 3
            )
            .map((s) => s.ref)
        : [];

    const displayFolder = entry.folderPath
      ? `${rootName}/${entry.folderPath}`
      : rootName;

    if (prev) {
      items.push({
        ...prev,
        folderPath: displayFolder,
        size: entry.fileMeta?.size ?? prev.size,
        lastModified: entry.fileMeta?.lastModified ?? prev.lastModified,
        subtitles: matchedSubs.length > 0 ? matchedSubs : prev.subtitles,
      });
    } else {
      items.push({
        id,
        directoryId,
        relativePath: entry.relativePath,
        folderPath: displayFolder,
        fileName: entry.fileName,
        extension: entry.ext,
        kind,
        size: entry.fileMeta?.size ?? 0,
        lastModified: entry.fileMeta?.lastModified ?? now,
        title: parsed.cleanTitle,
        cleanTitle: parsed.cleanTitle,
        artist: parsed.artist,
        album: parsed.album,
        trackNumber: parsed.trackNumber,
        year: parsed.year,
        seriesName: parsed.seriesName,
        season: parsed.season,
        episode: parsed.episode,
        technicalTags: parsed.technicalTags,
        subtitles: matchedSubs,
        metadataSource: 'filename',
        metadataFetched: false,
        playCount: 0,
        addedAt: now,
        favorite: false,
        tags: [],
      });
    }
  }

  return { items, folderArtMap };
}

export async function ensureDirectoryPermission(
  handle: FileSystemDirectoryHandle
): Promise<boolean> {
  if (!handle.queryPermission || !handle.requestPermission) return true;
  const current = await handle.queryPermission({ mode: 'read' });
  if (current === 'granted') return true;
  const requested = await handle.requestPermission({ mode: 'read' });
  return requested === 'granted';
}

export async function verifyDirectoryPermissionQuiet(
  handle: FileSystemDirectoryHandle
): Promise<boolean> {
  if (!handle.queryPermission) return true;
  const state = await handle.queryPermission({ mode: 'read' });
  return state === 'granted';
}

async function traverseDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  prefix: string,
  out: ScannedEntry[],
  directoryId: string,
  existingMap: Map<string, MediaItem>
): Promise<void> {
  for await (const [name, entry] of dirHandle.entries()) {
    if (name.startsWith('.')) continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (entry.kind === 'directory') {
      await traverseDirectoryHandle(
        entry as FileSystemDirectoryHandle,
        rel,
        out,
        directoryId,
        existingMap
      );
    } else if (entry.kind === 'file') {
      const ext = getExtension(name);
      if (
        classifyMediaExtension(ext) ||
        SUBTITLE_EXTENSIONS.has(ext) ||
        IMAGE_EXTENSIONS.has(ext)
      ) {
        const fileHandle = entry as FileSystemFileHandle;
        const id = stableId(`${directoryId}::${rel}`);
        const alreadyIndexed = existingMap.has(id);
        // Only stat file metadata for newly discovered files
        const file = alreadyIndexed ? null : await fileHandle.getFile();
        out.push({
          relativePath: rel,
          folderPath: prefix,
          fileName: name,
          ext,
          ref: fileHandle,
          fileMeta: file
            ? { size: file.size, lastModified: file.lastModified }
            : undefined,
        });
      }
    }
  }
}

export async function scanDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  existingItems: MediaItem[] = [],
  existingDirId?: string
): Promise<ScanResult> {
  const dirId = existingDirId ?? stableId(`dir::${dirHandle.name}`);
  const existingMap = new Map(existingItems.map((item) => [item.id, item]));
  const entries: ScannedEntry[] = [];
  await traverseDirectoryHandle(dirHandle, '', entries, dirId, existingMap);

  const { items, folderArtMap } = buildItemsFromEntries(
    dirId,
    dirHandle.name,
    entries,
    existingMap
  );

  return {
    directory: {
      id: dirId,
      name: dirHandle.name,
      handle: dirHandle,
      addedAt: Date.now(),
      lastScannedAt: Date.now(),
      itemCount: items.length,
      sessionOnly: false,
    },
    items,
    folderArtMap,
  };
}

export function scanFileList(
  files: FileList | File[],
  existingItems: MediaItem[] = [],
  existingDirs: DirectorySource[] = [],
  label?: string
): ScanResult {
  const fileArray = Array.from(files);
  const firstRel = (fileArray[0] as File & { webkitRelativePath?: string })
    ?.webkitRelativePath;
  const rootName =
    label ||
    (firstRel && firstRel.includes('/')
      ? firstRel.split('/')[0] || 'Imported Files'
      : 'Imported Files');

  // Reuse matching directory ID so re-importing preserves metadata & play progress
  const matchedDir = existingDirs.find((d) => d.name === rootName);
  const dirId = matchedDir?.id ?? stableId(`files::${rootName}`);
  const entries: ScannedEntry[] = [];

  for (const file of fileArray) {
    const ext = getExtension(file.name);
    if (
      !classifyMediaExtension(ext) &&
      !SUBTITLE_EXTENSIONS.has(ext) &&
      !IMAGE_EXTENSIONS.has(ext)
    ) {
      continue;
    }

    const webkitRel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    const parts = webkitRel.split('/').filter(Boolean);
    const relWithoutRoot =
      parts.length > 1 && parts[0] === rootName
        ? parts.slice(1).join('/')
        : webkitRel;
    const folderParts = relWithoutRoot.split('/');
    folderParts.pop();

    entries.push({
      relativePath: relWithoutRoot,
      folderPath: folderParts.join('/'),
      fileName: file.name,
      ext,
      ref: file,
      fileMeta: { size: file.size, lastModified: file.lastModified },
    });
  }

  const existingMap = new Map(existingItems.map((item) => [item.id, item]));
  const { items, folderArtMap } = buildItemsFromEntries(
    dirId,
    rootName,
    entries,
    existingMap
  );

  return {
    directory: {
      id: dirId,
      name: rootName,
      addedAt: matchedDir?.addedAt ?? Date.now(),
      lastScannedAt: Date.now(),
      itemCount: items.length,
      sessionOnly: true,
    },
    items,
    folderArtMap,
  };
}

export async function pickDirectoryAndScan(
  existingItems: MediaItem[] = [],
  existingDirs: DirectorySource[] = []
): Promise<ScanResult | null> {
  if (!window.showDirectoryPicker) return null;
  const dirHandle = await window.showDirectoryPicker({ mode: 'read' });

  let matchedDirId: string | undefined;
  for (const dir of existingDirs) {
    if (
      dir.handle?.isSameEntry &&
      (await dir.handle.isSameEntry(dirHandle).catch(() => false))
    ) {
      matchedDirId = dir.id;
      break;
    }
  }
  if (!matchedDirId) {
    matchedDirId = existingDirs.find((d) => d.name === dirHandle.name)?.id;
  }

  return scanDirectoryHandle(dirHandle, existingItems, matchedDirId);
}
