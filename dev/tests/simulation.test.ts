// Tests de bout en bout : une journée de ski simulée passe dans le moteur.

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { Foot } from "../../Ski Tracker/core/types"
import { defaultDay, maxAbs, rms, runDay } from "../sim/demo"

const TRUE_MAX_KMH = 13 * 3.6

for (const foot of ["right", "left"] as Foot[]) {
  describe(`journée simulée, écouteur sur le pied ${foot === "right" ? "droit" : "gauche"}`, () => {
    const r = runDay(defaultDay(foot, 7))

    it("angle de carre précis malgré la force centrifuge", () => {
      assert.ok(rms(r.errs) < 3, `RMS ${rms(r.errs).toFixed(2)}°`)
      assert.ok(maxAbs(r.errs) < 8, `max ${maxAbs(r.errs).toFixed(2)}°`)
      // l'accéléromètre seul se trompe énormément : c'est pour ça qu'on a le filtre
      assert.ok(rms(r.naiveErrs) > 15, `accéléromètre seul RMS ${rms(r.naiveErrs).toFixed(1)}°`)
      assert.equal(r.engine.accelSignConvention, 1)
    })

    it("compte les virages, sans faux virages sur le télésiège", () => {
      const truth = r.sim.trueTurns.length
      assert.ok(Math.abs(r.summary.turnCount - truth) <= 4, `vrais ${truth}, détectés ${r.summary.turnCount}`)
      const liftTurns = r.engine.allTurns.filter(t => t.tStart - r.sim.bootT0 > 75 && t.tStart - r.sim.bootT0 < 165)
      assert.equal(liftTurns.length, 0)
    })

    it("sens des virages et côté de la carre cohérents", () => {
      for (const t of r.engine.allTurns) {
        const inside = t.edge === "intérieure"
        // pied droit : carre intérieure en virage à gauche ; pied gauche : en virage à droite
        const expectedInside = foot === "right" ? t.direction === "gauche" : t.direction === "droite"
        assert.equal(inside, expectedInside, `virage ${t.index}`)
      }
      const left = r.engine.allTurns.filter(t => t.direction === "gauche").length
      const right = r.engine.allTurns.filter(t => t.direction === "droite").length
      assert.ok(Math.abs(left - right) <= 2, `gauche ${left}, droite ${right}`)
    })

    it("deux descentes, le télésiège n'en est pas une", () => {
      assert.equal(r.summary.runCount, 2)
      const [a, b] = r.summary.runs
      assert.ok(Math.abs(a.maxEdgeDeg - 50) < 4, `descente 1 carre ${a.maxEdgeDeg.toFixed(1)}`)
      assert.ok(Math.abs(b.maxEdgeDeg - 35) < 4, `descente 2 carre ${b.maxEdgeDeg.toFixed(1)}`)
      assert.ok(a.turns >= 36 && b.turns >= 20, `${a.turns} / ${b.turns}`)
    })

    it("vitesse max à ±8 %", () => {
      const err = Math.abs(r.summary.maxSpeedKmh - TRUE_MAX_KMH) / TRUE_MAX_KMH
      assert.ok(err < 0.08, `${r.summary.maxSpeedKmh.toFixed(1)} km/h au lieu de ${TRUE_MAX_KMH.toFixed(1)}`)
    })

    it("inclinaison du corps cohérente avec la physique du virage", () => {
      // dans la simulation, corps = carre / 1.15 → environ 43° au plus fort
      assert.ok(r.summary.maxInclDeg > 35 && r.summary.maxInclDeg < 52, `${r.summary.maxInclDeg.toFixed(1)}°`)
    })
  })
}

describe("robustesse", () => {
  it("fonctionne quelle que soit la façon dont l'écouteur est fixé", () => {
    const mounts: [number, number, number][] = [
      [0, 0, 0],
      [90, 0, 0],
      [0, 90, 45],
      [180, 30, -120],
      [-60, -80, 10],
    ]
    for (const m of mounts) {
      const r = runDay({ ...defaultDay("right", 3), mountDeg: m })
      assert.ok(rms(r.errs) < 3, `montage ${m.join("/")} : RMS ${rms(r.errs).toFixed(2)}°`)
      assert.equal(r.summary.runCount, 2, `montage ${m.join("/")}`)
    }
  })

  it("survit à des coupures de l'écouteur en pleine descente", () => {
    const r = runDay({ ...defaultDay("right", 11), gaps: [[20, 21.5], [40, 40.8], [130, 133]] })
    assert.ok(rms(r.errs) < 4, `RMS ${rms(r.errs).toFixed(2)}°`)
    assert.equal(r.summary.runCount, 2)
  })

  it("s'adapte si l'accéléromètre utilise la convention de signe inverse", () => {
    const r = runDay({ ...defaultDay("right", 5), accelSign: -1 })
    assert.equal(r.engine.accelSignConvention, -1)
    assert.ok(rms(r.errs) < 3.5, `RMS ${rms(r.errs).toFixed(2)}°`)
    assert.equal(r.summary.runCount, 2)
  })

  it("résultats stables sur plusieurs tirages du bruit", () => {
    for (const seed of [21, 22, 23, 24]) {
      const r = runDay(defaultDay("left", seed))
      assert.ok(rms(r.errs) < 3, `graine ${seed} : RMS ${rms(r.errs).toFixed(2)}°`)
      assert.equal(r.summary.runCount, 2, `graine ${seed}`)
    }
  })
})
