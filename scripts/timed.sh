#!/usr/bin/env bash
# 使い方: timed.sh <工程名> <コマンド...>  所要時間と結果を Job Summary に残す。
set -uo pipefail
name=$1; shift
start=$SECONDS
"$@"; code=$?
line="- ${name}: $((SECONDS - start))秒$([ "$code" -eq 0 ] || echo "（失敗: 終了コード ${code}）")"
echo "$line"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "$line" >> "$GITHUB_STEP_SUMMARY"
exit "$code"
