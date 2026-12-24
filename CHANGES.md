# MVP v0.3

## Menjalankan (di Mac)
    npm install
    npm run tauri:dev      # pengembangan
    npm run tauri:build    # .app / .dmg
Buka Setup → Setup environment, sambungkan device (USB debugging aktif, layar tidak terkunci), lalu Run.

## Data lokal (~/BST-Automation)
    env/        venv + platform-tools
    modules/    .zip module Magisk
    extracted/  APK hasil ekstraksi
    results/<package>/<waktu>_case<N>/
        session.json   status eksekusi + penilaian tester
        run.log
        <package>_case<N>_<waktu>/   report.html, video, screenshot, logs, SHA256SUMS.txt

## Perubahan GUI
- UI awal dipertahankan. Device, APK, run/stop, log, riwayat, penilaian, dan setup sudah nyata; Projects, preset, modul, opsi evidence, dan preview masih tampilan saja.
- Backend Tauri (src-tauri/src/main.rs) menjalankan engine, streaming log, Stop, dan menyimpan sesi.
- Drag and drop APK/APKS, install, dan uninstall lalu install ulang (dengan konfirmasi).
- Case 5 memakai APK lokal hasil drag/drop bila tersedia (`APK_SOURCE=manual`, `APK=<path>`), tanpa ekstraksi MT Manager; target tidak harus sudah terinstal dan MT hanya diperlukan bila tidak ada APK lokal.
- Status eksekusi (completed/failed/stopped) dipisah dari penilaian tester.
- Title bar overlay dihapus; plugin dialog ditambahkan.

## Perubahan engine (salinan di engine/, dari BST-Automation branch automate-v2)
- lib/devices.sh: BST_SERIAL memilih device tanpa prompt.
- gui/bridge.py (baru): status device, deteksi root manager, info APK, install.
- gui/manual-state.sh (baru): case 1-3 pada KernelSU/APatch. State disiapkan tester.
- Disalin, bukan submodule, supaya perubahan bisa dibuat tanpa push ke repo engine dulu.

## Belum ada / batasan
- Case 4, 6, 8 dan iOS belum ada di GUI.
- Otomatisasi state KernelSU/APatch belum ada. Manager yang disembunyikan (nama package acak) tidak terdeteksi.
- APKS format bundletool belum didukung.
- Belum diuji di macOS maupun device asli.
- Module Magisk dan hasil tes tidak boleh di-commit.

## Distribusi ke tim
App belum di-sign/notarize. Di Mac penerima: `xattr -cr "/Applications/BST Automation.app"`
(hanya untuk build dari tim sendiri). Mereka juga perlu Python 3.10+ dan git.
Untuk rilis resmi gunakan Apple Developer ID.
