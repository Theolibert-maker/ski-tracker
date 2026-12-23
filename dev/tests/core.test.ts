import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { computeCalibration, edgeAngleDeg } from "../../Ski Tracker/core/calibration"
import { fmtDuration, sessionFolderName, speakRun } from "../../Ski Tracker/core/format"
import { DownTracker } from "../../Ski Tracker/core/orientation"
import { SpeedEstimator } from "../../Ski Tracker/core/speed"
import { type V3, DEG, RAD, dot, norm, rotate } from "../../Ski Tracker/core/vec"
import { mul, mv, rx, ry, rz, tr } from "../sim/skier"

const close = (a: number, b: number, tol: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} attendu ${b} ± ${tol}, obtenu ${a}`)

describe("vecteurs", () => {
  it("rotation de Rodrigues", () => {
    const v = rotate([1, 0, 0], [0, 0, 1], Math.PI / 2)
    close(v[0], 0, 1e-12)
    close(v[1], 1, 1e-12)
    close(v[2], 0, 1e-12)
  })
})

describe("réglage", () => {
  const mount = mul(mul(rz(1.1), ry(-0.4)), rx(2.2))
  const downIn = (lean: number, pitch: number): V3 => mv(tr(mul(mul(rx(-lean), ry(pitch)), mount)), [0, 0, -1])

  it("calcule l'axe latéral et retrouve l'angle penché", () => {
    const res = computeCalibration(downIn(0, 0.25), downIn(20 * RAD, 0.25), "right", "rightHeadphone", 0)
    assert.ok(res.ok)
    if (!res.ok) return
    close(res.calibration.tiltDeg, 20, 0.01)
    close(norm(res.calibration.lateral), 1, 1e-9)
    close(edgeAngleDeg(res.calibration, downIn(20 * RAD, 0.25)), 20, 0.01)
    close(edgeAngleDeg(res.calibration, downIn(-35 * RAD, 0.25)), -35, 0.01)
  })

  it("n'est pas sensible à la flexion avant de la chaussure", () => {
    const res = computeCalibration(downIn(0, 0.25), downIn(20 * RAD, 0.25), "right", "x", 0)
    assert.ok(res.ok)
    if (!res.ok) return
    for (const pitch of [0, 0.2, 0.5, 0.7]) close(edgeAngleDeg(res.calibration, downIn(40 * RAD, pitch)), 40, 0.01, `flexion ${pitch}`)
  })

  it("refuse une chaussure pas assez penchée", () => {
    const res = computeCalibration(downIn(0, 0.25), downIn(4 * RAD, 0.25), "left", "x", 0)
    assert.equal(res.ok, false)
  })

  it("refuse une mesure vide", () => {
    const res = computeCalibration([0, 0, 0], [0, 0, -1], "left", "x", 0)
    assert.equal(res.ok, false)
  })
})

describe("suivi de la verticale", () => {
  it("suit une rotation pure avec le gyroscope seul", () => {
    const tr0 = new DownTracker({ tau: 1e9 })
    const axis: V3 = [1, 0, 0]
    // la gravité tourne de -ω t vue depuis l'écouteur ; on fait tourner autour de x
    const wx: V3 = [0.8, 0, 0]
    let t = 0
    tr0.update(t, wx, [0, 0, -1], [0, 0, -1])
    for (let i = 1; i <= 50; i++) {
      t = i * 0.04
      tr0.update(t, wx, [0.3, 0.3, 0.3], [0, 0, -1]) // accéléromètre faux : ignoré (pas 1 G)
    }
    const expected = rotate([0, 0, -1], axis, -0.8 * 2)
    const d = tr0.value!
    close(Math.acos(Math.min(1, dot(d, expected))) * DEG, 0, 0.05)
  })

  it("se recale sur l'accéléromètre quand c'est calme", () => {
    const tr0 = new DownTracker({ tau: 0.5 })
    tr0.update(0, [0, 0, 0], [0, 0, -1], [1, 0, 0]) // départ volontairement faux
    for (let i = 1; i <= 200; i++) tr0.update(i * 0.04, [0, 0, 0], [0, 0, -1])
    const d = tr0.value!
    close(d[2], -1, 0.01)
  })

  it("repart de zéro après un trou dans les données", () => {
    const tr0 = new DownTracker()
    tr0.update(0, [0, 0, 0], [0, 0, -1])
    const d = tr0.update(5, [0, 0, 0], [0, 1, 0], [0, 1, 0])!
    close(d[1], 1, 1e-9)
  })
})

describe("vitesse GPS", () => {
  const base = { lat: 45.3, lon: 6.6 }
  const toFix = (t: number, x: number, y: number) => ({
    timeMs: 1_700_000_000_000 + t * 1000,
    latitude: base.lat + (y / 6371000) * DEG,
    longitude: base.lon + (x / (6371000 * Math.cos(base.lat * RAD))) * DEG,
  })

  it("retrouve une vitesse constante", () => {
    const s = new SpeedEstimator()
    for (let t = 0; t <= 20; t++) s.add(toFix(t, 15 * t, 0))
    close(s.speed(1_700_000_000_000 + 20_000)!, 15, 0.05)
    close(s.distanceM, 300, 1)
  })

  it("rejette un saut aberrant", () => {
    const s = new SpeedEstimator()
    for (let t = 0; t <= 5; t++) s.add(toFix(t, 10 * t, 0))
    assert.equal(s.add(toFix(6, 5000, 0)), false)
    assert.equal(s.rejectedCount, 1)
  })

  it("donne null quand le GPS se tait", () => {
    const s = new SpeedEstimator()
    for (let t = 0; t <= 5; t++) s.add(toFix(t, 10 * t, 0))
    assert.equal(s.speed(1_700_000_000_000 + 30_000), null)
  })

  it("ne compte pas de distance à l'arrêt (bruit)", () => {
    const s = new SpeedEstimator()
    for (let t = 0; t <= 60; t++) s.add(toFix(t, (t % 2) * 0.4, 0))
    close(s.distanceM, 0, 0.01)
  })
})

describe("textes", () => {
  it("nom de dossier triable", () => {
    assert.match(sessionFolderName(Date.UTC(2026, 11, 23, 10, 31, 5)), /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/)
  })
  it("durée", () => {
    assert.equal(fmtDuration(65), "01:05")
    assert.equal(fmtDuration(3725), "1 h 02")
  })
  it("annonce de fin de descente", () => {
    const txt = speakRun({ index: 2, startMs: 0, endMs: 1, maxSpeedKmh: 52.4, distanceM: 900, turns: 23, maxEdgeDeg: 47.6 })
    assert.equal(txt, "Descente 2. 23 virages. Carre max 48 degrés. Vitesse max 52 kilomètres heure.")
  })
})

describe("vitesse GPS à l'arrêt", () => {
  const base = { lat: 45.3, lon: 6.6 }
  const fix = (t: number, x: number) => ({
    timeMs: 1_700_000_000_000 + t * 1000,
    latitude: base.lat,
    longitude: base.lon + (x / (6371000 * Math.cos(base.lat * RAD))) * DEG,
  })

  it("affiche 0 km/h quand iOS espace les points (immobile)", () => {
    const s = new SpeedEstimator()
    s.add(fix(0, 0))
    s.add(fix(12, 0.5))
    s.add(fix(30, 0.2))
    const v = s.speed(1_700_000_000_000 + 40_000)
    assert.notEqual(v, null)
    close(v!, 0, 0.1)
  })

  it("ne prétend pas être immobile quand le GPS se tait en pleine descente", () => {
    const s = new SpeedEstimator()
    for (let t = 0; t <= 10; t++) s.add(fix(t, 12 * t))
    assert.equal(s.speed(1_700_000_000_000 + 25_000), null)
  })
})
