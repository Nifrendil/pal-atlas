# Pal Atlas

Desktop companion map for **Palworld** (Palpagos Islands + World Tree).

Browse locations, collectibles, NPCs, materials, and Pal spawn zones. Track progress, place custom pins, and optionally show your live player position while the game is running.

**Dev:** Ryexha · **Co-Dev:** JenAri

- Website: https://nifrendil.github.io/pal-atlas/
- Source: https://github.com/Nifrendil/pal-atlas
- License: [MIT](LICENSE)

> Not affiliated with Pocketpair. Palworld assets and trademarks belong to their respective owners. This tool ships derived map marker data for companion use.

## Why open source

The optional live position feature reads coordinates from the running Palworld process. New unsigned `.exe` files that touch another process are often flagged by antivirus and Nexus scanners. Publishing the source lets anyone inspect and build the app themselves.

## End users

### Portable build

1. Download a release from GitHub Releases (or the Nexus Mods page).
2. Extract and run `Pal Atlas.exe` (or `Start.bat`).
3. Needs Windows 10/11 with [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).

### Installer

Optional NSIS setup is published alongside releases when built (`Pal Atlas_*_x64-setup.exe`).

## Build from source

### Requirements

- Node.js 20+
- Rust via [rustup](https://rustup.rs/) plus Visual Studio Build Tools (MSVC) on Windows
- WebView2 Runtime

### Dev

```bash
npm install
npm run tauri dev
```

### Production / portable exe

```bash
npm run release
```

Creates:

- `release/Pal Atlas/Pal Atlas.exe`
- `release/installer/` (NSIS setup, if bundled)

## Project layout

```
src/                 React UI
src-tauri/           Tauri + live player reader
public/data/         Runtime JSON (pois, spawn-zones, layer-counts)
public/maps/         Map backgrounds
public/icons/        Marker icons
tools/               Import / bake / release scripts
docs/                GitHub Pages site
incoming/            Optional local sources for re-import (not all committed)
```

## Re-import data (maintainers)

Raw game dumps under `incoming/datatables` are gitignored. Place your own extracts there, then:

```bash
npm run import:spawners
npm run import:wp
npm run import:level
npm run import:bounty
npm run bake:icons
npm run build:layer-counts
```

Rebuild with `npm run release`.

## Security notes

- Progress and pins are stored locally on your PC (Tauri store / local files).
- Live tracking is Windows-only and only runs when you enable it in the UI.
- No account system; the map itself does not require being online.

## Website (GitHub Pages)

The landing page lives in [`docs/`](docs/). Enable **Settings → Pages → Deploy from branch → `/docs`**.
