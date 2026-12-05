#!/usr/bin/env sh
set -eu

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
SQLITE_DB_PATH="${SQLITE_DB_PATH:-./data/clubroster.db}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

if [ ! -f "$SQLITE_DB_PATH" ]; then
  echo "ERROR: SQLite database file not found at $SQLITE_DB_PATH" >&2
  exit 1
fi

RAW_FILE="${BACKUP_DIR}/clubroster-${TIMESTAMP}.sqlite"
FINAL_FILE="$RAW_FILE"

echo "[backup] Creating consistent SQLite backup from $SQLITE_DB_PATH..."
sqlite3 "$SQLITE_DB_PATH" ".backup '${RAW_FILE}'"

if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
  ENC_FILE="${RAW_FILE}.enc"
  echo "[backup] Encrypting backup with AES-256-CBC (PBKDF2)..."
  openssl enc -aes-256-cbc -pbkdf2 -salt \
    -in "$RAW_FILE" \
    -out "$ENC_FILE" \
    -pass env:BACKUP_ENCRYPTION_PASSPHRASE
  rm -f "$RAW_FILE"
  FINAL_FILE="$ENC_FILE"
fi

echo "[backup] Created: $FINAL_FILE"

if [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  echo "[backup] Uploading to S3/R2 bucket: ${BACKUP_S3_BUCKET}..."
  ENDPOINT_ARG=""
  if [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
    ENDPOINT_ARG="--endpoint-url ${BACKUP_S3_ENDPOINT}"
  fi
  # shellcheck disable=SC2086
  aws s3 cp $ENDPOINT_ARG "$FINAL_FILE" "s3://${BACKUP_S3_BUCKET}/clubroster/$(basename "$FINAL_FILE")"
  echo "[backup] Off-VM upload complete."
fi

# Prune old local backups
find "$BACKUP_DIR" -type f -name 'clubroster-*.sqlite*' -mtime +"$RETENTION_DAYS" -delete 2>/dev/null || true
echo "[backup] Done."
