<div align="center">

<img src="public/icon.png" alt="SoniX" width="140" />

# SoniX

**A sleek, feature-packed desktop music player for Windows.**
*Local library · YouTube downloads · Karaoke lyrics · Discord presence · OBS overlay — all in one beautiful app.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D6?logo=windows&logoColor=white)](#-getting-started)
[![Electron](https://img.shields.io/badge/built%20with-Electron-47848F?logo=electron&logoColor=white)](#%EF%B8%8F-tech-stack)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](#%EF%B8%8F-tech-stack)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](#%EF%B8%8F-tech-stack)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#-contributing)

</div>

---

## 📸 Screenshots

<img src="screenshots/player.jpg" alt="SoniX player — Neon Cyber Deck theme" />

| Karaoke lyrics             | Settings                   |
| :------------------------: | :------------------------: |
| <img src="screenshots/lyrics.jpg" alt="Focus-style synced lyrics" /> | <img src="screenshots/settings.jpg" alt="Settings panel" /> |

*Only one of SoniX's nine theme layouts is shown here — switch themes in-app and find your favorite.*

---

## ✨ Features

### 🎧 Playback & Library
- **Local music library** — scans your folders, reads ID3 tags and cover art automatically
- **YouTube integration** — search YouTube and download audio with visible progress (`yt-dlp` is fetched automatically on first run)
- **Audio playback tools** — five-band equalizer and gapless preloading for local-library tracks and dropped files
- **Last.fm scrobbling** — optional account linking; API credentials are encrypted locally and listening data is sent only after the scrobble threshold
- **GitHub release updates** — automatically checks for newer SoniX releases and offers a download prompt
- **Full queue controls** — shuffle, repeat (all / one), next & prev with glowing transport controls
- **Playlists & favorites** — build playlists, mark favorites, reorder tracks with drag-and-drop

### 🎤 Lyrics
- **Karaoke mode** — word-by-word synced lyrics with animated highlighting
- **Focus view** — the current line shines while the rest fade and blur by distance
- **Auto-synced lyrics** — fetched from [LRCLIB](https://lrclib.net) for your whole library
- **Custom `.lrc` support** — write and edit your own synced lyrics per song

### 🎨 Personalization
- **Style editor** — tweak themes, accents and visuals to match your vibe
- **Mood colors** — accent colors that shift automatically with the time of day
- **Instant theme switching** — every theme applies live, no restart needed
- **Quick tools tray** — your most-used actions always one click away
- **First-launch highlights** — a themed welcome screen introduces the latest features once per version

### 🖥️ System & Streaming
- **OBS overlay** — built-in "now playing" overlay server for streamers, ready to add as a transparent Browser Source
- **Discord Rich Presence** — let friends see exactly what you're listening to
- **Global hotkeys** — control playback from anywhere, even when SoniX is in the background
- **System tray** — left-click opens a dedicated player flyout; right-click offers the full app, player flyout, and quit
- **Start with Windows** — launch automatically when you boot up
- **Backup & restore** — one-click export/import of your entire setup
- **Lyric cards** — export gorgeous shareable lyric images

---

## 🚀 Getting Started

### 📦 Download (Recommended)

Grab the latest installer from the [**Releases**](../../releases) page:

1. Download `SoniX-Setup.exe`
2. Run the installer (you can pick your own install folder)
3. That's it — the first YouTube download will fetch `yt-dlp` automatically

### 🛠️ Build from Source

**Prerequisites:** [Node.js](https://nodejs.org) 20+ and npm

```bash
# Clone the repository
git clone https://github.com/JohnssNoww001/SoniX.git
cd SoniX

# Install dependencies
npm install

# Run in development mode (Vite + Electron with hot reload)
npm run app

# Build a distributable Windows installer
npm run pack
```

The packaged installer is written to the `release/` folder.

---

## ⚙️ Tech Stack

| Layer            | Technology                                       |
| ---------------- | ------------------------------------------------ |
| **Desktop shell**| Electron 45                                       |
| **UI**           | React 19 + TypeScript 7                          |
| **Build tool**   | Vite 8                                            |
| **State**        | Zustand                                           |
| **Animations**   | Framer Motion                                     |
| **Metadata**     | music-metadata (ID3 tags, cover art)              |
| **Lyrics**       | LRCLIB API + custom `.lrc`                        |
| **Downloads**    | yt-search + yt-dlp                                |
| **Packaging**    | electron-builder (NSIS installer)                 |

---

## 🗺️ Roadmap

- [ ] Cross-platform builds (macOS / Linux)
- [x] Gapless playback for local-library tracks and dropped files
- [x] Five-band real-time audio equalizer
- [x] Last.fm scrobbling (requires Last.fm API credentials and account authorization)

*Have an idea? [Open an issue](../../issues) — contributions and feature requests are very welcome!*

---

## 🤝 Contributing

Contributions make open source amazing! 💜

1. **Fork** the repository
2. Create your branch: `git checkout -b feature/amazing-feature`
3. Commit your changes: `git commit -m "feat: add amazing feature"`
4. Push the branch: `git push origin feature/amazing-feature`
5. Open a **Pull Request**

---

## 📄 License

This project is licensed under the [MIT License](LICENSE) — free to use, modify and share.

---

<div align="center">

**Made with 🎶 by [ayman](https://github.com/JohnssNoww001)**

If SoniX makes your listening better, consider giving it a ⭐

</div>
