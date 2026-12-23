import { edgeAngleDeg, footSign } from "./calibration"
import { DownTracker, type DownTrackerOptions } from "./orientation"
import { type Ride, RunDetector, type RunOptions } from "./runs"
import { SpeedEstimator, type SpeedOptions } from "./speed"
import { TurnDetector, type TurnOptions } from "./turns"
import type {
  Calibration,
  GpsFix,
  LiveState,
  MotionOutput,
  MotionSample,
  Run,
  SessionSummary,
  Turn,
} from "./types"
import { type V3, DEG, add, dot, normalize, scale } from "./vec"

const G = 9.81

/** Nombre minimal de virages pour qu'un trajet compte comme une descente (sinon : télésiège, marche…). */
export const MIN_TURNS_PER_RUN = 3

export type EngineOptions = {
  down?: Partial<DownTrackerOptions>
  speed?: Partial<SpeedOptions>
  turns?: Partial<TurnOptions>
  runs?: Partial<RunOptions>
  /** lissage de la vitesse de rotation autour de la verticale (s) */
  yawSmoothTau?: number
}

export type EngineEvents = {
  onTurn?: (turn: Turn) => void
  onRun?: (run: Run) => void
}

/**
 * Le cœur de l'appli : reçoit les échantillons de l'AirPod et les points GPS,
 * calcule l'angle de carre, l'inclinaison, la vitesse, les virages et les descentes.
 * Aucune dépendance à l'appli Scripting : il est testé sur ordinateur.
 */
export class SkiEngine {
  readonly calibration: Calibration | null
  private readonly down: DownTracker
  private readonly speedEst: SpeedEstimator
  private readonly turnDet: TurnDetector | null
  private readonly runDet: RunDetector
  private readonly yawTau: number
  private readonly events: EngineEvents

  private readonly startedAt: number
  private samples = 0
  private lastSampleT: number | null = null
  private lastSampleWall: number | null = null
  private hz: number | null = null
  private sensor: string | null = null
  private yawSmooth = 0
  /**
   * Convention de signe de l'accéléromètre : +1 si mesure = (gravité - accélération)/g,
   * comme le documente Apple. Vérifiée en continu en virage (voir checkAccelSign) :
   * si les mesures disent le contraire, on bascule à -1.
   */
  private accSign: 1 | -1 = 1
  private signEvidence = 0
  private signSamples = 0
  private lastOut: MotionOutput | null = null

  private turns: Turn[] = []
  private runs: Run[] = []
  private maxSpeed = 0
  private maxEdgeIn = 0
  private maxEdgeOut = 0
  private maxEdgeLeft = 0
  private maxEdgeRight = 0
  private maxIncl = 0

  constructor(calibration: Calibration | null, startedAtMs: number, events: EngineEvents = {}, options: EngineOptions = {}) {
    this.calibration = calibration
    this.startedAt = startedAtMs
    this.events = events
    this.down = new DownTracker(options.down ?? {})
    this.speedEst = new SpeedEstimator(options.speed)
    this.turnDet = calibration ? new TurnDetector(calibration.foot, options.turns) : null
    this.runDet = new RunDetector(options.runs)
    this.yawTau = options.yawSmoothTau ?? 0.25
  }

  /** Traite un échantillon de l'AirPod. wallMs = heure réelle de réception (ms). */
  onMotion(s: MotionSample, wallMs: number): MotionOutput {
    this.samples++
    this.sensor = s.sensor

    let dt: number | null = null
    if (this.lastSampleT != null) {
      dt = s.t - this.lastSampleT
      if (dt > 0 && dt < 1) {
        const inst = 1 / dt
        this.hz = this.hz == null ? inst : this.hz + (inst - this.hz) * 0.05
      }
      if (dt > 0.5 && this.turnDet) this.turnDet.cancel() // trou : virage en cours abandonné
    }
    this.lastSampleT = s.t
    this.lastSampleWall = wallMs

    const acc: V3 = add(s.gravity, s.userAcceleration)
    // Force centrifuge connue grâce au GPS : vitesse × rotation, vers le centre du virage.
    // On la retire de l'accéléromètre pour qu'il mesure la vraie gravité même en virage.
    const speedNow = this.speedEst.speed(wallMs)
    const left0 = this.leftHorizontal()
    const comp = this.centrifugalCompensation(speedNow, s.rotationRate, left0)
    const d = this.down.update(s.t, s.rotationRate, acc, s.gravity, comp ?? undefined)
    const appleDown = normalize(s.gravity)

    // rotation autour de la verticale (positif = la chaussure tourne vers la gauche)
    let yaw = 0
    if (d) yaw = dot(s.rotationRate, scale(d, -1))
    if (dt != null && dt > 0 && dt < 0.5) {
      this.yawSmooth += (yaw - this.yawSmooth) * Math.min(1, dt / this.yawTau)
    } else {
      this.yawSmooth = yaw
    }

    const speed = speedNow
    let inclDeg: number | null = null
    let gLoad: number | null = null
    if (speed != null) {
      const lat = (speed * this.yawSmooth) / G // accélération latérale en g
      inclDeg = Math.atan(lat) * DEG
      gLoad = Math.sqrt(1 + lat * lat)
    }

    const cal = this.calibration
    const edgeDeg = cal && d ? edgeAngleDeg(cal, d) : null
    const edgeAppleDeg = cal && appleDown ? edgeAngleDeg(cal, appleDown) : null

    const out: MotionOutput = { edgeDeg, edgeAppleDeg, yawRate: this.yawSmooth, inclDeg, gLoad, speed }
    this.lastOut = out

    if (this.turnDet && edgeDeg != null) {
      // accélération latérale mesurée (convention Apple : mesure = (g - a)/g, donc a = -mesure)
      const left = this.leftHorizontal()
      const latRaw = left ? -dot(acc, left) : null
      const latPredG = left && speed != null && d ? (speed * dot(s.rotationRate, scale(d, -1))) / G : null
      if (latRaw != null && latPredG != null) this.checkAccelSign(latRaw, latPredG)
      const latMeasG = latRaw == null ? null : this.accSign * latRaw
      const turn = this.turnDet.feed({ t: s.t, wallMs, edgeDeg, yawRate: this.yawSmooth, speed, inclDeg, gLoad, latMeasG, latPredG })
      if (turn) this.recordTurn(turn)
    }
    this.updateRuns(wallMs)
    return out
  }

  /** Traite un point GPS. Renvoie la vitesse (m/s) après ce point, ou null. */
  onLocation(fix: GpsFix, wallMs: number): number | null {
    this.speedEst.add(fix)
    const v = this.speedEst.speed(wallMs)
    if (v != null) this.maxSpeed = Math.max(this.maxSpeed, v)
    this.updateRuns(wallMs)
    return v
  }

  /** À appeler régulièrement (ex. chaque seconde) pour détecter les arrêts même sans données. */
  tick(wallMs: number): void {
    this.updateRuns(wallMs)
  }

  live(nowMs: number): LiveState {
    const speed = this.speedEst.speed(nowMs)
    const fixAge = this.speedEst.lastFixAgeS(nowMs)
    return {
      elapsedS: Math.max(0, (nowMs - this.startedAt) / 1000),
      sampleRateHz: this.hz,
      lastSampleAgeS: this.lastSampleWall == null ? null : Math.max(0, (nowMs - this.lastSampleWall) / 1000),
      sensor: this.sensor,
      edgeDeg: this.lastOut?.edgeDeg ?? null,
      inclDeg: this.lastOut?.inclDeg ?? null,
      speedKmh: speed == null ? null : speed * 3.6,
      gpsOk: fixAge != null && fixAge <= 60,
      gpsFixAgeS: fixAge,
      turnCount: this.turns.length,
      lastTurn: this.turns.length ? this.turns[this.turns.length - 1] : null,
      maxSpeedKmh: this.maxSpeed * 3.6,
      maxEdgeInsideDeg: this.maxEdgeIn,
      maxEdgeOutsideDeg: this.maxEdgeOut,
      maxEdgeLeftTurnDeg: this.maxEdgeLeft,
      maxEdgeRightTurnDeg: this.maxEdgeRight,
      maxInclDeg: this.maxIncl,
      distanceKm: this.speedEst.distanceM / 1000,
      runCount: this.runs.length,
      moving: this.runDet.isMoving,
    }
  }

  /** Termine la séance et renvoie le résumé. */
  finish(endMs: number): SessionSummary {
    const ride = this.runDet.flush(endMs, this.speedEst.distanceM)
    if (ride) this.acceptRide(ride)
    const avg = (dir: "gauche" | "droite") => {
      const list = this.turns.filter(t => t.direction === dir)
      return list.length ? list.reduce((s, t) => s + t.peakEdgeDeg, 0) / list.length : null
    }
    return {
      version: 1,
      startedAt: this.startedAt,
      endedAt: endMs,
      durationS: Math.max(0, (endMs - this.startedAt) / 1000),
      foot: this.calibration?.foot ?? null,
      calibrated: this.calibration != null,
      samples: this.samples,
      gpsFixes: this.speedEst.acceptedCount,
      turnCount: this.turns.length,
      runCount: this.runs.length,
      maxSpeedKmh: this.maxSpeed * 3.6,
      distanceKm: this.speedEst.distanceM / 1000,
      maxEdgeInsideDeg: this.maxEdgeIn,
      maxEdgeOutsideDeg: this.maxEdgeOut,
      maxEdgeLeftTurnDeg: this.maxEdgeLeft,
      maxEdgeRightTurnDeg: this.maxEdgeRight,
      avgPeakEdgeLeftDeg: avg("gauche"),
      avgPeakEdgeRightDeg: avg("droite"),
      maxInclDeg: this.maxIncl,
      runs: this.runs.slice(),
    }
  }

  get allTurns(): readonly Turn[] {
    return this.turns
  }

  get allRuns(): readonly Run[] {
    return this.runs
  }

  /**
   * Accélération centripète (en G, repère de l'écouteur) à ajouter à la mesure :
   * convention Apple, mesure = (gravité - accélération) / g, donc on ajoute a/g.
   * Direction : horizontale, vers la gauche du ski si la rotation est positive.
   */
  private centrifugalCompensation(speed: number | null, w: V3, left: V3 | null): V3 | null {
    const down = this.down.value
    if (!left || !down || speed == null) return null
    const up = scale(down, -1)
    const yawNow = dot(w, up) // rotation instantanée autour de la verticale (pas de retard)
    const aLat = (speed * yawNow) / G // en G, positif vers la gauche
    return scale(left, this.accSign * aLat)
  }

  /**
   * En virage, l'accéléromètre doit sentir une accélération latérale du même signe
   * que celle prévue par vitesse × rotation. Si c'est l'inverse sur une centaine de
   * mesures nettes, la convention de signe est l'inverse de celle attendue.
   */
  private checkAccelSign(measRaw: number, pred: number): void {
    if (Math.abs(pred) < 0.15) return
    this.signSamples++
    this.signEvidence += Math.sign(measRaw * pred)
    if (this.signSamples >= 100) {
      this.accSign = this.signEvidence >= 0 ? 1 : -1
      // on garde une mémoire glissante
      this.signSamples = 50
      this.signEvidence = this.signEvidence / 2
    }
  }

  /** Convention de signe de l'accéléromètre retenue (+1 = celle d'Apple). */
  get accelSignConvention(): 1 | -1 {
    return this.accSign
  }

  /** Direction horizontale « gauche du ski », dans le repère de l'écouteur. */
  private leftHorizontal(): V3 | null {
    const cal = this.calibration
    const down = this.down.value
    if (!cal || !down) return null
    const up = scale(down, -1)
    // axe latéral ramené à l'horizontale
    const lh = normalize(add(cal.lateral, scale(up, -dot(cal.lateral, up))))
    if (!lh) return null
    // pied droit : l'axe latéral pointe vers la droite de la chaussure ; pied gauche : vers la gauche
    return scale(lh, -footSign(cal.foot))
  }

  private recordTurn(turn: Turn): void {
    this.turns.push(turn)
    if (turn.edge === "intérieure") this.maxEdgeIn = Math.max(this.maxEdgeIn, turn.peakEdgeDeg)
    else this.maxEdgeOut = Math.max(this.maxEdgeOut, turn.peakEdgeDeg)
    if (turn.direction === "gauche") this.maxEdgeLeft = Math.max(this.maxEdgeLeft, turn.peakEdgeDeg)
    else this.maxEdgeRight = Math.max(this.maxEdgeRight, turn.peakEdgeDeg)
    if (turn.peakInclDeg != null) this.maxIncl = Math.max(this.maxIncl, turn.peakInclDeg)
    this.events.onTurn?.(turn)
  }

  private updateRuns(wallMs: number): void {
    const ride = this.runDet.update(wallMs, this.speedEst.speed(wallMs), this.speedEst.distanceM)
    if (ride) this.acceptRide(ride)
  }

  private acceptRide(ride: Ride): void {
    const inRide = this.turns.filter(t => t.atMs >= ride.startMs && t.atMs <= ride.endMs + 1000)
    if (inRide.length < MIN_TURNS_PER_RUN) return // télésiège, marche… : pas une descente
    const run: Run = {
      index: this.runs.length + 1,
      startMs: ride.startMs,
      endMs: ride.endMs,
      maxSpeedKmh: ride.maxSpeed * 3.6,
      distanceM: ride.distanceM,
      turns: inRide.length,
      maxEdgeDeg: inRide.reduce((m, t) => Math.max(m, t.peakEdgeDeg), 0),
    }
    this.runs.push(run)
    this.events.onRun?.(run)
  }
}
