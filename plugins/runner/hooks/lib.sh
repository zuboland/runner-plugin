# RUNner プラグインのフックが共通で使う部品（session-start.sh・user-prompt.sh が読み込む）。単独では動かさない
#   鍵：起動ファイルが保存した RUN_KEY（Windows はユーザーの環境変数・Mac は ~/.run-runner.env）。鍵はコマンドの引数・URL に載せない（curl に標準入力で渡す）
#   止めたいとき：環境変数 RUN_PLUGIN_OFF=1、または claude plugin disable runner
# 版は plugin.json から読む（ほかに書かない＝版を上げたのにログが古い版を名乗らない・監査 r3-6）
PV="$(sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([0-9.]*\)".*/\1/p' "$(dirname "${BASH_SOURCE[0]}")/../.claude-plugin/plugin.json" 2>/dev/null | head -n 1)"; PV="${PV:-0}"
SITE="${RUN_SITE:-https://hub.uni-core.jp}"
[ "${RUN_PLUGIN_OFF:-}" = "1" ] && exit 0
# 🚨 鍵を送る先は RUNner の本番だけ（試験の手元のサーバー http://127.0.0.1:<番号> だけ例外）。形で丸ごと確かめる
#   （前方一致にすると http://127.0.0.1:80@よそ のように、実際の送り先が別のサーバーになる形が通った・監査 r1-1）
[[ "$SITE" =~ ^https://hub\.uni-core\.jp$ || "$SITE" =~ ^http://127\.0\.0\.1:[0-9]{1,5}$ ]] || exit 0
umask 077   # 保存するもの（現在地・手順の目次）は本人だけが読める（同じ PC のほかのアカウントに見せない）
DATA="${CLAUDE_PLUGIN_DATA:-$HOME/.runner-plugin}"
mkdir -p "$DATA" 2>/dev/null || exit 0

# 鍵を探す：環境変数 → Mac の設定ファイル（値は base64）→ Windows のユーザーの環境変数（会話のアプリを鍵の保存より前に開いていたとき）
runner_key() {
  local K="${RUN_KEY:-}" B
  if [ -z "$K" ] && [ -f "$HOME/.run-runner.env" ]; then
    # 起動ファイルの保存の形＝「b64:」付きの base64（前の版は生の値）。起動ファイルの envget と同じ読み方（監査 r1-3）
    B="$(sed -n 's/^RUN_KEY=//p' "$HOME/.run-runner.env" | head -n 1)"
    case "$B" in
      b64:*) B="${B#b64:}"; K="$(printf '%s' "$B" | base64 --decode 2>/dev/null || printf '%s' "$B" | base64 -D 2>/dev/null)" ;;
      *) K="$B" ;;
    esac
  fi
  if [ -z "$K" ] && command -v powershell.exe >/dev/null 2>&1; then
    K="$(powershell.exe -NoProfile -NonInteractive -Command "[Environment]::GetEnvironmentVariable('RUN_KEY','User')" 2>/dev/null | tr -d '\r\n')"
  fi
  # 🚨 grep で確かめない（行ごとに見るので、改行の後ろに別の行を足した値も通ってしまい、curl の設定に紛れ込む）
  [[ "$K" =~ ^run_[A-Za-z0-9_-]{20,}$ ]] || return 1
  KEY="$K"
  # 保存の場所は鍵ごとに分ける（鍵を変えた・別のアカウントにつなぎ直したとき、前のアカウントの現在地や目次を出さない・監査 r1-4）。鍵そのものは名前に使わない
  local HX
  HX="$(printf '%s' "$KEY" | { sha256sum 2>/dev/null || shasum -a 256 2>/dev/null; } | cut -c1-16)"
  [[ "$HX" =~ ^[0-9a-f]{16}$ ]] || return 1
  KDATA="$DATA/k-$HX"
  # リンクの保存場所は使わない（消すときにリンクの先＝DATA の外を消さない・監査 r4-1）
  { [ -L "$DATA" ] || [ -L "$KDATA" ]; } && return 1
  mkdir -p "$KDATA" 2>/dev/null || return 1
}

# RUNner から1つ取る：runner_get <パスと問い> <保存先> <待つ秒>。200 で中身があれば 0。HTTP の番号は HTTP に入る（届かなければ 000）
runner_get() {
  local RC
  HTTP="$(printf 'header = "Authorization: Bearer %s"\n' "$KEY" | curl -sS -m "$3" -K - -o "$2" -w '%{http_code}' "$SITE$1" 2>/dev/null)"; RC=$?
  HTTP="${HTTP:-000}"
  # 🚨 curl の終了値も見る（200 の後に途中で切れた返事＝終了値 18 を、途中までの本文で成功扱いにしない・監査 r4-2）
  [ "$RC" = "0" ] && [ "$HTTP" = "200" ] && [ -s "$2" ]
}
# 鍵を断られた（止めた・消した）＝前回の分を使ってはいけない。401・403・404 のときに保存した現在地と目次を消す（監査 r3-2）
runner_refused() { case "$HTTP" in 401|403|404) return 0 ;; *) return 1 ;; esac; }

# Claude Code が標準入力で渡す JSON から、文字の値を1つ取る（英数字と - だけ）
json_word() { printf '%s' "$IN" | sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\\([A-Za-z0-9_-]*\\)\".*/\\1/p" | head -n 1; }
