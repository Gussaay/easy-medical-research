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
# Both older "Signer #1" and current "V3.0 Signer" output are legitimate.
# Keep the comparison fail-closed: require a successful cryptographic verify
# and a nonempty, well-formed set of certificate digests for each artifact.
extract_signers() {
  local label="$1" input="$2" output="$3"
  # Do not accept arbitrary digest lines (e.g. a source stamp or public key).
  # Deduplicate repeated certificates reported by multiple schemes.
  if ! awk '
    /^(V[0-9]+([.][0-9]+)? )?Signer( #[0-9]+)?:? certificate SHA-256 digest:/ {
      digest=$0
      sub(/^.*certificate SHA-256 digest:[[:space:]]*/, "", digest)
      sub(/[[:space:]]+$/, "", digest)
      if (length(digest) != 64 || digest !~ /^[0-9a-fA-F]+$/) bad=1
      else { print tolower(digest); count++ }
      next
    }
    /Signer.*certificate SHA-256 digest:/ { bad=1 }
    END { if (bad || !count) exit 1 }
  ' "$input" | LC_ALL=C sort -u > "$output"; then
    echo "::error::Could not parse verified $label APK signer certificate SHA-256 digests." >&2
    return 1
  fi
}
"$TOOLS/apksigner" verify --print-certs "$TMP/live.apk" > "$TMP/live-certs" || { echo '::error::Published APK signature verification failed.' >&2; exit 1; }
"$TOOLS/apksigner" verify --print-certs "$CANDIDATE" > "$TMP/candidate-certs" || { echo '::error::Candidate APK signature verification failed.' >&2; exit 1; }
extract_signers published "$TMP/live-certs" "$TMP/live-signers"
extract_signers candidate "$TMP/candidate-certs" "$TMP/candidate-signers"
cmp -s "$TMP/live-signers" "$TMP/candidate-signers" || { echo '::error::Release signature differs from the installed-app release.' >&2; exit 1; }
"$TOOLS/aapt" dump badging "$TMP/live.apk" > "$TMP/live-badging"
"$TOOLS/aapt" dump badging "$CANDIDATE" > "$TMP/candidate-badging"
old_name="$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" "$TMP/live-badging")"
new_name="$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" "$TMP/candidate-badging")"
old_build="$(sed -n "s/^package: .*versionCode='\([0-9]*\)'.*/\1/p" "$TMP/live-badging")"
new_build="$(sed -n "s/^package: .*versionCode='\([0-9]*\)'.*/\1/p" "$TMP/candidate-badging")"
[ "$old_name" = 'com.easy.research' ] && [ "$new_name" = "$old_name" ] || { echo '::error::APK package name changed.'; exit 1; }
[[ "$old_build" =~ ^[0-9]+$ && "$new_build" =~ ^[0-9]+$ && "$EXPECTED_BUILD" =~ ^[0-9]+$ ]] || { echo '::error::Cannot establish numeric APK build numbers.' >&2; exit 1; }
[ "$new_build" -eq "$EXPECTED_BUILD" ] && [ "$new_build" -ge "$old_build" ] || { echo '::error::Candidate APK version does not advance the release.'; exit 1; }
# The hosted manifest is authoritative. An equal version of the published
# APK can occur only during a retry after the APK upload but before Hosting.
live_build="$(curl -fsSL --retry 3 'https://easy-medical-research.web.app/native-version.json' | jq -er '.latestNativeBuild | select(type == "number")')"
[[ "$live_build" =~ ^[0-9]+$ ]] || { echo '::error::Hosted manifest has no valid numeric build.' >&2; exit 1; }
[ "$new_build" -gt "$live_build" ] || { echo '::error::Candidate would not increase the hosted release build.'; exit 1; }
echo "APK identity verified: com.easy.research, matching signing certificate, hosted build $live_build -> candidate $new_build."
