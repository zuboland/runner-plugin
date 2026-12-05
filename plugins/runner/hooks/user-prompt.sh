#!/usr/bin/env bash
# RUNner プラグイン：本人が依頼を書くたびに、PC に置いた手順の目次と PC の中で照合し、当たったものだけ本文を取って会話に入れる。
#   🚨 依頼の文は RUNner に送らない（照合は match.mjs が PC の中でする。送るのは当たった番号だけ）
#   同じ会話で同じ手順は1回だけ（seen-<会話の番号>）。node が無い・目次が無い・取れない＝何もしない。どんなときも終了値 0（依頼を止めない）
. "$(dirname "$0")/lib.sh"
command -v node >/dev/null 2>&1 || exit 0
runner_key || exit 0   # 目次も印も鍵ごとの場所（KDATA）にある
[ -s "$KDATA/procedures.json" ] || exit 0
IN="$(cat 2>/dev/null | head -c 200000)"
SID="$(json_word session_id)"; SID="${SID:-none}"
SEEN="$KDATA/seen-$SID"
IDS="$(printf '%s' "$IN" | node "$(dirname "$0")/match.mjs" "$KDATA/procedures.json" "$SEEN" 2>/dev/null)"
[ -n "$IDS" ] || exit 0
for ID in $IDS; do
  [[ "$ID" =~ ^[rt]:[0-9a-fA-F-]{36}$ ]] || continue
  T="$KDATA/proc.tmp.$$"
  if runner_get "/api/run/runner/procedures?id=$ID" "$T" 4; then
    cat "$T"; echo
    echo "$ID" >> "$SEEN"
  elif [ "$HTTP" = "401" ] || [ "$HTTP" = "403" ]; then
    rm -f "$T" "$KDATA/procedures.json" 2>/dev/null; exit 0   # 鍵が止められた＝目次も消す（404 はその手順だけ消えた＝目次は残す）
  fi
  rm -f "$T" 2>/dev/null
done
exit 0
