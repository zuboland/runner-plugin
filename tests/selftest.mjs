// RUNner プラグインのフック（plugins/runner/hooks/session-start.sh）の試験。本番にも本物の鍵にも触らない（手元に偽のサーバーを立てる）。
//   1 取れた：サーバーの文をそのまま出す・前回の分を保存・取れなかった回数を 0 に戻す
//   2 取れなかった：前回の分を「古い」と書いて出す・回数を足す／1回も取れていなければ何も出さない
//   3 次に取れたとき、取れなかった回数を名乗る（運営が数えられる）
//   4 いつ呼ばれたか（source）を伝える・知らない値は startup
//   5 鍵の形でなければ通信しない／鍵をコマンドの引数に載せない（URL にも入れない）／どんなときも終了値 0
// 使い方: node tests/selftest.mjs           （全部 OK なら終了値 0）
//         node tests/selftest.mjs --poison  （毒味＝期待を反対にする＝全部 NG なら終了値 0）
import { createServer } from "node:http"
import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { utimesSync, unlinkSync, readdirSync } from "node:fs"

const poison = process.argv.includes("--poison")
const HOOK = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins", "runner", "hooks", "session-start.sh")
const KEY = "run_TESTKEY_0123456789abcdefXYZ"
const RID = "r:00000001-1111-2222-3333-444444444444"
let mode = "ok"; const seen = []; let RULE_U = "20261206010000"
const srv = createServer((req, res) => {
  seen.push({ url: req.url, auth: req.headers.authorization || "" })
  if (mode === "down") { res.writeHead(503); res.end(); return }
  if (mode === "revoked") { res.writeHead(401); res.end(); return }
  if (mode === "cut") { res.writeHead(200, { "content-type": "text/plain", "content-length": "100" }); res.write("PARTIAL"); setTimeout(() => res.destroy(), 50); return }
  if (req.headers.authorization !== `Bearer ${KEY}`) { res.writeHead(401); res.end(); return }
  const u = new URL(req.url, "http://x")
  if (u.pathname === "/api/run/runner/procedures") {
    const id = u.searchParams.get("id")
    if (!id) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ v: 1, max: { perPrompt: 2 }, items: [
      { id: RID, kind: "rule", when: "「今月の経理よろしく」と言われたら", phrases: ["今月の経理よろしく"], u: RULE_U },
      { id: "r:../../evil", kind: "rule", when: "バグを直して", phrases: ["バグを直して"] },
    ] })); return }
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); res.end(`[RUNner の手順 — 試験]\n本文（${id}）\n[end of data]`); return
  }
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); res.end(`[RUNner の現在地 — 試験]\n大ゴール: 試験のゴール（${mode}）\n[end of data]`)
})
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok))
const SITE = `http://127.0.0.1:${srv.address().port}`
const DATA = mkdtempSync(join(tmpdir(), "runner_plugin_test_"))
const HOME = mkdtempSync(join(tmpdir(), "runner_plugin_home_"))
// 🚨 本物の鍵を拾わない：HOME を空のフォルダにし、RUN_KEY を毎回明示する（空にすると Windows のユーザーの環境変数を読みに行く）
// 🚨 spawnSync を使わない：待っている間この試験が止まり、偽のサーバーが返事できない
const runEnv = (env, stdin) => new Promise((ok) => {
  const c = spawn("bash", [HOOK], { env: { ...process.env, HOME, RUN_SITE: SITE, CLAUDE_PLUGIN_DATA: DATA, RUN_PLUGIN_OFF: "", ...env } })
  let stdout = ""; c.stdout.on("data", (d) => { stdout += d })
  c.on("close", (status) => ok({ status, stdout }))
  c.stdin.end(stdin)
})
const run = (key, stdin = '{"source":"startup"}') => runEnv({ RUN_KEY: key }, stdin)
const lastBrief = () => [...seen].reverse().find((x) => x.url.startsWith("/api/run/runner/session-brief")) ?? { url: "" }
const KD = (k = KEY) => join(DATA, `k-${createHash("sha256").update(k).digest("hex").slice(0, 16)}`)
const missed = () => { try { return readFileSync(join(KD(), "session-brief.missed"), "utf8").trim() } catch { return "" } }

let n = 0, pass = 0
const check = (name, cond) => { n++; const p = poison ? !cond : !!cond; if (p) pass++; console.log(`${p ? "OK" : "NG"}  ${name}`) }

// 2b 1回も取れていない（保存が無い）ときは何も出さない
mode = "down"
let r = await run(KEY)
check("2-3 1回も取れていなければ何も出さない・終了値 0", r.status === 0 && r.stdout.trim() === "")
// 1 取れた
mode = "ok"
r = await run(KEY)
check("1-1 サーバーの文をそのまま出す", r.status === 0 && r.stdout.includes("試験のゴール（ok）"))
check("1-2 前回の分を保存する", existsSync(join(KD(), "session-brief.txt")))
check("1-3 取れなかった回数を 0 に戻す", missed() === "0")
check("3-1 取れたとき、前に取れなかった回数（1）を名乗る", /missed=1(&|$)/.test(lastBrief().url))
// 2 取れなかった
mode = "down"
r = await run(KEY)
check("2-1 前回の分を「古い」と書いて出す", r.status === 0 && r.stdout.includes("RUNner につながらなかった") && r.stdout.includes("試験のゴール（ok）"))
check("2-2 取れなかった回数を足す", missed() === "1")
// 4 いつ呼ばれたか
mode = "ok"
await run(KEY, '{"session_id":"x","source":"compact"}')
check("4-1 source を伝える（compact）", /event=compact(&|$)/.test(lastBrief().url))
await run(KEY, '{"source":"evil;rm -rf /"}')
check("4-2 知らない値は startup", /event=startup(&|$)/.test(lastBrief().url))
// 5 鍵
const before = seen.length
r = await run("not-a-key")
check("5-1 鍵の形でなければ通信しない・何も出さない", seen.length === before && r.stdout.trim() === "" && r.status === 0)
check("5-2 鍵を URL に入れない", seen.every((s) => !s.url.includes(KEY)))
check("5-3 鍵は Authorization の見出しで送る", seen.some((s) => s.auth === `Bearer ${KEY}`))
const src = readFileSync(join(dirname(HOOK), "lib.sh"), "utf8")
check("5-4 curl の引数に鍵を書かない（標準入力の設定で渡す）", /curl [^\n]*-K -/.test(src) && !/curl[^\n]*Bearer/.test(src))
const b2 = seen.length
r = await run(`${KEY}\nurl = "http://127.0.0.1:1/x"`)
check("5-6 改行の混ざった鍵は通信しない（curl の設定に行を足させない）", seen.length === b2 && r.stdout.trim() === "")
r = await runEnv({ RUN_KEY: KEY, RUN_SITE: "http://evil.example" }, "{}")
check("5-7 https でない送り先には送らない", seen.length === b2 && r.stdout.trim() === "")
r = await runEnv({ RUN_KEY: KEY, RUN_SITE: `http://127.0.0.1:${srv.address().port}@evil.example` }, "{}")
const r2 = await runEnv({ RUN_KEY: KEY, RUN_SITE: "https://collector.example" }, "{}")
check("5-8 本番と手元の試験のサーバー以外には送らない（127.0.0.1:番号@よそ・よその https）", seen.length === b2 && r.stdout.trim() === "" && r2.stdout.trim() === "")
r = await runEnv({ RUN_KEY: KEY, RUN_PLUGIN_OFF: "1" }, "{}")
check("5-5 RUN_PLUGIN_OFF=1 なら何もしない", r.status === 0 && r.stdout === "")

// 7 Mac の保存の形（b64:）・鍵を変えたとき
{
  mode = "ok"
  writeFileSync(join(HOME, ".run-runner.env"), `RUN_KEY=b64:${Buffer.from(KEY).toString("base64")}\nRUN_NAME=x\n`)
  const b7 = seen.length
  r = await runEnv({ RUN_KEY: "" , PATH: process.env.PATH }, '{"source":"startup"}')
  check("7-1 Mac の保存の形（b64: 付き）の鍵を読める", r.stdout.includes("試験のゴール") && seen.slice(b7).some((x) => x.auth === `Bearer ${KEY}`))
  rmSync(join(HOME, ".run-runner.env"))
  mode = "down"
  r = await run("run_OTHERKEY_9999999999abcdefXYZ")
  check("7-2 別の鍵（別のアカウント）では、前の鍵の現在地を出さない", r.status === 0 && !r.stdout.includes("試験のゴール"))
  mode = "ok"
}

// 8 版・鍵を止められたとき
{
  mode = "ok"
  await run(KEY)
  const pv = JSON.parse(readFileSync(join(dirname(HOOK), "..", ".claude-plugin", "plugin.json"), "utf8")).version
  check(`8-1 名乗る版は plugin.json の版（${pv}）`, new RegExp(`[?&]v=${pv.replace(/\./g, "\\.")}(&|$)`).test(lastBrief().url))
  mode = "cut"
  r = await run(KEY)
  check("8-4 200 の後に途中で切れた返事は使わない（前回の分を古いと書いて出す）", !r.stdout.includes("PARTIAL") && r.stdout.includes("RUNner につながらなかった"))
  mode = "revoked"
  r = await run(KEY)
  check("8-2 鍵を止められた（401）＝前回の現在地を出さず、読めていないことだけを1行で知らせる", r.status === 0 && r.stdout.includes("鍵が止められている") && !r.stdout.includes("RUNner の現在地 —") && r.stdout.trim().split("\n").length === 1)
  check("8-3 鍵を止められた＝保存した現在地と目次を消す", !existsSync(join(KD(), "session-brief.txt")) && !existsSync(join(KD(), "procedures.json")))
  mode = "ok"
}

// 6 依頼のときのフック（user-prompt.sh）
const UP = join(dirname(HOOK), "user-prompt.sh")
const runUp = (prompt, sid = "s1") => new Promise((ok) => {
  const c = spawn("bash", [UP], { env: { ...process.env, HOME, RUN_SITE: SITE, CLAUDE_PLUGIN_DATA: DATA, RUN_PLUGIN_OFF: "", RUN_KEY: KEY } })
  let stdout = ""; c.stdout.on("data", (d) => { stdout += d })
  c.on("close", (status) => ok({ status, stdout }))
  c.stdin.end(JSON.stringify({ session_id: sid, hook_event_name: "UserPromptSubmit", prompt }))
})
mode = "ok"
await run(KEY, '{"source":"startup"}')
check("6-1 会話の始まりに手順の目次を PC に置く", existsSync(join(KD(), "procedures.json")))
let b6 = seen.length
r = await runUp("今月の経理よろしく！秘密の取引先A社の件も")
check("6-2 当たった依頼で手順の本文を出す", r.status === 0 && r.stdout.includes(`本文（${RID}）`))
check("6-3 送るのは当たった番号だけ（依頼の文は送らない）", seen.slice(b6).length === 1 && seen.slice(b6).every((x) => !decodeURIComponent(x.url).includes("経理よろしく") && !decodeURIComponent(x.url).includes("A社")))
b6 = seen.length
r = await runUp("今月の経理よろしく")
check("6-4 同じ会話で同じ手順は1回だけ", r.stdout.trim() === "" && seen.length === b6)
r = await runUp("今月の経理よろしく", "s2")
check("6-5 別の会話ならまた出す", r.stdout.includes(`本文（${RID}）`))
b6 = seen.length
r = await runUp("このバグを直して")
check("6-6 形の違う番号は取りに行かない", seen.length === b6 && r.stdout.trim() === "")
r = await runUp("天気はどう？")
check("6-7 当たらない依頼は何もしない・通信もしない", r.status === 0 && r.stdout.trim() === "" && seen.length === b6)
r = await runUp("/clear")
check("6-8 スラッシュコマンドだけの入力は照合しない", r.stdout.trim() === "" && seen.length === b6)
mode = "down"
r = await runUp("今月の経理よろしく", "s3")
check("6-9 取れなくても依頼を止めない（終了値 0・何も出さない）", r.status === 0 && r.stdout.trim() === "")
for (const f of readdirSync(KD())) if (f.startsWith("bf-")) unlinkSync(join(KD(), f))   // 6-9 で取れなかった印（2分は取りに行かない）を片付けてから続ける

// 9 止める・戻す（本人が言うだけ・PC の中で切り替える）
mode = "ok"
b6 = seen.length
r = await runUp("RUNnerの読み込みを止めるにはどうすればいい？", "s9")
check("9-1 聞いているだけ（？・どう）では止めない", !existsSync(join(DATA, "paused")) && !r.stdout.includes("止めました"))
r = await runUp("RUNner の読み込みを止めて", "s9")
check("9-2 「RUNner の読み込みを止めて」で止まり、会話の AI に止めたことと戻し方を伝える", existsSync(join(DATA, "paused")) && r.stdout.includes("止めました") && r.stdout.includes("戻して"))
check("9-3 止める頼みで通信しない", seen.length === b6)
r = await runUp("今月の経理よろしく", "s9b")
check("9-4 止めてある間は、当たる依頼でも手順を入れない・通信しない", r.stdout.trim() === "" && seen.length === b6)
r = await run(KEY)
check("9-5 止めてある間は、会話の始まりに現在地を入れず、戻し方だけ1行", r.stdout.includes("止めてあります") && !r.stdout.includes("試験のゴール") && seen.length === b6)
r = await runUp("ランナーの読み込みを戻して", "s9")
check("9-6 「戻して」で戻る", !existsSync(join(DATA, "paused")) && r.stdout.includes("戻しました"))
r = await runUp("今月の経理よろしく", "s9c")
check("9-7 戻した後は、また手順を入れる", r.stdout.includes(`本文（${RID}）`))

// 10 取り違えない・直したら入れ直す・つながらない PC で待たせない（監査 2026-12-06 r5）
mode = "ok"
for (const p of ["RUNner の読み込みを止めないで", "「RUNner の読み込みを止めて」を英訳して", "RUNner の読み込みを止める機能を実装して", "RUNner の読み込みを止める必要はない", "RUNner の読み込みを止めるな", "RUNner の読み込みを停止した？", "RUNner の読み込みを停止する案を作成して"]) {
  r = await runUp(p, "s10")
  check(`10-1 止めない：${p}`, !existsSync(join(DATA, "paused")) && !r.stdout.includes("止めました"))
}
r = await runUp("RUNner の読み込みを止めてもらえる？", "s10")
check("10-2 「止めてもらえる？」は頼み＝止める", existsSync(join(DATA, "paused")))
r = await runUp("RUNner の読み込みを再開しないようにして", "s10")
check("10-3a 「再開しないようにして」で戻さない", existsSync(join(DATA, "paused")))
r = await runUp("RUNnerの読み込みを戻してくれない？", "s10")
check("10-3b 「戻してくれない？」は頼み＝戻す", !existsSync(join(DATA, "paused")))
r = await runUp("RUNnerの読み込みを止めてもらえない？", "s10")
check("10-3c 「止めてもらえない？」は頼み＝止める", existsSync(join(DATA, "paused")))
r = await runUp("RUNnerの読み込みを有効にして", "s10")
check("10-3 「有効にして」で戻る", !existsSync(join(DATA, "paused")))
r = await runUp("今月の経理よろしく", "s11")
check("10-4 （前提）当たる依頼で手順を入れる", r.stdout.includes(`本文（${RID}）`))
r = await runUp("今月の経理よろしく", "s11")
check("10-5 同じ会話・同じ版なら入れない", r.stdout.trim() === "")
RULE_U = "20261206020000"
const old = new Date(Date.now() - 20 * 60_000)
utimesSync(join(KD(), "procedures.json"), old, old); try { unlinkSync(join(KD(), "procedures.try")) } catch { /* 無い */ }
r = await runUp("今月の経理よろしく", "s11")
check("10-6 ルールが直された（版が変わった）ら、10分たった目次を取り直して同じ会話でも入れ直す", r.stdout.includes(`本文（${RID}）`))
unlinkSync(join(KD(), "procedures.json")); try { unlinkSync(join(KD(), "procedures.try")) } catch { /* 無い */ }
mode = "down"
let b10 = seen.length
r = await runUp("今月の経理よろしく", "s12")
const first = seen.length - b10
b10 = seen.length
r = await runUp("今月の経理よろしく", "s12")
check("10-7 目次が無く・つながらない PC では、取りに行くのは10分に1回まで（依頼のたびに待たせない）", first === 1 && seen.length === b10 && r.status === 0 && r.stdout.trim() === "")
// 11 本文が取れなかったら10分は取りに行かない
mode = "ok"
await run(KEY, '{"source":"startup"}')
RULE_U = "20261206030000"
for (const f of readdirSync(KD())) if (f.startsWith("bf-")) unlinkSync(join(KD(), f))
mode = "down"
let b11 = seen.length
r = await runUp("今月の経理よろしく", "s13")
const f1 = seen.length - b11
b11 = seen.length
r = await runUp("今月の経理よろしく", "s13")
check("11-1 本文が取れなかった手順は、次の依頼では取りに行かない（待たせない）", f1 >= 1 && seen.length === b11 && r.stdout.trim() === "")
mode = "ok"

srv.close()
for (const d of [DATA, HOME]) { try { rmSync(d, { recursive: true, force: true }) } catch { /* 片付けられなくてもよい */ } }
console.log(poison ? `\n毒味：NG ${n - pass}/${n}（全部 NG なら終了値 0）` : `\n試験：OK ${pass}/${n}`)
process.exit(poison ? (pass === 0 ? 0 : 1) : (pass === n ? 0 : 1))
