// Enregistrement des séances dans Fichiers > Sur mon iPhone > Scripting > Ski Tracker.

import { GPS_HEADER, MOTION_HEADER, chunkName, gpsLine, motionLine, turnsCsv } from "../core/csv"
import { sessionFolderName } from "../core/format"
import type { Calibration, GpsFix, MotionOutput, MotionSample, SessionSummary, Turn } from "../core/types"

export const APP_DIR = FileManager.documentsDirectory + "/Ski Tracker"
export const SESSIONS_DIR = APP_DIR + "/sessions"

export class Recorder {
  readonly dir: string
  private motion: string[] = []
  private gps: string[] = []
  private turns: Turn[] = []
  private chunk = 0
  private queue: Promise<void> = Promise.resolve()
  private failed = false

  private constructor(dir: string) {
    this.dir = dir
  }

  static async create(startMs: number, calibration: Calibration | null): Promise<Recorder> {
    const dir = SESSIONS_DIR + "/" + sessionFolderName(startMs)
    await FileManager.createDirectory(dir, true)
    const meta = { app: "Ski Tracker", format: 1, startedAt: startMs, calibration }
    await FileManager.writeAsString(dir + "/meta.json", JSON.stringify(meta, null, 2))
    return new Recorder(dir)
  }

  /** true si une écriture a échoué (stockage plein…) */
  get hasFailed(): boolean {
    return this.failed
  }

  addMotion(s: MotionSample, out: MotionOutput, wallMs: number): void {
    this.motion.push(motionLine(s, out, wallMs))
  }

  addGps(fix: GpsFix, speed: number | null, wallMs: number): void {
    this.gps.push(gpsLine(fix, speed, wallMs))
  }

  addTurn(turn: Turn): void {
    this.turns.push(turn)
  }

  /** Écrit ce qui est en mémoire dans de nouveaux fichiers (un « morceau » toutes les ~15 s). */
  flush(): Promise<void> {
    const motion = this.motion
    const gps = this.gps
    this.motion = []
    this.gps = []
    if (motion.length === 0 && gps.length === 0) return this.queue
    this.chunk++
    const i = this.chunk
    this.queue = this.queue.then(async () => {
      try {
        if (motion.length) {
          await FileManager.writeAsString(this.dir + "/" + chunkName("motion", i), MOTION_HEADER + "\n" + motion.join("\n") + "\n")
        }
        if (gps.length) {
          await FileManager.writeAsString(this.dir + "/" + chunkName("gps", i), GPS_HEADER + "\n" + gps.join("\n") + "\n")
        }
      } catch (e) {
        this.failed = true
        console.error("Écriture impossible", e)
      }
    })
    return this.queue
  }

  async finish(summary: SessionSummary): Promise<void> {
    await this.flush()
    try {
      await FileManager.writeAsString(this.dir + "/turns.csv", turnsCsv(this.turns))
      await FileManager.writeAsString(this.dir + "/summary.json", JSON.stringify(summary, null, 2))
    } catch (e) {
      this.failed = true
      console.error("Écriture du résumé impossible", e)
    }
  }
}

// ---------------------------------------------------------------- historique

export type SessionEntry = {
  name: string
  dir: string
  summary: SessionSummary | null
}

function baseName(p: string): string {
  const parts = p.split("/").filter(x => x.length > 0)
  return parts.length ? parts[parts.length - 1] : p
}

export async function listSessions(): Promise<SessionEntry[]> {
  if (!(await FileManager.exists(SESSIONS_DIR))) return []
  const entries = await FileManager.readDirectory(SESSIONS_DIR)
  const out: SessionEntry[] = []
  for (const e of entries) {
    const name = baseName(e)
    if (name.startsWith(".") || name.endsWith(".zip")) continue
    const dir = SESSIONS_DIR + "/" + name
    if (!(await FileManager.isDirectory(dir))) continue
    let summary: SessionSummary | null = null
    const sp = dir + "/summary.json"
    try {
      if (await FileManager.exists(sp)) summary = JSON.parse(await FileManager.readAsString(sp)) as SessionSummary
    } catch {
      summary = null
    }
    out.push({ name, dir, summary })
  }
  out.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0))
  return out
}

/** Compresse une séance en .zip et propose de l'enregistrer dans Fichiers (iCloud Drive…). */
export async function exportSession(entry: SessionEntry): Promise<boolean> {
  const zipPath = SESSIONS_DIR + "/" + entry.name + ".zip"
  try {
    if (await FileManager.exists(zipPath)) await FileManager.remove(zipPath)
    await FileManager.zip(entry.dir, zipPath, true)
    const data = await FileManager.readAsData(zipPath)
    const exported = await DocumentPicker.exportFiles({ files: [{ data, name: `ski-${entry.name}.zip` }] })
    return exported.length > 0
  } finally {
    try {
      if (await FileManager.exists(zipPath)) await FileManager.remove(zipPath)
    } catch {
      // pas grave
    }
  }
}

export async function deleteSession(entry: SessionEntry): Promise<void> {
  await FileManager.remove(entry.dir)
}
