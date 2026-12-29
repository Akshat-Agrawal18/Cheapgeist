# Cheapgeist for Android

A small app that shows the Cheapgeist running on your computer. It holds no chats or API keys of its
own, so the computer has to be on with Cheapgeist running.

## Use it

1. On the computer: **Settings**, then **Phone**, and switch on **Let my phone connect**.
2. Install the APK on the phone (Android 10 or newer). Android will ask you to allow installs from
   wherever you opened it.
3. Scan the code on the computer with the phone's camera and open the link in Cheapgeist. Or copy the
   link on the computer and paste it into the app.

For use away from home, install [Tailscale](https://tailscale.com/download) on both, signed in to the
same account. Android checks for finished work about every 15 minutes in the background, so a
notification can arrive a little late.

## Build it

No Android Studio or Gradle. On Ubuntu:

    sudo apt install default-jdk aapt dalvik-exchange zipalign apksigner
    curl -LO https://repo1.maven.org/maven2/org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar
    ANDROID_JAR=$PWD/android-all-14-robolectric-10818077.jar ./build.sh

The first build makes a signing key, `signing.keystore`. Android only installs an update signed with
the same key, so keep that file safe and pass it as `KEYSTORE=` later. It is not committed.
