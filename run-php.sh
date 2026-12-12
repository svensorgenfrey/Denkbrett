#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
exec php -S "127.0.0.1:${PORT:-4174}" -t .
