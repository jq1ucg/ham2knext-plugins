// POTA Upload — one-tap preparation for uploading an activation log to pota.app.
//
// POTA offers no log-upload API: an activator log reaches the program only as
// an ADIF file dropped on the "My Log Uploads" page of pota.app (or, as a
// fallback, emailed to the help desk). So this extension does everything up
// to that last tap, and makes the last tap one tap:
//
// - an `export` hook offering, per park and per UTC day, a ready ADIF file
//   named the way POTA asks (`CALL@PARK-YYYYMMDD.adi` in compact form),
//   built by the official POTA extension's own ADIF fields (mainHandler
//   "pota"), with any problem that would make pota.app reject the file
//   spelled out on the option itself, and a link to the upload page in its
//   instructions;
// - a `panel` hook showing, per park and UTC day, how many contacts the
//   file will hold, whether the 10-QSO activation threshold is met, and
//   what still needs fixing, with the same upload link.
//
// What it leaves out, deliberately: the final Submit on pota.app. There is
// no API for it and the page runs on the operator's own sign-in, so no
// extension can press it. Everything before it is one tap in the Exports
// panel plus one tap on the link.

import {
  adifForExport,
  defineExtension,
  exportFilename,
  exportTypeDefinition,
  operationForQso,
  segmentsWith,
  startMillisOf,
  utcDate,
} from "@ham2k/extension-sdk"
import type { ExportHook, HookContext, JSONValue, PanelContent, PanelDescriptor, PanelHook, PanelRenderArgs } from "@ham2k/extension-sdk"

import manifest from "../manifest.json"

const KEY = "jq1ucg-pota-upload"
const ACTIVATION_TYPE = "potaActivation"
const EXPORT_TYPE = "potaActivation-adif"
const UPLOAD_URL = "https://pota.app/#/user/logs"
const QSOS_TO_ACTIVATE = 10

type Qso = Record<string, JSONValue>
type Operation = Record<string, JSONValue>

/// The operation's POTA activation references, e.g. "JP-1234".
function activationRefs(operation: Operation): { ref: string; name?: string }[] {
  const refs = operation && Array.isArray(operation.refs) ? operation.refs : []
  const seen = new Set<string>()
  const out: { ref: string; name?: string }[] = []
  for (const entry of refs) {
    const r = entry as { type?: JSONValue; ref?: JSONValue; name?: JSONValue } | null
    if (r && r.type === ACTIVATION_TYPE && typeof r.ref === "string" && r.ref.length > 0 && !seen.has(r.ref)) {
      seen.add(r.ref)
      out.push({ ref: r.ref, name: typeof r.name === "string" ? r.name : undefined })
    }
  }
  return out
}

/// The contacts made while a given park was the operation's activation
/// reference, segment-aware like the SDK's own activity exporter: an
/// operation that moved between parks credits each contact to the park it
/// was made at.
function qsosForRef(operation: Operation, qsos: Qso[], segments: unknown, ref: string): Qso[] {
  const segs = segments as Parameters<typeof operationForQso>[2]
  if (!segs || segs.length === 0) return qsos
  const own = qsos.filter((qso) => activationRefs(operationForQso(operation, qso, segs)).some((r) => r.ref === ref))
  return own.length > 0 ? own : qsos
}

/// Contacts grouped by UTC day. A contact with no time rides along with the
/// first day, as the SDK's activity exporter does, and is flagged by
/// `validateQso` so the operator hears about it before pota.app does.
function qsosByUtcDay(qsos: Qso[]): Map<string, Qso[]> {
  const timed = new Map<string, Qso[]>()
  const timeless: Qso[] = []
  for (const qso of qsos) {
    const millis = Number(qso.startAtMillis ?? 0)
    if (!(millis > 0)) {
      timeless.push(qso)
      continue
    }
    const day = utcDate(millis)
    const list = timed.get(day)
    if (list) list.push(qso)
    else timed.set(day, [qso])
  }
  const days = [...timed.keys()].filter((day) => (timed.get(day) ?? []).some((qso) => !qso.deleted)).sort()
  return new Map(days.map((day, i) => [day, i === 0 ? [...timeless, ...(timed.get(day) ?? [])] : (timed.get(day) ?? [])]))
}

/// What pota.app needs from every record, checked before the file is made:
/// a station worked, a UTC time, a band and a mode.
function validateQso(qso: Qso): string[] {
  const issues: string[] = []
  const their = (qso.their ?? {}) as { call?: JSONValue }
  if (typeof their.call !== "string" || their.call.length === 0) issues.push("no callsign")
  if (!(Number(qso.startAtMillis ?? 0) > 0)) issues.push("no time")
  if (typeof qso.band !== "string" && !(Number(qso.freq ?? 0) > 0)) issues.push("no band")
  if (typeof qso.mode !== "string" || qso.mode.length === 0) issues.push("no mode")
  return issues
}

function issuesFor(qsos: Qso[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const qso of qsos) {
    if (qso.deleted) continue
    const their = (qso.their ?? {}) as { call?: JSONValue }
    const label = typeof their.call === "string" && their.call ? their.call : "a contact"
    for (const issue of validateQso(qso)) {
      const list = out.get(issue) ?? []
      list.push(label)
      out.set(issue, list)
    }
  }
  return out
}

function summarizeIssues(issues: Map<string, string[]>): string {
  return [...issues.entries()].map(([issue, calls]) => `${calls.length} with ${issue}`).join(", ")
}

const PotaUploadExport: ExportHook = {
  async getExportTypes() {
    return [exportTypeDefinition("potaActivation", "adif", "POTA", { includePrivateData: false, includeLookupData: true })]
  },

  async suggestExportOptions(args, _ctx) {
    const operation = args.operation as Operation
    const qsos = (args.qsos ?? []) as Qso[]
    const options = []
    for (const { ref, name } of activationRefs(operation)) {
      const days = qsosByUtcDay(qsosForRef(operation, qsos, args.segments, ref))
      for (const [day, dayQsos] of days) {
        const live = dayQsos.filter((qso) => !qso.deleted)
        if (live.length === 0) continue
        const issues = issuesFor(live)
        options.push({
          exportType: EXPORT_TYPE,
          exportKey: `${KEY}@${day}:${ref}`,
          format: "adif",
          label: `POTA ${ref} — ${day} (upload-ready)`,
          filename: exportFilename({
            stationCall: operation.stationCall,
            ref,
            startAtMillis: startMillisOf(operation, dayQsos),
            extension: "adi",
            compact: args.compactFilenames,
          }),
          instructions:
            issues.size > 0
              ? `⚠ Not upload-ready yet: ${summarizeIssues(issues)}. Fix these contacts first — pota.app will reject the file.`
              : `Upload-ready: one park, one UTC day, ${live.length} QSOs. Save this file, then [open the POTA upload page](${UPLOAD_URL}) and drop it into My Log Uploads.`,
          qsoCount: live.length,
          selectedByDefault: true,
          refType: ACTIVATION_TYPE,
          ref,
          templateData: { ref, refName: name ?? "", activity: "POTA", modifier: day },
        })
      }
    }
    return options
  },

  async generateExport(args, _ctx) {
    const exportKey = String(args.exportKey ?? "")
    const match = new RegExp(`^${KEY}@(\\d{4}-\\d{2}-\\d{2}):(.+)$`).exec(exportKey)
    if (String(args.exportType ?? "") !== EXPORT_TYPE || !match) {
      throw new Error(`${KEY}: unknown export type/key '${args.exportType}' / '${exportKey}'`)
    }
    const [, day, ref] = match
    const operation = args.operation as Operation
    if (!activationRefs(operation).some((r) => r.ref === ref)) {
      throw new Error(`${KEY}: operation has no POTA activation reference '${ref}'`)
    }
    const claimOnly = (op: Operation): Operation => ({
      ...op,
      refs: (Array.isArray(op.refs) ? op.refs : []).filter((entry) => {
        const r = entry as { type?: JSONValue; ref?: JSONValue } | null
        return !r || r.type !== ACTIVATION_TYPE || r.ref === ref
      }),
    })
    const sliced = qsosForRef(operation, (args.qsos ?? []) as Qso[], args.segments, ref)
    const dayQsos = qsosByUtcDay(sliced).get(day) ?? []
    if (!dayQsos.some((qso) => !qso.deleted)) {
      throw new Error(`${KEY}: no contacts on ${day} for ${ref}`)
    }
    const issues = issuesFor(dayQsos)
    if (issues.size > 0) {
      throw new Error(`${KEY}: not upload-ready: ${summarizeIssues(issues)}. Fix these contacts and export again.`)
    }
    const content = await adifForExport({
      operation: claimOnly(operation),
      qsos: dayQsos,
      segments: segmentsWith(args.segments, (op) => claimOnly(op as Operation)),
      includePrivateData: args.includePrivateData,
      includeLookupData: args.includeLookupData,
      exportSettings: args.exportSettings,
      exportData: args.exportData,
      exportTitle: args.exportTitle,
      // The official POTA extension owns the POTA ADIF fields (MY_SIG,
      // MY_SIG_INFO, park-to-park SIG/SIG_INFO); this hook only decides
      // which contacts form a submittable file.
      mainHandler: "pota",
      includeFieldsFrom: ["satellites"],
      operatorFallback: "station",
    })
    return {
      filename: exportFilename({
        stationCall: operation.stationCall,
        ref,
        startAtMillis: startMillisOf(operation, dayQsos),
        extension: "adi",
        compact: args.compactFilenames,
      }),
      mimeType: "text/plain",
      content,
    }
  },
}

/// The operation's log, read through the host when it can be: a host read
/// that fails falls back to whatever the operation itself carries rather
/// than taking the panel down.
async function readQsos(operation: Operation, ctx: HookContext): Promise<Qso[]> {
  if (operation.uuid && ctx.getQsos) {
    try {
      const qsos = await ctx.getQsos(String(operation.uuid))
      if (qsos) return qsos as Qso[]
    } catch {
      // Fall through to the operation's own copy.
    }
  }
  return (operation.qsos ?? []) as Qso[]
}

const PotaUploadPanel: PanelHook = {
  async getPanels(_args: Record<string, never>, _ctx: HookContext): Promise<PanelDescriptor[]> {
    return [
      {
        key: "upload",
        title: "POTA Upload",
        description: "Per-park, per-day upload readiness for pota.app, with the upload page one tap away",
        icon: "cloud-upload-outline",
        on: ["operation", "qsoLogged"],
      },
    ]
  },

  async render(args: PanelRenderArgs, ctx: HookContext): Promise<PanelContent> {
    const operation = args.operation as Operation
    const refs = activationRefs(operation)
    if (refs.length === 0) {
      return { kind: "markdown", content: "## POTA Upload\n\nThis operation has no POTA park reference, so there is nothing to upload." }
    }
    const qsos = await readQsos(operation, ctx)
    const lines: string[] = ["## POTA Upload"]
    for (const { ref, name } of refs) {
      const days = qsosByUtcDay(qsosForRef(operation, qsos, undefined, ref))
      lines.push("", `### ${ref}${name ? ` — ${name}` : ""}`)
      if (days.size === 0) lines.push("No contacts yet.")
      for (const [day, dayQsos] of days) {
        const live = dayQsos.filter((qso) => !qso.deleted)
        if (live.length === 0) continue
        const file = exportFilename({
          stationCall: operation.stationCall,
          ref,
          startAtMillis: startMillisOf(operation, dayQsos),
          extension: "adi",
          compact: true,
        })
        const issues = issuesFor(live)
        const status =
          issues.size > 0
            ? `⚠ ${summarizeIssues(issues)} — fix before uploading`
            : live.length >= QSOS_TO_ACTIVATE
              ? "✓ activation complete"
              : `${QSOS_TO_ACTIVATE - live.length} more for a valid activation`
        lines.push(`- **${day}** — ${live.length} QSOs → \`${file}\` — ${status}`)
      }
    }
    lines.push(
      "",
      `**One tap to upload:** export the file from the Exports panel, then [open the POTA upload page](${UPLOAD_URL}) and drop it into **My Log Uploads**.`,
      "",
      "_POTA has no upload API, so the final Submit on pota.app is yours — everything before it is ready._",
    )
    return { kind: "markdown", content: lines.join("\n") }
  },
}

defineExtension({
  ...manifest,
  onActivation({ registerHook }) {
    registerHook("export", { key: KEY, hook: PotaUploadExport })
    registerHook("panel", { key: KEY, hook: PotaUploadPanel })
  },
})
