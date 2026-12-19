#!/bin/bash
# Forced SSH command. Only export the selected data. No interactive shells.
set -euo pipefail
export PATH=/usr/bin:/bin
umask 077
case "${SSH_ORIGINAL_COMMAND:-}" in
  request|status|gate|ungate|gate-check)
    exec python3 -IB /opt/d9backup/control.py
    ;;
  mariadb)
    nice -n 12 mariadb-dump --defaults-file=/etc/deuterium-backup-v24/mariadb.cnf \
      --host=127.0.0.1 --port=3306 --protocol=TCP --single-transaction --quick \
      --skip-lock-tables --routines --events --triggers --hex-blob --no-tablespaces \
      --databases deuterium_backend | gzip -1c
    ;;
  linux-files)
    # The allow-list contains relative paths, never the entire McPatch store.
    cd /
    nice -n 12 tar --create --file=- --dereference --verbatim-files-from \
      --files-from=/etc/deuterium-backup-v24/daily-files.list | gzip -1c
    ;;
  *) exit 64 ;;
esac
