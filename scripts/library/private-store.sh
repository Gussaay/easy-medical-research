#!/usr/bin/env bash
# Library data lives in the private repo Gussaay/easy-medical-library (Dr Qusay, 23 Dec):
# the code repo is public, so its releases and artifacts would expose the library.
#   put <tag> <name> <dir> [file...]  zip <dir>'s files (all, or those named, relative to it) as <name>.zip into release <tag> (made if absent), checked by sha256
#   get <tag> <name> <dest>      unzip <name>.zip from release <tag> into <dest>
#   files <tag> <dest> [glob...] download plain release files (a library release)
#   release <tag> <notes> <files...>  publish plain files as a new release
# Needs GH_TOKEN = secrets.LIBRARY_DATA_TOKEN (contents read/write on that repo only).
set -euo pipefail
PRIV=${LIBRARY_DATA_REPO:-Gussaay/easy-medical-library}
cmd=$1; shift
case "$cmd" in
  put)
    tag=$1 name=$2 dir=$3; shift 3
    tmp=$(mktemp -d); if [ $# -eq 0 ]; then set -- .; fi
    (cd "$dir" && zip -qr "$tmp/$name.zip" "$@"); (cd "$tmp" && sha256sum "$name.zip" > "$name.zip.sha256")
    gh release view "$tag" -R "$PRIV" >/dev/null 2>&1 || gh release create "$tag" -R "$PRIV" --title "Research library $tag" --notes "Run data from the public code repo's workflows." \
      || { sleep $((RANDOM % 10 + 5)); gh release view "$tag" -R "$PRIV" >/dev/null; }  # parallel jobs: another job may have made it first
    gh release upload "$tag" -R "$PRIV" --clobber "$tmp/$name.zip" "$tmp/$name.zip.sha256"
    mkdir "$tmp/chk"; gh release download "$tag" -R "$PRIV" -p "$name.zip*" -D "$tmp/chk"; (cd "$tmp/chk" && sha256sum -c "$name.zip.sha256")
    echo "PRIVATE {\"put\":\"$name\",\"tag\":\"$tag\",\"bytes\":$(stat -c %s "$tmp/$name.zip")}"; rm -rf "$tmp" ;;
  get)
    tag=$1 name=$2 dest=$3
    tmp=$(mktemp -d); gh release download "$tag" -R "$PRIV" -p "$name.zip*" -D "$tmp"; (cd "$tmp" && sha256sum -c "$name.zip.sha256")
    mkdir -p "$dest"; unzip -qo "$tmp/$name.zip" -d "$dest"; rm -rf "$tmp"
    echo "PRIVATE {\"got\":\"$name\",\"tag\":\"$tag\",\"to\":\"$dest\"}" ;;
  files)
    tag=$1 dest=$2; shift 2
    args=(); for g in "$@"; do args+=(-p "$g"); done
    mkdir -p "$dest"; gh release download "$tag" -R "$PRIV" -D "$dest" --clobber "${args[@]}" ;;
  release)
    tag=$1 notes=$2; shift 2
    gh release create "$tag" -R "$PRIV" --title "Research library $tag" --notes "$notes" "$@" ;;
  *) echo "unknown command $cmd"; exit 2 ;;
esac
