#!/usr/bin/env bash
# Run only on a disposable CI emulator. Never connect a learner device here.
# Checks actual signed install-in-place and sandbox continuity. This is not
# a signed-in project/backup recovery test, nor a physical phone test.
set -euo pipefail
CANDIDATE="${1:?candidate APK}"
BUILD="${2:?candidate versionCode}"
PKG=com.easy.research
ADB="$ANDROID_HOME/platform-tools/adb"
EMU="$ANDROID_HOME/emulator/emulator"
SDK="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
AVD="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"
SERIAL=emulator-5554
export ANDROID_SERIAL="$SERIAL"
TMP="$(mktemp -d)"
# Keep AVD creation and lookup in exactly the same disposable directory.
unset ANDROID_SDK_HOME
export ANDROID_USER_HOME="$TMP/android-home"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
PID=
trap 'if [ -n "$PID" ]; then "$ADB" -s "$SERIAL" emu kill >/dev/null 2>&1 || kill "$PID" 2>/dev/null || :; fi; rm -rf "$TMP"' EXIT
if [ -r /dev/kvm ] && [ -w /dev/kvm ]; then
  ACCEL=on
else
  ACCEL=off
  export ANDROID_I_WANT_MY_TCG=yes
  echo 'Runner has no KVM; using Android emulator software acceleration for this test.'
fi
# Download the public old signed release and install the exact candidate.
curl -fsSL --retry 3 --max-time 180 https://github.com/Gussaay/easy-medical-research/releases/download/latest/easy-research.apk -o "$TMP/old.apk"
"$SDK" 'system-images;android-35;google_apis;x86_64' >/dev/null
printf 'no\n' | "$AVD" create avd --name research_upgrade_ci --package 'system-images;android-35;google_apis;x86_64' --path "$ANDROID_AVD_HOME/research_upgrade_ci.avd" --force
"$AVD" list avd
test -f "$ANDROID_AVD_HOME/research_upgrade_ci.ini"
test -f "$ANDROID_AVD_HOME/research_upgrade_ci.avd/config.ini"
"$EMU" -list-avds | grep -Fx research_upgrade_ci
"$EMU" -avd research_upgrade_ci -port 5554 -accel "$ACCEL" -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >"$TMP/emulator.log" 2>&1 &
PID=$!
if ! timeout 600 "$ADB" wait-for-device; then tail -40 "$TMP/emulator.log"; exit 1; fi
for i in $(seq 1 450); do
  [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
  if ! kill -0 "$PID" 2>/dev/null; then tail -40 "$TMP/emulator.log"; exit 1; fi
  sleep 2
done
test "$("$ADB" shell getprop sys.boot_completed | tr -d '\r')" = 1
"$ADB" root >/dev/null
timeout 60 "$ADB" wait-for-device
test "$("$ADB" shell id -u | tr -d '\r')" = 0
# Keep this test entirely offline (no Firebase user, no production writes).
"$ADB" shell cmd connectivity airplane-mode enable >/dev/null
"$ADB" shell svc wifi disable
"$ADB" shell svc data disable
test "$("$ADB" shell settings get global airplane_mode_on | tr -d '\r')" = 1
# Emulator ethernet may remain active: explicitly reject outbound network
# from the Android guest before launching either APK.
"$ADB" shell 'iptables -I OUTPUT 1 ! -o lo -j REJECT'
"$ADB" shell 'ip6tables -I OUTPUT 1 ! -o lo -j REJECT'
"$ADB" install "$TMP/old.apk" | grep -q 'Success'
uid_before="$("$ADB" shell dumpsys package "$PKG" | sed -nE 's/^[[:space:]]*(userId|appId)=([0-9]+).*/\2/p' | head -1 | tr -d '\r')"
[[ "$uid_before" =~ ^[0-9]+$ ]]
"$ADB" shell input keyevent 82
launch() {
  "$ADB" shell am start -W -n "$PKG/.MainActivity" >"$TMP/start.txt"
  grep -q 'Status: ok' "$TMP/start.txt"
  sleep 5
  "$ADB" shell pidof "$PKG" >/dev/null
}
launch
"$ADB" shell am force-stop "$PKG"
"$ADB" shell "mkdir -p /data/user/0/$PKG/files; printf 'synthetic-upgrade-marker' >/data/user/0/$PKG/files/ci-upgrade-marker; chown $uid_before:$uid_before /data/user/0/$PKG/files/ci-upgrade-marker"
"$ADB" install -r "$CANDIDATE" | grep -q 'Success'
uid_after="$("$ADB" shell dumpsys package "$PKG" | sed -nE 's/^[[:space:]]*(userId|appId)=([0-9]+).*/\2/p' | head -1 | tr -d '\r')"
test "$uid_after" = "$uid_before"
installed="$("$ADB" shell dumpsys package "$PKG" | sed -nE 's/^[[:space:]]*versionCode=([0-9]+).*/\1/p' | head -1 | tr -d '\r')"
test "$installed" = "$BUILD"
launch
test "$("$ADB" shell cat "/data/user/0/$PKG/files/ci-upgrade-marker" | tr -d '\r')" = synthetic-upgrade-marker
echo "PASS: actual signed APK installed over old APK and launched offline; Android app UID and synthetic private-file marker retained."
echo "Scope: emulator only. No learner account, app-level unsynced records, OTA, actual backup restore, or physical handset checked."
