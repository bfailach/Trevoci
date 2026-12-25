# Trevoci

A personal spoken tutor for Italian, French and Mandarin on Android. The tutors,
artwork, scenes and prompts are original.

## Install

1. Copy `trevoci-0.1.0.apk` to the phone (Android 8 or later) and open it. Android asks
   once to allow installs from the app you opened it with.
2. In Settings, paste a Claude API key from platform.claude.com.
3. If a language stays silent, use Settings, Android voice settings to install its voice.

## Layout

- `web/` is the interface: `tutor.js` (prompts and Claude calls), `store.js` (learning
  data), `voice.js` (speech), `compare.js` (say-it-again check), `stage.js` (drawings).
- `app/src/main/java` is the Android shell: speech recognition, speech output, key storage.
- `build.sh` makes the APK. It does not use Gradle, and there is no Android Studio project.

## Build and test

    npm ci
    npm test
    TREVOCI_KEYSTORE=... TREVOCI_KEYSTORE_PASSWORD=... ./build.sh
    PLAYWRIGHT=/path/to/playwright node test/screens.mjs /tmp

Raise `versionCode` in `AndroidManifest.xml` for each release. Keep the keystore: an APK
signed with another key will not install over this one, and uninstalling erases your data.

## Limits

- Say-it-again shows which words the phone recognized. It is not a pronunciation score,
  and a Mandarin tone error can go unnoticed when context gives the word away.
- Speech recognition usually needs the internet and Google's speech service.
- The API key is encrypted on the phone but the app itself can read it. Set a monthly
  spend limit in the Claude Console.
