# BST Automation — Desktop UI Prototype v0.2

A dark-mode desktop UI prototype for BST Automation. The frontend is React + TypeScript + Vite and includes an initial Tauri 2 shell for macOS packaging work.

## Requirements
- macOS for native `.app` / `.dmg` builds
- Node.js 20+
- Rust toolchain (stable) and Cargo
- Xcode Command Line Tools

## Run the web UI prototype
```bash
npm install
npm run dev
```

## Run as a Tauri desktop app
```bash
npm install
npm run tauri:dev
```

## Build macOS app / DMG
Run on macOS:
```bash
npm install
npm run tauri:build
```

The generated bundles are written under `src-tauri/target/release/bundle/`.

## Included UX
- Dashboard and APK drag/drop selection (browser prototype behavior)
- Project overview
- Device inventory (simulated)
- Scenario library and sample preset selector
- Execution monitor (simulated)
- Session history and evidence bundle preview (sample data)
- Application preferences

## Important limitations
This is still a UI prototype. It does **not** execute ADB commands, install or launch APKs, invoke the Bash automation scripts, record device screens, or create real evidence bundles. Device inventory, logs, sessions, and evidence examples are explicitly illustrative. The Tauri shell currently exposes only default core permissions and no privileged process or filesystem commands.

## Integration notes from the current Bash repository
The current `run-scenarios.sh` is an interactive CLI runner that reads choices from the terminal and accepts no arguments. The GUI should not automate its prompts. Before connecting the engine, introduce a deliberate non-interactive runner interface that validates a structured session configuration and emits structured events. Preserve existing scenario scripts and evidence output conventions where possible.

## Tauri icon

Application icon assets are included in `src-tauri/icons/`. The Tauri bundle configuration explicitly references these PNG assets.
