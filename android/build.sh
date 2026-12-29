#!/bin/sh
# Builds the Android app with Ubuntu's Android tools, without Android Studio or Gradle.
# Needs: a JDK, aapt, dalvik-exchange, zipalign, apksigner, and the Android 14 framework jar
# (Maven Central: org.robolectric:android-all:14-robolectric-10818077).
# Usage: ANDROID_JAR=/path/android-all-14.jar [KEYSTORE=/path/key] ./build.sh [out.apk]
# Android only installs an update signed with the same key, so keep the keystore somewhere safe.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
: "${ANDROID_JAR:?set ANDROID_JAR to the android-all jar}"
VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$HERE/../package.json" | head -1)
CODE=$(echo "$VERSION" | awk -F. '{ print $1 * 10000 + $2 * 100 + $3 }')
OUT=${1:-"$HERE/Cheapgeist-$VERSION.apk"}
KEYSTORE=${KEYSTORE:-"$HERE/signing.keystore"}
WORK=$(mktemp -d)
mkdir "$WORK/classes" "$WORK/gen" "$WORK/test"

javac -d "$WORK/test" "$HERE/java/app/cheapgeist/phone/Link.java" "$HERE/test/LinkTest.java"
java -cp "$WORK/test" LinkTest

aapt package -f -m -J "$WORK/gen" -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -I "$ANDROID_JAR"
javac -nowarn -Xlint:-options --release 8 -classpath "$ANDROID_JAR" -d "$WORK/classes" \
  $(find "$HERE/java" "$WORK/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=29 --output="$WORK/classes.dex" "$WORK/classes"
aapt package -f -M "$HERE/AndroidManifest.xml" -S "$HERE/res" -A "$HERE/assets" -I "$ANDROID_JAR" \
  --min-sdk-version 29 --target-sdk-version 34 --version-code "$CODE" --version-name "$VERSION" \
  -F "$WORK/unaligned.apk"
(cd "$WORK" && aapt add unaligned.apk classes.dex >/dev/null)
zipalign -f 4 "$WORK/unaligned.apk" "$WORK/aligned.apk"

[ -f "$KEYSTORE" ] || keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android \
  -alias cheapgeist -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Cheapgeist"
apksigner sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android --out "$OUT" "$WORK/aligned.apk"
rm -f "$OUT.idsig"
echo "Built $OUT"
