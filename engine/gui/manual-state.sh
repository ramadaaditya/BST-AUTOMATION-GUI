#!/usr/bin/env bash
# Case 1-3 untuk KernelSU/APatch: tester menyiapkan state root, script hanya membuka target + rekam bukti.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/../lib/android/common.sh"
source "$HERE/../lib/android/device-ready.sh"
detect_size
ensure_device_unlocked || exit 1
evidence_start "$CASE_NAME (state manual)" "$TARGET_PKG"
evidence_note "State root disiapkan manual oleh tester (${ROOT_MANAGER:-unknown}); tidak diverifikasi otomatis."
grant_app_permissions "$TARGET_PKG"
launch_target_evidence "$TARGET_PKG"; nap 5
dismiss_permission_dialogs "$TARGET_PKG"
evidence_checkpoint target_open "Target dibuka"
evidence_finalize completed "state manual"
