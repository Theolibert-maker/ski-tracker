// Lance une journée simulée dans le moteur et affiche les résultats.
// Usage : npm run sim

import { computeCalibration, edgeAngleDeg } from "../../Ski Tracker/core/calibration"
import { SkiEngine } from "../../Ski Tracker/core/engine"
import type { Foot } from "../../Ski Tracker/core/types"
import { normalize } from "../../Ski Tracker/core/vec"
import { type SimOptions, simulate } from "./skier"

export function defaultDay(foot: Foot, seed = 1): SimOptions {
  return {
    foot,
    fs: 25,
    seed,
    mountDeg: [70, -25, 140],
    segments: [
      { kind: "still", duration: 5 },
      { kind: "straight", duration: 6, speed: 8 },
      { kind: "carve", duration: 52, peakEdgeDeg: 50, cycleS: 2.6, speed: 13 },
      { kind: "still", duration: 12 },
      { kind: "lift", duration: 90, speed: 5 },
      { kind: "still", duration: 8 },
      { kind: "carve", duration: 39, peakEdgeDeg: 35, cycleS: 3.0, speed: 10 },
      { kind: "still", duration: 10 },
    ],
    gyroNoise: 0.02,
    gyroBias: [0.004, -0.003, 0.005],
    accelNoise: 0.02,
    chatter: 0.12,
    gpsNoiseM: 0.5,
  }
}

export function runDay(o: SimOptions) {
  const sim = simulate(o)
  const cal = computeCalibration(sim.calibration.flatDown, sim.calibration.edgeDown, o.foot, "rightHeadphone", sim.startWallMs)
  if (!cal.ok) throw new Error(cal.reason)
  const turns: ReturnType<SkiEngine["finish"]>["runs"] = []
  const engine = new SkiEngine(cal.calibration, sim.startWallMs, { onRun: r => turns.push(r) })

  const errs: number[] = []
  const naiveErrs: number[] = []
  let gi = 0
  for (const m of sim.motion) {
    while (gi < sim.gps.length && sim.gps[gi].wallMs <= m.wallMs) {
      engine.onLocation(sim.gps[gi].fix, sim.gps[gi].wallMs)
      gi++
    }
    const out = engine.onMotion(m.sample, m.wallMs)
    if (m.segment === "carve" && out.edgeDeg != null) {
      errs.push(out.edgeDeg - m.trueEdgeDeg)
      const acc = normalize([
        m.sample.gravity[0] + m.sample.userAcceleration[0],
        m.sample.gravity[1] + m.sample.userAcceleration[1],
        m.sample.gravity[2] + m.sample.userAcceleration[2],
      ])
      if (acc) naiveErrs.push(edgeAngleDeg(cal.calibration, acc) - m.trueEdgeDeg)
    }
  }
  const endMs = sim.startWallMs + o.segments.reduce((s, x) => s + x.duration, 0) * 1000
  for (let t = sim.motion[sim.motion.length - 1].wallMs; t <= endMs + 20000; t += 1000) engine.tick(t)
  const summary = engine.finish(endMs + 20000)
  return { sim, engine, summary, errs, naiveErrs, calibration: cal.calibration }
}

export function rms(a: number[]): number {
  return Math.sqrt(a.reduce((s, x) => s + x * x, 0) / Math.max(1, a.length))
}

export function maxAbs(a: number[]): number {
  return a.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
}

// Exécution directe
const isMain = process.argv[1] && process.argv[1].endsWith("demo.ts")
if (isMain) {
  for (const foot of ["right", "left"] as Foot[]) {
    const { sim, engine, summary, errs, naiveErrs } = runDay(defaultDay(foot))
    console.log(`\n=== pied ${foot} ===`)
    console.log(`échantillons ${sim.motion.length}, points GPS ${sim.gps.length}`)
    console.log(`erreur angle de carre (filtre) : RMS ${rms(errs).toFixed(2)}°, max ${maxAbs(errs).toFixed(2)}°`)
    console.log(`erreur avec l'accéléromètre seul : RMS ${rms(naiveErrs).toFixed(1)}°, max ${maxAbs(naiveErrs).toFixed(1)}°`)
    console.log(`virages réels ${sim.trueTurns.length}, détectés ${summary.turnCount}`)
    const lift = engine.allTurns.filter(t => t.tStart - sim.bootT0 > 75 && t.tStart - sim.bootT0 < 165)
    console.log(`faux virages sur le télésiège : ${lift.length}`)
    console.log(`descentes ${summary.runCount}`, summary.runs.map(r => `${r.turns} virages, ${r.maxSpeedKmh.toFixed(1)} km/h, carre ${r.maxEdgeDeg.toFixed(1)}°`))
    console.log(`vitesse max ${summary.maxSpeedKmh.toFixed(1)} km/h (vrai max ${(13 * 3.6).toFixed(1)}), distance ${summary.distanceKm.toFixed(2)} km`)
    console.log(`carre max G ${summary.maxEdgeLeftTurnDeg.toFixed(1)} D ${summary.maxEdgeRightTurnDeg.toFixed(1)}, incl max ${summary.maxInclDeg.toFixed(1)}`)
  }
}
