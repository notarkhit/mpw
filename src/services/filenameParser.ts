import type { MediaKind } from '../types/media';
import { stripExtension } from '../utils/format';

export interface ParsedFilename {
  cleanTitle: string;
  year?: number;
  seriesName?: string;
  season?: number;
  episode?: number;
  artist?: string;
  album?: string;
  trackNumber?: number;
  technicalTags: string[];
}

const TECH_TAG_REGEX =
  /\b(2160p|4K|UHD|1440p|1080p|720p|480p|HDR10\+?|DV|Dolby\.?Vision|REMUX|BluRay|BDRip|BRRip|WEB-?DL|WEBRip|HDTV|DVDRip|x264|x265|H\.?264|H\.?265|HEVC|AV1|VP9|10bit|AAC|AC3|EAC3|DTS(?:-HD)?|Atmos|TrueHD|FLAC|MP3|320kbps|Lossless|24bit)\b/gi;

function prettify(raw: string): string {
  return raw
    .replace(/[._]+/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:19|20)\d{2}\)/g, ' ')
    .replace(/\s+-\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseMediaFilename(
  fileName: string,
  relativePath: string,
  kind: MediaKind
): ParsedFilename {
  const base = stripExtension(fileName);
  const technicalTags = Array.from(
    new Set(
      (base.match(TECH_TAG_REGEX) ?? []).map((t) =>
        t.replace(/\./g, '').toUpperCase()
      )
    )
  );

  // Extract 4-digit release year if present
  const yearMatch = base.match(/(?:^|[\s._(-])((?:19|20)\d{2})(?:$|[\s._)-])/);
  const year = yearMatch?.[1] ? Number(yearMatch[1]) : undefined;

  if (kind === 'music') {
    const pathParts = relativePath.split('/').filter(Boolean);
    const parentFolder =
      pathParts.length >= 2 ? pathParts[pathParts.length - 2] : undefined;
    const grandParentFolder =
      pathParts.length >= 3 ? pathParts[pathParts.length - 3] : undefined;

    // Match patterns like "01 - Artist - Title" or "01. Track Title"
    let working = base.replace(TECH_TAG_REGEX, '').trim();
    let trackNumber: number | undefined;
    const trackPrefix = working.match(/^(\d{1,3})\s*[.\-_\s]+\s*(.+)$/);
    if (trackPrefix?.[1] && trackPrefix[2]) {
      const parsedNum = Number(trackPrefix[1]);
      if (parsedNum > 0 && parsedNum < 200) {
        trackNumber = parsedNum;
        working = trackPrefix[2].trim();
      }
    }

    let artist: string | undefined;
    let cleanTitle = prettify(working);
    const dashParts = working.split(/\s+-\s+/);
    if (dashParts.length >= 2 && dashParts[0] && dashParts[1]) {
      artist = prettify(dashParts[0]);
      cleanTitle = prettify(dashParts.slice(1).join(' - '));
    }

    const album = parentFolder ? prettify(parentFolder) : undefined;
    if (!artist && grandParentFolder && grandParentFolder !== album) {
      artist = prettify(grandParentFolder);
    }

    return {
      cleanTitle: cleanTitle || base,
      year,
      artist,
      album,
      trackNumber,
      technicalTags,
    };
  }

  // Video parsing: check for TV show episode pattern S01E02 or 1x02
  const tvMatch = base.match(
    /^(.*?)[.\s_-]+(?:S(\d{1,2})E(\d{1,3})|(\d{1,2})x(\d{1,3}))(?:[.\s_-]+(.*))?$/i
  );

  if (tvMatch) {
    const rawSeries = tvMatch[1] ?? '';
    const season = Number(tvMatch[2] ?? tvMatch[4]);
    const episode = Number(tvMatch[3] ?? tvMatch[5]);
    const seriesName = prettify(rawSeries);
    const epRest = (tvMatch[6] ?? '').replace(TECH_TAG_REGEX, '');
    const epTitle = prettify(epRest);

    const epTag = `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
    return {
      cleanTitle: epTitle ? `${seriesName} — ${epTag} · ${epTitle}` : `${seriesName} ${epTag}`,
      seriesName: seriesName || undefined,
      season,
      episode,
      year,
      technicalTags,
    };
  }

  // Movie / general video cleanup: truncate right before year or first tech tag
  let titleSlice = base;
  const cutIndices: number[] = [];
  if (yearMatch?.index !== undefined && yearMatch.index > 2) {
    cutIndices.push(yearMatch.index);
  }
  const techFirst = base.search(TECH_TAG_REGEX);
  if (techFirst > 2) {
    cutIndices.push(techFirst);
  }
  if (cutIndices.length > 0) {
    titleSlice = base.slice(0, Math.min(...cutIndices));
  }

  const cleanTitle = prettify(titleSlice) || prettify(base) || base;

  return {
    cleanTitle,
    year,
    technicalTags,
  };
}
