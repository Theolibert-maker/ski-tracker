// Simulateur de skieur : produit des données comme celles d'un AirPod fixé sur la
// chaussure (gyroscope, gravité, accélération) et des points GPS, avec la vraie
// valeur de l'angle de carre pour vérifier les calculs.

import type { Foot, GpsFix, MotionSample } from "../../Ski Tracker/core/types"
import type { V3 } from "../../Ski Tracker/core/vec"

type M3 = number[] // matrice 3x3, lignes

const G = 9.81
const RAD = Math.PI / 180

export function mul(a: M3, b: M3): M3 {
  const r = new Array(9).fill(0)
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j]
  return r
}

export function tr(a: M3): M3 {
  return [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]]
}

export function mv(a: M3, v: V3): V3 {
  return [
    a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
    a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
    a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
  ]
}

export function rx(a: number): M3 {
  const c = Math.cos(a), s = Math.sin(a)
  return [1, 0, 0, 0, c, -s, 0, s, c]
}
export function ry(a: number): M3 {
  const c = Math.cos(a), s = Math.sin(a)
  return [c, 0, s, 0, 1, 0, -s, 0, c]
}
export function rz(a: number): M3 {
  const c = Math.cos(a), s = Math.sin(a)
  return [c, -s, 0, s, c, 0, 0, 0, 1]
}

/** Générateur pseudo-aléatoire reproductible. */
export function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function gauss(r: () => number): number {
  const u = Math.max(r(), 1e-12)
  const v = r()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/** État du skieur à un instant t. */
export type Pose = {
  /** cap (rad) */
  heading: number
  /** inclinaison de la chaussure, positif = penchée vers la gauche (rad) */
  lean: number
  /** flexion avant de la tige (rad) */
  pitch: number
  /** vitesse (m/s) */
  speed: number
  /** vitesse de rotation de la trajectoire autour de la verticale (rad/s) */
  yawRate: number
  /** rotation propre du pied autour de la verticale, sans changer de trajectoire (rad) */
  localYaw: number
  /** accélération du centre de la chaussure dans le monde (m/s²) */
  acc: V3
}

export type Segment = {
  kind: "still" | "carve" | "lift" | "straight"
  duration: number
  /** carve : angle de carre max (deg) et durée d'un virage gauche+droite (s) */
  peakEdgeDeg?: number
  cycleS?: number
  speed?: number
}

export type SimOptions = {
  foot: Foot
  fs: number
  seed: number
  /** rotation de montage de l'écouteur sur la chaussure */
  mountDeg: V3
  segments: Segment[]
  gyroNoise: number
  gyroBias: V3
  accelNoise: number
  /** vibrations de la neige pendant la glisse (G) */
  chatter: number
  gpsNoiseM: number
  /** trous dans les données de l'écouteur : [début, fin] en s */
  gaps?: [number, number][]
  /** -1 pour simuler la convention de signe inverse de l'accéléromètre */
  accelSign?: 1 | -1
}

export type SimResult = {
  motion: { sample: MotionSample; trueEdgeDeg: number; wallMs: number; segment: Segment["kind"] }[]
  gps: { fix: GpsFix; wallMs: number; trueSpeed: number }[]
  /** virages réels (demi-cycles) pendant les segments « carve » */
  trueTurns: { tMid: number; direction: "gauche" | "droite"; peakEdgeDeg: number }[]
  calibration: { flatDown: V3; edgeDown: V3 }
  startWallMs: number
  bootT0: number
}

function poseAt(t: number, segs: Segment[], state: { heading: number; liftPhase: number }): { pose: Pose; seg: Segment; segT: number } {
  let acc = 0
  for (const seg of segs) {
    if (t < acc + seg.duration) {
      const st = t - acc
      return { pose: segmentPose(seg, st, state), seg, segT: st }
    }
    acc += seg.duration
  }
  const last = segs[segs.length - 1]
  return { pose: segmentPose(last, last.duration, state), seg: last, segT: last.duration }
}

/** Enveloppe douce : 0 au début et à la fin d'un segment, 1 au milieu (pas de saut de pose). */
function envelope(st: number, duration: number): number {
  const x = Math.min(st, duration - st) / 1.0
  if (x <= 0) return 0
  if (x >= 1) return 1
  return x * x * (3 - 2 * x)
}

function segmentPose(seg: Segment, st: number, state: { heading: number; liftPhase: number }): Pose {
  const env = envelope(st, seg.duration)
  const basePitch = 14 * RAD
  switch (seg.kind) {
    case "still":
      return { heading: state.heading, lean: 0, pitch: basePitch, speed: 0, yawRate: 0, localYaw: 0, acc: [0, 0, 0] }
    case "straight": {
      const v = seg.speed ?? 10
      const pitch = basePitch + env * 4 * RAD * Math.sin(2 * Math.PI * st / 1.7)
      return { heading: state.heading, lean: 0, pitch, speed: v * env, yawRate: 0, localYaw: 0, acc: [0, 0, 0] }
    }
    case "lift": {
      // pieds qui pendent : roulis et rotation du pied désordonnés, trajectoire droite
      const v = seg.speed ?? 5
      const lean = env * 22 * RAD * Math.sin(2 * Math.PI * st / 2.3) * Math.sin(2 * Math.PI * st / 7.1)
      const localYaw = env * 0.12 * Math.sin(2 * Math.PI * st / 1.9 + 1.3)
      const pitch = basePitch + env * (16 * RAD + 10 * RAD * Math.sin(st))
      return { heading: state.heading, lean, pitch, speed: v * env, yawRate: 0, localYaw, acc: [0, 0, 0] }
    }
    case "carve": {
      const v = seg.speed ?? 12
      const P = seg.cycleS ?? 2.6
      const A = (seg.peakEdgeDeg ?? 45) * RAD
      const pitch = basePitch + env * 4 * RAD * Math.sin(2 * Math.PI * st / 1.7)
      // angle de carre (penché à gauche = positif) ; on démarre par un virage à gauche
      const lean = env * A * Math.sin(2 * Math.PI * st / P)
      // inclinaison du corps un peu plus faible (angulation), et physique du virage
      const bodyLean = lean / 1.15
      const yawRate = (G * Math.tan(bodyLean)) / v
      return { heading: state.heading, lean, pitch, speed: v, yawRate, localYaw: 0, acc: [0, 0, 0] }
    }
  }
}

export function simulate(o: SimOptions): SimResult {
  const r = rng(o.seed)
  const total = o.segments.reduce((s, x) => s + x.duration, 0)
  const dtFine = 0.002
  const sub = Math.round(1 / o.fs / dtFine)
  const mount = mul(mul(rz(o.mountDeg[2] * RAD), ry(o.mountDeg[1] * RAD)), rx(o.mountDeg[0] * RAD))
  const fs = footSignSim(o.foot)

  const startWallMs = Date.UTC(2026, 0, 10, 9, 0, 0)
  const bootT0 = 1000
  const state = { heading: 0.3, liftPhase: 0 }
  let x = 0, y = 0
  const lat0 = 45.3, lon0 = 6.6
  const res: SimResult = {
    motion: [],
    gps: [],
    trueTurns: [],
    calibration: { flatDown: [0, 0, -1], edgeDown: [0, 0, -1] },
    startWallMs,
    bootT0,
  }

  const rotAt = (p: Pose): M3 => mul(mul(mul(rz(p.heading + p.localYaw), rx(-p.lean)), ry(p.pitch)), mount)

  // Réglage simulé : skis à plat, puis carre intérieure (15°)
  {
    const flat: Pose = { heading: 0, lean: 0, pitch: 14 * RAD, speed: 0, yawRate: 0, localYaw: 0, acc: [0, 0, 0] }
    const inward = 15 * RAD * fs // pied droit : intérieur = vers la gauche
    const edge: Pose = { ...flat, lean: inward }
    res.calibration.flatDown = mv(tr(rotAt(flat)), [0, 0, -1])
    res.calibration.edgeDown = mv(tr(rotAt(edge)), [0, 0, -1])
  }

  let prevR: M3 | null = null
  let nextGps = 0
  let gpsDrift: V3 = [0, 0, 0]
  let lastTurnSign = 0
  let halfPeak = 0
  let halfStart = 0

  for (let i = 0; i * dtFine <= total; i++) {
    const t = i * dtFine
    const { pose, seg } = poseAt(t, o.segments, state)
    state.heading += pose.yawRate * dtFine
    pose.heading = state.heading
    x += pose.speed * Math.cos(state.heading) * dtFine
    y += pose.speed * Math.sin(state.heading) * dtFine
    const R = rotAt(pose)

    // virages réels (demi-cycles du segment carve)
    if (seg.kind === "carve") {
      const sgn = Math.sign(pose.lean)
      if (sgn !== 0 && sgn !== lastTurnSign) {
        if (lastTurnSign !== 0 && halfPeak > 10) {
          res.trueTurns.push({
            tMid: (halfStart + t) / 2,
            direction: lastTurnSign > 0 ? "gauche" : "droite",
            peakEdgeDeg: halfPeak,
          })
        }
        lastTurnSign = sgn
        halfPeak = 0
        halfStart = t
      }
      halfPeak = Math.max(halfPeak, Math.abs(pose.lean) / RAD)
    } else if (lastTurnSign !== 0) {
      if (halfPeak > 10) res.trueTurns.push({ tMid: (halfStart + t) / 2, direction: lastTurnSign > 0 ? "gauche" : "droite", peakEdgeDeg: halfPeak })
      lastTurnSign = 0
      halfPeak = 0
    }

    if (i % sub === 0 && prevR) {
      const inGap = (o.gaps ?? []).some(([a, b]) => t >= a && t < b)
      // vitesse angulaire dans le repère de l'écouteur : R^T dR/dt
      const D = mul(tr(prevR), R)
      const wBody: V3 = [
        (D[7] - D[5]) / 2 / dtFine,
        (D[2] - D[6]) / 2 / dtFine,
        (D[3] - D[1]) / 2 / dtFine,
      ]
      // accélération : centripète + vibrations
      const nLeft: V3 = [-Math.sin(state.heading), Math.cos(state.heading), 0]
      const aLat = pose.speed * pose.yawRate
      const chatter = seg.kind === "carve" || seg.kind === "straight" ? o.chatter : 0
      const aWorld: V3 = [
        nLeft[0] * aLat + gauss(r) * chatter * G,
        nLeft[1] * aLat + gauss(r) * chatter * G,
        gauss(r) * chatter * G,
      ]
      // convention Apple : accélération totale = (g - a)/9.81, gravité = (0,0,-1)
      const k = o.accelSign ?? 1
      const rawWorld: V3 = [(-k * aWorld[0]) / G, (-k * aWorld[1]) / G, -1 - (k * aWorld[2]) / G]
      const Rt = tr(R)
      const raw = mv(Rt, rawWorld)
      const grav = mv(Rt, [0, 0, -1])
      const n = o.accelNoise
      const rawN: V3 = [raw[0] + gauss(r) * n, raw[1] + gauss(r) * n, raw[2] + gauss(r) * n]
      const wN: V3 = [
        wBody[0] + o.gyroBias[0] + gauss(r) * o.gyroNoise,
        wBody[1] + o.gyroBias[1] + gauss(r) * o.gyroNoise,
        wBody[2] + o.gyroBias[2] + gauss(r) * o.gyroNoise,
      ]
      if (!inGap) {
        res.motion.push({
          sample: {
            t: bootT0 + t,
            rotationRate: wN,
            gravity: grav,
            userAcceleration: [rawN[0] - grav[0], rawN[1] - grav[1], rawN[2] - grav[2]],
            sensor: "rightHeadphone",
          },
          trueEdgeDeg: fs * pose.lean / RAD,
          wallMs: startWallMs + t * 1000,
          segment: seg.kind,
        })
      }
    }
    prevR = R

    if (t >= nextGps) {
      nextGps += 1.0
      // bruit GPS corrélé (dérive lente) + bruit blanc
      gpsDrift = [gpsDrift[0] + gauss(r) * 0.3, gpsDrift[1] + gauss(r) * 0.3, 0]
      gpsDrift = [gpsDrift[0] * 0.95, gpsDrift[1] * 0.95, 0]
      const px = x + gpsDrift[0] + gauss(r) * o.gpsNoiseM
      const py = y + gpsDrift[1] + gauss(r) * o.gpsNoiseM
      const lat = lat0 + (py / 6371000) / RAD
      const lon = lon0 + (px / (6371000 * Math.cos(lat0 * RAD))) / RAD
      res.gps.push({
        fix: { timeMs: startWallMs + t * 1000, latitude: lat, longitude: lon },
        wallMs: startWallMs + t * 1000 + 200,
        trueSpeed: pose.speed,
      })
    }
  }
  return res
}

function footSignSim(foot: Foot): 1 | -1 {
  return foot === "right" ? 1 : -1
}
