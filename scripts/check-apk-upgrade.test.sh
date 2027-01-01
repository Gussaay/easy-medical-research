#!/usr/bin/env bash
# Verify the exact release guard with isolated tool-output fixtures. No real
# downloads, APKs, signing key, Firebase or provider calls occur in this test.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export ANDROID_HOME="$TMP/sdk"
export FIXTURES="$TMP"
mkdir -p "$ANDROID_HOME/build-tools/36.0.0" "$TMP/bin"
cat > "$TMP/bin/curl" <<'MOCK'
#!/bin/bash
set -euo pipefail
while (($#)); do
  case "$1" in
    -o) touch "$2"; exit 0 ;;
    *native-version.json) cat "$FIXTURES/manifest"; exit 0 ;;
  esac
  shift
done
exit 1
MOCK
cat > "$ANDROID_HOME/build-tools/36.0.0/apksigner" <<'MOCK'
#!/bin/bash
set -euo pipefail
case "${@: -1}" in
  */live.apk) cat "$FIXTURES/live";;
  *) [ ! -e "$FIXTURES/invalid-signature" ] || exit 1
     cat "$FIXTURES/candidate";;
esac
MOCK
cat > "$ANDROID_HOME/build-tools/36.0.0/aapt" <<'MOCK'
#!/bin/bash
set -euo pipefail
case "${@: -1}" in
  */live.apk) cat "$FIXTURES/live-badging";;
  *) cat "$FIXTURES/candidate-badging";;
esac
MOCK
chmod +x "$TMP/bin/curl" "$ANDROID_HOME/build-tools/36.0.0/"*
export PATH="$TMP/bin:$PATH"
A="$(printf '%064d' 1)"
B="$(printf '%064d' 2)"
printf "package: name='com.easy.research' versionCode='235' versionName='1.0.235'\n" > "$TMP/live-badging"
printf "package: name='com.easy.research' versionCode='236' versionName='1.0.236'\n" > "$TMP/candidate-badging"
printf '{"latestNativeBuild":235}\n' > "$TMP/manifest"
old() { printf 'Signer #1 certificate SHA-256 digest: %s\n' "$1"; }
# Exact observed new Android SDK label.
new() { printf 'V3.0 Signer: certificate SHA-256 digest: %s\n' "$1"; }
run_ok() {
  if ! bash "$ROOT/scripts/check-apk-upgrade.sh" "$TMP/candidate.apk" 236 >"$TMP/result" 2>&1; then
    cat "$TMP/result"; echo "Expected success: $1" >&2; exit 1
  fi
  grep -q 'APK identity verified' "$TMP/result"
  echo "PASS: $1"
}
run_bad() {
  if bash "$ROOT/scripts/check-apk-upgrade.sh" "$TMP/candidate.apk" 236 >"$TMP/result" 2>&1; then
    echo "Expected refusal: $1" >&2; exit 1
  fi
  grep -Fq "$2" "$TMP/result" || { cat "$TMP/result"; exit 1; }
  echo "PASS: $1"
}
old "$A" > "$TMP/live"; old "$A" > "$TMP/candidate"
run_ok 'legacy label'
new "$A" > "$TMP/live"; new "$A" > "$TMP/candidate"
run_ok 'observed V3.0 label'
old "$A" > "$TMP/candidate"
run_ok 'same certificate across output formats'
printf 'V2 Signer #1: certificate SHA-256 digest: %s\nV3.0 Signer: certificate SHA-256 digest: %s\n' "$A" "$A" > "$TMP/candidate"
run_ok 'duplicate signer across schemes'
new "$B" > "$TMP/candidate"
run_bad 'different certificate' 'Release signature differs'
{ new "$A"; new "$B"; } > "$TMP/candidate"
run_bad 'extra certificate' 'Release signature differs'
{ new "$A"; new 'abc'; } > "$TMP/candidate"
run_bad 'malformed additional digest' 'Could not parse verified candidate'
printf 'Source Stamp certificate SHA-256 digest: %s\n' "$A" > "$TMP/candidate"
run_bad 'source stamp is not an APK signer' 'Could not parse verified candidate'
printf 'V9.0 Unrecognized Signer: certificate SHA-256 digest: %s\n' "$A" > "$TMP/candidate"
run_bad 'unknown signer format' 'Could not parse verified candidate'
new "$A" > "$TMP/candidate"
touch "$TMP/invalid-signature"
run_bad 'cryptographically invalid candidate' 'Candidate APK signature verification failed'
rm "$TMP/invalid-signature"
printf "package: name='com.other.app' versionCode='236'\n" > "$TMP/candidate-badging"
run_bad 'wrong package identity' 'APK package name changed'
printf "package: name='com.easy.research' versionCode='234'\n" > "$TMP/candidate-badging"
run_bad 'downgrade' 'Candidate APK version does not advance'
printf "package: name='com.easy.research' versionCode='236'\n" > "$TMP/candidate-badging"
printf '{"latestNativeBuild":236}\n' > "$TMP/manifest"
run_bad 'hosted build does not advance' 'Candidate would not increase the hosted release build'
