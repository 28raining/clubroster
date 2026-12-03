#!/usr/bin/env sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: DATABASE_URL=... [BACKUP_ENCRYPTION_PASSPHRASE=...] $0 <backup-file.dump|backup-file.dump.enc>" >&2
  exit 1
fi

INPUT_FILE="$1"
if [ ! -f "$INPUT_FILE" ]; then
  echo "ERROR: Backup file not found: $INPUT_FILE" >&2
  exit 1
fi

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is required" >&2
  exit 1
fi

TMP_DUMP="$INPUT_FILE"
CLEANUP_TMP=0

case "$INPUT_FILE" in
  *.enc)
    if [ -z "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
      echo "ERROR: BACKUP_ENCRYPTION_PASSPHRASE is required to decrypt $INPUT_FILE" >&2
      exit 1
    fi
    TMP_DUMP="$(mktemp /tmp/clubroster-restore-XXXXXX)"
    CLEANUP_TMP=1
    echo "[restore] Decrypting $INPUT_FILE..."
    openssl enc -d -aes-256-cbc -pbkdf2 \
      -in "$INPUT_FILE" \
      -out "$TMP_DUMP" \
      -pass env:BACKUP_ENCRYPTION_PASSPHRASE
    ;;
esac

echo "[restore] Restoring PostgreSQL dump into target database..."
pg_restore --clean --if-exists --no-owner --no-acl -d "$DATABASE_URL" "$TMP_DUMP"

if [ "$CLEANUP_TMP" -eq 1 ]; then
  rm -f "$TMP_DUMP"
fi

echo "[restore] Database restored successfully."
