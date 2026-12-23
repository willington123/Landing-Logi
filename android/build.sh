#!/usr/bin/env bash
# Builds «Konnexa Llamadas» with the Android SDK tools alone (platform 34, build-tools 35.0.0) into
# public/descargas/konnexa-llamadas.apk. Needs ANDROID_HOME and the signing key, which is NOT in the repository:
#   KEYSTORE=/path/konnexa-llamadas.jks KEYSTORE_PASS=... android/build.sh
# An update must be signed with the same key and have a higher versionCode in AndroidManifest.xml.
# For tests against another server: SERVER=http://10.0.2.2:3100 OUT=/tmp/test.apk android/build.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tools="$ANDROID_HOME/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-34/android.jar"
out="${OUT:-$here/../public/descargas/konnexa-llamadas.apk}"
w="$(mktemp -d)"
trap 'rm -rf "$w"' EXIT
cp -r "$here/res" "$here/AndroidManifest.xml" "$w/"
if [ -n "${SERVER:-}" ]; then
  sed -i "s#https://konnexa.lat#$SERVER#" "$w/res/values/strings.xml"
  sed -i 's/usesCleartextTraffic="false"/usesCleartextTraffic="true"/' "$w/AndroidManifest.xml"
fi
mkdir -p "$w/gen" "$w/classes" "$w/dex" "$(dirname "$out")"
"$tools/aapt2" compile --dir "$w/res" -o "$w/res.zip"
"$tools/aapt2" link -I "$jar" --manifest "$w/AndroidManifest.xml" --java "$w/gen" -o "$w/base.apk" "$w/res.zip"
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$jar:$tools/core-lambda-stubs.jar" -d "$w/classes" $(find "$here/src" "$w/gen" -name '*.java')
"$tools/d8" --release --lib "$jar" --min-api 26 --output "$w/dex" $(find "$w/classes" -name '*.class')
(cd "$w/dex" && zip -q "$w/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$w/base.apk" "$w/aligned.apk"
"$tools/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --out "$out" "$w/aligned.apk"
rm -f "$out.idsig"
"$tools/apksigner" verify --print-certs "$out" | grep "SHA-256"
