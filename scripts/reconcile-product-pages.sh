#!/usr/bin/env bash
# Executed over SSH. Only the verified staging tree may supply public paths.
set -euo pipefail
export LC_ALL=C
umask 077
mode=$1 root=$2 id=$3
fail() { echo "Black Hall: $*" >&2; exit 1; }
[[ $id =~ ^[1-9][0-9]*$ && $root == /*/public_html && -d $root && $(realpath -- "$root") == "$root" ]] || fail "invalid root or run"
state=${root%/*}/.blackhall-releases
legacy=${root%/*}/.blackhall-product-pages
[[ ! -L $state && ! -L $legacy ]] || fail "unsafe state"
mkdir -p "$state"
chmod 700 "$state"
cd "$state"
[[ ! -L lock ]] || fail "unsafe lock"
exec 9>>lock
flock -w 30 9 || fail "release busy"
regular_tree() {
  local other
  other=$(find "$1" ! -type d ! -type f -print -quit)
  [[ -z $other ]] || fail "links and special files are not allowed"
}
regular_tree .
regular_tree "$root"
live=none
pending=none
if [[ -f live ]]; then live=$(<live); [[ $live =~ ^[1-9][0-9]*$ ]] || fail "bad live pointer"; fi
if [[ -f pending ]]; then pending=$(<pending); fi
point() { printf '%s\n' "$2" > "$1.tmp"; mv -T "$1.tmp" "$1"; }
hashes() { (cd "$1"; find . -type f -print0 | sort -z | xargs -0 -r sha256sum); }
route='^(products/[1-9][0-9]{0,15}|(stores/([1-9][0-9]*|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})|brands/[A-Za-z0-9_-]+)(/adult)?)/index\.html$'
static='^((index\.html|robots\.txt|sitemap\.xml|favicon\.png)|(stores|brands|catalog|adult|about|partners)/index\.html|(_astro|images|fonts)/([a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)$'
remove_page() {
  local file=$1
  rm -f -- "$root/$file"
  if [[ $file == */* ]]; then
    rmdir -- "$root/${file%/*}" 2>/dev/null || true
    if [[ $file == */adult/index.html ]]; then
      rmdir -- "$root/${file%/adult/index.html}" 2>/dev/null || true
    fi
  fi
}

case "$mode" in
  stage)
    [[ $pending == none ]] || fail "restore pending run $pending first"
    mkdir "$id"
    mkdir "$id/site"
    ;;
  apply)
    revision=$4 expected=$5 digest=$6 empty=$7
    [[ -d $id/site && $pending == none && $revision =~ ^[a-f0-9]{40}$ && ! -e $id/previous ]] || fail "invalid release"
    if [[ $live != none ]]; then
      [[ $(<"$live/revision") == "$expected" ]] || fail "production tag differs from live revision"
      (cd "$live"; sha256sum -c --quiet recovery.sha manifest.sha)
      cp "$live/routes" "$id/old"
    else
      [[ $expected == none ]] || fail "missing live manifest"
      : > "$id/old"
      if [[ -e $legacy ]]; then
        [[ -f $legacy ]] || fail "invalid legacy state"
        while IFS= read -r product || [[ -n $product ]]; do
          [[ $product =~ ^[1-9][0-9]{0,15}$ ]] || fail "invalid legacy ID"
          echo "products/$product/index.html"
        done < "$legacy" | sort -u > "$id/old"
      fi
    fi
    site=$id/site
    hashes "$site" > "$id/files.sha"
    [[ $(sha256sum "$id/files.sha" | cut -d' ' -f1) == "$digest" ]] || fail "incomplete upload"
    for file in index.html catalog/index.html adult/index.html stores/index.html brands/index.html sitemap.xml robots.txt; do
      [[ -s $site/$file ]] || fail "missing $file"
    done
    : > "$id/routes"
    : > "$id/targets"
    find "$site" -type f -printf '%P\0' | sort -z > "$id/paths"
    while IFS= read -r -d '' file; do
      [[ -s $site/$file && ! -d $root/$file ]] || fail "invalid target"
      if [[ $file =~ $route ]]; then
        if [[ -e $root/$file ]] && ! grep -Fxq -- "$file" "$id/old"; then fail "unmanaged page $file"; fi
        echo "$file" >> "$id/routes"
      else
        [[ $file =~ $static ]] || fail "unexpected file"
      fi
      echo "$file" >> "$id/targets"
    done < "$id/paths"
    [[ $empty == true ]] || grep -q '^products/' "$id/routes" || fail "empty catalogue"
    comm -23 "$id/old" "$id/routes" > "$id/stale"
    while IFS= read -r file; do
      [[ $file =~ $route ]] || fail "invalid obsolete route"
      if [[ $live != none && -f $root/$file ]]; then
        checksum=$(sha256sum "$root/$file")
        grep -Fxq -- "${checksum%% *}  ./$file" "$live/files.sha" || fail "obsolete page was modified"
      fi
    done < "$id/stale"
    cat "$id/stale" >> "$id/targets"
    echo "$live" > "$id/previous"
    echo "$revision" > "$id/revision"
    (cd "$id"; sha256sum revision routes > manifest.sha)
    cp -a -- "$root" "$id/backup"
    hashes "$root" > "$id/backup.sha"
    hashes "$id/backup" | cmp - "$id/backup.sha"
    (cd "$id"; sha256sum previous manifest.sha stale targets files.sha backup.sha > recovery.sha)
    point pending "$id"
    umask 022
    rsync -r --checksum --chmod=D755,F644 --exclude='/index.html' "$site/" "$root/"
    rsync -p --chmod=F644 "$site/index.html" "$root/index.html" --checksum
    ;;
  finish|restore)
    [[ $pending == "$id" || ( $pending == none && $live == "$id" ) ]] || fail "not the current release"
    (cd "$id"; sha256sum -c --quiet recovery.sha manifest.sha)
    previous=$(<"$id/previous")
    if [[ $mode == finish ]]; then
      hashes "$id/site" | cmp - "$id/files.sha"
      (cd "$root"; sha256sum --quiet -c "$state/$id/files.sha")
      while IFS= read -r file; do
        if [[ -e $root/$file ]]; then
          cmp "$root/$file" "$id/backup/$file"
          remove_page "$file"
        fi
      done < "$id/stale"
      point live "$id"
      rm -f pending
      # Keep the new and previous successful releases. Only retire private data.
      if [[ $previous != none ]]; then
        (cd "$previous"; sha256sum -c --quiet recovery.sha)
        retired=$(<"$previous/previous")
        if [[ $retired =~ ^[1-9][0-9]*$ && $retired != "$id" && $retired != "$previous" && -f $retired/recovery.sha ]]; then
          rm -rf -- "$retired/backup" "$retired/site"
        fi
      fi
    else
      hashes "$id/backup" | cmp - "$id/backup.sha"
      point pending "$id"
      : > "$id/restore"
      while IFS= read -r file; do
        if [[ -f $id/backup/$file ]]; then echo "$file" >> "$id/restore"; fi
      done < "$id/targets"
      umask 022
      rsync -pt --no-implied-dirs --checksum --files-from="$id/restore" "$id/backup/" "$root/"
      while IFS= read -r file; do
        if [[ -f $id/backup/$file ]]; then
          cmp "$root/$file" "$id/backup/$file"
        elif [[ -e $root/$file ]]; then
          checksum=$(sha256sum "$root/$file")
          grep -Fxq -- "${checksum%% *}  ./$file" "$id/files.sha" || fail "new file was modified"
          remove_page "$file"
        fi
      done < "$id/targets"
      if [[ $previous == none ]]; then rm -f live; else point live "$previous"; fi
      rm -f pending
    fi
    ;;
  *) fail "unknown mode" ;;
esac
