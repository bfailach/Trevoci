#!/bin/bash
# Makes trevoci-windows-<version>.zip: Trevoci, its two libraries from npm, and
# the official, signed Node.js program. Usage: ./package.sh <output folder>
set -euo pipefail
cd "$(dirname "$0")"

NODE_VERSION=v26.15.1
NODE=node-$NODE_VERSION-win-x64
NODE_SUM=d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e

out=$(realpath "$1")
version=$(node -p 'require("./package.json").version')
grep -q "VERSION = \"$version\"" main.mjs || { echo "main.mjs has another version than package.json" >&2; exit 1; }
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
app=$build/Trevoci/app
mkdir -p "$app" "$build/Trevoci/node"

cp -r main.mjs voices.mjs hearing.mjs tones.mjs tones.bin silero_vad.onnx unpack.mjs placement.mjs web package.json package-lock.json "$app/"
(cd "$app" && npm ci --silent --omit=dev --os=win32 --cpu=x64)
sed 's/$/\r/' Trevoci.cmd > "$build/Trevoci/Trevoci.cmd"
sed 's/$/\r/' README.md > "$build/Trevoci/README.txt"

curl -fsSL -o "$build/node.zip" "https://nodejs.org/dist/$NODE_VERSION/$NODE.zip"
echo "$NODE_SUM  $build/node.zip" | sha256sum --check --quiet
unzip -qj "$build/node.zip" "$NODE/node.exe" "$NODE/LICENSE" -d "$build/Trevoci/node"

rm -f "$out/trevoci-windows-$version.zip"
(cd "$build" && zip -qr "$out/trevoci-windows-$version.zip" Trevoci)
echo "$out/trevoci-windows-$version.zip"
