# rate-anything
A Saucer application for rating and reviewing (hopefully) all sorts of media. The plan is to have a few core things like movies, games and books and then later on have community driven plugins which would really make the app be able to Rate Anything ! 
<div align="center">

<img src="frontend/public/Logo/Logo%20Square/PNG/Logo%20Square_128px.png" alt="RateAnything logo" width="96" height="96" />

# RateAnything

**A single Windows desktop diary for rating and tracking games, movies, and books.**

[![Release](https://img.shields.io/github/v/release/BojanKozina/rate-anything?style=flat-square&color=ff7171)](https://github.com/BojanKozina/rate-anything/releases/latest)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-ff7171?style=flat-square)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/Platform-Windows-0b0909?style=flat-square)

[Download Latest Release](https://github.com/BojanKozina/rate-anything/releases/latest) · [Report a Bug](https://github.com/BojanKozina/rate-anything/issues)

</div>

---

## Why RateAnything?

Games, films, and books usually live in three separate services with three separate histories. **RateAnything** brings them into one personal journal with one shared 1–5 star scale, one shelf/status system, and one timeline to look back on.

### What’s inside
- **Add-ons:** Install more things to rate: cars, D&D monsters, Yu-Gi-Oh! cards, board games, or one you make yourself. An add-on is a settings file and a small script that runs locked away from your account; the app draws its pages. The list and the guide are in [`rate-anything-addons`](https://github.com/BojanKozina/rate-anything-addons).
- **Unified catalog & fast logging:** Search and add real titles via **IGDB** (games), **TMDB** (movies), and **Hardcover** (books).
- **One rating scale & shelf model:** Track *Want to play/watch/read*, *In progress*, *Finished*, and *Gave up*, with half-star ratings, finish dates, favourites, and optional spoiler-tagged reviews.
- **Customisable Home dashboard:** Drag, resize, and arrange widgets (*Pick up where you left off*, *Quick rate*, *Taste twin*, *Friends*, *Activity heatmap*, *Spin the shelf*, and more).
- **Profiles, shelves & social:** Public, Friends-only, or Private profiles, custom shelves, friend feeds, notifications, and safety controls (mute, block, report).
- **Native Windows desktop shell:** Built with C++23, [Saucer](https://github.com/saucer/saucer), and WebView2, with automatic in-app updates via [Velopack](https://velopack.io).

---

## Download (Windows)

1. Download **`RateAnything-win-Setup.exe`** from the [**Latest Release**](https://github.com/BojanKozina/rate-anything/releases/latest).
2. Run the installer — RateAnything installs per-user and checks for updates automatically when needed.

> **Note:** Early releases are not code-signed yet, so Windows SmartScreen may show a warning. Click **More info → Run anyway** to install.

---

## Tech Stack

- **Desktop Shell:** C++23, CMake + Ninja, [Saucer](https://github.com/saucer/saucer) (`ver/8.2.0`), WebView2, Velopack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Motion, OGL
- **Backend:** Supabase (Postgres, Auth, RLS, Edge Functions for IGDB/TMDB/Hardcover search)

---

## Building from Source

### Prerequisites
- Windows 10/11 (x64) with Visual Studio Build Tools / MSVC (C++23), CMake, and Ninja
- Node.js 22+
- A Supabase project with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `frontend/.env.local`

### Run in development
```powershell
# 1. Start the frontend dev server
cd frontend
npm install
npm run dev

# 2. Configure and run the desktop shell (from repo root)
cmake -S . -B build -G Ninja
cmake --build build
.\build\RateAnything.exe
```

### Build embedded release binary
```powershell
cd frontend
npm run build
cd ..
cmake -S . -B build-ship -G Ninja -DCMAKE_BUILD_TYPE=Release -DRA_EMBED_FRONTEND=ON
cmake --build build-ship
```

---

## License & Contact

Licensed under the [**GNU General Public License v3.0**](LICENSE), except for a few animated components from [React Bits](https://reactbits.dev) by David Haz. Those keep their own licence (MIT + Commons Clause), which doesn't allow selling them on their own. [THIRD-PARTY.md](THIRD-PARTY.md) lists the files and has the full text.

Questions or feedback: [rateanything@bojankozina.dev](mailto:rateanything@bojankozina.dev)
