import type { Run, SessionSummary, Turn } from "./types"

export function fmtDeg(v: number | null | undefined, digits = 0): string {
  return v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(digits)}°`
}

export function fmtKmh(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(0)} km/h`
}

export function fmtKm(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)} km`
}

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, "0")
  const ss = String(sec).padStart(2, "0")
  return h > 0 ? `${h} h ${mm}` : `${mm}:${ss}`
}

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

/** Nom de dossier de séance : 2026-12-23_10-31-05 (heure locale). */
export function sessionFolderName(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
}

/** Date lisible : 23/12/2026 10:31 */
export function fmtDateTime(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Phrase courte annoncée après chaque virage (option). */
export function speakTurn(turn: Turn): string {
  return `${Math.round(turn.peakEdgeDeg)}`
}

/** Phrase annoncée à la fin d'une descente. */
export function speakRun(run: Run): string {
  return (
    `Descente ${run.index}. ` +
    `${run.turns} virages. ` +
    `Carre max ${Math.round(run.maxEdgeDeg)} degrés. ` +
    `Vitesse max ${Math.round(run.maxSpeedKmh)} kilomètres heure.`
  )
}

export function summaryLines(s: SessionSummary): string[] {
  return [
    `Durée : ${fmtDuration(s.durationS)}`,
    `Descentes : ${s.runCount}`,
    `Virages : ${s.turnCount}`,
    `Vitesse max : ${fmtKmh(s.maxSpeedKmh)}`,
    `Distance : ${fmtKm(s.distanceKm)}`,
    `Carre max (virage gauche) : ${fmtDeg(s.maxEdgeLeftTurnDeg)}`,
    `Carre max (virage droit) : ${fmtDeg(s.maxEdgeRightTurnDeg)}`,
    `Inclinaison max : ${fmtDeg(s.maxInclDeg)}`,
  ]
}
