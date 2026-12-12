import { parseBlob } from 'music-metadata';
import type { MediaItem } from '../types/media';
import { fileToThumbDataUrl, resolvePlayableFile } from './fileSystem';

async function pictureToDataUrl(
  data: Uint8Array,
  mimeType: string,
  maxDim = 400
): Promise<string | undefined> {
  try {
    const safeBytes = new Uint8Array(data);
    const blob = new Blob([safeBytes], { type: mimeType || 'image/jpeg' });
    const file = new File([blob], 'cover.jpg', { type: blob.type });
    return await fileToThumbDataUrl(file, maxDim);
  } catch {
    return undefined;
  }
}

export async function extractVideoInfoAndThumbnail(
  file: File
): Promise<{
  duration?: number;
  width?: number;
  height?: number;
  posterUrl?: string;
}> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Video metadata timeout')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Cannot decode video metadata'));
      };
      video.src = url;
    });

    const duration = Number.isFinite(video.duration) ? video.duration : undefined;
    const width = video.videoWidth || undefined;
    const height = video.videoHeight || undefined;

    let posterUrl: string | undefined;
    if (width && height && duration && duration > 0.5) {
      const targetTime = Math.min(Math.max(duration * 0.12, 1), 25);
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(() => resolve(), 3500);
        video.onseeked = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        video.onerror = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        video.currentTime = targetTime;
      });

      const scale = Math.min(1, 480 / Math.max(width, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        posterUrl = canvas.toDataURL('image/jpeg', 0.78);
      }
    }

    return { duration, width, height, posterUrl };
  } catch {
    return {};
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function extractAudioMetadata(file: File): Promise<Partial<MediaItem>> {
  try {
    const metadata = await parseBlob(file, { duration: true });
    const { common, format } = metadata;

    let posterUrl: string | undefined;
    const pic = common.picture?.[0];
    if (pic?.data) {
      posterUrl = await pictureToDataUrl(pic.data, pic.format, 400);
    }

    const firstGenre = common.genres?.[0];
    return {
      title: common.title?.trim() || undefined,
      artist: common.artist?.trim() || common.artists?.join(', ') || undefined,
      album: common.album?.trim() || undefined,
      albumArtist: common.albumArtist?.trim() || undefined,
      trackNumber: common.trackNumber ?? undefined,
      discNumber: common.discNumber ?? undefined,
      year: common.year ?? undefined,
      genre: firstGenre?.trim() || undefined,
      duration: format.duration ?? undefined,
      bitrate: format.bitrate ? Math.round(format.bitrate / 1000) : undefined,
      sampleRate: format.sampleRate ?? undefined,
      channels: format.numberOfChannels ?? undefined,
      codec: format.codec ?? format.container ?? undefined,
      posterUrl,
      metadataSource: 'local',
    };
  } catch {
    // Fallback to HTMLAudioElement for duration if music-metadata fails
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    try {
      const duration = await new Promise<number | undefined>((resolve) => {
        const timer = window.setTimeout(() => resolve(undefined), 4000);
        audio.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve(Number.isFinite(audio.duration) ? audio.duration : undefined);
        };
        audio.onerror = () => {
          window.clearTimeout(timer);
          resolve(undefined);
        };
        audio.src = url;
      });
      return { duration, metadataSource: 'local' };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export async function enrichLocalItemMetadata(
  item: MediaItem,
  folderArtMap?: Map<string, FileSystemFileHandle | File>
): Promise<MediaItem> {
  const file = await resolvePlayableFile(item);
  if (!file) return item;

  let folderPoster: string | undefined;
  if (!item.posterUrl && folderArtMap) {
    const relFolder = item.relativePath.includes('/')
      ? item.relativePath.slice(0, item.relativePath.lastIndexOf('/'))
      : '';
    const artRef = folderArtMap.get(relFolder);
    if (artRef) {
      const artFile = artRef instanceof File ? artRef : await artRef.getFile().catch(() => null);
      if (artFile) {
        folderPoster = await fileToThumbDataUrl(artFile, 400);
      }
    }
  }

  if (item.kind === 'music') {
    const audioMeta = await extractAudioMetadata(file);
    return {
      ...item,
      ...audioMeta,
      title: audioMeta.title || item.title,
      artist: audioMeta.artist || item.artist,
      album: audioMeta.album || item.album,
      year: audioMeta.year || item.year,
      posterUrl: audioMeta.posterUrl || item.posterUrl || folderPoster,
      metadataSource: audioMeta.title || audioMeta.artist ? 'local' : item.metadataSource,
    };
  }

  const videoMeta = await extractVideoInfoAndThumbnail(file);
  return {
    ...item,
    duration: videoMeta.duration ?? item.duration,
    width: videoMeta.width ?? item.width,
    height: videoMeta.height ?? item.height,
    posterUrl: item.posterUrl || folderPoster || videoMeta.posterUrl,
    metadataSource: videoMeta.duration ? 'local' : item.metadataSource,
  };
}
