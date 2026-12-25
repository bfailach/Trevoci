#!/usr/bin/env bash
# Builds an installable APK without Gradle or Android Studio.
# Needs: node, a JDK, and on Ubuntu 24.04:
#   apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java
# Signing: set TREVOCI_KEYSTORE and TREVOCI_KEYSTORE_PASSWORD. Updates install
# over an existing copy only when they are signed with the same key.
set -euo pipefail
cd "$(dirname "$0")"

ANDROID_JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
OUT=build
MAIN=app/src/main
rm -rf "$OUT" "$MAIN/assets/www"
mkdir -p "$OUT/classes" "$MAIN/assets/www/fonts"

npx esbuild web/app.js --bundle --minify --target=chrome90 --outfile="$MAIN/assets/www/app.js"
cp web/index.html web/styles.css "$MAIN/assets/www/"
cp node_modules/@fontsource/caprasimo/files/caprasimo-latin-400-normal.woff2 "$MAIN/assets/www/fonts/caprasimo.woff2"
cp node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2 "$MAIN/assets/www/fonts/figtree.woff2"
cp node_modules/@fontsource-variable/figtree/files/figtree-latin-ext-wght-normal.woff2 "$MAIN/assets/www/fonts/figtree-ext.woff2"

javac --release 8 -Xlint:-options -encoding UTF-8 -classpath "$ANDROID_JAR" -d "$OUT/classes" "$MAIN"/java/app/trevoci/*.java
dalvik-exchange --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/classes"
aapt package -f -M "$MAIN/AndroidManifest.xml" -S "$MAIN/res" -A "$MAIN/assets" -I "$ANDROID_JAR" -F "$OUT/unsigned.apk"
(cd "$OUT" && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
apksigner sign --ks "$TREVOCI_KEYSTORE" --ks-pass env:TREVOCI_KEYSTORE_PASSWORD \
  --min-sdk-version 26 --out "$OUT/trevoci.apk" "$OUT/aligned.apk"
apksigner verify --min-sdk-version 26 "$OUT/trevoci.apk"
echo "Built $OUT/trevoci.apk"
