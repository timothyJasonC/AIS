#!/usr/bin/env bash
# ============================================================================
# DEPRECATED (2026-11-08): script ini jaman MariaDB (pakai client `mariadb`)
# dan TIDAK jalan lagi terhadap container PostgreSQL 17. Jangan dipakai —
# bootstrap BE (`app/core/seed.py`) sudah mengisi admin + kantor + periode +
# COA default, dan `docker compose exec -T be python -m app.scripts.seed_demo`
# mengisi data demo acak untuk uji laporan. File disimpan sebagai arsip.
# ============================================================================
# Seeds the fresh (2026-schema) `median` DB with reference/setup/sample data
# from the 2023 backup that ships inside the old .NET app (BackupDB folder).
#
# The 2023 backup contains its own older DDL (tables + procedures), which would
# clobber the newer schema in the main dump. So we import it into a throwaway
# staging schema `median_seed`, then copy only the columns that exist in BOTH
# schemas, column-mapped by name.
#
# Usage: ./db/seed_from_old_backup.sh   (run after `docker compose up -d db`)
set -euo pipefail
cd "$(dirname "$0")/.."

DB="median-db"
ROOT_PW="median_root"

echo "==> creating staging schema median_seed"
docker exec "$DB" mariadb -uroot -p"$ROOT_PW" -e "DROP DATABASE IF EXISTS median_seed; CREATE DATABASE median_seed DEFAULT CHARSET latin1 COLLATE latin1_swedish_ci;"

echo "==> importing 2023 backup into staging"
docker exec "$DB" sh -c "mariadb -uroot -p'$ROOT_PW' median_seed < /seed-data/backup_old.sql" 2>/dev/null

echo "==> generating column-mapped INSERTs"
TABLES=$(docker exec "$DB" mariadb -uroot -p"$ROOT_PW" -N -e "SELECT table_name FROM information_schema.tables WHERE table_schema='median_seed' AND table_type='BASE TABLE'")

MAPPING=/tmp/median_seed_mapping.sql
: > "$MAPPING"
for t in $TABLES; do
  COMMON=$(docker exec "$DB" mariadb -uroot -p"$ROOT_PW" -N -e "
    SELECT GROUP_CONCAT(CONCAT('\`', a.column_name, '\`') ORDER BY b.ordinal_position)
    FROM information_schema.columns a
    JOIN information_schema.columns b
      ON b.table_schema='median' AND b.table_name=a.table_name AND b.column_name=a.column_name
    WHERE a.table_schema='median_seed' AND a.table_name='$t';")
  if [ -n "$COMMON" ] && [ "$COMMON" != "NULL" ]; then
    echo "INSERT IGNORE INTO median.\`$t\` ($COMMON) SELECT $COMMON FROM median_seed.\`$t\`;" >> "$MAPPING"
  fi
done

echo "==> applying $(grep -c . "$MAPPING") table mappings"
docker exec -i "$DB" mariadb -uroot -p"$ROOT_PW" < "$MAPPING" 2>&1 | grep -v "^$" || true

echo "==> dropping staging schema"
docker exec "$DB" mariadb -uroot -p"$ROOT_PW" -e "DROP DATABASE median_seed;"

# Open the current accounting period: legacy *_update/_otorisasi/_delete SPs
# reject documents outside the EOM window stored in system_date.
echo "==> opening current period in system_date"
docker exec "$DB" mariadb -uroot -p"$ROOT_PW" median -e "
UPDATE system_date SET
  date_01 = DATE_FORMAT(CURDATE(), '%Y-%m-01'),
  date_02 = LAST_DAY(CURDATE()),
  date_03 = NULL
WHERE id_date = 'EOM';
UPDATE system_date SET date_01 = CURDATE(), date_02 = CURDATE() WHERE id_date = 'EOD';
UPDATE system_date SET
  date_01 = MAKEDATE(YEAR(CURDATE()), 1),
  date_02 = MAKEDATE(YEAR(CURDATE()) + 1, 1) - INTERVAL 1 DAY
WHERE id_date = 'EOY';"

echo "==> done. spot checks:"
docker exec "$DB" mariadb -uroot -p"$ROOT_PW" median -e "SELECT 'setup_kantor' t, COUNT(*) c FROM setup_kantor UNION ALL SELECT 'ref_umum_detil', COUNT(*) FROM ref_umum_detil UNION ALL SELECT 'setup_gl_master', COUNT(*) FROM setup_gl_master UNION ALL SELECT 'setup_references', COUNT(*) FROM setup_references UNION ALL SELECT 'setup_taxes', COUNT(*) FROM setup_taxes UNION ALL SELECT 'system_date', COUNT(*) FROM system_date UNION ALL SELECT 'vendor', COUNT(*) FROM vendor;"
