/**
 * Copy the built Tauri exe into release/ for portable use.
 * Run after: npm run tauri build
 *
 * No installer: portable folder only.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = pkg.version || "0.0.0";
const releaseDir = path.join(root, "release");
const releaseBin = path.join(root, "src-tauri", "target", "release");

const exeCandidates = [
  path.join(releaseBin, "Pal Atlas.exe"),
  path.join(releaseBin, "pal-atlas.exe"),
  path.join(releaseBin, "pal_atlas.exe"),
  path.join(releaseBin, "palmap.exe"),
  path.join(releaseBin, "PalMap.exe"),
];

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex").toUpperCase();
}

const exeSrc = exeCandidates.find((p) => fs.existsSync(p));
if (!exeSrc) {
  console.error("No release exe found. Run: npm run tauri build");
  console.error("Looked in:", releaseBin);
  process.exit(1);
}

fs.mkdirSync(releaseDir, { recursive: true });

// Drop legacy installer / nested folder leftovers from older pack scripts
for (const legacy of ["installer", "Pal Atlas"]) {
  const p = path.join(releaseDir, legacy);
  if (fs.existsSync(p)) {
    fs.rmSync(p, { recursive: true, force: true });
    console.log(`[clean] removed legacy ${legacy}/`);
  }
}

const exeName = "Pal Atlas.exe";
const exeDest = path.join(releaseDir, exeName);
fs.copyFileSync(exeSrc, exeDest);

const exeHash = sha256File(exeDest);

const readme = `# Pal Atlas ${version}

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

- Portable build: no installer, extract and run
- Progress and pins are saved locally on this PC
- Map data is bundled inside the exe (no extra data folder needed)
- Dev: Ryexha · Co-Dev: JenAri
- Source: https://github.com/Nifrendil/pal-atlas
- Releases: https://github.com/Nifrendil/pal-atlas/releases

## Verify (SHA256)

Pal Atlas.exe
${exeHash}

Check on Windows PowerShell:
Get-FileHash ".\\Pal Atlas.exe" -Algorithm SHA256

Built ${new Date().toISOString().slice(0, 10)}
`;

fs.writeFileSync(path.join(releaseDir, "README.txt"), readme.replace(/\n/g, "\r\n"));
fs.writeFileSync(path.join(releaseDir, "SHA256.txt"), `${exeHash}  ${exeName}\r\n`);
fs.writeFileSync(
  path.join(releaseDir, "SHA256SUMS.txt"),
  `${exeHash}  ${exeName}\r\n`,
);

const startBat = `@echo off
cd /d "%~dp0"
start "" "Pal Atlas.exe"
`;
fs.writeFileSync(path.join(releaseDir, "Start.bat"), startBat.replace(/\n/g, "\r\n"));

const sizeMb = (fs.statSync(exeDest).size / (1024 * 1024)).toFixed(1);
console.log(`[ok] portable release v${version}: ${releaseDir}`);
console.log(`[ok] ${exeName} (${sizeMb} MB)`);
console.log(`[ok] SHA256 ${exeHash}`);
console.log("Start with Start.bat or double-click the exe.");
