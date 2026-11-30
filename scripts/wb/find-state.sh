#!/usr/bin/env bash
set -euo pipefail
repository="repos/$GITHUB_REPOSITORY"
workflow_id=$(gh api "$repository/actions/workflows/wb-sync.yml" --jq '.id')
latest_success=$(gh api "$repository/actions/workflows/$workflow_id/runs?branch=master&status=success&per_page=1" --jq '.workflow_runs[0].id // empty')
if [[ -z "$latest_success" ]]; then
  echo 'No previous successful synchronization. Using the version-checked source snapshot.'
  exit 0
fi

run=$(gh api "$repository/actions/runs/$latest_success")
# Artifacts can exist in failed, cancelled or still-running workflows.
if ! jq -e --argjson workflow "$workflow_id" --argjson repo "$GITHUB_REPOSITORY_ID" '
  .workflow_id == $workflow and .status == "completed" and .conclusion == "success"
  and .head_branch == "master" and .head_repository.id == $repo
  and (.event == "workflow_dispatch" or .event == "schedule")' <<< "$run" > /dev/null; then
  echo '::error::Latest successful WB run has unexpected provenance.'
  exit 1
fi
candidates=$(gh api --paginate "$repository/actions/artifacts?name=wb-verified-state&per_page=100" --jq '.artifacts[]' |
  jq -sr --argjson repository "$GITHUB_REPOSITORY_ID" --argjson run "$latest_success" '
    map(select(.workflow_run.head_branch == "master" and .workflow_run.head_repository_id == $repository and .workflow_run.id == $run))
    | sort_by(.created_at, .id) | reverse
    | .[] | [.id, .expired] | @tsv')
if [[ -n "$candidates" ]]; then
  while IFS=$'\t' read -r artifact_id expired; do
    if [[ "$expired" != false ]]; then
      echo '::error::Latest successful WB snapshot expired. Restore a complete verified backup; see README.'
      exit 1
    fi
    printf 'artifact_id=%s\nrun_id=%s\n' "$artifact_id" "$latest_success" >> "$GITHUB_OUTPUT"
    exit 0
  done <<< "$candidates"
fi
echo '::error::Latest successful WB snapshot is missing. Restore a complete verified backup; see README.'
exit 1
