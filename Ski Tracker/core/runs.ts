/**
 * Découpe la journée en trajets à partir de la vitesse GPS :
 * on « roule » au-dessus de 8 km/h pendant 5 s, on est « arrêté » sous 4 km/h
 * pendant 4 s (ou sans GPS pendant 10 s).
 * Le moteur décide ensuite si un trajet est une descente (assez de virages)
 * ou un télésiège / une marche.
 */
export type RunOptions = {
  moveSpeed: number
  stopSpeed: number
  moveConfirmS: number
  stopConfirmS: number
  noGpsStopS: number
}

export const DEFAULT_RUN_OPTIONS: RunOptions = {
  moveSpeed: 2.2,
  stopSpeed: 1.1,
  moveConfirmS: 5,
  stopConfirmS: 4,
  noGpsStopS: 10,
}

/** Un trajet en mouvement (avant de savoir si c'est une descente). */
export type Ride = {
  startMs: number
  endMs: number
  maxSpeed: number
  distanceM: number
}

type Candidate = { since: number; distance: number; maxSpeed: number }

export class RunDetector {
  private readonly opt: RunOptions
  private moving = false
  private candidate: Candidate | null = null
  private current: Candidate | null = null
  private stopSince: number | null = null
  private lastGoodMs: number | null = null

  constructor(options: Partial<RunOptions> = {}) {
    this.opt = { ...DEFAULT_RUN_OPTIONS, ...options }
  }

  get isMoving(): boolean {
    return this.moving
  }

  /** Renvoie un trajet quand il vient de se terminer. */
  update(nowMs: number, speed: number | null, distanceM: number): Ride | null {
    if (speed != null) this.lastGoodMs = nowMs

    if (!this.moving) {
      if (speed != null && speed >= this.opt.moveSpeed) {
        if (this.candidate == null) this.candidate = { since: nowMs, distance: distanceM, maxSpeed: speed }
        else this.candidate.maxSpeed = Math.max(this.candidate.maxSpeed, speed)
        if ((nowMs - this.candidate.since) / 1000 >= this.opt.moveConfirmS) {
          this.moving = true
          this.current = this.candidate // le trajet commence au début du mouvement
          this.candidate = null
          this.stopSince = null
        }
      } else {
        this.candidate = null
      }
      return null
    }

    const c = this.current
    if (c && speed != null) c.maxSpeed = Math.max(c.maxSpeed, speed)

    const lostGps = speed == null && this.lastGoodMs != null && (nowMs - this.lastGoodMs) / 1000 >= this.opt.noGpsStopS
    const slow = speed != null && speed < this.opt.stopSpeed
    if (slow || lostGps) {
      if (this.stopSince == null) this.stopSince = nowMs
      if (lostGps || (nowMs - this.stopSince) / 1000 >= this.opt.stopConfirmS) {
        const end = this.stopSince
        this.moving = false
        this.stopSince = null
        return this.close(end, distanceM)
      }
    } else {
      this.stopSince = null
    }
    return null
  }

  /** Clôt le trajet en cours (fin de séance). */
  flush(nowMs: number, distanceM: number): Ride | null {
    if (!this.moving) return null
    this.moving = false
    return this.close(this.stopSince ?? nowMs, distanceM)
  }

  private close(endMs: number, distanceM: number): Ride | null {
    const c = this.current
    this.current = null
    if (!c) return null
    return {
      startMs: c.since,
      endMs,
      maxSpeed: c.maxSpeed,
      distanceM: Math.max(0, distanceM - c.distance),
    }
  }
}
