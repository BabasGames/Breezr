# Breezr

The real Deezer web player in a desktop window, **vanilla+**: Discord Rich Presence
plus a few personal touches the official app doesn't offer, starting with fully
custom colours.

[Download](#download) · [Features](#features) · [Suggest an idea](https://github.com/BabasGames/Breezr/issues/new?template=idea.yml) · [Report a bug](https://github.com/BabasGames/Breezr/issues/new?template=bug.yml)

![Breezr following a Caelestia wallpaper](.github/screenshots/home-caelestia.png)

## Features

Everything below sits on top of the normal Deezer player. The bigger extras are off until you turn them on.

### Your colours

- **Custom theme**: pick an accent, a background and a text colour, everything else is derived.
  An Advanced mode lets you override any single colour.
- **Your desktop's palette**, live: [Caelestia](https://github.com/caelestia-dots), any pywal-format
  `colors.json` (pywal, wallust, matugen…), or the system accent colour.
- **Cover colours**: Breezr takes its colours from the cover of the track, everywhere or only in the lyrics view.

<p>
  <img src=".github/screenshots/cover-gold.png" alt="Breezr in the colours of a golden cover" width="49%">
  <img src=".github/screenshots/cover-blue.png" alt="Breezr in the colours of a blue cover" width="49%">
</p>

### Lyrics and live link

- **Live link**: a web page that follows what you play, with the cover and synced lyrics. Share it from the lyrics
  view or your Discord status. Friends can listen along with the official YouTube video.
- **Other lyrics**: when Deezer's are wrong, unsynced or missing, switch to the ones from [LRCLIB](https://lrclib.net),
  a free lyrics database. Your choice is remembered for each track.
- **Calm lyrics view**: the buttons hide while the mouse is still, and you pick which ones.

<p>
  <img src=".github/screenshots/settings-lyrics.png" alt="Lyrics settings" width="49%">
  <img src=".github/screenshots/settings-sharing.png" alt="Sharing settings, with a live link" width="49%">
</p>

### Discord and desktop

- **Discord Rich Presence** for tracks, albums, podcasts and radios.
- **Playback controls** in the tray menu.
- **Side menu** that slides when you fold it (can be turned off).
- **14 languages**, following Deezer's by default.

### Settings

Open them with `Ctrl+,` / `Cmd+,`, the tray menu or the ⚙ button. There is a "?" next to anything that needs explaining.

<img src=".github/screenshots/settings-appearance.png" alt="Appearance settings, with the cover colours on">

## Download

Grab the latest version from the [releases page](https://github.com/BabasGames/Breezr/releases/latest):

| System | File |
| --- | --- |
| Windows | `Breezr-win-x64.exe`, or `Breezr-win-arm64.exe` on ARM |
| macOS | `Breezr-mac-arm64.dmg` (Apple Silicon) or `Breezr-mac-x64.dmg` (Intel) |
| Linux | `.deb`, `.rpm`, `.AppImage` or an Arch package (`.pkg.tar.zst`), for x64 and ARM; `.snap` for x64 |

The installers aren't signed yet, so Windows and macOS will show a warning the first time.
Each release has a `SHA256SUMS` file to check your download, and Breezr tells you when a new version is out.

## Contributing

Ideas and bug reports decide what comes next: [suggest an idea](https://github.com/BabasGames/Breezr/issues/new?template=idea.yml)
or [report a bug](https://github.com/BabasGames/Breezr/issues/new?template=bug.yml).

Translations were machine-generated at first, so corrections from native speakers are very welcome.
Edit `src/locales/<code>.json` and open a pull request.

To build it yourself:

```bash
bun install
bun run run      # dev
bun run build    # installers in dist/
bun test
```

## Credits and licence

Breezr is a hard fork of [deezer-discord-rpc](https://github.com/CuteTenshii/deezer-discord-rpc) by Tenshii (MIT).
It installs side by side with it and keeps its own settings.

MIT, see [LICENSE](LICENSE).
