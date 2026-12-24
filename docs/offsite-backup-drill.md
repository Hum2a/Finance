# Offsite Backup & Periodic Restore Drill Runbook (PRJ-2064)

## Goals
- Keep encrypted offsite copies of the Finance database outside the primary Neon project.
- Verify backups actually restore via a periodic non-production drill at least every 90 days.
- Never store plaintext dumps or decryption keys in Git or CI logs.

## Schedule (recommended)
- **Daily** encrypted dump uploaded to offsite object storage (versioned bucket, lifecycle retention managed by `planBackupRetention`).
- **Quarterly (<= 90 days)** restore drill into an isolated ephemeral database branch:
  1. Download latest offsite backup and verify SHA-256 checksum matches metadata.
  2. Decrypt with the current keyring `keyId` (keep previous key IDs until all retained backups roll off).
  3. Restore into a fresh ephemeral Postgres branch (never production).
  4. Verify RLS is enabled and row counts match the recorded manifest.
  5. Record a `RestoreDrillRecord` and evaluate with `evaluateBackupDrillHealth`.
  6. Destroy the ephemeral branch.

## Owner-only setup required for live automation
- Provision offsite encrypted object storage bucket and write-only credentials.
- Configure CI/scheduler secrets (`BACKUP_ENCRYPTION_KEY`, `OFFSITE_BUCKET_ENDPOINT`, etc.).
- Rotate encryption keys annually using versioned `keyId` values.
