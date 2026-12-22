#!/usr/bin/env bash
# Builds android/build/mimizuku.apk with the Android SDK tools only (no Gradle).
#   ./build.sh             uses the address in android/server-url
#   SERVER=http://127.0.0.1:8791 OUT=test ./build.sh    a test build (plain HTTP and debugging allowed)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"; export PATH="$JAVA_HOME/bin:$PATH"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"; TOOLS="$SDK/build-tools/36.0.0"; JAR="$SDK/platforms/android-36/android.jar"
SERVER="${SERVER:-$(cat server-url)}"; OUT="${OUT:-mimizuku}"
KEYS="$HOME/.local/share/mimizuku"   # keep it: an update must be signed with the same key

W="build/work-$OUT"; rm -rf "$W"; mkdir -p "$W/gen" "$W/classes" "$W/server/values" "$KEYS"
printf '<resources><string name="server" translatable="false">%s</string></resources>' "${SERVER%/}" > "$W/server/values/server.xml"
if [[ ! -f "$KEYS/android.keystore" ]]; then
  (umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$KEYS/password"
   keytool -genkeypair -keystore "$KEYS/android.keystore" -storepass:file "$KEYS/password" -alias mimizuku \
     -keyalg RSA -keysize 3072 -validity 20000 -dname "CN=Mimizuku" 2>/dev/null)
fi
EXTRA=(); MANIFEST=AndroidManifest.xml
if [[ "$SERVER" == http://* ]]; then
  EXTRA=(--debug-mode); MANIFEST="$W/AndroidManifest.xml"
  sed 's/<application/<application android:usesCleartextTraffic="true"/' AndroidManifest.xml > "$MANIFEST"
fi
"$TOOLS/aapt2" compile --dir res -o "$W/res.zip"
"$TOOLS/aapt2" compile --dir "$W/server" -o "$W/server.zip"
OVERLAY=()   # your own icons or colors, not in the repository
if [[ -d personal/res ]]; then
  "$TOOLS/aapt2" compile --dir personal/res -o "$W/personal.zip"; OVERLAY=(--auto-add-overlay -R "$W/personal.zip")
fi
VERSION="$(git rev-list --count HEAD)"
"$TOOLS/aapt2" link -o "$W/base.apk" -I "$JAR" --manifest "$MANIFEST" --java "$W/gen" "${EXTRA[@]}" \
  --min-sdk-version 33 --target-sdk-version 36 --version-code "$VERSION" --version-name "1.$VERSION" "${OVERLAY[@]}" "$W/res.zip" "$W/server.zip"
javac -nowarn -Xlint:-options --release 17 -cp "$JAR" -d "$W/classes" $(find src "$W/gen" -name '*.java')
"$TOOLS/d8" --release --min-api 33 --lib "$JAR" --output "$W" $(find "$W/classes" -name '*.class')
jar --update --no-manifest --file "$W/base.apk" -C "$W" classes.dex
"$TOOLS/zipalign" -f 4 "$W/base.apk" "$W/aligned.apk"
"$TOOLS/apksigner" sign --ks "$KEYS/android.keystore" --ks-pass "file:$KEYS/password" --out "build/$OUT.apk" "$W/aligned.apk"
rm -rf "$W" "build/$OUT.apk.idsig"
echo "android/build/$OUT.apk ($(du -h "build/$OUT.apk" | cut -f1), version 1.$VERSION)"
