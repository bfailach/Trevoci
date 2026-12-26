#!/bin/bash
# Makes orbish-windows-<version>.zip: Orbish, its two libraries from npm, and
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
app=$build/Orbish/app
mkdir -p "$app" "$build/Orbish/node"

cp -r main.mjs voices.mjs hearing.mjs tones.mjs silero_vad.onnx unpack.mjs placement.mjs web package.json package-lock.json "$app/"
(cd "$app" && npm ci --silent --omit=dev --os=win32 --cpu=x64)
sed 's/$/\r/' Orbish.cmd > "$build/Orbish/Orbish.cmd"
sed 's/$/\r/' README.md > "$build/Orbish/README.txt"

curl -fsSL -o "$build/node.zip" "https://nodejs.org/dist/$NODE_VERSION/$NODE.zip"
echo "$NODE_SUM  $build/node.zip" | sha256sum --check --quiet
unzip -qj "$build/node.zip" "$NODE/node.exe" "$NODE/LICENSE" -d "$build/Orbish/node"

rm -f "$out/orbish-windows-$version.zip"
(cd "$build" && zip -qr "$out/orbish-windows-$version.zip" Orbish)
echo "$out/orbish-windows-$version.zip"
