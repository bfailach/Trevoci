#!/bin/bash
# Makes orbish-windows-<version>.zip: Orbish, its libraries from npm, and the
# official Electron program. That program is only renamed, never changed: Windows
# has seen it on many PCs, while a file of our own making is new and was
# taken for a virus once. Usage: ./package.sh <output folder>
set -euo pipefail
cd "$(dirname "$0")"

ELECTRON_VERSION=v45.8.2
ELECTRON=electron-$ELECTRON_VERSION-win32-x64.zip
ELECTRON_SUM=995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3

out=$(realpath "$1")
version=$(node -p 'require("./package.json").version')
grep -q "VERSION = \"$version\"" server.mjs || { echo "server.mjs has another version than package.json" >&2; exit 1; }
[ "v$(node -p 'require("./package.json").devDependencies.electron')" = "$ELECTRON_VERSION" ] || { echo "package.json has another version of Electron" >&2; exit 1; }
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
root=$build/Orbish
app=$root/resources/app
mkdir -p "$root"

curl -fsSL -o "$build/electron.zip" "https://github.com/electron/electron/releases/download/$ELECTRON_VERSION/$ELECTRON"
echo "$ELECTRON_SUM  $build/electron.zip" | sha256sum --check --quiet
unzip -q "$build/electron.zip" -d "$root"
mv "$root/electron.exe" "$root/Orbish.exe"
mv "$root/LICENSE" "$root/LICENSE.electron.txt"
rm "$root/resources/default_app.asar"
find "$root/locales" -name '*.pak' ! -name en-US.pak -delete

mkdir "$app"
cp -r main.mjs server.mjs folders.mjs voices.mjs hearing.mjs tones.mjs silero_vad.onnx unpack.mjs placement.mjs icon.ico web package.json package-lock.json "$app/"
(cd "$app" && npm ci --silent --omit=dev --os=win32 --cpu=x64)
find "$app/node_modules" -type d -empty -delete
sed 's/$/\r/' README.md > "$root/README.txt"

rm -f "$out/orbish-windows-$version.zip"
(cd "$build" && zip -qr "$out/orbish-windows-$version.zip" Orbish)
echo "$out/orbish-windows-$version.zip"
