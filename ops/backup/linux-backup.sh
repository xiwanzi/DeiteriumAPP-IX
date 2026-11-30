#!/bin/sh
set -eu

agent=/usr/local/libexec/deuterium-backup-agent
config=/etc/deuterium-backup/agent.json
case "${1:-}" in
  db)
    batch=$(TZ=Asia/Singapore date +b_%Y%m%d_%H0000)
    exec "$agent" -config "$config" -batch "$batch" run db
    ;;
  cold)
    batch=$(TZ=Asia/Singapore date +b_%Y%m%d_050000)
    exec "$agent" -config "$config" -batch "$batch" run cold
    ;;
  preflight|runs)
    exec "$agent" -config "$config" "$1"
    ;;
  *)
    printf '%s\n' 'Usage: linux-backup.sh preflight|runs|db|cold' >&2
    exit 2
    ;;
esac
