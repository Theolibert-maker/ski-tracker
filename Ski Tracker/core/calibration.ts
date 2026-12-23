import type { Calibration, Foot } from "./types"
import { type V3, DEG, clamp, cross, dot, normalize, scale } from "./vec"

export type CalibrationResult =
  | { ok: true; calibration: Calibration }
  | { ok: false; reason: string }

/** Angle minimal entre les deux positions du réglage (degrés). */
export const MIN_CALIBRATION_TILT_DEG = 8

/**
 * Calcule l'axe latéral de la chaussure à partir de deux mesures immobiles :
 *  - downFlat : direction « bas » skis à plat ;
 *  - downEdge : direction « bas » chaussure penchée sur sa carre intérieure.
 *
 * La chaussure tourne autour de son axe avant (celui du ski). La verticale, vue
 * depuis l'écouteur, se déplace alors dans la direction de l'axe latéral.
 * On garde cet axe : l'angle de carre vaut ensuite asin(axe latéral · haut).
 * Il ne dépend pas de la flexion avant de la chaussure, qui tourne autour de ce même axe.
 */
export function computeCalibration(
  downFlat: V3,
  downEdge: V3,
  foot: Foot,
  sensor: string,
  now: number,
): CalibrationResult {
  const up0 = normalize(scale(downFlat, -1))
  const up1 = normalize(scale(downEdge, -1))
  if (!up0 || !up1) return { ok: false, reason: "Mesure vide : l'écouteur n'envoie pas de données." }

  const tiltDeg = Math.acos(clamp(dot(up0, up1), -1, 1)) * DEG
  if (tiltDeg < MIN_CALIBRATION_TILT_DEG) {
    return {
      ok: false,
      reason: `Chaussure pas assez penchée (${tiltDeg.toFixed(0)}°). Mets-toi bien sur la carre intérieure, au moins ${MIN_CALIBRATION_TILT_DEG}°.`,
    }
  }
  if (tiltDeg > 75) {
    return { ok: false, reason: `Angle de ${tiltDeg.toFixed(0)}° : l'écouteur a bougé entre les deux mesures. Recommence.` }
  }

  const forward = normalize(cross(up0, up1)) // axe de rotation = axe avant
  if (!forward) return { ok: false, reason: "Mesures incohérentes. Recommence." }
  const lateral = normalize(cross(forward, up0))
  if (!lateral) return { ok: false, reason: "Mesures incohérentes. Recommence." }

  return {
    ok: true,
    calibration: { lateral, up: up0, foot, tiltDeg, sensor, createdAt: now },
  }
}

/**
 * Angle de carre (degrés) à partir de la direction « bas » courante.
 * Positif = penché comme pendant le réglage (carre intérieure du pied équipé).
 */
export function edgeAngleDeg(cal: Calibration, down: V3): number {
  const up = scale(down, -1)
  return Math.asin(clamp(dot(cal.lateral, up), -1, 1)) * DEG
}

/** +1 pour le pied droit, -1 pour le gauche (sert à relier carre et sens du virage). */
export function footSign(foot: Foot): 1 | -1 {
  return foot === "right" ? 1 : -1
}

/** Vérifie qu'un objet lu depuis le stockage est bien un réglage valide. */
export function isCalibration(x: unknown): x is Calibration {
  if (x == null || typeof x !== "object") return false
  const c = x as Record<string, unknown>
  const isV = (v: unknown) =>
    Array.isArray(v) && v.length === 3 && v.every(n => typeof n === "number" && Number.isFinite(n))
  return (
    isV(c.lateral) &&
    isV(c.up) &&
    (c.foot === "left" || c.foot === "right") &&
    typeof c.tiltDeg === "number" &&
    typeof c.sensor === "string" &&
    typeof c.createdAt === "number"
  )
}
