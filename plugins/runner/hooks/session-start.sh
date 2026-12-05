#!/usr/bin/env bash
# RUNner プラグイン：会話の始まり（始めた・続きを開いた・/clear・要約の後）に、RUNner の現在地を会話に入れる。
#   中身はサーバー（/api/run/runner/session-brief）が作る。このファイルは受け取って標準出力に出すだけ（出した文は Claude Code が会話に入れる）。
#   つながらないとき：前回受け取った分を「古い」と書いて出す。1回も受け取っていなければ何も出さない。どんなときも終了値 0（会話を止めない）。
#   ついでに手順の目次（/api/run/runner/procedures）を受け取って PC に置く＝依頼のたびに user-prompt.sh が PC の中で照合する（取れなければ前回の目次のまま）
. "$(dirname "$0")/lib.sh"
# いつ呼ばれたか（標準入力の JSON の source）。知らない値は startup
IN="$(cat 2>/dev/null | head -c 20000)"
SRC="$(json_word source)"
case "$SRC" in startup|resume|clear|compact) ;; *) SRC=startup ;; esac
runner_key || exit 0   # 鍵の形でなければ何もしない（RUNner をつないでいない PC）
# 本人の頼みで止めてある（user-prompt.sh が DATA/paused を置く）＝読み込まない。AI が聞かれたら戻し方を言えるように1行だけ
if [ -f "$DATA/paused" ]; then
  echo "[RUNner] 本人の頼みで、RUNner の現在地と手順の読み込みを止めてあります（この会話には入っていません）。本人が自分の仕事の話をしたら、最初の返事で1行だけ「RUNner の読み込みは止めてあります（戻すときは『RUNner の読み込みを戻して』）」と伝えてください（止めたのに気づかないままにしない）。"
  exit 0
fi
CACHE="$KDATA/session-brief.txt"; WHEN="$KDATA/session-brief.when"; MISS="$KDATA/session-brief.missed"

MISSED="$(cat "$MISS" 2>/dev/null | tr -cd '0-9')"; MISSED="${MISSED:-0}"
TMP="$KDATA/session-brief.tmp.$$"
if runner_get "/api/run/runner/session-brief?event=$SRC&missed=$MISSED&v=$PV" "$TMP" 6; then
  cat "$TMP"   # 🚨 出すのは自分が受け取った分（保存した後に読み直すと、同時に動いた別の回の分を出しうる・監査 r1-4）
  mv -f "$TMP" "$CACHE" 2>/dev/null || { cp -f "$TMP" "$CACHE"; rm -f "$TMP"; }
  date '+%Y-%m-%d %H:%M' > "$WHEN" 2>/dev/null
  echo 0 > "$MISS" 2>/dev/null
elif runner_refused; then
  # 鍵が止められた・消された：前回の分も目次も出さない・残さない（つなぎ直すまで何も入れない）
  rm -f "$TMP" "$CACHE" "$WHEN" "$KDATA/procedures.json" 2>/dev/null
  echo "[RUNner] このパソコンの RUNner の鍵が止められている（または作り直された）ため、RUNner の現在地と手順は読み込んでいません。本人が自分の仕事の話をしたら、最初の返事で1行だけ「RUNner の現在地を読めていません。RUNner の画面の『AIをつなぐ』でこのパソコンをつなぎ直すと、また読めます」と伝えてください。前に読んだ現在地と手順（続きを開いた会話に残っているものも）は使わないでください。"
  exit 0
else
  rm -f "$TMP" 2>/dev/null
  echo $((MISSED + 1)) > "$MISS" 2>/dev/null
  if [ -s "$CACHE" ]; then
    W="$(cat "$WHEN" 2>/dev/null)"
    echo "（RUNner につながらなかったため、${W:-前回} に受け取った現在地です。古い可能性があります。本人が自分の仕事の話をしたら、最初の返事で1行だけそう伝えてください）"
    cat "$CACHE"
  fi
fi
# 手順の目次（会話には出さない）。startup と clear のときだけ取り直す（続き・要約の後は前回の目次のまま）
if [ "$SRC" = "startup" ] || [ "$SRC" = "clear" ] || ! [ -s "$KDATA/procedures.json" ]; then
  T2="$KDATA/procedures.tmp.$$"
  if runner_get "/api/run/runner/procedures" "$T2" 5 && head -c 1 "$T2" | grep -q '{'; then mv -f "$T2" "$KDATA/procedures.json" 2>/dev/null; else rm -f "$T2" 2>/dev/null; fi
fi
# 差し込み済みの印（会話ごと）は7日で消す
find "$KDATA" -maxdepth 1 -name 'seen-*' -mtime +7 -delete 2>/dev/null
exit 0
