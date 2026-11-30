#!/usr/bin/env bash
set -euo pipefail

mode=$1
root=$2
shift 2
if [[ "$mode" != prepare && "$mode" != finish ]]; then exit 1; fi
if [[ ! -d "$root" || -L "$root" || "$(realpath -- "$root")" != "$root" || "${root##*/}" != public_html ]]; then
  echo 'Invalid Black Hall document root.' >&2
  exit 1
fi

state="${root%/*}/.blackhall-product-pages"
products="$root/products"
if [[ -L "$state" || -L "$products" ]]; then
  echo 'Product route state or directory is a symbolic link.' >&2
  exit 1
fi

declare -A previous=() current=()
if [[ -f "$state" ]]; then
  while IFS= read -r id || [[ -n "$id" ]]; do
    if [[ ! "$id" =~ ^[1-9][0-9]{0,15}$ ]]; then exit 1; fi
    previous["$id"]=1
  done < "$state"
elif [[ -e "$state" ]]; then
  exit 1
fi
for id in "$@"; do
  if [[ ! "$id" =~ ^[1-9][0-9]{0,15}$ ]]; then exit 1; fi
  current["$id"]=1
done

for id in "${!previous[@]}" "${!current[@]}"; do
  if [[ -L "$products/$id" || -L "$products/$id/index.html" ]]; then
    echo 'Product page is a symbolic link.' >&2
    exit 1
  fi
done

umask 077
temporary=$(mktemp "${state}.XXXXXX")
trap 'rm -f -- "$temporary"' EXIT
if [[ "$mode" == prepare ]]; then
  for id in "${!current[@]}"; do
    if [[ ! ${previous[$id]:-} && -e "$products/$id/index.html" ]]; then
      echo 'Refusing to overwrite an unmanaged product page.' >&2
      exit 1
    fi
    previous["$id"]=1
  done
  if [[ ${#previous[@]} -gt 0 ]]; then
    printf '%s\n' "${!previous[@]}" | LC_ALL=C sort > "$temporary"
  fi
else
  for id in "${!current[@]}"; do
    if [[ ! ${previous[$id]:-} || ! -s "$products/$id/index.html" ]]; then
      echo 'Expected a prepared and uploaded product page.' >&2
      exit 1
    fi
  done
  for id in "${!previous[@]}"; do
    if [[ ${current[$id]:-} ]]; then continue; fi
    rm -f -- "$products/$id/index.html"
    if [[ -d "$products/$id" ]]; then rmdir -- "$products/$id" 2>/dev/null || true; fi
  done
  if [[ ${#current[@]} -gt 0 ]]; then
    printf '%s\n' "${!current[@]}" | LC_ALL=C sort > "$temporary"
  fi
fi
mv -f -- "$temporary" "$state"
