#!/usr/bin/env bash
set -euo pipefail

ref=refs/tags/blackhall-production
if ! git show-ref --verify --quiet "$ref"; then
  if [[ "$PUBLISH" == true ]]; then
    echo "::error::Manual release required before automatic publication."
    exit 1
  fi
  echo "No production marker yet. Preview only, comparing against the checked-out master." >> "$GITHUB_STEP_SUMMARY"
  ref=HEAD
fi
if [[ "$PUBLISH" == true ]]; then
  # Only an undelivered catalogue commit may differ from the live release.
  if ! git diff --quiet "$ref" HEAD -- . ':(exclude)src/data/catalog.json'; then
    echo "::error::Unreleased source changes. Run a manual release first."
    exit 1
  fi
fi
git show "$ref:src/data/catalog.json" > baseline.json
mkdir candidate
echo "Baseline: $(git rev-parse "$ref^{commit}"). Publish enabled: $PUBLISH." >> "$GITHUB_STEP_SUMMARY"
echo "publish=$PUBLISH" >> "$GITHUB_OUTPUT"
echo "revision=$(git rev-parse "$ref^{commit}")" >> "$GITHUB_OUTPUT"
