// RUNner プラグイン：依頼の文と手順の目次を、PC の中で照合する（🚨 依頼の文はどこにも送らない・書き残さない）
// 使い方：標準入力＝Claude Code の UserPromptSubmit の JSON（prompt）／引数＝目次の JSON・差し込み済みの印のファイル
// 出力：当たった番号（r:… か t:…）を1行ずつ。点の高い順・目次の max.perPrompt 件まで・差し込み済みは除く
// 🚨 照合の決まりは RUNner の src/lib/run/procedures-core.ts（procScore）と rules-core.ts（ruleNorm・ruleScore）の写し。変えたら両方を変える
import { readFileSync } from "node:fs"

export function ruleNorm(s) {
  return String(s || "").normalize("NFKC").toLowerCase().replace(/[\s　「」『』【】（）()\[\]"'“”‘’・、。,.!?！？:：;；\-ー〜~…→=＝/\\|]+/g, "")
}
export function ruleScore(request, when) {
  const q = ruleNorm(request)
  if (!q) return 0
  const phrases = [...String(when).matchAll(/[「『"“]([^」』"”]{2,40})[」』"”]/g)].map((m) => ruleNorm(m[1])).filter((p) => p.length >= 2)
  if (phrases.some((p) => q.includes(p) || (q.length >= 4 && p.includes(q)))) return 1
  const bi = (s) => { const out = new Set(); for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2)); return out }
  const a = bi(q), b = bi(ruleNorm(when))
  if (!a.size || !b.size) return 0
  let hit = 0
  for (const x of a) if (b.has(x)) hit++
  return Math.max((2 * hit) / (a.size + b.size), hit / a.size * 0.8)
}
export function procScore(request, item) {
  const q = ruleNorm(request)
  if (!q) return 0
  if ((item.phrases || []).some((p) => typeof p === "string" && p.length >= 2 && q.includes(p))) return 1
  return ruleScore(request, item.when)
}
export const THRESHOLD = 0.3

// 「RUNner の読み込みを止めて／戻して」を PC の中で受け取る（2026-12-06・初めて使う人の通し：止め方を覚えなくてよいように）
//   短い頼みだけ（40字まで）。聞いているだけ（どう・方法）・否定（〜ないで）・引用（「」）・作る／訳す頼みは切り替えない（監査 2026-12-06 r5-3）
//   「止めてもらえる？」「無効にして」は頼み＝切り替える。返す＝"pause"｜"resume"｜""
export function toggleOf(prompt) {
  const raw = String(prompt || "").trim()
  const q = ruleNorm(raw)
  if (!q || q.length > 40) return ""
  if (/[「」『』"“”]|どう|方法|には|ってなに|って何|とは|ないで|ないように|なくて|ずに|しない|止めない|とめない|戻さない|もどさない|るな$|るな[。!！]|必要|案|作成|計画|提案|機能|実装|作って|つくって|書いて|英訳|翻訳|訳して|説明|コード|テスト|試験|した[?？]|しました|ましたか|てる[?？]|ている/.test(raw)) return ""
  if (!/runner|ランナ/.test(q) || !/読み込|読込|よみこ|プラグイン|差し込|現在地/.test(q)) return ""
  const off = /止め|とめ|停止|オフ|切って|きって|やめ|無効/.test(q), on = /戻し|もどし|再開|オンに|また読|使えるように|有効/.test(q)
  return off && !on ? "pause" : on && !off ? "resume" : ""
}

function main() {
  const [indexPath, seenPath] = process.argv.slice(2)
  let input = ""
  try { input = readFileSync(0, "utf8") } catch { return }
  let prompt = ""
  try { prompt = String(JSON.parse(input).prompt || "") } catch { return }
  // 止める・戻すの頼み（1行目に @pause／@resume）。止めてある間は、戻す頼みのほかは何もしない
  const tg = toggleOf(prompt)
  if (tg) { process.stdout.write(`@${tg}\n`); return }
  if (process.env.RUNNER_PAUSED === "1") return
  // スラッシュコマンドだけの入力（/clear 等）は照合しない
  if (!prompt.trim() || /^\/\S+\s*$/.test(prompt.trim())) return
  let index
  try { index = JSON.parse(readFileSync(indexPath, "utf8")) } catch { return }
  const items = Array.isArray(index?.items) ? index.items.filter((it) => it && typeof it.id === "string" && /^[rt]:[0-9a-fA-F-]{36}$/.test(it.id) && typeof it.when === "string") : []
  // 「同じ会話で1回だけ」は番号と版（u）で数える＝本文が直されたら、同じ会話でも入れ直す（監査 2026-12-06 r5-4）
  const key = (it) => `${it.id}@${String(it.u || "").replace(/\D/g, "").slice(0, 26)}`
  const per = Math.min(Math.max(Number(index?.max?.perPrompt) || 2, 1), 3)
  let seen = new Set()
  try { seen = new Set(readFileSync(seenPath, "utf8").split("\n").map((s) => s.trim()).filter(Boolean)) } catch { /* 初めて */ }
  const hits = items.map((it) => ({ id: key(it), s: procScore(prompt.slice(0, 4000), it) })).filter((x) => x.s >= THRESHOLD && !seen.has(x.id))
    .sort((a, b) => b.s - a.s).slice(0, per)
  for (const h of hits) process.stdout.write(`${h.id}\n`)
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) main()
