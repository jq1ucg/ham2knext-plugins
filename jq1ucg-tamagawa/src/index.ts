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
  PanelSceneControl,
  PanelSceneEventResult,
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

/// Panel colors, settable per placed panel from its settings form (the
/// gear in Layout Setup): the app persists the choices and hands them back
/// as `args.config`. Anything that is not a plain #RRGGBB falls back to the
/// default palette, so a hand-edited layout file cannot break the drawing.
const COLOR_DEFAULTS = { worked: "#D7F0D7", unworked: "#FFE0B8", bg: "#FFF4E3" }
function panelColor(config: Record<string, JSONValue> | undefined, key: string, fallback: string): string {
  const v = config?.[key]
  return typeof v === "string" && /^#[0-9A-Fa-f]{6}$/.test(v) ? v : fallback
}

/// Font sizes from the same settings form, in points: one for the
/// multiplier tiles, one for the log rows, one for everything else.
/// Out-of-range values fall back to the defaults.
const FONT_DEFAULTS = { tile: 18, log: 14, base: 14, score: 14 }
function panelFont(config: Record<string, JSONValue> | undefined, key: string, fallback: number): number {
  const v = Number(config?.[key])
  return Number.isFinite(v) && v >= 8 && v <= 32 ? v : fallback
}

/// How many log rows the panel shows, from its settings: 8, 16 or 24.
/// Anything else falls back to 8.
function panelRows(config: Record<string, JSONValue> | undefined): number {
  const v = Number(config?.rowCount)
  return v === 16 || v === 24 ? v : 8
}

/// The mult check as a scene holding one generated SVG layer, plus a
/// transparent button over each multiplier tile: a static SVG cannot take
/// taps, and the html kind failed to load on the operator's Android
/// WebView, so the scene is what makes the tiles tappable. The layout is
/// the approved mock: worked sections light green, unworked light
/// orange, page background an even paler orange.
function multSvg(
  qsosCount: number,
  points: number,
  mults: Set<string>,
  rows: FoldRow[],
  colors = COLOR_DEFAULTS,
  fonts = FONT_DEFAULTS,
  filter = "",
  rowCount = 8,
): PanelContent {
  const total = points * mults.size
  const displayRows = filter ? rows.filter((r) => r.section === filter) : rows
  const recent = displayRows.slice(-rowCount).reverse()
  const gridTop = 122
  const gridRows = Math.ceil(SECTIONS.length / 6)
  const listTop = gridTop + gridRows * 48 + 26
  const rowPitch = fonts.log + 12
  // Fixed height, always reserving the configured number of log rows: a
  // tap that filters the list (or a log that is still short) must not
  // resize the scene and shift everything on screen.
  const height = listTop + fonts.base + 8 + rowCount * rowPitch + 12
  const statusColor = (status: string) => (status === "新マルチ" ? "#2E7D32" : status === "マルチ済" ? "#5F7263" : status === "重複" ? "#8A8A8A" : "#C62828")

  // Compact drawing: shared presentation attributes live on <g> wrappers
  // and are inherited by their children (core SVG), instead of being
  // repeated on every element — the payload the app must parse and draw
  // shrinks by about a third with no visual change.
  const tileRects = SECTIONS.map((s, i) => {
    const x = 12 + (i % 6) * 104
    const y = gridTop + Math.floor(i / 6) * 48
    const fill = mults.has(s) ? colors.worked : colors.unworked
    const stroke = filter === s ? ` stroke="#C62828" stroke-width="3"` : ""
    return `<rect x="${x}" y="${y}" width="96" height="42" rx="8" fill="${fill}"${stroke}/>`
  }).join("")
  const tileTexts =
    `<g font-size="${fonts.tile}" font-weight="700" fill="#263238" text-anchor="middle">` +
    SECTIONS.map((s, i) => {
      const x = 12 + (i % 6) * 104
      const y = gridTop + Math.floor(i / 6) * 48
      return `<text x="${x + 48}" y="${y + 21 + fonts.tile * 0.38}">${s}</text>`
    }).join("") +
    `</g>`
  const cells = tileRects + tileTexts

  const listRows =
    `<g font-size="${fonts.log - 1}" fill="#263238">` +
    recent
      .map((r, i) => {
        const y = listTop + fonts.base + 8 + i * rowPitch
        return (
          `<text x="12" y="${y}" fill="#8D6E63">${r.at > 0 ? jstTime(r.at) : "--:--"}</text>` +
          `<text x="66" y="${y}" font-size="${fonts.log}" font-weight="700">${esc(r.call)}</text>` +
          `<text x="196" y="${y}">${esc(r.mode)}</text>` +
          `<text x="262" y="${y}" font-size="${fonts.log}" font-weight="700">${esc(r.section || "—")}</text>` +
          `<text x="330" y="${y}">${r.points}点</text>` +
          `<text x="396" y="${y}" font-weight="700" fill="${statusColor(r.status)}">${esc(r.status)}</text>`
        )
      })
      .join("") +
    `</g>`

  const content =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 ${height}">` +
    `<rect width="640" height="${height}" fill="${colors.bg}"/>` +
    `<g fill="#263238">` +
    `<text x="12" y="34" font-size="${fonts.base + 6}" font-weight="800">多摩川コンテスト Multi Check</text>` +
    `<text x="628" y="50" text-anchor="end" font-size="${fonts.score + 12}" font-weight="800">${total}</text>` +
    `<text x="12" y="76" font-size="${fonts.score}">QSO ${qsosCount} ・ 得点 ${points} ・ マルチ ${mults.size}/23 ・ ${points} × ${mults.size}</text>` +
    `</g>` +
    `<g fill="#8D6E63" font-size="${fonts.base - 3}">` +
    `<text x="628" y="22" text-anchor="end">TOTAL</text>` +
    `<text x="628" y="68" text-anchor="end">v${esc(String(manifest.version ?? ""))}</text>` +
    `<text x="12" y="${gridTop - 10}">MULTIPLIER — セクション取得状況</text>` +
    `<text x="12" y="${listTop}">LOG — ${filter ? `${filter} の交信` : "直近の交信"}</text>` +
    `</g>` +
    `<line x1="12" y1="88" x2="628" y2="88" stroke="#F0D9B5" stroke-width="2"/>` +
    cells +
    (filter ? `<text x="628" y="${listTop}" text-anchor="end" font-size="${fonts.base - 3}" fill="#C62828">✕ 絞り込みを解除</text>` : "") +
    (recent.length
      ? listRows
      : `<text x="12" y="${listTop + fonts.base + 8}" font-size="${fonts.base - 1}" fill="#8D6E63">${filter ? "このセクションの交信はまだありません" : "まだ交信がありません"}</text>`) +
    `</svg>`

  // The drawing is one scene layer; the interactivity is a transparent
  // button over each tile. Tapping one answers with the placement's
  // `filterSection` config, and the app renders the pane again filtered
  // to that section's QSOs. Tapping the selected tile (or the clear
  // label) clears the filter.
  const controls: PanelSceneControl[] = SECTIONS.map((s, i) => ({
    id: `tile-${s}`,
    label: s,
    kind: "button",
    x: 12 + (i % 6) * 104,
    y: gridTop + Math.floor(i / 6) * 48,
    width: 96,
    height: 42,
    event: `tile:${s}`,
  }))
  if (filter) {
    controls.push({ id: "clear-filter", label: "絞り込みを解除", kind: "button", x: 440, y: listTop - 16, width: 188, height: 20, event: "clear" })
  }
  return {
    kind: "scene",
    scene: {
      version: 1,
      width: 640,
      height,
      values: { scroll: 0 },
      // Taller than the pane at 16/24 rows: the app scrolls the scene
      // itself, so the rows stay full-size instead of being scaled down.
      scroll: { axis: "y", value: "scroll" },
      layers: [{ id: "main", x: 0, y: 0, width: 640, height, svg: content }],
      controls,
    },
  }
}

const MultPanel: PanelHook = {
  async getPanels(_args: Record<string, never>, _ctx: HookContext): Promise<PanelDescriptor[]> {
    return [
      {
        key: "mults",
        title: "多摩川コンテスト Multi Check",
        description: "Score, multiplier checklist and recent contacts for the Tamagawa Contest",
        icon: manifest.icon,
        on: ["operation", "qsoLogged"],
        config: ["filterSection"],
        initialConfig: { filterSection: "" },
        // The panel's own settings, shown behind the gear in Layout Setup
        // and persisted per placement; render reads them as args.config.
        form: [
          {
            type: "field",
            fieldType: "select",
            key: "workedColor",
            label: "獲得セクションの色",
            value: COLOR_DEFAULTS.worked,
            options: [
              { value: "#D7F0D7", label: "薄緑" },
              { value: "#A9DCA9", label: "緑" },
              { value: "#BBDEFB", label: "青" },
              { value: "#FFF3B0", label: "黄" },
            ],
          },
          {
            type: "field",
            fieldType: "select",
            key: "unworkedColor",
            label: "未獲得セクションの色",
            value: COLOR_DEFAULTS.unworked,
            options: [
              { value: "#FFE0B8", label: "薄オレンジ" },
              { value: "#FFCC80", label: "オレンジ" },
              { value: "#F6C6D5", label: "ピンク" },
              { value: "#E3E3E3", label: "グレー" },
            ],
          },
          {
            type: "field",
            fieldType: "select",
            key: "bgColor",
            label: "背景の色",
            value: COLOR_DEFAULTS.bg,
            options: [
              { value: "#FFF4E3", label: "最薄オレンジ" },
              { value: "#FFFFFF", label: "白" },
              { value: "#F4F4F4", label: "薄グレー" },
              { value: "#EDF4FA", label: "薄青" },
            ],
          },
          {
            type: "field",
            fieldType: "select",
            key: "rowCount",
            label: "交信行の表示行数",
            value: 8,
            options: [
              { value: 8, label: "8 行" },
              { value: 16, label: "16 行" },
              { value: 24, label: "24 行" },
            ],
          },
          {
            type: "field",
            fieldType: "select",
            key: "scoreFontSize",
            label: "得点の文字サイズ (pt)",
            value: FONT_DEFAULTS.score,
            options: [
              { value: 11, label: "11 pt" },
              { value: 12, label: "12 pt" },
              { value: 14, label: "14 pt" },
              { value: 16, label: "16 pt" },
              { value: 18, label: "18 pt" },
              { value: 20, label: "20 pt" },
              { value: 22, label: "22 pt" },
              { value: 24, label: "24 pt" },
              { value: 26, label: "26 pt" },
            ],
          },
          {
            type: "field",
            fieldType: "select",
            key: "tileFontSize",
            label: "マルチタイルの文字サイズ (pt)",
            value: FONT_DEFAULTS.tile,
            options: [
              { value: 14, label: "14 pt" },
              { value: 16, label: "16 pt" },
              { value: 18, label: "18 pt" },
              { value: 20, label: "20 pt" },
              { value: 22, label: "22 pt" },
              { value: 24, label: "24 pt" },
              { value: 26, label: "26 pt" },
              { value: 28, label: "28 pt" },
              { value: 30, label: "30 pt" },
            ],
          },
          {
            type: "field",
            fieldType: "select",
            key: "logFontSize",
            label: "コール行の文字サイズ (pt)",
            value: FONT_DEFAULTS.log,
            options: [
              { value: 11, label: "11 pt" },
              { value: 12, label: "12 pt" },
              { value: 13, label: "13 pt" },
              { value: 14, label: "14 pt" },
              { value: 16, label: "16 pt" },
              { value: 18, label: "18 pt" },
              { value: 20, label: "20 pt" },
              { value: 22, label: "22 pt" },
              { value: 24, label: "24 pt" },
            ],
          },
          {
            type: "field",
            fieldType: "select",
            key: "baseFontSize",
            label: "その他の文字サイズ (pt)",
            value: FONT_DEFAULTS.base,
            options: [
              { value: 11, label: "11 pt" },
              { value: 12, label: "12 pt" },
              { value: 14, label: "14 pt" },
              { value: 16, label: "16 pt" },
              { value: 18, label: "18 pt" },
              { value: 20, label: "20 pt" },
              { value: 22, label: "22 pt" },
              { value: 24, label: "24 pt" },
              { value: 26, label: "26 pt" },
            ],
          },
        ],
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
    const colors = {
      worked: panelColor(args.config, "workedColor", COLOR_DEFAULTS.worked),
      unworked: panelColor(args.config, "unworkedColor", COLOR_DEFAULTS.unworked),
      bg: panelColor(args.config, "bgColor", COLOR_DEFAULTS.bg),
    }
    const fonts = {
      tile: panelFont(args.config, "tileFontSize", FONT_DEFAULTS.tile),
      log: panelFont(args.config, "logFontSize", FONT_DEFAULTS.log),
      base: panelFont(args.config, "baseFontSize", FONT_DEFAULTS.base),
      score: panelFont(args.config, "scoreFontSize", FONT_DEFAULTS.score),
    }
    const rawFilter = args.config?.filterSection
    const filter = typeof rawFilter === "string" && (SECTIONS as string[]).includes(rawFilter) ? rawFilter : ""
    return multSvg(count, points, mults, rows, colors, fonts, filter, panelRows(args.config))
  },

  /// A tile tap: answer with the placement's filterSection config and the
  /// app renders the pane again, filtered. Tapping the selected tile, or
  /// the clear label, resets it.
  async onEvent(args, _ctx): Promise<PanelSceneEventResult> {
    const action = args.event?.action ?? ""
    const current = typeof args.config?.filterSection === "string" ? args.config.filterSection : ""
    if (action === "clear") return { values: {}, config: { filterSection: "" } }
    if (action.startsWith("tile:")) {
      const section = action.slice("tile:".length)
      if ((SECTIONS as string[]).includes(section)) {
        return { values: {}, config: { filterSection: section === current ? "" : section } }
      }
    }
    return { values: {} }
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
