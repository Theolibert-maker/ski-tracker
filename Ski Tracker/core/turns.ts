import type { Foot, Turn } from "./types"
import { footSign } from "./calibration"

/**
 * Détecte les virages à partir de l'angle de carre.
 *
 * Un virage commence quand la carre dépasse onDeg et finit quand elle repasse
 * sous offDeg (ou change de côté). Il n'est compté que s'il est cohérent :
 *  - assez long et assez penché ;
 *  - la chaussure tourne bien dans le sens du virage (gyroscope) ;
 *  - on avance (si le GPS est disponible).
 * Ces contrôles évitent de compter les mouvements des pieds sur le télésiège.
 */
export type TurnOptions = {
  onDeg: number
  offDeg: number
  minDurationS: number
  maxDurationS: number
  minPeakDeg: number
  minYawRate: number
  minSpeed: number
  /** part minimale du virage où la chaussure tourne dans le bon sens */
  minYawConsistency: number
  /** accélération latérale moyenne minimale (en g), vérifiée si le GPS est disponible */
  minLateralG: number
  /**
   * L'accéléromètre doit sentir au moins cette part de l'accélération latérale
   * prévue par la vitesse et la rotation (sinon : pied qui bouge sans virer, ex. télésiège).
   */
  minMeasuredRatio: number
}

export const DEFAULT_TURN_OPTIONS: TurnOptions = {
  onDeg: 12,
  offDeg: 6,
  minDurationS: 0.35,
  maxDurationS: 12,
  minPeakDeg: 15,
  minYawRate: 0.15,
  minSpeed: 2.8, // 10 km/h
  minYawConsistency: 0.75,
  minLateralG: 0.12,
  minMeasuredRatio: 0.35,
}

type Active = {
  sign: 1 | -1
  tStart: number
  peakEdge: number
  peakIncl: number | null
  maxG: number | null
  yawSum: number
  /** échantillons où la rotation va dans le sens attendu pour cette carre */
  yawGood: number
  speedSum: number
  speedN: number
  latMeasSum: number
  latPredSum: number
  latN: number
  n: number
}

export type TurnInput = {
  t: number
  /** heure réelle (ms) */
  wallMs: number
  edgeDeg: number
  yawRate: number
  speed: number | null
  inclDeg: number | null
  gLoad: number | null
  /** accélération latérale mesurée par l'accéléromètre (G, positif vers la gauche) */
  latMeasG: number | null
  /** accélération latérale prévue = vitesse × rotation / g (G, positif vers la gauche) */
  latPredG: number | null
}

export class TurnDetector {
  private readonly opt: TurnOptions
  private active: Active | null = null
  private count = 0
  private readonly fs: 1 | -1

  constructor(foot: Foot, options: Partial<TurnOptions> = {}) {
    this.opt = { ...DEFAULT_TURN_OPTIONS, ...options }
    this.fs = footSign(foot)
  }

  get turnCount(): number {
    return this.count
  }

  /** Abandonne le virage en cours (trou dans les données). */
  cancel(): void {
    this.active = null
  }

  /** Renvoie un virage quand il vient de se terminer et qu'il est valide. */
  feed(s: TurnInput): Turn | null {
    const a = this.active
    const e = s.edgeDeg
    if (a == null) {
      if (Math.abs(e) > this.opt.onDeg) this.start(s)
      return null
    }

    const signed = a.sign * e
    if (signed < this.opt.offDeg) {
      const turn = this.finish(s.t, s.wallMs)
      if (Math.abs(e) > this.opt.onDeg) this.start(s) // bascule directe sur l'autre carre
      return turn
    }

    a.peakEdge = Math.max(a.peakEdge, signed)
    if (s.inclDeg != null) a.peakIncl = Math.max(a.peakIncl ?? 0, Math.abs(s.inclDeg))
    if (s.gLoad != null) a.maxG = Math.max(a.maxG ?? 0, s.gLoad)
    a.yawSum += s.yawRate
    if (Math.sign(s.yawRate) === this.fs * a.sign) a.yawGood++
    a.n++
    if (s.speed != null) { a.speedSum += s.speed; a.speedN++ }
    if (s.latMeasG != null && s.latPredG != null) { a.latMeasSum += s.latMeasG; a.latPredSum += s.latPredG; a.latN++ }

    if (s.t - a.tStart > this.opt.maxDurationS) this.active = null // trop long : pas un virage
    return null
  }

  private start(s: TurnInput): void {
    const sign: 1 | -1 = s.edgeDeg > 0 ? 1 : -1
    this.active = {
      sign,
      tStart: s.t,
      peakEdge: Math.abs(s.edgeDeg),
      peakIncl: s.inclDeg == null ? null : Math.abs(s.inclDeg),
      maxG: s.gLoad,
      yawSum: s.yawRate,
      yawGood: Math.sign(s.yawRate) === this.fs * sign ? 1 : 0,
      speedSum: s.speed ?? 0,
      speedN: s.speed == null ? 0 : 1,
      latMeasSum: s.latMeasG != null && s.latPredG != null ? s.latMeasG : 0,
      latPredSum: s.latMeasG != null && s.latPredG != null ? s.latPredG : 0,
      latN: s.latMeasG != null && s.latPredG != null ? 1 : 0,
      n: 1,
    }
  }

  private finish(tEnd: number, wallMs: number): Turn | null {
    const a = this.active
    this.active = null
    if (a == null) return null
    const dur = tEnd - a.tStart
    if (dur < this.opt.minDurationS || a.peakEdge < this.opt.minPeakDeg) return null

    const meanYaw = a.yawSum / a.n
    if (Math.abs(meanYaw) < this.opt.minYawRate) return null
    // Pied droit : carre intérieure (+) <=> virage à gauche (rotation +).
    // Pied gauche : carre intérieure (+) <=> virage à droite (rotation -).
    if (Math.sign(meanYaw) !== this.fs * a.sign) return null
    if (a.yawGood / a.n < this.opt.minYawConsistency) return null

    const meanSpeed = a.speedN > 0 ? a.speedSum / a.speedN : null
    if (meanSpeed != null) {
      if (meanSpeed < this.opt.minSpeed) return null
      if ((meanSpeed * Math.abs(meanYaw)) / 9.81 < this.opt.minLateralG) return null
    }
    if (a.latN >= Math.max(3, a.n / 2)) {
      // l'accéléromètre doit confirmer qu'on est poussé vers l'extérieur du virage
      const dir = Math.sign(meanYaw)
      const meas = (dir * a.latMeasSum) / a.latN
      const pred = (dir * a.latPredSum) / a.latN
      if (pred > 0 && meas < this.opt.minMeasuredRatio * pred) return null
    }

    this.count++
    return {
      index: this.count,
      atMs: wallMs,
      tStart: a.tStart,
      tEnd,
      durationS: dur,
      direction: meanYaw > 0 ? "gauche" : "droite",
      edge: a.sign > 0 ? "intérieure" : "extérieure",
      peakEdgeDeg: a.peakEdge,
      peakInclDeg: a.peakIncl,
      speedKmh: meanSpeed == null ? null : meanSpeed * 3.6,
      maxG: a.maxG,
    }
  }
}
