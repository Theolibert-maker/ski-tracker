// Fabrique une séance d'exemple (données simulées) au même format que l'appli,
// pour essayer l'outil d'analyse sur PC sans être allé skier.
// Usage : npx tsx dev/sim/make-example.ts [dossier de sortie]

import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { computeCalibration } from "../../Ski Tracker/core/calibration"
import { GPS_HEADER, MOTION_HEADER, chunkName, gpsLine, motionLine, turnsCsv } from "../../Ski Tracker/core/csv"
import { SkiEngine } from "../../Ski Tracker/core/engine"
import { defaultDay } from "./demo"
import { simulate } from "./skier"

export function makeExample(outDir: string): void {
  const o = defaultDay("right", 5)
  const sim = simulate(o)
  const cal = computeCalibration(sim.calibration.flatDown, sim.calibration.edgeDown, "right", "rightHeadphone", sim.startWallMs - 60000)
  if (!cal.ok) throw new Error(cal.reason)

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  writeFileSync(
    join(outDir, "meta.json"),
    JSON.stringify({ app: "Ski Tracker", format: 1, startedAt: sim.startWallMs, calibration: cal.calibration, simulated: true }, null, 2),
  )

  const engine = new SkiEngine(cal.calibration, sim.startWallMs)
  let motion: string[] = []
  let gps: string[] = []
  let chunk = 0
  let lastFlush = sim.startWallMs
  const flush = () => {
    if (!motion.length && !gps.length) return
    chunk++
    if (motion.length) writeFileSync(join(outDir, chunkName("motion", chunk)), MOTION_HEADER + "\n" + motion.join("\n") + "\n")
    if (gps.length) writeFileSync(join(outDir, chunkName("gps", chunk)), GPS_HEADER + "\n" + gps.join("\n") + "\n")
    motion = []
    gps = []
  }

  let gi = 0
  for (const m of sim.motion) {
    while (gi < sim.gps.length && sim.gps[gi].wallMs <= m.wallMs) {
      const g = sim.gps[gi]
      const v = engine.onLocation(g.fix, g.wallMs)
      gps.push(gpsLine(g.fix, v, g.wallMs))
      gi++
    }
    const out = engine.onMotion(m.sample, m.wallMs)
    motion.push(motionLine(m.sample, out, m.wallMs))
    if (m.wallMs - lastFlush >= 15000) {
      engine.tick(m.wallMs)
      lastFlush = m.wallMs
      flush()
    }
  }
  const end = sim.motion[sim.motion.length - 1].wallMs + 1000
  for (let t = end - 1000; t <= end + 15000; t += 1000) engine.tick(t)
  flush()
  const summary = engine.finish(end)
  writeFileSync(join(outDir, "turns.csv"), turnsCsv(engine.allTurns))
  writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 2))
}

const isMain = process.argv[1] && process.argv[1].endsWith("make-example.ts")
if (isMain) {
  const out = process.argv[2] ?? "exemple/seance-simulee"
  makeExample(out)
  console.log(`Séance d'exemple écrite dans ${out}`)
}
