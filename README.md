# RUNner プラグイン（Claude Code 用）

UNIHUB RUNner につないだパソコンで、Claude Code に次の2つを自動で読み込みます。

1. 会話を始めたとき：RUNner の「いまの状況」
2. 頼んだ内容が、自分のルールや組織の手順の型に当たったとき：その手順

- 読み込むもの：大きなゴールと期限、いまの状況、承認や返事を待っている数、会社の知識の題
- 読み込むとき：会話を始めたとき・前の会話の続きを開いたとき・`/clear` の後・会話が要約された後
- 読み込んだ中身は、その会話の AI だけが読みます。画面には出ません
- RUNner につながらないときは、前回読み込んだ分を「古い」と書いて使います
- 頼んだ内容（入力した文）は RUNner に送りません。手順の目次をパソコンに置いておき、パソコンの中で照らし合わせます。RUNner に伝わるのは、当たった手順の番号だけです
- 同じ会話で同じ手順は1回だけ読み込みます

## 入れ方

自分で入れる必要はありません。RUNner の「AIをつなぐ」で配っている起動ファイルが、Claude Code に自動で入れます。

手で入れる場合：

```
claude plugin marketplace add zuboland/runner-plugin
claude plugin install runner@zuboland --scope user
```

RUNner の鍵（起動ファイルが保存した `RUN_KEY`）が無いパソコンでは、何もしません。

## 止め方

```
claude plugin disable runner
```

外すときは `claude plugin uninstall runner` です。

## 中身

- `plugins/runner/hooks/session-start.sh`：会話の始まりに「いまの状況」の文を受け取って会話に渡し、手順の目次をパソコンに置く
- `plugins/runner/hooks/user-prompt.sh` と `match.mjs`：頼んだ内容と手順の目次をパソコンの中で照らし合わせ、当たった手順だけを受け取って会話に渡す（node が無いパソコンでは何もしない）
- 文はどれもサーバーが作ります。このプラグインは受け取って渡すだけです
- 鍵はコマンドの引数にも URL にも載せません
- 試験：`node tests/selftest.mjs`（偽のサーバーで動かします。本番にも本物の鍵にも触りません）

ZUBOLAND株式会社（https://zuboland.jp）
