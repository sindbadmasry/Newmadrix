#!/data/data/com.termux/files/usr/bin/sh
# تثبيت المشغّل المستقل على موبايل أندرويد (Termux)
#   sh standalone/install-termux.sh
# محتاج: Termux و Termux:Boot من F-Droid (مش Play Store)
set -e
SRC=$(cd "$(dirname "$0")/.." && pwd)
DEST="$HOME/arabmatrix"

if [ -z "$PREFIX" ] || [ ! -d "$PREFIX" ]; then echo "Run this inside Termux on Android"; exit 1; fi
command -v node >/dev/null 2>&1 || pkg install -y nodejs
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 18 ]; then echo "Node.js 18 or newer is needed (found $(node -v)): pkg upgrade"; exit 1; fi

# صلاحية قراءة ذاكرة الموبايل (علشان يلاقي فولدر ARABMATRIX عليها)
[ -d "$HOME/storage/shared" ] || termux-setup-storage || true

mkdir -p "$DEST/engine" "$DEST/public/shared" "$DEST/standalone"
cp "$SRC"/standalone/*.js "$DEST/standalone/"
cp "$SRC"/standalone/*.sh "$DEST/standalone/"
cp "$SRC"/engine/*.js "$DEST/engine/"
cp "$SRC"/public/shared/*.js "$DEST/public/shared/"
# من غير serialport: USB-DMX مش متاح على الموبايل، و Art-Net / sACN / DDP شغالين
echo '{ "name": "arabmatrix-standalone", "private": true, "type": "module" }' > "$DEST/package.json"

# تشغيل دايم: يرجع يشتغل لو وقع، ويمسك wake lock علشان أندرويد ما ينيّموش
cat > "$DEST/run.sh" <<RUN
#!/data/data/com.termux/files/usr/bin/sh
# نسخة واحدة بس
if [ -f "$DEST/run.pid" ] && kill -0 "\$(cat "$DEST/run.pid")" 2>/dev/null; then exit 0; fi
echo \$\$ > "$DEST/run.pid"
termux-wake-lock 2>/dev/null || true
cd "$DEST"
while true; do
  node standalone/arabmatrix-player.js "\$@" >> "$DEST/player.log" 2>&1
  sleep 2
done
RUN
chmod +x "$DEST/run.sh"

# يشتغل لوحده مع فتح الموبايل (Termux:Boot لازم يتفتح مرة واحدة بعد تثبيته)
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/arabmatrix-player.sh" <<BOOT
#!/data/data/com.termux/files/usr/bin/sh
exec "$DEST/run.sh"
BOOT
chmod +x "$HOME/.termux/boot/arabmatrix-player.sh"

# شغّله دلوقتي (run.sh مش بيشغّل نسخة تانية لو فيه واحدة شغالة)
nohup "$DEST/run.sh" >/dev/null 2>&1 &
sleep 2
echo
echo "Done. The player is running."
echo "  Control page on this phone:  http://localhost:8090/"
echo "  Log:                         tail -f $DEST/player.log"
echo "Important (once):"
echo "  1. Install Termux:Boot from F-Droid and open it once (auto start after reboot)."
echo "  2. Android Settings > Apps > Termux > Battery: Unrestricted / not optimized."
echo "  3. If the phone stays on the charger all the time, turn on its 'limit charge to 80%' option if it has one."
