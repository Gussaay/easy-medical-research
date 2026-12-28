#!/usr/bin/env bash
# Ensure the official signed APK will replace, not conflict with, the latest
# published APK. This checks artifacts only: no installation or deployment.
set -euo pipefail
CANDIDATE="$1"
EXPECTED_BUILD="$2"
TOOLS="$(ls -d "${ANDROID_HOME:?ANDROID_HOME required}"/build-tools/* | sort -V | tail -1)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL --retry 3 --max-time 180 \
  'https://github.com/Gussaay/easy-medical-research/releases/download/latest/easy-research.apk' \
  -o "$TMP/live.apk"
"$TOOLS/apksigner" verify --print-certs "$TMP/live.apk" > "$TMP/live-certs"
"$TOOLS/apksigner" verify --print-certs "$CANDIDATE" > "$TMP/candidate-certs"
# Compare all signer certificates, without exposing the keystore or password.
sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p' "$TMP/live-certs" | sort > "$TMP/live-signers"
sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p' "$TMP/candidate-certs" | sort > "$TMP/candidate-signers"
[ -s "$TMP/live-signers" ]
[ -s "$TMP/candidate-signers" ]
cmp -s "$TMP/live-signers" "$TMP/candidate-signers" || { echo '::error::Release signature differs from the installed-app release.'; exit 1; }
"$TOOLS/aapt" dump badging "$TMP/live.apk" > "$TMP/live-badging"
"$TOOLS/aapt" dump badging "$CANDIDATE" > "$TMP/candidate-badging"
old_name="$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" "$TMP/live-badging")"
new_name="$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" "$TMP/candidate-badging")"
old_build="$(sed -n "s/^package: .*versionCode='\([0-9]*\)'.*/\1/p" "$TMP/live-badging")"
new_build="$(sed -n "s/^package: .*versionCode='\([0-9]*\)'.*/\1/p" "$TMP/candidate-badging")"
[ "$old_name" = 'com.easy.research' ] && [ "$new_name" = "$old_name" ] || { echo '::error::APK package name changed.'; exit 1; }
[[ "$old_build" =~ ^[0-9]+$ && "$new_build" =~ ^[0-9]+$ && "$EXPECTED_BUILD" =~ ^[0-9]+$ ]]
[ "$new_build" -eq "$EXPECTED_BUILD" ] && [ "$new_build" -ge "$old_build" ] || { echo '::error::Candidate APK version does not advance the release.'; exit 1; }
# The hosted manifest is authoritative. An equal version of the published
# APK can occur only during a retry after the APK upload but before Hosting.
live_build="$(curl -fsSL --retry 3 'https://easy-medical-research.web.app/native-version.json' | jq -er '.latestNativeBuild | select(type == "number")')"
[[ "$live_build" =~ ^[0-9]+$ ]]
[ "$new_build" -gt "$live_build" ] || { echo '::error::Candidate would not increase the hosted release build.'; exit 1; }
echo "APK identity verified: com.easy.research, matching signing certificate, hosted build $live_build -> candidate $new_build."
