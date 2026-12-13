#!/bin/sh
# تثبيت المشغّل المستقل على Raspberry Pi (أو أي Linux عليه systemd)
#   sudo sh standalone/install-pi.sh
# بعدها: حط كارت أو فلاشة عليها فولدر ARABMATRIX، والعرض يشتغل لوحده.
set -e
DEST=/opt/arabmatrix
SRC=$(cd "$(dirname "$0")/.." && pwd)

if [ "$(id -u)" != 0 ]; then echo "Run with sudo"; exit 1; fi
if ! command -v node >/dev/null 2>&1; then
  echo "Installing Node.js…"
  apt-get update && apt-get install -y nodejs npm
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 18 ]; then echo "Node.js 18 or newer is needed (found $(node -v))"; exit 1; fi

mkdir -p "$DEST/engine" "$DEST/public/shared" "$DEST/standalone"
cp "$SRC"/standalone/*.js "$DEST/standalone/"
cp "$SRC"/engine/*.js "$DEST/engine/"
cp "$SRC"/public/shared/*.js "$DEST/public/shared/"
cp "$SRC/player.js" "$DEST/"
# المشغّل محتاج serialport بس (لـ USB-DMX، اختياري)
cat > "$DEST/package.json" <<'JSON'
{ "name": "arabmatrix-standalone", "private": true, "type": "module", "optionalDependencies": { "serialport": "^13.0.0" } }
JSON
(cd "$DEST" && npm install --omit=dev --no-audit --no-fund) || echo "serialport not installed: USB-DMX output disabled (Art-Net/sACN/DDP still work)"

cat > /etc/systemd/system/arabmatrix-player.service <<UNIT
[Unit]
Description=ArabMatrix standalone card player
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=$(command -v node) $DEST/standalone/arabmatrix-player.js --automount
Restart=always
RestartSec=2
User=root

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now arabmatrix-player
echo "Done. Logs: journalctl -u arabmatrix-player -f   ·   Control page: http://$(hostname -I | awk '{print $1}'):8090/"
