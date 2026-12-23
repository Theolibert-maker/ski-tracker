import { type V3, add, clamp, dot, norm, normalize, rotate, scale, sub } from "./vec"

/**
 * Suit la direction « bas » (la verticale) dans le repère de l'écouteur.
 *
 * Pourquoi ne pas simplement lire l'accéléromètre ? En virage coupé, il mesure
 * la gravité PLUS la force centrifuge : leur somme passe dans l'axe de la jambe,
 * donc l'accéléromètre « croit » que la chaussure est droite.
 *
 * Méthode (filtre complémentaire) :
 *  1. on fait tourner la verticale avec le gyroscope (fiable sur quelques secondes) ;
 *  2. on la recale doucement sur l'accéléromètre, mais SEULEMENT quand celui-ci
 *     mesure environ 1 G et que la chaussure tourne peu (on est alors presque
 *     immobile ou en ligne droite à vitesse constante : il mesure la vraie gravité).
 */
export type DownTrackerOptions = {
  /** constante de temps du recalage (s) */
  tau: number
  /** écart toléré entre |accélération| et 1 G pour recaler (G) */
  accelGate: number
  /** vitesse de rotation au-delà de laquelle on ne recale pas (rad/s) */
  gyroGate: number
  /** idem quand la force centrifuge est compensée grâce au GPS (rad/s) */
  gyroGateCompensated: number
  /** trou dans les données au-delà duquel on repart de zéro (s) */
  maxGap: number
  /** constante de temps du lissage de l'accéléromètre (s) */
  accelSmoothTau: number
  /** constante de temps de l'estimation du biais du gyroscope à l'arrêt (s) */
  biasTau: number
  /** durée d'immobilité avant d'estimer le biais (s) */
  stillDelay: number
  /** biais maximal accepté (rad/s) */
  maxBias: number
}

export const DEFAULT_DOWN_OPTIONS: DownTrackerOptions = {
  tau: 1.0,
  accelGate: 0.1,
  gyroGate: 0.6,
  gyroGateCompensated: 3.0,
  maxGap: 0.5,
  accelSmoothTau: 0.15,
  biasTau: 2.0,
  stillDelay: 1.5,
  maxBias: 0.05,
}

export class DownTracker {
  private down: V3 | null = null
  private lastT: number | null = null
  private lastW: V3 | null = null
  private accSmooth: V3 | null = null
  private wSmooth = 0
  private bias: V3 = [0, 0, 0]
  private stillFor = 0
  private stillRef: V3 | null = null
  private wVecSmooth: V3 | null = null
  private accSlow: V3 | null = null
  private readonly opt: DownTrackerOptions

  constructor(options: Partial<DownTrackerOptions> = {}) {
    this.opt = { ...DEFAULT_DOWN_OPTIONS, ...options }
  }

  /** Repart de zéro (le biais du gyroscope déjà estimé est conservé). */
  reset(): void {
    this.down = null
    this.lastT = null
    this.lastW = null
    this.accSmooth = null
    this.wSmooth = 0
    this.stillFor = 0
    this.stillRef = null
    this.wVecSmooth = null
    this.accSlow = null
  }

  /** Biais du gyroscope estimé pendant les arrêts (rad/s). */
  get gyroBias(): V3 {
    return this.bias
  }

  /** Direction « bas » actuelle (unitaire), ou null avant le premier échantillon. */
  get value(): V3 | null {
    return this.down
  }

  /**
   * @param t temps (s)
   * @param w vitesse de rotation (rad/s)
   * @param acc accélération totale = gravité + accélération utilisateur (G)
   * @param initHint direction « bas » pour (re)démarrer, par ex. la gravité d'Apple
   * @param accComp correction à ajouter à l'accélération (G), par ex. la force
   *   centrifuge du virage calculée avec la vitesse GPS (voir SkiEngine)
   */
  update(t: number, wRaw: V3, accRaw: V3, initHint?: V3, accComp?: V3): V3 | null {
    const w = sub(wRaw, this.bias)
    const acc = accComp ? add(accRaw, accComp) : accRaw
    const hint = normalize(initHint ?? acc)
    const dt = this.lastT == null ? null : t - this.lastT

    if (this.down == null || dt == null || dt <= 0 || dt > this.opt.maxGap) {
      // (re)démarrage : on part de l'indication disponible
      if (dt != null && dt <= 0 && this.down != null) {
        return this.down // échantillon en double ou désordonné : on l'ignore
      }
      this.down = hint
      this.lastT = t
      this.lastW = w
      this.accSmooth = acc
      this.wSmooth = norm(w)
      return this.down
    }

    // 1) propagation par le gyroscope. Entre deux mesures (25 par seconde), la
    // rotation change d'axe : on découpe l'intervalle en petits pas et on fait
    // varier la vitesse de rotation linéairement entre les deux mesures.
    const wPrev = this.lastW ?? w
    const turn = 0.5 * (norm(wPrev) + norm(w)) * dt
    const steps = Math.min(32, Math.max(1, Math.ceil(turn / 0.01)))
    const h = dt / steps
    let d = this.down
    for (let i = 0; i < steps; i++) {
      const f = (i + 0.5) / steps
      const wi: V3 = add(scale(wPrev, 1 - f), scale(w, f))
      const wn = norm(wi)
      // Un vecteur fixe dans le monde tourne de -ω·h vu depuis l'écouteur.
      if (wn > 1e-9) d = rotate(d, scale(wi, 1 / wn), -wn * h)
    }

    // lissage de l'accéléromètre et de la vitesse de rotation
    const kA = clamp(dt / this.opt.accelSmoothTau, 0, 1)
    this.accSmooth = this.accSmooth == null ? acc : add(this.accSmooth, scale(sub(acc, this.accSmooth), kA))
    this.wSmooth += (norm(w) - this.wSmooth) * kA
    const aNorm = norm(this.accSmooth)

    // 2) à l'arrêt complet, le gyroscope devrait lire zéro : ce qu'il lit est son biais.
    // « Arrêt complet » = accélération de 1 G, rotation quasi nulle, et la direction de
    // la gravité n'a pas bougé de plus de 1° depuis le début de l'arrêt.
    const kS = clamp(dt / 0.3, 0, 1)
    this.wVecSmooth = this.wVecSmooth == null ? wRaw : add(this.wVecSmooth, scale(sub(wRaw, this.wVecSmooth), kS))
    const kSlow = clamp(dt / 0.5, 0, 1)
    this.accSlow = this.accSlow == null ? acc : add(this.accSlow, scale(sub(acc, this.accSlow), kSlow))
    const accDir = normalize(this.accSlow)
    let still = Math.abs(aNorm - 1) < 0.03 && norm(this.wVecSmooth) < 0.03 && accDir != null
    if (still && accDir) {
      if (this.stillRef == null) this.stillRef = accDir
      else if (dot(this.stillRef, accDir) < Math.cos(Math.PI / 180)) still = false
    }
    if (still) {
      this.stillFor += dt
    } else {
      this.stillFor = 0
      this.stillRef = null
    }
    if (this.stillFor >= this.opt.stillDelay) {
      const kb = clamp(dt / this.opt.biasTau, 0, 1)
      const b = add(this.bias, scale(sub(this.wVecSmooth, this.bias), kb))
      const bn = norm(b)
      this.bias = bn > this.opt.maxBias ? scale(b, this.opt.maxBias / bn) : b
    }

    // 3) recalage sur l'accéléromètre lissé, seulement quand c'est sûr
    const aErr = Math.abs(aNorm - 1)
    const gyroGate = accComp ? this.opt.gyroGateCompensated : this.opt.gyroGate
    if (aErr < this.opt.accelGate && this.wSmooth < gyroGate && aNorm > 1e-6) {
      const trust = (1 - aErr / this.opt.accelGate) * (1 - this.wSmooth / gyroGate)
      const alpha = clamp((dt / this.opt.tau) * trust, 0, 1)
      const aDir = scale(this.accSmooth, 1 / aNorm)
      d = add(d, scale(sub(aDir, d), alpha))
    }

    this.down = normalize(d) ?? hint
    this.lastT = t
    this.lastW = w
    return this.down
  }
}
