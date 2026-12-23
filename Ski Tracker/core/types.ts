import type { V3 } from "./vec"

/** Un échantillon de l'AirPod (mêmes unités que l'API HeadphoneMotionManager). */
export type MotionSample = {
  /** secondes depuis le démarrage de l'iPhone (monotone) */
  t: number
  /** vitesse de rotation, rad/s, repère de l'écouteur */
  rotationRate: V3
  /** gravité estimée par Apple, en G, repère de l'écouteur */
  gravity: V3
  /** accélération due aux mouvements, en G */
  userAcceleration: V3
  /** écouteur qui envoie les données */
  sensor: string
}

/** Un point GPS. */
export type GpsFix = {
  /** millisecondes depuis 1970 */
  timeMs: number
  latitude: number
  longitude: number
}

export type Foot = "left" | "right"

/** Réglage propre à la façon dont l'écouteur est fixé sur la chaussure. */
export type Calibration = {
  /** axe latéral de la chaussure, dans le repère de l'écouteur (unitaire) */
  lateral: V3
  /** verticale mesurée skis à plat, dans le repère de l'écouteur (unitaire) */
  up: V3
  /** pied qui porte l'écouteur */
  foot: Foot
  /** angle penché mesuré pendant le réglage (degrés) */
  tiltDeg: number
  /** écouteur utilisé pendant le réglage */
  sensor: string
  /** date du réglage (ms depuis 1970) */
  createdAt: number
}

export type TurnDirection = "gauche" | "droite"
export type EdgeSide = "intérieure" | "extérieure"

export type Turn = {
  index: number
  /** heure réelle de fin du virage (ms depuis 1970) */
  atMs: number
  tStart: number
  tEnd: number
  durationS: number
  direction: TurnDirection
  edge: EdgeSide
  /** angle de carre maximal pendant le virage (degrés, positif) */
  peakEdgeDeg: number
  /** inclinaison du corps maximale (degrés, positif), null sans GPS */
  peakInclDeg: number | null
  /** vitesse moyenne pendant le virage (km/h), null sans GPS */
  speedKmh: number | null
  /** charge maximale (en g), null sans GPS */
  maxG: number | null
}

export type Run = {
  index: number
  startMs: number
  endMs: number
  maxSpeedKmh: number
  distanceM: number
  turns: number
  maxEdgeDeg: number
}

export type MotionOutput = {
  /** angle de carre (degrés). Positif = carre intérieure du pied équipé. */
  edgeDeg: number | null
  /** même angle calculé avec la gravité d'Apple (pour comparaison) */
  edgeAppleDeg: number | null
  /** vitesse de rotation autour de la verticale (rad/s), positif = vers la gauche */
  yawRate: number
  /** inclinaison du corps déduite de la physique du virage (degrés), positif = virage à gauche */
  inclDeg: number | null
  /** charge en g déduite du virage */
  gLoad: number | null
  /** vitesse GPS courante (m/s) */
  speed: number | null
}

export type LiveState = {
  elapsedS: number
  sampleRateHz: number | null
  lastSampleAgeS: number | null
  sensor: string | null
  edgeDeg: number | null
  inclDeg: number | null
  speedKmh: number | null
  gpsOk: boolean
  /** âge du dernier point GPS (s) */
  gpsFixAgeS: number | null
  turnCount: number
  lastTurn: Turn | null
  maxSpeedKmh: number
  maxEdgeInsideDeg: number
  maxEdgeOutsideDeg: number
  maxEdgeLeftTurnDeg: number
  maxEdgeRightTurnDeg: number
  maxInclDeg: number
  distanceKm: number
  runCount: number
  moving: boolean
}

export type SessionSummary = {
  version: 1
  startedAt: number
  endedAt: number
  durationS: number
  foot: Foot | null
  calibrated: boolean
  samples: number
  gpsFixes: number
  turnCount: number
  runCount: number
  maxSpeedKmh: number
  distanceKm: number
  maxEdgeInsideDeg: number
  maxEdgeOutsideDeg: number
  maxEdgeLeftTurnDeg: number
  maxEdgeRightTurnDeg: number
  avgPeakEdgeLeftDeg: number | null
  avgPeakEdgeRightDeg: number | null
  maxInclDeg: number
  runs: Run[]
}
