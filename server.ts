import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseFile } from 'music-metadata';
import { parseMediaFilename } from './src/services/filenameParser';
import type {
  DirectorySource,
  MediaItem,
  MediaKind,
  PlayerSettings,
  Playlist,
  SubtitleTrackRef,
} from './src/types/media';
import { srtToVtt, stableId, stripExtension } from './src/utils/format';
import {
  COVER_BASENAMES,
  DEFAULT_SETTINGS,
  IMAGE_EXTENSIONS,
  SUBTITLE_EXTENSIONS,
  classifyMediaExtension,
} from './src/utils/mediaConstants';

const API_PORT = Number(process.env.MPW_PORT ?? 3001);
const DATA_DIR = process.env.MPW_DATA_DIR ?? join(homedir(), '.mpw');
const THUMBS_DIR = join(DATA_DIR, 'thumbs');
const DB_FILE = join(DATA_DIR, 'library.json');
const DIST_DIR = resolve(process.cwd(), 'dist');

const BROWSER_NATIVE_CONTAINERS = new Set(['mp4', 'm4v', 'webm', 'mov', 'ogg']);
const BROWSER_NATIVE_AUDIO = new Set([
  'aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_f32le',
]);
const FFMPEG_COPY_VIDEO = new Set(['h264', 'hevc', 'vp9', 'av1']);

const MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  ogv: 'video/ogg',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  flv: 'video/x-flv',
  '3gp': 'video/3gpp',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wma: 'audio/x-ms-wma',
  aiff: 'audio/aiff',
};

interface StoredDirectory extends DirectorySource {
  path: string;
}

interface StoredSubtitleRef extends SubtitleTrackRef {
  filePath: string;
}

interface StoredMediaItem extends MediaItem {
  filePath: string;
  subtitles: StoredSubtitleRef[];
}

interface LibraryStore {
  directories: StoredDirectory[];
  media: StoredMediaItem[];
  playlists: Playlist[];
  settings: PlayerSettings;
}

mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(THUMBS_DIR, { recursive: true });

function loadStore(): LibraryStore {
  if (!existsSync(DB_FILE)) {
    return {
      directories: [],
      media: [],
      playlists: [],
      settings: { ...DEFAULT_SETTINGS },
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(DB_FILE, 'utf8')) as Partial<LibraryStore>;
    return {
      directories: parsed.directories ?? [],
      media: parsed.media ?? [],
      playlists: parsed.playlists ?? [],
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
    };
  } catch {
    return {
      directories: [],
      media: [],
      playlists: [],
      settings: { ...DEFAULT_SETTINGS },
    };
  }
}

const store: LibraryStore = loadStore();
const mediaById = new Map<string, StoredMediaItem>();
const subById = new Map<string, StoredSubtitleRef>();

function rebuildIndexes(): void {
  mediaById.clear();
  subById.clear();
  for (const item of store.media) {
    mediaById.set(item.id, item);
    for (const sub of item.subtitles) {
      subById.set(sub.id, sub);
    }
  }
}
rebuildIndexes();

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;

function schedulePersist(): void {
  dirty = true;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (!dirty) return;
    dirty = false;
    void Bun.write(DB_FILE, JSON.stringify(store));
  }, 400);
}

function flushStoreSync(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (dirty) {
    dirty = false;
    writeFileSync(DB_FILE, JSON.stringify(store), 'utf8');
  }
}

interface DiskEntry {
  absPath: string;
  relPath: string;
  folderRel: string;
  fileName: string;
  ext: string;
  size: number;
  mtimeMs: number;
}

function walkDirectory(rootPath: string, prefix = '', out: DiskEntry[] = []): DiskEntry[] {
  let entries;
  try {
    entries = readdirSync(rootPath, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    const absPath = join(rootPath, ent.name);
    const relPath = prefix ? `${prefix}/${ent.name}` : ent.name;

    if (ent.isDirectory()) {
      walkDirectory(absPath, relPath, out);
    } else if (ent.isFile()) {
      const ext = extname(ent.name).slice(1).toLowerCase();
      if (classifyMediaExtension(ext) || SUBTITLE_EXTENSIONS.has(ext) || IMAGE_EXTENSIONS.has(ext)) {
        try {
          const st = statSync(absPath);
          out.push({
            absPath,
            relPath,
            folderRel: prefix,
            fileName: ent.name,
            ext,
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        } catch {
          // skip unreadable file
        }
      }
    }
  }
  return out;
}

const ffmpegPath = Bun.which('ffmpeg');
const ffprobePath = Bun.which('ffprobe');
const zenityPath = Bun.which('zenity');
const kdialogPath = Bun.which('kdialog');

function computeNeedsStreamSeek(item: {
  kind: MediaKind;
  extension: string;
  audioCodec?: string;
}): boolean {
  if (item.kind !== 'video' || !ffmpegPath) return false;
  if (!BROWSER_NATIVE_CONTAINERS.has(item.extension)) return true;
  if (item.audioCodec && !BROWSER_NATIVE_AUDIO.has(item.audioCodec)) return true;
  return false;
}

async function probeVideoStreams(filePath: string): Promise<{
  duration?: number;
  width?: number;
  height?: number;
  codec?: string;
  audioCodec?: string;
}> {
  if (!ffprobePath) return {};
  try {
    const proc = Bun.spawn(
      [
        ffprobePath,
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { stdout: 'pipe', stderr: 'ignore' }
    );
    const text = await new Response(proc.stdout).text();
    await proc.exited;
    const data = JSON.parse(text) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
      }>;
    };
    const durationNum = data.format?.duration ? Number(data.format.duration) : undefined;
    const vStream = data.streams?.find((s) => s.codec_type === 'video');
    const aStream = data.streams?.find((s) => s.codec_type === 'audio');
    return {
      duration: durationNum && Number.isFinite(durationNum) ? durationNum : undefined,
      width: vStream?.width,
      height: vStream?.height,
      codec: vStream?.codec_name?.toLowerCase(),
      audioCodec: aStream?.codec_name?.toLowerCase(),
    };
  } catch {
    return {};
  }
}

// Limit concurrent on-demand ffmpeg thumbnail spawns to avoid CPU spikes while scrolling
let activeThumbJobs = 0;
const thumbQueue: Array<() => void> = [];
const inflightThumbs = new Map<string, Promise<boolean>>();

async function withThumbSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeThumbJobs >= 3) {
    await new Promise<void>((res) => thumbQueue.push(res));
  }
  activeThumbJobs++;
  try {
    return await fn();
  } finally {
    activeThumbJobs--;
    const next = thumbQueue.shift();
    if (next) next();
  }
}

function ensureVideoThumbOnDemand(item: StoredMediaItem): Promise<boolean> {
  const thumbFile = join(THUMBS_DIR, `${item.id}.jpg`);
  if (existsSync(thumbFile)) return Promise.resolve(true);
  if (!ffmpegPath || item.kind !== 'video' || !existsSync(item.filePath)) {
    return Promise.resolve(false);
  }
  const existing = inflightThumbs.get(item.id);
  if (existing) return existing;

  const job = withThumbSlot(async () => {
    if (existsSync(thumbFile)) return true;
    try {
      const seekSec =
        item.duration && item.duration > 30 ? Math.min(25, Math.floor(item.duration * 0.12)) : 2;
      const proc = Bun.spawn(
        [
          ffmpegPath,
          '-y',
          '-ss', String(seekSec),
          '-i', item.filePath,
          '-frames:v', '1',
          '-vf', 'scale=480:-2',
          '-q:v', '5',
          thumbFile,
        ],
        { stdout: 'ignore', stderr: 'ignore' }
      );
      const code = await proc.exited;
      return code === 0 && existsSync(thumbFile);
    } catch {
      return false;
    } finally {
      inflightThumbs.delete(item.id);
    }
  });

  inflightThumbs.set(item.id, job);
  return job;
}

async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      if (current !== undefined) await worker(current);
    }
  });
  await Promise.all(runners);
}

async function scanDirectoryOnDisk(absDirPath: string): Promise<{
  directory: StoredDirectory;
  items: StoredMediaItem[];
}> {
  const normalizedPath = resolve(absDirPath);
  const rootName = basename(normalizedPath) || normalizedPath;
  const dirId = stableId(`disk::${normalizedPath}`);

  const diskEntries = walkDirectory(normalizedPath);
  const mediaEntries: DiskEntry[] = [];
  const subEntries: DiskEntry[] = [];
  const folderCovers = new Map<string, string>();

  for (const entry of diskEntries) {
    if (classifyMediaExtension(entry.ext)) {
      mediaEntries.push(entry);
    } else if (SUBTITLE_EXTENSIONS.has(entry.ext)) {
      subEntries.push(entry);
    } else if (IMAGE_EXTENSIONS.has(entry.ext)) {
      const base = stripExtension(entry.fileName).toLowerCase();
      if (COVER_BASENAMES.has(base) && !folderCovers.has(entry.folderRel)) {
        folderCovers.set(entry.folderRel, entry.absPath);
      }
    }
  }

  const subsByFolder = new Map<string, { ref: StoredSubtitleRef; base: string }[]>();
  for (const sub of subEntries) {
    const subId = stableId(`${dirId}::sub::${sub.relPath}`);
    const list = subsByFolder.get(sub.folderRel) ?? [];
    list.push({
      ref: {
        id: subId,
        label: stripExtension(sub.fileName),
        relativePath: sub.relPath,
        directoryId: dirId,
        ext: sub.ext,
        filePath: sub.absPath,
      },
      base: stripExtension(sub.fileName).toLowerCase(),
    });
    subsByFolder.set(sub.folderRel, list);
  }

  const now = Date.now();
  const items: StoredMediaItem[] = new Array(mediaEntries.length);

  await runPool(
    mediaEntries.map((entry, idx) => ({ entry, idx })),
    6,
    async ({ entry, idx }) => {
      const kind = classifyMediaExtension(entry.ext);
      if (!kind) return;
      const id = stableId(`${dirId}::${entry.relPath}`);
      const prev = mediaById.get(id);
      const parsed = parseMediaFilename(entry.fileName, entry.relPath, kind);
      const mediaBase = stripExtension(entry.fileName).toLowerCase();

      const folderSubs = subsByFolder.get(entry.folderRel) ?? [];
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

      const displayFolder = entry.folderRel ? `${rootName}/${entry.folderRel}` : rootName;

      if (prev) {
        let updatedPrev: StoredMediaItem = {
          ...prev,
          filePath: entry.absPath,
          folderPath: displayFolder,
          size: entry.size,
          lastModified: entry.mtimeMs,
          subtitles: matchedSubs.length > 0 ? matchedSubs : prev.subtitles,
        };
        if (kind === 'video' && (!updatedPrev.audioCodec || !updatedPrev.duration)) {
          const probe = await probeVideoStreams(entry.absPath);
          updatedPrev = {
            ...updatedPrev,
            duration: probe.duration ?? updatedPrev.duration,
            width: probe.width ?? updatedPrev.width,
            height: probe.height ?? updatedPrev.height,
            codec: probe.codec ?? updatedPrev.codec,
            audioCodec: probe.audioCodec ?? updatedPrev.audioCodec,
            needsStreamSeek: computeNeedsStreamSeek({
              kind,
              extension: entry.ext,
              audioCodec: probe.audioCodec ?? updatedPrev.audioCodec,
            }),
          };
        }
        items[idx] = updatedPrev;
        return;
      }

      let item: StoredMediaItem = {
        id,
        directoryId: dirId,
        filePath: entry.absPath,
        relativePath: entry.relPath,
        folderPath: displayFolder,
        fileName: entry.fileName,
        extension: entry.ext,
        kind,
        size: entry.size,
        lastModified: entry.mtimeMs,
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
      };

      if (kind === 'music') {
        try {
          const meta = await parseFile(entry.absPath, { duration: true });
          const { common, format } = meta;
          let posterUrl: string | undefined;
          const pic = common.picture?.[0];
          if (pic?.data) {
            writeFileSync(join(THUMBS_DIR, `${id}.jpg`), pic.data);
            posterUrl = `/api/thumb/${id}`;
          } else if (folderCovers.has(entry.folderRel)) {
            writeFileSync(
              join(THUMBS_DIR, `${id}.jpg`),
              readFileSync(folderCovers.get(entry.folderRel)!)
            );
            posterUrl = `/api/thumb/${id}`;
          }

          item = {
            ...item,
            title: common.title?.trim() || item.title,
            artist: common.artist?.trim() || common.artists?.join(', ') || item.artist,
            album: common.album?.trim() || item.album,
            albumArtist: common.albumArtist?.trim() || item.albumArtist,
            trackNumber: common.trackNumber ?? item.trackNumber,
            discNumber: common.discNumber ?? item.discNumber,
            year: common.year ?? item.year,
            genre: common.genres?.[0]?.trim() || item.genre,
            duration: format.duration ?? item.duration,
            bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : item.bitrate,
            sampleRate: format.sampleRate ?? item.sampleRate,
            channels: format.numberOfChannels ?? item.channels,
            codec: format.codec ?? format.container ?? item.codec,
            posterUrl: posterUrl ?? item.posterUrl,
            metadataSource: common.title || common.artist ? 'local' : item.metadataSource,
          };
        } catch {
          // keep filename-parsed metadata
        }
      } else {
        const probe = await probeVideoStreams(entry.absPath);
        item = {
          ...item,
          duration: probe.duration ?? item.duration,
          width: probe.width ?? item.width,
          height: probe.height ?? item.height,
          codec: probe.codec ?? item.codec,
          audioCodec: probe.audioCodec,
          needsStreamSeek: computeNeedsStreamSeek({
            kind,
            extension: entry.ext,
            audioCodec: probe.audioCodec,
          }),
          // Thumbnails generate lazily on viewport load via /api/thumb/:id
          posterUrl: ffmpegPath ? `/api/thumb/${id}` : item.posterUrl,
          metadataSource: probe.duration ? 'local' : item.metadataSource,
        };
      }

      items[idx] = item;
    }
  );

  const compacted = items.filter(Boolean);
  const prevDir = store.directories.find((d) => d.id === dirId);
  const directory: StoredDirectory = {
    id: dirId,
    name: rootName,
    path: normalizedPath,
    addedAt: prevDir?.addedAt ?? now,
    lastScannedAt: now,
    itemCount: compacted.length,
    sessionOnly: false,
  };

  store.directories = [
    directory,
    ...store.directories.filter((d) => d.id !== dirId),
  ];
  store.media = [...compacted, ...store.media.filter((m) => m.directoryId !== dirId)];
  rebuildIndexes();
  schedulePersist();

  return { directory, items: compacted };
}

async function openNativeSystemDirectoryPicker(): Promise<{
  supported: boolean;
  cancelled?: boolean;
  path?: string;
}> {
  if (process.platform === 'linux') {
    if (zenityPath) {
      const proc = Bun.spawn(
        [
          zenityPath,
          '--file-selection',
          '--directory',
          '--title=Select Media Directory — mpw',
        ],
        { stdout: 'pipe', stderr: 'ignore' }
      );
      const out = (await new Response(proc.stdout).text()).trim();
      const code = await proc.exited;
      if (code === 0 && out) return { supported: true, path: out };
      return { supported: true, cancelled: true };
    }
    if (kdialogPath) {
      const proc = Bun.spawn(
        [kdialogPath, '--getexistingdirectory', homedir()],
        { stdout: 'pipe', stderr: 'ignore' }
      );
      const out = (await new Response(proc.stdout).text()).trim();
      const code = await proc.exited;
      if (code === 0 && out) return { supported: true, path: out };
      return { supported: true, cancelled: true };
    }
    return { supported: false };
  }

  if (process.platform === 'darwin') {
    const proc = Bun.spawn(
      [
        'osascript',
        '-e',
        'POSIX path of (choose folder with prompt "Select Media Directory")',
      ],
      { stdout: 'pipe', stderr: 'ignore' }
    );
    const out = (await new Response(proc.stdout).text()).trim();
    const code = await proc.exited;
    if (code === 0 && out) return { supported: true, path: out };
    return { supported: true, cancelled: true };
  }

  return { supported: false };
}

function stripServerFields(item: StoredMediaItem): MediaItem {
  const { filePath: _fp, subtitles, ...rest } = item;
  return {
    ...rest,
    needsStreamSeek: computeNeedsStreamSeek(item),
    subtitles: subtitles.map(({ filePath: _sfp, ...s }) => s),
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function streamFileRange(req: Request, filePath: string, ext: string): Response {
  if (!existsSync(filePath)) {
    return new Response('File not found on disk', { status: 404 });
  }
  const file = Bun.file(filePath);
  const size = file.size;
  const contentType = MIME_MAP[ext] ?? 'application/octet-stream';
  const rangeHeader = req.headers.get('range');

  if (!rangeHeader) {
    return new Response(file, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(size),
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
  if (!match) return new Response('Invalid Range', { status: 416 });

  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${size}` },
    });
  }

  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

function streamTranscodedMp4(item: StoredMediaItem, startSec: number): Response {
  if (!ffmpegPath || !existsSync(item.filePath)) {
    return new Response('Stream unavailable', { status: 404 });
  }

  const canCopyVideo = !item.codec || FFMPEG_COPY_VIDEO.has(item.codec);
  const args = [
    '-hide_banner',
    '-loglevel', 'error',
    ...(startSec > 0 ? ['-ss', String(startSec)] : []),
    '-i', item.filePath,
    '-map', '0:v:0',
    '-map', '0:a:0?',
    ...(canCopyVideo
      ? ['-c:v', 'copy']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22']),
    '-c:a', 'aac',
    '-ac', '2',
    '-b:a', '192k',
    '-f', 'mp4',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1',
  ];

  const proc = Bun.spawn([ffmpegPath, ...args], {
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = proc.stdout.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) controller.enqueue(value);
        }
        controller.close();
      } catch {
        controller.close();
      }
    },
    cancel() {
      try {
        proc.kill();
      } catch {
        // ignore
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-store',
    },
  });
}

Bun.serve({
  port: API_PORT,
  hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === '/api/health' && req.method === 'GET') {
      return jsonResponse({
        ok: true,
        mode: 'bun-local',
        homeDir: homedir(),
        hasFfmpeg: Boolean(ffmpegPath),
        hasNativePicker: Boolean(zenityPath || kdialogPath || process.platform === 'darwin'),
      });
    }

    if (path === '/api/pick-directory' && req.method === 'POST') {
      const picked = await openNativeSystemDirectoryPicker();
      if (!picked.supported) return jsonResponse({ supported: false });
      if (picked.cancelled || !picked.path) {
        return jsonResponse({ supported: true, cancelled: true });
      }
      const result = await scanDirectoryOnDisk(picked.path);
      return jsonResponse({
        supported: true,
        cancelled: false,
        directory: result.directory,
        items: result.items.map(stripServerFields),
      });
    }

    if (path === '/api/fs/list' && req.method === 'GET') {
      const requested = url.searchParams.get('path') || homedir();
      const targetPath = resolve(requested);
      if (!existsSync(targetPath)) {
        return jsonResponse({ error: 'Directory does not exist' }, 404);
      }
      try {
        const entries = readdirSync(targetPath, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
          .map((d) => ({
            name: d.name,
            path: join(targetPath, d.name),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));

        return jsonResponse({
          currentPath: targetPath,
          parentPath: dirname(targetPath) !== targetPath ? dirname(targetPath) : null,
          directories: entries,
          bookmarks: [
            { name: 'Home', path: homedir() },
            { name: 'Videos', path: join(homedir(), 'Videos') },
            { name: 'Music', path: join(homedir(), 'Music') },
            { name: 'Downloads', path: join(homedir(), 'Downloads') },
          ].filter((b) => existsSync(b.path)),
        });
      } catch {
        return jsonResponse({ error: 'Cannot read directory' }, 403);
      }
    }

    if (path === '/api/library' && req.method === 'GET') {
      return jsonResponse({
        directories: store.directories,
        media: store.media.map(stripServerFields),
        playlists: store.playlists,
        settings: store.settings,
      });
    }

    if (path === '/api/directories' && req.method === 'POST') {
      const body = (await req.json()) as { path?: string };
      if (!body.path) return jsonResponse({ error: 'path is required' }, 400);
      const target = resolve(body.path);
      if (!existsSync(target)) {
        return jsonResponse({ error: `Folder not found: ${target}` }, 404);
      }
      const result = await scanDirectoryOnDisk(target);
      return jsonResponse({
        directory: result.directory,
        items: result.items.map(stripServerFields),
      });
    }

    if (path.startsWith('/api/directories/') && req.method === 'POST') {
      const dirId = path.split('/')[3];
      const dir = store.directories.find((d) => d.id === dirId);
      if (!dir) return jsonResponse({ error: 'Directory not found' }, 404);
      const result = await scanDirectoryOnDisk(dir.path);
      return jsonResponse({
        directory: result.directory,
        items: result.items.map(stripServerFields),
      });
    }

    if (path.startsWith('/api/directories/') && req.method === 'DELETE') {
      const dirId = path.split('/')[3];
      store.directories = store.directories.filter((d) => d.id !== dirId);
      store.media = store.media.filter((m) => m.directoryId !== dirId);
      rebuildIndexes();
      schedulePersist();
      return jsonResponse({ ok: true });
    }

    if (path === '/api/media/batch' && req.method === 'POST') {
      const body = (await req.json()) as { items?: MediaItem[] };
      const incoming = body.items ?? [];
      for (const patch of incoming) {
        const current = mediaById.get(patch.id);
        if (!current) continue;
        Object.assign(current, patch, {
          filePath: current.filePath,
          subtitles: current.subtitles,
        });
      }
      schedulePersist();
      return jsonResponse({ ok: true });
    }

    if (path.startsWith('/api/media/') && req.method === 'PATCH') {
      const id = path.split('/')[3] ?? '';
      const current = mediaById.get(id);
      if (!current) return jsonResponse({ error: 'Media item not found' }, 404);
      const patch = (await req.json()) as Partial<MediaItem>;
      Object.assign(current, patch, {
        filePath: current.filePath,
        subtitles: current.subtitles,
      });
      schedulePersist();
      return jsonResponse({ item: stripServerFields(current) });
    }

    if (path === '/api/playlists' && req.method === 'POST') {
      const pl = (await req.json()) as Playlist;
      store.playlists = [pl, ...store.playlists.filter((p) => p.id !== pl.id)];
      schedulePersist();
      return jsonResponse({ playlist: pl });
    }

    if (path.startsWith('/api/playlists/') && req.method === 'DELETE') {
      const id = path.split('/')[3];
      store.playlists = store.playlists.filter((p) => p.id !== id);
      schedulePersist();
      return jsonResponse({ ok: true });
    }

    if (path === '/api/settings' && req.method === 'PUT') {
      const next = (await req.json()) as PlayerSettings;
      store.settings = { ...DEFAULT_SETTINGS, ...next };
      schedulePersist();
      return jsonResponse({ settings: store.settings });
    }

    if (path === '/api/library/clear' && req.method === 'POST') {
      store.directories = [];
      store.media = [];
      store.playlists = [];
      rebuildIndexes();
      schedulePersist();
      return jsonResponse({ ok: true });
    }

    if (path.startsWith('/api/stream/') && req.method === 'GET') {
      const id = path.split('/')[3] ?? '';
      const item = mediaById.get(id);
      if (!item) return new Response('Media not found', { status: 404 });

      if (item.kind === 'video' && !item.audioCodec) {
        const probe = await probeVideoStreams(item.filePath);
        item.codec = probe.codec ?? item.codec;
        item.audioCodec = probe.audioCodec;
        item.duration = probe.duration ?? item.duration;
        item.width = probe.width ?? item.width;
        item.height = probe.height ?? item.height;
        item.needsStreamSeek = computeNeedsStreamSeek(item);
        schedulePersist();
      }

      if (computeNeedsStreamSeek(item)) {
        const startSec = Number(url.searchParams.get('t') || '0') || 0;
        return streamTranscodedMp4(item, startSec);
      }
      return streamFileRange(req, item.filePath, item.extension);
    }

    if (path.startsWith('/api/subtitle/') && req.method === 'GET') {
      const subId = path.split('/')[3] ?? '';
      const sub = subById.get(subId);
      if (!sub || !existsSync(sub.filePath)) {
        return new Response('Subtitle not found', { status: 404 });
      }
      const raw = readFileSync(sub.filePath, 'utf8');
      const vtt = sub.ext === 'srt' ? srtToVtt(raw) : raw;
      return new Response(vtt, {
        headers: { 'Content-Type': 'text/vtt; charset=utf-8' },
      });
    }

    if (path.startsWith('/api/thumb/') && req.method === 'GET') {
      const id = path.split('/')[3] ?? '';
      const thumbPath = join(THUMBS_DIR, `${id}.jpg`);
      if (!existsSync(thumbPath)) {
        const item = mediaById.get(id);
        if (!item) return new Response('Not found', { status: 404 });
        const generated = await ensureVideoThumbOnDemand(item);
        if (!generated) return new Response('Not found', { status: 404 });
      }
      return new Response(Bun.file(thumbPath), {
        headers: {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }

    if (existsSync(DIST_DIR)) {
      const staticPath = join(DIST_DIR, path === '/' ? 'index.html' : path);
      if (existsSync(staticPath) && statSync(staticPath).isFile()) {
        return new Response(Bun.file(staticPath));
      }
      const indexHtml = join(DIST_DIR, 'index.html');
      if (existsSync(indexHtml)) {
        return new Response(Bun.file(indexHtml));
      }
    }

    return new Response('mpw API server running', { status: 200 });
  },
});

console.log(`[mpw] local server listening on http://127.0.0.1:${API_PORT}`);

if (process.argv.includes('--dev')) {
  const viteProc = Bun.spawn(['bunx', 'vite'], {
    stdio: ['inherit', 'inherit', 'inherit'],
  });
  const shutdown = () => {
    flushStoreSync();
    viteProc.kill();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await viteProc.exited;
  flushStoreSync();
  process.exit(0);
} else {
  process.on('SIGINT', () => {
    flushStoreSync();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    flushStoreSync();
    process.exit(0);
  });
}
