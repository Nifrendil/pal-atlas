/**
 * Copy the built Tauri exe into release/Pal Atlas/ for portable use.
 * Run after: npm run tauri build
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDir = path.join(root, "release", "Pal Atlas");
const releaseBin = path.join(root, "src-tauri", "target", "release");
const nsisDir = path.join(releaseBin, "bundle", "nsis");

const exeCandidates = [
  path.join(releaseBin, "Pal Atlas.exe"),
  path.join(releaseBin, "pal-atlas.exe"),
  path.join(releaseBin, "pal_atlas.exe"),
  path.join(releaseBin, "palmap.exe"),
  path.join(releaseBin, "PalMap.exe"),
];

const exeSrc = exeCandidates.find((p) => fs.existsSync(p));
if (!exeSrc) {
  console.error("No release exe found. Run: npm run tauri build");
  console.error("Looked in:", releaseBin);
  process.exit(1);
}

fs.mkdirSync(releaseDir, { recursive: true });
const exeName = "Pal Atlas.exe";
fs.copyFileSync(exeSrc, path.join(releaseDir, exeName));

const readme = `# Pal Atlas

Interactive companion map for Palworld (Palpagos + World Tree).

## Start

1. Double-click **Pal Atlas.exe**
2. Windows may ask for network/firewall permission the first time (not required for the map itself)
3. WebView2 is required (already installed on most Windows 10/11 systems)

## Features

- Two maps: Palpagos Islands and World Tree
- Locations, collectibles, NPCs, materials, Pal spawn zones
- Progress checklist and custom pins
- Optional live player position when Palworld is running

## Notes

- Progress and pins are saved locally on this PC
- Map data is bundled inside the exe (no extra data folder needed)
- Dev: Ryexha · Co-Dev: JenAri

Built ${new Date().toISOString().slice(0, 10)}
`;

fs.writeFileSync(path.join(releaseDir, "README.txt"), readme.replace(/\n/g, "\r\n"));

const startBat = `@echo off
cd /d "%~dp0"
start "" "Pal Atlas.exe"
`;
fs.writeFileSync(path.join(releaseDir, "Start.bat"), startBat.replace(/\n/g, "\r\n"));

if (fs.existsSync(nsisDir)) {
  const installers = fs.readdirSync(nsisDir).filter((f) => f.endsWith(".exe"));
  const outInst = path.join(root, "release", "installer");
  fs.mkdirSync(outInst, { recursive: true });
  for (const f of installers) {
    fs.copyFileSync(path.join(nsisDir, f), path.join(outInst, f));
    console.log("installer", f);
  }
}

const sizeMb = (fs.statSync(path.join(releaseDir, exeName)).size / (1024 * 1024)).toFixed(1);
console.log(`[ok] portable folder: ${releaseDir}`);
console.log(`[ok] ${exeName} (${sizeMb} MB)`);
console.log("Start with Start.bat or double-click the exe.");
