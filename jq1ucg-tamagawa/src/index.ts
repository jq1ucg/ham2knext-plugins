// Tamagawa Contest — a Ham2K Logger contest extension with multiplier check.
//
// Rules as specified by the operator (2026-12-07), superseding the 2014
// N1MM+ UDC where they differ:
// - 50 MHz only (band "6m"); any other band scores 0 with an alert.
// - Points: CW 3; SSB, AM, FM 1 each. Other modes score 0 with an alert.
// - Exchange: RST + section code. The 23 valid codes are the contest's
//   section list (the same list as the TAMAGAWA.sec file).
// - Multiplier: distinct section codes worked, counted once for the whole
//   contest — NOT per band. Total = points x multipliers.
// - Dupe: the same station worked again is a dupe, whatever the mode
//   (the old UDC's DupeType=2, per band; with one band that is per station).
//
// The multiplier check lives in the scorer: a QSO whose section is new
// counts the multiplier in the running total the moment it is logged, a
// QSO with a missing or unknown section is marked incomplete and counts
// neither points nor multiplier, and the summary always shows
// QSOs x points x sections.
//
// What this leaves out: a Cabrillo export hook (the app's generic export
// still writes the log), and section-name decoration — the codes are
// shown as exchanged.

import { contestArithmetic, contestScorer, contestSummary, defineExtension } from "@ham2k/extension-sdk"
import type {
  ContestScorer,
  HookContext,
  JSONValue,
  LoggingControlDescriptor,
  PanelContent,
  PanelDescriptor,
  PanelHook,
  PanelRenderArgs,
  Ref,
} from "@ham2k/extension-sdk"

import manifest from "../manifest.json" with { type: "json" }

const TYPE = "jq1ucgTamagawa"

/// The contest's 23 section codes, from TAMAGAWA.sec.
const SECTIONS = ["OO", "SE", "HA", "AK", "TA", "OU", "FU", "CH", "HI", "KU", "FS", "KO", "TM", "IN", "AN", "HM", "OK", "KA", "SA", "NA", "TT", "TK", "X"]

/// The input pattern for a section code. The core anchors and case-folds
/// it, so this is only the body.
const SECTION_PATTERN = `(?:${SECTIONS.join("|")})`

const POINTS_BY_MODE: Record<string, number> = { CW: 3, SSB: 1, AM: 1, FM: 1 }

function str(value: JSONValue | undefined): string {
  return typeof value === "string" ? value : ""
}

function refOfType(container: Record<string, JSONValue> | undefined, type: string): Record<string, JSONValue> | undefined {
  return ((container?.refs as Record<string, JSONValue>[] | undefined) ?? []).find((r) => r?.type === type)
}

/// A section code as typed, uppercased; "" when it is not one of the 23.
function normalizeSection(value: JSONValue | undefined): string {
  const code = str(value).trim().toUpperCase()
  return SECTIONS.includes(code) ? code : ""
}

type Scoresheet = {
  workedCalls: Record<string, true>
  mults: Record<string, number>
  qsos: number
  points: number
}

const TamagawaScorer: ContestScorer<Scoresheet> = {
  startScoresheet(): Scoresheet {
    return { workedCalls: {}, mults: {}, qsos: 0, points: 0 }
  },

  scoreQso({ scoresheet, qso }) {
    const their = (qso.their as Record<string, JSONValue>) ?? {}
    const call = str(their.call).toUpperCase()
    if (!call) return { scoresheet, score: { value: 0 } }

    if (str(qso.band) !== "6m") {
      return { scoresheet, score: { value: 0, alerts: ["invalidBand"] } }
    }

    const points = POINTS_BY_MODE[str(qso.mode).toUpperCase()]
    if (points === undefined) {
      return { scoresheet, score: { value: 0, alerts: ["invalidMode"] } }
    }

    if (scoresheet.workedCalls[call]) {
      return { scoresheet, score: { value: 0, dupe: true, alerts: ["duplicate"] } }
    }

    const section = normalizeSection(refOfType(qso, TYPE)?.theirSection)
    if (!section) {
      // No usable exchange: the contact is logged but scores nothing and
      // takes no multiplier, and the verdict says what is missing.
      return { scoresheet, score: { value: 0, incomplete: ["section"] } }
    }

    scoresheet.workedCalls[call] = true
    scoresheet.qsos += 1
    scoresheet.points += points
    // The multiplier check: a section counts once, the first time it is
    // worked, and never per band.
    scoresheet.mults[section] = 1

    return { scoresheet, score: { value: points } }
  },

  summarizeScore({ scoresheet, scope }, ctx) {
    const mults = Object.keys(scoresheet.mults).length
    return contestSummary(
      {
        key: TYPE,
        scope,
        icon: manifest.icon,
        title: manifest.shortName,
        total: scoresheet.points * mults,
        arithmetic: contestArithmetic({ qsos: scoresheet.qsos, points: scoresheet.points, mults }, ctx),
        extra: { points: scoresheet.points, mults, qsos: scoresheet.qsos },
      },
      ctx,
    )
  },
}

const ActivityHook = {
  /// What the operator fills in when adding this contest to an operation:
  /// just our own section code, which is what we send with the RST.
  async operationControls(_args: { operation: Record<string, JSONValue> }, _ctx: HookContext): Promise<LoggingControlDescriptor[]> {
    return [
      {
        key: "jq1ucg-tamagawa/setup",
        label: "Tamagawa Contest",
        icon: manifest.icon,
        color: manifest.accentColor,
        order: 10,
        input: {
          kind: "form",
          refType: TYPE,
          form: {
            title: "Tamagawa Contest",
            elements: [{ type: "field", fieldType: "text", key: "section", label: "Our section", placeholder: "SE" }],
          },
        },
      },
    ]
  },

  /// The one field typed per QSO: their section code, checked against the
  /// 23 codes by the input pattern as it is typed.
  async loggingControls(
    args: { operation: Record<string, JSONValue>; qso?: Record<string, JSONValue> },
    _ctx: HookContext,
  ): Promise<LoggingControlDescriptor[]> {
    if (!refOfType(args.operation, TYPE)) return []
    return [
      {
        key: "jq1ucg-tamagawa/section",
        label: "Section",
        icon: manifest.icon,
        color: manifest.accentColor,
        order: 10,
        input: {
          kind: "text",
          refType: TYPE,
          field: "theirSection",
          maxLength: 2,
          pattern: SECTION_PATTERN,
          placeholder: "SE",
        },
      },
    ]
  },
}

const RefHandler = {
  async validateRef({ ref }: { ref: Ref }, _ctx: HookContext) {
    const section = str((ref as Record<string, JSONValue>).section)
      .trim()
      .toUpperCase()
    return { valid: section === "" || SECTIONS.includes(section), normalized: (ref.ref ?? "").trim() }
  },

  /// A contest reference names the event; what it decorates to is the
  /// contest and the section we are sending from.
  async decorateRef({ ref }: { ref: Ref }, _ctx: HookContext): Promise<Ref> {
    const section = normalizeSection((ref as Record<string, JSONValue>).section)
    return {
      ...ref,
      program: "Contest",
      label: "Tamagawa Contest",
      shortLabel: "TAMAGAWA",
      name: section ? `Section ${section}` : "Section not set",
    }
  },
}

/// JST (UTC+9) wall time as HH:MM, computed without Intl, which the
/// sandbox does not have on native builds.
function jstTime(millis: number): string {
  const d = new Date(millis + 9 * 60 * 60 * 1000)
  const hh = String(d.getUTCHours()).padStart(2, "0")
  const mm = String(d.getUTCMinutes()).padStart(2, "0")
  return `${hh}:${mm}`
}

type FoldRow = { at: number; call: string; mode: string; section: string; points: number; status: string }

/// The scorer's rules, folded over a whole log for the panel: the same
/// order (earliest first) and the same verdicts, so what the panel says
/// and what the score says cannot drift apart.
function foldLog(qsos: Record<string, JSONValue>[]): { rows: FoldRow[]; count: number; points: number; mults: Set<string> } {
  const worked = new Set<string>()
  const mults = new Set<string>()
  const rows: FoldRow[] = []
  let points = 0
  const sorted = [...qsos].sort((a, b) => Number(a.startAtMillis ?? 0) - Number(b.startAtMillis ?? 0))
  for (const qso of sorted) {
    if (qso.deleted || qso.event) continue
    const their = (qso.their as Record<string, JSONValue>) ?? {}
    const call = str(their.call).toUpperCase()
    if (!call) continue
    const mode = str(qso.mode).toUpperCase()
    const section = normalizeSection(refOfType(qso, TYPE)?.theirSection)
    const at = Number(qso.startAtMillis ?? 0)
    if (str(qso.band) !== "6m") {
      rows.push({ at, call, mode, section, points: 0, status: "対象外バンド" })
      continue
    }
    const value = POINTS_BY_MODE[mode]
    if (value === undefined) {
      rows.push({ at, call, mode, section, points: 0, status: "対象外モード" })
      continue
    }
    if (worked.has(call)) {
      rows.push({ at, call, mode, section, points: 0, status: "重複" })
      continue
    }
    if (!section) {
      rows.push({ at, call, mode, section: "", points: 0, status: "セクション不足" })
      continue
    }
    worked.add(call)
    points += value
    const isNewMult = !mults.has(section)
    mults.add(section)
    rows.push({ at, call, mode, section, points: value, status: isNewMult ? "新マルチ" : "マルチ済" })
  }
  return { rows, count: rows.filter((r) => r.points > 0).length, points, mults }
}

/// The operation's log, read through the host when it can be: a host read
/// that fails (a restart mid-render, say) falls back to whatever the
/// operation itself carries rather than taking the panel down.
async function readQsos(operation: Record<string, JSONValue>, ctx: HookContext): Promise<Record<string, JSONValue>[]> {
  if (operation.uuid && ctx.getQsos) {
    try {
      const qsos = await ctx.getQsos(String(operation.uuid))
      if (qsos) return qsos as Record<string, JSONValue>[]
    } catch {
      // Fall through to the operation's own copy.
    }
  }
  return (operation.qsos ?? []) as Record<string, JSONValue>[]
}

/// XML-escape a value bound for the scene's SVG: callsigns are tame, but a
/// panel that interpolates raw text is one odd character away from a
/// document that does not parse.
function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/// The mult check as a static HTML document: no scene, no bindings — one
/// render, one page, which is what makes it fast. The page background is a
/// paler orange than the unworked cells, per the operator's mock sign-off:
/// worked sections light green, unworked light orange, page palest orange.
function multHtml(qsosCount: number, points: number, mults: Set<string>, rows: FoldRow[]): PanelContent {
  const total = points * mults.size
  const recent = rows.slice(-8).reverse()
  const statusColor = (status: string) => (status === "新マルチ" ? "#2E7D32" : status === "マルチ済" ? "#5F7263" : status === "重複" ? "#8A8A8A" : "#C62828")

  const cells = SECTIONS.map((s) => {
    const bg = mults.has(s) ? "#D7F0D7" : "#FFE0B8"
    return `<td style="background:${bg}">${s}</td>`
  })
  while (cells.length % 8 !== 0) cells.push(`<td style="background:transparent"></td>`)
  const gridRows: string[] = []
  for (let i = 0; i < cells.length; i += 8) gridRows.push(`<tr>${cells.slice(i, i + 8).join("")}</tr>`)

  const listRows = recent
    .map(
      (r) =>
        `<tr><td class="time">${r.at > 0 ? jstTime(r.at) : "--:--"}</td><td class="call">${esc(r.call)}</td><td>${esc(r.mode)}</td><td class="sec">${esc(r.section || "—")}</td><td>${r.points}点</td><td class="status" style="color:${statusColor(r.status)}">${esc(r.status)}</td></tr>`,
    )
    .join("")

  const content = `<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #FFF4E3; color: #263238; font-family: sans-serif; }
  .wrap { padding: 10px 12px 12px; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #F0D9B5; padding-bottom: 6px; }
  .title { font-size: 17px; font-weight: 800; }
  .total-label { font-size: 10px; color: #8D6E63; text-align: right; }
  .total { font-size: 24px; font-weight: 800; text-align: right; line-height: 1; }
  .score { font-size: 13px; margin: 6px 0 10px; }
  .cap { font-size: 11px; color: #8D6E63; margin: 10px 0 4px; }
  table.grid { border-collapse: separate; border-spacing: 3px; width: 100%; table-layout: fixed; text-align: center; font-weight: 700; font-size: 13px; }
  table.grid td { border-radius: 6px; padding: 6px 0; }
  table.log { border-collapse: collapse; width: 100%; font-size: 13px; }
  table.log td { padding: 4px 2px; border-bottom: 1px solid #F0D9B5; }
  table.log td.time { color: #8D6E63; }
  table.log td.call, table.log td.sec { font-weight: 700; }
  table.log td.status { font-weight: 700; }
</style>
<div class="wrap">
  <div class="head"><div class="title">TAMAGAWA Mult Check</div><div><div class="total-label">TOTAL</div><div class="total">${total}</div></div></div>
  <div class="score">QSO ${qsosCount} ・ 得点 ${points} ・ マルチ ${mults.size}/23 ・ ${points} × ${mults.size}</div>
  <div class="cap">MULTIPLIER — セクション取得状況</div>
  <table class="grid">${gridRows.join("")}</table>
  <div class="cap">LOG — 直近の交信</div>
  ${recent.length ? `<table class="log">${listRows}</table>` : `<div style="font-size:13px;color:#8D6E63">まだ交信がありません</div>`}
</div>`
  return { kind: "html", content }
}

const MultPanel: PanelHook = {
  async getPanels(_args: Record<string, never>, _ctx: HookContext): Promise<PanelDescriptor[]> {
    return [
      {
        key: "mults",
        title: "TAMAGAWA Mult Check",
        description: "Score, multiplier checklist and recent contacts for the Tamagawa Contest",
        icon: manifest.icon,
        on: ["operation", "qsoLogged"],
      },
    ]
  },

  async render(args: PanelRenderArgs, ctx: HookContext): Promise<PanelContent> {
    const operation = args.operation
    if (!operation) {
      // Placed somewhere with no operation open (a home layout, say):
      // say so instead of throwing on the missing operation.
      return { kind: "markdown", content: "## TAMAGAWA マルチチェック\n\n運用が開かれていません。" }
    }
    if (!refOfType(operation, TYPE)) {
      return {
        kind: "markdown",
        content:
          "## TAMAGAWA マルチチェック\n\nこの運用には Tamagawa Contest が追加されていません。運用の編集でコンテストを追加すると、ここにスコアとマルチ取得状況が出ます。",
      }
    }
    const qsos = await readQsos(operation, ctx)
    const { rows, count, points, mults } = foldLog(qsos)
    return multHtml(count, points, mults, rows)
  },
}

defineExtension({
  ...manifest,
  onActivation({ registerHook }) {
    registerHook("activity", { hook: ActivityHook, key: manifest.key })
    registerHook(`ref:${TYPE}`, { hook: RefHandler, key: manifest.key })
    registerHook("scoring", {
      hook: contestScorer(TamagawaScorer, { scope: { refTypes: [TYPE] } }),
      key: manifest.key,
    })
    registerHook("panel", { hook: MultPanel, key: manifest.key })
  },
})
