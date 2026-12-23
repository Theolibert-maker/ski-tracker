import type { GpsFix } from "./types"

/**
 * Vitesse à partir des positions GPS.
 *
 * L'API de l'appli ne donne que latitude / longitude / heure : on calcule la
 * vitesse par régression linéaire des positions sur une fenêtre de quelques
 * secondes (plus stable que de diviser deux points voisins).
 */
export type SpeedOptions = {
  /** fenêtre de calcul (s) */
  windowS: number
  /** vitesse au-delà de laquelle un point est jugé faux (m/s) : 70 m/s = 252 km/h */
  maxSpeed: number
  /** au-delà de ce délai sans point GPS, la vitesse est inconnue (s) */
  staleS: number
  /** vitesse minimale pour compter la distance parcourue (m/s) */
  minMoveSpeed: number
  /**
   * À l'arrêt, iOS espace ou suspend les points GPS. Si la dernière vitesse
   * connue est sous ce seuil (m/s), on considère qu'on est immobile (0 km/h)…
   */
  stillSpeed: number
  /** … pendant au plus ce délai sans nouveau point (s). */
  stillStaleS: number
}

export const DEFAULT_SPEED_OPTIONS: SpeedOptions = {
  windowS: 2.5,
  maxSpeed: 70,
  staleS: 5,
  minMoveSpeed: 1.0,
  stillSpeed: 1.5,
  stillStaleS: 60,
}

const EARTH_R = 6371000

type P = { t: number; x: number; y: number }

export class SpeedEstimator {
  private readonly opt: SpeedOptions
  private lat0: number | null = null
  private lon0 = 0
  private cosLat0 = 1
  private pts: P[] = []
  private last: P | null = null
  private current: number | null = null
  private recent: number[] = []
  private lastFixMs: number | null = null
  private distance = 0
  private accepted = 0
  private rejected = 0

  constructor(options: Partial<SpeedOptions> = {}) {
    this.opt = { ...DEFAULT_SPEED_OPTIONS, ...options }
  }

  get distanceM(): number {
    return this.distance
  }

  get acceptedCount(): number {
    return this.accepted
  }

  get rejectedCount(): number {
    return this.rejected
  }

  /** Ajoute un point. Renvoie false s'il est rejeté (doublon ou saut aberrant). */
  add(fix: GpsFix): boolean {
    if (!Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude) || !Number.isFinite(fix.timeMs)) {
      this.rejected++
      return false
    }
    if (this.lat0 == null) {
      this.lat0 = fix.latitude
      this.lon0 = fix.longitude
      this.cosLat0 = Math.cos((fix.latitude * Math.PI) / 180)
    }
    const p: P = {
      t: fix.timeMs / 1000,
      x: ((fix.longitude - this.lon0) * Math.PI / 180) * EARTH_R * this.cosLat0,
      y: ((fix.latitude - this.lat0) * Math.PI / 180) * EARTH_R,
    }

    if (this.last) {
      const dt = p.t - this.last.t
      if (dt <= 0) {
        this.rejected++
        return false
      }
      const d = Math.hypot(p.x - this.last.x, p.y - this.last.y)
      const v = d / dt
      if (v > this.opt.maxSpeed) {
        this.rejected++
        return false
      }
      if (dt > this.opt.staleS) {
        // points espacés (arrêt) ou trou dans le GPS : on garde seulement le point
        // précédent, la vitesse est la moyenne entre les deux points
        this.pts = [this.last]
        this.recent = []
      } else if (v >= this.opt.minMoveSpeed) {
        this.distance += d
      }
    }

    this.last = p
    this.lastFixMs = fix.timeMs
    this.accepted++
    this.pts.push(p)
    const tMin = p.t - this.opt.windowS
    while (this.pts.length > 2 && this.pts[0].t < tMin) this.pts.shift()
    // médiane des 3 dernières estimations : enlève les pics dus au bruit GPS
    const v = this.fit()
    if (v == null) {
      this.current = null
    } else {
      this.recent.push(v)
      if (this.recent.length > 3) this.recent.shift()
      const sorted = this.recent.slice().sort((a, b) => a - b)
      this.current = sorted[Math.floor(sorted.length / 2)]
    }
    return true
  }

  /** Vitesse courante (m/s), ou null si inconnue ou trop ancienne. */
  speed(nowMs: number): number | null {
    if (this.current == null || this.lastFixMs == null) return null
    const age = (nowMs - this.lastFixMs) / 1000
    if (age <= this.opt.staleS) return this.current
    // plus de point depuis un moment : immobile si on allait lentement, sinon GPS perdu
    if (this.current < this.opt.stillSpeed && age <= this.opt.stillStaleS) return 0
    return null
  }

  /** Âge du dernier point GPS accepté (s), ou null s'il n'y en a pas encore. */
  lastFixAgeS(nowMs: number): number | null {
    return this.lastFixMs == null ? null : Math.max(0, (nowMs - this.lastFixMs) / 1000)
  }

  private fit(): number | null {
    const n = this.pts.length
    if (n < 2) return null
    const span = this.pts[n - 1].t - this.pts[0].t
    if (span < 0.5) return null
    let st = 0, sx = 0, sy = 0
    for (const p of this.pts) { st += p.t; sx += p.x; sy += p.y }
    const mt = st / n, mx = sx / n, my = sy / n
    let stt = 0, stx = 0, sty = 0
    for (const p of this.pts) {
      const dt = p.t - mt
      stt += dt * dt
      stx += dt * (p.x - mx)
      sty += dt * (p.y - my)
    }
    if (stt <= 1e-9) return null
    return Math.hypot(stx / stt, sty / stt)
  }
}
