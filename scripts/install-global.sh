#!/usr/bin/env bash
#
# Install the RelayHub CLI as a global `relayhub` command pointing at this
# checkout, so you can run it from any directory.
#
# Usage:
#   bash scripts/install-global.sh            # build (if needed) + link
#   bash scripts/install-global.sh --uninstall # remove the global command
#
set -euo pipefail

BIN_NAME="relayhub"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLI_ENTRY="$ROOT_DIR/dist/cli/index.js"
MODE="install"

usage() {
  cat <<'EOF'
Usage: scripts/install-global.sh [--uninstall] [--help]

Installs a global `relayhub` command that points at this checkout.

Options:
  --uninstall   Remove the global command and npm link
  -h, --help    Show this help

The script writes to the first writable location it finds:
  1. npm's global prefix (when writable)
  2. ~/.local/bin (fallback, symlink to dist/cli/index.js)
EOF
}

for arg in "$@"; do
  case "$arg" in
    --uninstall) MODE="uninstall" ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "Unknown argument: $arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

writable_dir() {
  [[ -d "$1" && -w "$1" ]]
}

make_writable_dir() {
  mkdir -p "$1" 2>/dev/null || return 1
  writable_dir "$1"
}

test_writable() {
  local dir="$1" probe
  probe="$(mktemp "${dir}/.relayhub-write-probe.XXXXXX" 2>/dev/null)" || return 1
  rm -f "$probe"
}

# ---------------------------------------------------------------- uninstall
if [[ "$MODE" == "uninstall" ]]; then
  if command -v npm >/dev/null 2>&1; then
    npm unlink -g relay-hub >/dev/null 2>&1 || true
  fi
  if [[ -L "$HOME/.local/bin/$BIN_NAME" ]]; then
    rm -f "$HOME/.local/bin/$BIN_NAME"
  fi
  echo "Global command '$BIN_NAME' dihapus."
  exit 0
fi

# ------------------------------------------------------------------- install
if [[ ! -f "$ROOT_DIR/package.json" ]]; then
  echo "Bukan direktori proyek relay-hub: $ROOT_DIR" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Node.js/npm tidak ditemukan. Butuh Node.js 24+." >&2
  exit 1
fi

if [[ ! -f "$CLI_ENTRY" ]]; then
  echo "dist/cli/index.js belum ada -> building..."
  (cd "$ROOT_DIR" && npm run build)
fi

# tsc emits 0644; the CLI needs the executable bit to be invocable.
chmod +x "$CLI_ENTRY" 2>/dev/null || true

BIN_DIR=""

# 1) npm's global prefix, when writable
NPM_PREFIX="$(npm prefix -g 2>/dev/null || true)"
if [[ -n "$NPM_PREFIX" ]]; then
  NPM_BIN_DIR="$NPM_PREFIX/bin"
  if writable_dir "$NPM_BIN_DIR" && test_writable "$NPM_BIN_DIR"; then
    if (cd "$ROOT_DIR" && npm link >/dev/null 2>&1); then
      BIN_DIR="$NPM_BIN_DIR"
    fi
  fi
fi

# 2) npm prefix under the user's home (fixes the common EACCES on root-owned prefixes)
if [[ -z "$BIN_DIR" ]]; then
  CUSTOM_PREFIX="${NPM_PREFIX_HOME:-$HOME/.npm-global}"
  if make_writable_dir "$CUSTOM_PREFIX" && test_writable "$CUSTOM_PREFIX/bin"; then
    if npm config set prefix "$CUSTOM_PREFIX" >/dev/null 2>&1; then
      if (cd "$ROOT_DIR" && npm link >/dev/null 2>&1); then
        BIN_DIR="$CUSTOM_PREFIX/bin"
      fi
    fi
  fi
fi

# 3) plain symlink fallback (no npm global state involved)
if [[ -z "$BIN_DIR" ]]; then
  LOCAL_BIN_DIR="$HOME/.local/bin"
  if make_writable_dir "$LOCAL_BIN_DIR" && test_writable "$LOCAL_BIN_DIR"; then
    chmod +x "$CLI_ENTRY" 2>/dev/null || true
    ln -sfn "$CLI_ENTRY" "$LOCAL_BIN_DIR/$BIN_NAME"
    BIN_DIR="$LOCAL_BIN_DIR"
  fi
fi

if [[ -z "$BIN_DIR" ]]; then
  echo "Gagal menentukan lokasi bin yang bisa ditulis." >&2
  echo "Coba manual: npm config set prefix ~/.npm-global && npm link" >&2
  exit 1
fi

# ----------------------------------------------------------------- verify
BIN_PATH="$BIN_DIR/$BIN_NAME"
if [[ ! -x "$BIN_PATH" ]]; then
  echo "Binary tidak ditemukan atau tidak bisa dijalankan: $BIN_PATH" >&2
  exit 1
fi

if "$BIN_PATH" --help >/dev/null 2>&1; then
  echo "OK: $BIN_NAME terpasang -> $BIN_PATH"
  if [[ ":$PATH:" != *":$BIN_DIR:"* ]]; then
    echo
    echo "Tapi '$BIN_NAME' belum ada di PATH. Tambahkan ke shell profile Anda:" >&2
    echo "  export PATH=\"$BIN_DIR:\$PATH\"" >&2
  else
    echo "    $(command -v "$BIN_NAME")"
  fi
  echo "Jalankan dari mana saja:  $BIN_NAME --help"
  echo "Kode berubah?  npm run build   (link npm link / symlink ikut terpakai)"
else
  echo "Installed, tapi '$BIN_NAME --help' gagal dijalankan." >&2
  exit 1
fi