#!/bin/bash
# Forced SSH command. Only export the selected data. No interactive shells.
set -euo pipefail
export PATH=/usr/bin:/bin
umask 077
case "${SSH_ORIGINAL_COMMAND:-}" in
  preflight)
    test -r /etc/deuterium-backup-v24/daily-files.list
    mariadb --defaults-file=/etc/deuterium-backup-v24/mariadb.cnf --host=127.0.0.1 --port=3306 --protocol=TCP -BN deuterium_backend \
      -e "SELECT 1 FROM identities LIMIT 1; SELECT 1 FROM supply_orders LIMIT 1; SELECT 1 FROM supply_deliveries LIMIT 1; SELECT 1 FROM core_mail_receipts LIMIT 1; SELECT 1 FROM commerce_resources_v2 LIMIT 1; SELECT 1 FROM player_inventory_snapshots LIMIT 1" >/dev/null
    exec python3 -IB /opt/d9backup/control.py
    ;;
  request|confirm-restore|status|progress|gate|ungate|gate-check|recovery-gate|recovery-open)
    exec python3 -IB /opt/d9backup/control.py
    ;;
  mariadb)
    probe() {
      mariadb --defaults-file=/etc/deuterium-backup-v24/mariadb.cnf --host=127.0.0.1 --port=3306 --protocol=TCP -BN deuterium_backend \
        -e "SELECT CONCAT('-- D9 presence ',EXISTS(SELECT 1 FROM identities),EXISTS(SELECT 1 FROM supply_orders),EXISTS(SELECT 1 FROM supply_deliveries),EXISTS(SELECT 1 FROM core_mail_receipts),EXISTS(SELECT 1 FROM commerce_resources_v2),EXISTS(SELECT 1 FROM player_inventory_snapshots))"
    }
    { probe || exit 1
    nice -n 12 mariadb-dump --defaults-file=/etc/deuterium-backup-v24/mariadb.cnf \
      --host=127.0.0.1 --port=3306 --protocol=TCP --single-transaction --quick \
      --skip-lock-tables --routines --events --triggers --hex-blob --no-tablespaces \
      --databases deuterium_backend || exit 1
    probe || exit 1
    } | gzip -1c
    ;;
  linux-files)
    # The allow-list contains relative paths, never the entire McPatch store.
    cd /
    nice -n 12 tar --create --file=- --dereference --verbatim-files-from \
      --files-from=/etc/deuterium-backup-v24/daily-files.list | gzip -1c
    ;;
  *) exit 64 ;;
esac
