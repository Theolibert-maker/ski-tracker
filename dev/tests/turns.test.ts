import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { TurnDetector, type TurnInput } from "../../Ski Tracker/core/turns"
import type { Foot } from "../../Ski Tracker/core/types"

/** Un demi-virage idéal : carre en sinus, rotation et accélérations cohérentes. */
function halfTurn(o: {
  foot: Foot
  t0: number
  dur: number
  peak: number
  edgeSign: 1 | -1
  yawSign: 1 | -1
  speed: number | null
  measuredRatio?: number
}): TurnInput[] {
  const out: TurnInput[] = []
  const fs = 25
  for (let i = 0; i <= o.dur * fs; i++) {
    const t = o.t0 + i / fs
    const shape = Math.sin((Math.PI * (t - o.t0)) / o.dur)
    const yawRate = o.yawSign * 0.9 * shape
    const pred = o.speed == null ? null : (o.speed * yawRate) / 9.81
    out.push({
      t,
      wallMs: t * 1000,
      edgeDeg: o.edgeSign * o.peak * shape,
      yawRate,
      speed: o.speed,
      inclDeg: null,
      gLoad: null,
      latPredG: pred,
      latMeasG: pred == null ? null : pred * (o.measuredRatio ?? 1),
    })
  }
  // retour à plat
  out.push({ t: o.t0 + o.dur + 0.04, wallMs: (o.t0 + o.dur + 0.04) * 1000, edgeDeg: 0, yawRate: 0, speed: o.speed, inclDeg: null, gLoad: null, latPredG: 0, latMeasG: 0 })
  return out
}

function run(det: TurnDetector, inputs: TurnInput[]) {
  return inputs.map(i => det.feed(i)).filter(t => t != null)
}

describe("détection des virages", () => {
  it("pied droit : carre intérieure + rotation à gauche = virage à gauche", () => {
    const turns = run(new TurnDetector("right"), halfTurn({ foot: "right", t0: 0, dur: 1.2, peak: 40, edgeSign: 1, yawSign: 1, speed: 12 }))
    assert.equal(turns.length, 1)
    assert.equal(turns[0]!.direction, "gauche")
    assert.equal(turns[0]!.edge, "intérieure")
    assert.ok(Math.abs(turns[0]!.peakEdgeDeg - 40) < 0.5)
  })

  it("pied gauche : carre intérieure + rotation à droite = virage à droite", () => {
    const turns = run(new TurnDetector("left"), halfTurn({ foot: "left", t0: 0, dur: 1.2, peak: 30, edgeSign: 1, yawSign: -1, speed: 12 }))
    assert.equal(turns.length, 1)
    assert.equal(turns[0]!.direction, "droite")
  })

  it("refuse une carre et une rotation incohérentes", () => {
    const turns = run(new TurnDetector("right"), halfTurn({ foot: "right", t0: 0, dur: 1.2, peak: 40, edgeSign: 1, yawSign: -1, speed: 12 }))
    assert.equal(turns.length, 0)
  })

  it("refuse un mouvement de pied sans force centrifuge (télésiège)", () => {
    const turns = run(new TurnDetector("right"), halfTurn({ foot: "right", t0: 0, dur: 1.2, peak: 25, edgeSign: 1, yawSign: 1, speed: 5, measuredRatio: 0 }))
    assert.equal(turns.length, 0)
  })

  it("refuse un mouvement trop court", () => {
    const turns = run(new TurnDetector("right"), halfTurn({ foot: "right", t0: 0, dur: 0.2, peak: 40, edgeSign: 1, yawSign: 1, speed: 12 }))
    assert.equal(turns.length, 0)
  })

  it("refuse les virages à l'arrêt (moins de 10 km/h)", () => {
    const turns = run(new TurnDetector("right"), halfTurn({ foot: "right", t0: 0, dur: 1.2, peak: 40, edgeSign: 1, yawSign: 1, speed: 1.5 }))
    assert.equal(turns.length, 0)
  })

  it("compte quand même sans GPS", () => {
    const turns = run(new TurnDetector("right"), halfTurn({ foot: "right", t0: 0, dur: 1.2, peak: 40, edgeSign: 1, yawSign: 1, speed: null }))
    assert.equal(turns.length, 1)
    assert.equal(turns[0]!.speedKmh, null)
  })

  it("enchaîne deux virages sans repasser à plat", () => {
    const det = new TurnDetector("right")
    const a = halfTurn({ foot: "right", t0: 0, dur: 1.2, peak: 40, edgeSign: 1, yawSign: 1, speed: 12 }).slice(0, -1)
    const b = halfTurn({ foot: "right", t0: 1.24, dur: 1.2, peak: 35, edgeSign: -1, yawSign: -1, speed: 12 })
    const turns = run(det, [...a, ...b])
    assert.deepEqual(turns.map(t => t!.direction), ["gauche", "droite"])
  })
})
