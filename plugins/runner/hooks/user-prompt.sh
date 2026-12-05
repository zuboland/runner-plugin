#!/usr/bin/env bash
# RUNner プラグイン：本人が依頼を書くたびに、PC に置いた手順の目次と PC の中で照合し、当たったものだけ本文を取って会話に入れる。
#   🚨 依頼の文は RUNner に送らない（照合は match.mjs が PC の中でする。送るのは当たった番号だけ）
#   同じ会話で同じ手順は1回だけ（seen-<会話の番号>）。node が無い・目次が無い・取れない＝何もしない。どんなときも終了値 0（依頼を止めない）
. "$(dirname "$0")/lib.sh"
command -v node >/dev/null 2>&1 || exit 0
runner_key || exit 0   # 目次も印も鍵ごとの場所（KDATA）にある
IN="$(cat 2>/dev/null | head -c 200000)"
SID="$(json_word session_id)"; SID="${SID:-none}"
SEEN="$KDATA/seen-$SID"
# 止める・戻す（本人が「RUNner の読み込みを止めて／戻して」と言った）＝このパソコンの印（DATA/paused）で切り替える。AI にコマンドを打たせない
PAUSE="$DATA/paused"; PAUSED=0; [ -f "$PAUSE" ] && PAUSED=1
IDS="$(printf '%s' "$IN" | RUNNER_PAUSED=$PAUSED node "$(dirname "$0")/match.mjs" "$KDATA/procedures.json" "$SEEN" 2>/dev/null)"
case "$IDS" in
  @pause*)
    date > "$PAUSE" 2>/dev/null
    echo "[RUNner] 本人の頼みで、このパソコンの Claude Code に RUNner の現在地と手順を読み込むのを止めました（次の依頼・次の会話から）。この会話でも、前に読んだ RUNner の現在地と手順は使わないでください。本人に1行で「RUNner の読み込みを止めました。戻すときは『RUNner の読み込みを戻して』と言ってください」と伝えてください。"
    exit 0 ;;
  @resume*)
    rm -f "$PAUSE" 2>/dev/null
    echo "[RUNner] 本人の頼みで、RUNner の読み込みを戻しました（手順は次の依頼から、現在地は次の会話の始まりから読みます。いますぐ現在地が要るなら get_brief で読めます）。本人に1行でそう伝えてください。"
    exit 0 ;;
esac
[ "$PAUSED" = "1" ] && exit 0
# 手順の目次が無い（鍵を替えた・戻した直後）か10分より古ければ取り直してから照らす＝直したルールが次の依頼から効く（監査 2026-12-06 r5-4・r5-5）
IDX="$KDATA/procedures.json"
TRY="$KDATA/procedures.try"   # 最後に取りに行った時刻（つながらない PC で、依頼のたびに待たせない＝10分に1回まで）
if { [ ! -s "$IDX" ] || [ -n "$(find "$IDX" -mmin +10 2>/dev/null)" ]; } && { [ ! -f "$TRY" ] || [ -n "$(find "$TRY" -mmin +10 2>/dev/null)" ]; }; then
  touch "$TRY" 2>/dev/null
  T="$KDATA/procedures.tmp.$$"
  if runner_get "/api/run/runner/procedures" "$T" 3; then mv -f "$T" "$IDX" 2>/dev/null || rm -f "$T"
  elif runner_refused; then rm -f "$T" "$IDX" 2>/dev/null; exit 0
  else rm -f "$T" 2>/dev/null; fi   # 取れない＝前の目次のまま
  [ -s "$IDX" ] || exit 0
  IDS="$(printf '%s' "$IN" | RUNNER_PAUSED=0 node "$(dirname "$0")/match.mjs" "$IDX" "$SEEN" 2>/dev/null)"
fi
[ -s "$IDX" ] || exit 0
[ -n "$IDS" ] || exit 0
for LINE in $IDS; do
  [[ "$LINE" =~ ^[rt]:[0-9a-fA-F-]{36}(@[0-9]{0,26})?$ ]] || continue
  # 本文が取れなかった手順は2分は取りに行かない（つながらない PC で依頼のたびに待たせない・監査 r6-7）。印は手順ごと＝ほかの手順は止めない（監査 r7-4）
  BF="$KDATA/bf-${ID#?:}"
  [ -n "$(find "$BF" -mmin -2 2>/dev/null)" ] && continue
  ID="${LINE%%@*}"
  T="$KDATA/proc.tmp.$$"
  if runner_get "/api/run/runner/procedures?id=$ID" "$T" 4; then
    cat "$T"; echo
    echo "$LINE" >> "$SEEN"; rm -f "$BF" 2>/dev/null
  elif [ "$HTTP" = "401" ] || [ "$HTTP" = "403" ]; then
    rm -f "$T" "$KDATA/procedures.json" 2>/dev/null; exit 0   # 鍵が止められた＝目次も消す（404 はその手順だけ消えた＝目次は残す）
  elif [ "$HTTP" != "404" ]; then
    touch "$BF" 2>/dev/null
  fi
  rm -f "$T" 2>/dev/null
done
exit 0
