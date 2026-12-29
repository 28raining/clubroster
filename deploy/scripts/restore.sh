#!/usr/bin/env sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: SQLITE_DB_PATH=... [BACKUP_ENCRYPTION_PASSPHRASE=...] $0 <backup-file.sqlite|backup-file.sqlite.enc>" >&2
  exit 1
fi

INPUT_FILE="$1"
TARGET_DB="${SQLITE_DB_PATH:-./data/clubroster.db}"

if [ ! -f "$INPUT_FILE" ]; then
  echo "ERROR: Backup file not found: $INPUT_FILE" >&2
  exit 1
fi

TMP_DB="$INPUT_FILE"
CLEANUP_TMP=0

case "$INPUT_FILE" in
  *.enc)
    if [ -z "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
      echo "ERROR: BACKUP_ENCRYPTION_PASSPHRASE is required to decrypt $INPUT_FILE" >&2
      exit 1
    fi
    TMP_DB="$(mktemp /tmp/clubroster-restore-XXXXXX)"
    CLEANUP_TMP=1
    echo "[restore] Decrypting $INPUT_FILE..."
    openssl enc -d -aes-256-cbc -pbkdf2 \
      -in "$INPUT_FILE" \
      -out "$TMP_DB" \
      -pass env:BACKUP_ENCRYPTION_PASSPHRASE
    ;;
esac

mkdir -p "$(dirname "$TARGET_DB")"
if [ -f "$TARGET_DB" ]; then
  PRE_RESTORE_FILE="${TARGET_DB}.pre-restore-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
  echo "[restore] Saving current database snapshot to $PRE_RESTORE_FILE before restoring..."
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$TARGET_DB" ".backup '${PRE_RESTORE_FILE}'"
  else
    cp "$TARGET_DB" "$PRE_RESTORE_FILE"
  fi
fi
echo "[restore] Restoring SQLite database into $TARGET_DB..."
cp "$TMP_DB" "$TARGET_DB"

if [ "$CLEANUP_TMP" -eq 1 ]; then
  rm -f "$TMP_DB"
fi

echo "[restore] Database restored successfully."
