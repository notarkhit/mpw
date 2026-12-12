<p align="center">
  <img src="public/mpw-logo.svg" alt="mpw" width="220" />
</p>

# [mpw](https://notarkhit.github.io/mpw)  Media Player Web

A sleek, local-first media player and library manager for **videos** and **music**, inspired by `mpv`.

Import folders directly from your device, organize shows, movies, and albums automatically, fetch artwork and metadata, and play everything in a clean cinema and music interface.

## Highlights

- **Movies, TV Shows & Music** — Automatically groups episodes into shows & seasons, tracks into albums & artists, and keeps standalone videos neatly organized.
- **Persistent Local Libraries** — Point `mpw` to your media folders once and keep access across sessions without re-importing.
- **Smooth Playback** — Plays MP4, WebM, MKV, MP3, FLAC, WAV, OGG, M4A, and more, with automatic `.srt` / `.vtt` subtitle matching, Picture-in-Picture, playback speed controls, and resume timestamps.
- **Smart Metadata** — Reads embedded tags and cover art locally, generates video thumbnails, and lets you fetch or edit missing info (iTunes, MusicBrainz, TVMaze, plus optional TMDB / OMDb keys in Settings) without overwriting your existing artwork.
- **Playlists & Favorites** — Create custom playlists, star favorites, and search your entire library instantly.

## Getting Started

```bash
bun install
bun run start
```

Then open the local URL printed in your terminal, click **Import Folder**, and choose a directory on your device.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `/` | Focus search |
| `Space` / `k` | Play / Pause |
| `←` / `→` | Seek `-5s` / `+5s` |
| `j` / `l` | Seek `-10s` / `+10s` |
| `↑` / `↓` | Volume `+5%` / `-5%` |
| `m` | Mute / Unmute |
| `c` | Toggle / cycle subtitles |
| `f` | Fullscreen |
| `Esc` | Exit fullscreen / back to library |

## License

See [LICENSE](LICENSE).
