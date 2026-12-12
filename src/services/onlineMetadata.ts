import type {
  MediaItem,
  OnlineMetadataCandidate,
  PlayerSettings,
} from '../types/media';

interface ItunesResult {
  trackId?: number;
  collectionId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  artworkUrl100?: string;
  longDescription?: string;
  shortDescription?: string;
}

interface TvMazeEpisode {
  season?: number;
  number?: number;
  name?: string;
  summary?: string;
  image?: { medium?: string; original?: string };
}

interface TvMazeShow {
  id: number;
  name: string;
  premiered?: string;
  genres?: string[];
  summary?: string;
  rating?: { average?: number | null };
  image?: { medium?: string; original?: string };
  _embedded?: {
    episodes?: TvMazeEpisode[];
  };
}

function stripHtml(html?: string): string | undefined {
  if (!html) return undefined;
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function upscaleItunesArt(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/\/\d+x\d+bb\./, '/600x600bb.');
}

async function searchItunesMusic(query: string): Promise<OnlineMetadataCandidate[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=6`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: ItunesResult[] };
  return (data.results ?? []).map((r, idx) => ({
    id: `itunes-music-${r.trackId ?? idx}`,
    source: 'itunes',
    title: r.trackName || query,
    subtitle: [r.artistName, r.collectionName].filter(Boolean).join(' • '),
    artist: r.artistName,
    album: r.collectionName,
    year: r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined,
    genre: r.primaryGenreName,
    posterUrl: upscaleItunesArt(r.artworkUrl100),
  }));
}

async function searchMusicBrainz(
  title: string,
  artist?: string
): Promise<OnlineMetadataCandidate[]> {
  const qParts = [`recording:"${title.replace(/"/g, '')}"`];
  if (artist) {
    qParts.push(`artist:"${artist.replace(/"/g, '')}"`);
  }
  const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(qParts.join(' AND '))}&limit=4&fmt=json`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    recordings?: Array<{
      id: string;
      title: string;
      'first-release-date'?: string;
      'artist-credit'?: Array<{ name?: string }>;
      releases?: Array<{ id: string; title?: string; date?: string }>;
      tags?: Array<{ name: string }>;
    }>;
  };

  return (data.recordings ?? []).map((rec) => {
    const artistName = rec['artist-credit']?.[0]?.name;
    const release = rec.releases?.[0];
    const dateStr = release?.date ?? rec['first-release-date'];
    const year = dateStr ? Number(dateStr.slice(0, 4)) : undefined;
    const posterUrl = release?.id
      ? `https://coverartarchive.org/release/${release.id}/front-500`
      : undefined;
    return {
      id: `mb-${rec.id}`,
      source: 'musicbrainz',
      title: rec.title,
      subtitle: [artistName, release?.title].filter(Boolean).join(' • '),
      artist: artistName,
      album: release?.title,
      year: year && !Number.isNaN(year) ? year : undefined,
      genre: rec.tags?.[0]?.name,
      posterUrl,
    };
  });
}

const tvMazeCache = new Map<string, TvMazeShow | null>();

async function fetchTvMazeShow(seriesQuery: string): Promise<TvMazeShow | null> {
  const key = seriesQuery.trim().toLowerCase();
  if (tvMazeCache.has(key)) {
    return tvMazeCache.get(key) ?? null;
  }
  const url = `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(seriesQuery)}&embed=episodes`;
  const res = await fetch(url);
  if (!res.ok) {
    tvMazeCache.set(key, null);
    return null;
  }
  const show = (await res.json()) as TvMazeShow;
  tvMazeCache.set(key, show);
  return show;
}

async function searchTvMaze(
  seriesQuery: string,
  season?: number,
  episode?: number
): Promise<OnlineMetadataCandidate[]> {
  const show = await fetchTvMazeShow(seriesQuery);
  if (!show) return [];

  const matchedEp =
    season !== undefined && episode !== undefined
      ? show._embedded?.episodes?.find(
          (ep) => ep.season === season && ep.number === episode
        )
      : undefined;

  const year = show.premiered ? Number(show.premiered.slice(0, 4)) : undefined;
  const epTag =
    season !== undefined && episode !== undefined
      ? `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
      : undefined;

  const displayTitle = matchedEp?.name
    ? `${show.name} — ${epTag} · ${matchedEp.name}`
    : epTag
      ? `${show.name} ${epTag}`
      : show.name;

  return [
    {
      id: `tvmaze-${show.id}-${epTag ?? 'show'}`,
      source: 'tvmaze',
      title: displayTitle,
      subtitle: [show.name, epTag, year ? String(year) : undefined]
        .filter(Boolean)
        .join(' • '),
      seriesName: show.name,
      season,
      episode,
      episodeTitle: matchedEp?.name,
      year,
      genre: show.genres?.slice(0, 3).join(', '),
      overview: stripHtml(matchedEp?.summary) || stripHtml(show.summary),
      rating: show.rating?.average ?? undefined,
      posterUrl: show.image?.original ?? show.image?.medium,
      backdropUrl: matchedEp?.image?.original ?? show.image?.original,
    },
  ];
}

async function searchItunesMovies(query: string): Promise<OnlineMetadataCandidate[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=movie&limit=5`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: ItunesResult[] };
  return (data.results ?? []).map((r, idx) => ({
    id: `itunes-movie-${r.trackId ?? idx}`,
    source: 'itunes',
    title: r.trackName || query,
    subtitle: [r.artistName, r.releaseDate?.slice(0, 4)].filter(Boolean).join(' • '),
    artist: r.artistName,
    year: r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined,
    genre: r.primaryGenreName,
    overview: r.longDescription || r.shortDescription,
    posterUrl: upscaleItunesArt(r.artworkUrl100),
  }));
}

async function searchOmdb(
  query: string,
  year: number | undefined,
  apiKey: string
): Promise<OnlineMetadataCandidate[]> {
  if (!apiKey.trim()) return [];
  const yearParam = year ? `&y=${year}` : '';
  const url = `https://www.omdbapi.com/?t=${encodeURIComponent(query)}${yearParam}&plot=short&apikey=${encodeURIComponent(apiKey.trim())}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    Response?: string;
    Title?: string;
    Year?: string;
    Genre?: string;
    Plot?: string;
    Poster?: string;
    Director?: string;
    imdbRating?: string;
    imdbID?: string;
  };
  if (data.Response !== 'True' || !data.Title) return [];
  const parsedYear = data.Year ? Number(data.Year.slice(0, 4)) : undefined;
  const parsedRating = data.imdbRating ? Number(data.imdbRating) : undefined;
  return [
    {
      id: `omdb-${data.imdbID ?? query}`,
      source: 'omdb',
      title: data.Title,
      subtitle: [data.Director, data.Year].filter(Boolean).join(' • '),
      artist: data.Director,
      year: parsedYear && !Number.isNaN(parsedYear) ? parsedYear : undefined,
      genre: data.Genre,
      overview: data.Plot !== 'N/A' ? data.Plot : undefined,
      rating: parsedRating && !Number.isNaN(parsedRating) ? parsedRating : undefined,
      posterUrl: data.Poster && data.Poster !== 'N/A' ? data.Poster : undefined,
    },
  ];
}

async function searchTmdb(
  query: string,
  isTv: boolean,
  year: number | undefined,
  apiKey: string
): Promise<OnlineMetadataCandidate[]> {
  if (!apiKey.trim()) return [];
  const endpoint = isTv ? 'tv' : 'movie';
  const yearParam = year ? (isTv ? `&first_air_date_year=${year}` : `&year=${year}`) : '';
  const url = `https://api.themoviedb.org/3/search/${endpoint}?api_key=${encodeURIComponent(apiKey.trim())}&query=${encodeURIComponent(query)}${yearParam}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{
      id: number;
      title?: string;
      name?: string;
      release_date?: string;
      first_air_date?: string;
      overview?: string;
      vote_average?: number;
      poster_path?: string;
      backdrop_path?: string;
    }>;
  };
  return (data.results ?? []).slice(0, 5).map((r) => {
    const title = r.title || r.name || query;
    const date = r.release_date || r.first_air_date;
    const parsedYear = date ? Number(date.slice(0, 4)) : undefined;
    return {
      id: `tmdb-${r.id}`,
      source: 'tmdb',
      title,
      subtitle: parsedYear ? `${isTv ? 'TV Series' : 'Movie'} • ${parsedYear}` : undefined,
      seriesName: isTv ? title : undefined,
      year: parsedYear && !Number.isNaN(parsedYear) ? parsedYear : undefined,
      overview: r.overview || undefined,
      rating: r.vote_average ? Number(r.vote_average.toFixed(1)) : undefined,
      posterUrl: r.poster_path
        ? `https://image.tmdb.org/t/p/w500${r.poster_path}`
        : undefined,
      backdropUrl: r.backdrop_path
        ? `https://image.tmdb.org/t/p/w1280${r.backdrop_path}`
        : undefined,
    };
  });
}

export async function searchOnlineMetadata(
  item: MediaItem,
  settings: PlayerSettings,
  customQuery?: string
): Promise<OnlineMetadataCandidate[]> {
  const candidates: OnlineMetadataCandidate[] = [];

  if (item.kind === 'music') {
    const query =
      customQuery?.trim() ||
      [item.artist, item.cleanTitle || item.title].filter(Boolean).join(' ');
    const [itunesRes, mbRes] = await Promise.allSettled([
      searchItunesMusic(query),
      searchMusicBrainz(customQuery?.trim() || item.cleanTitle || item.title, item.artist),
    ]);
    if (itunesRes.status === 'fulfilled') candidates.push(...itunesRes.value);
    if (mbRes.status === 'fulfilled') candidates.push(...mbRes.value);
    return candidates;
  }

  // Video: TV show vs Movie
  const isTv = Boolean(item.seriesName || (item.season && item.episode));
  const query = customQuery?.trim() || item.seriesName || item.cleanTitle || item.title;

  const tasks: Promise<OnlineMetadataCandidate[]>[] = [];
  if (settings.tmdbApiKey) {
    tasks.push(searchTmdb(query, isTv, item.year, settings.tmdbApiKey));
  }
  if (settings.omdbApiKey) {
    tasks.push(searchOmdb(query, item.year, settings.omdbApiKey));
  }
  if (isTv) {
    tasks.push(searchTvMaze(query, item.season, item.episode));
  } else {
    tasks.push(searchItunesMovies(query));
    // Fallback TVMaze in case a show wasn't tagged with SxxExx
    tasks.push(searchTvMaze(query));
  }

  const settled = await Promise.allSettled(tasks);
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      candidates.push(...res.value);
    }
  }
  return candidates;
}

export function applyMetadataCandidate(
  item: MediaItem,
  candidate: OnlineMetadataCandidate,
  options: { preserveExistingArt?: boolean; preserveExistingTags?: boolean } = {
    preserveExistingArt: true,
    preserveExistingTags: true,
  }
): MediaItem {
  const keepArt = options.preserveExistingArt ?? true;
  const keepTags = options.preserveExistingTags ?? true;

  const hasLocalTags = item.metadataSource === 'local';
  const nextTitle =
    item.kind === 'music' && keepTags && hasLocalTags && item.title
      ? item.title
      : candidate.title || item.title;

  return {
    ...item,
    title: nextTitle,
    artist: (keepTags && item.artist) ? item.artist : (candidate.artist ?? item.artist),
    album: (keepTags && item.album) ? item.album : (candidate.album ?? item.album),
    year: (keepTags && item.year) ? item.year : (candidate.year ?? item.year),
    genre: (keepTags && item.genre) ? item.genre : (candidate.genre ?? item.genre),
    seriesName: candidate.seriesName ?? item.seriesName,
    season: candidate.season ?? item.season,
    episode: candidate.episode ?? item.episode,
    episodeTitle: candidate.episodeTitle ?? item.episodeTitle,
    overview: candidate.overview || item.overview,
    rating: candidate.rating ?? item.rating,
    posterUrl:
      keepArt && item.posterUrl
        ? item.posterUrl
        : (candidate.posterUrl ?? item.posterUrl),
    backdropUrl:
      keepArt && item.backdropUrl
        ? item.backdropUrl
        : (candidate.backdropUrl ?? item.backdropUrl),
    metadataSource: candidate.source,
    metadataFetched: true,
  };
}
