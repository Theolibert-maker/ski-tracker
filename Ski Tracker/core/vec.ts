// Petites fonctions de calcul vectoriel 3D (vecteurs sous forme [x, y, z]).

export type V3 = [number, number, number]

export function v3(x: number, y: number, z: number): V3 {
  return [x, y, z]
}

export function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

export function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

export function scale(a: V3, k: number): V3 {
  return [a[0] * k, a[1] * k, a[2] * k]
}

export function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

export function cross(a: V3, b: V3): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}

export function norm(a: V3): number {
  return Math.sqrt(dot(a, a))
}

/** Renvoie le vecteur unitaire, ou null si le vecteur est (presque) nul. */
export function normalize(a: V3): V3 | null {
  const n = norm(a)
  if (!Number.isFinite(n) || n < 1e-9) return null
  return [a[0] / n, a[1] / n, a[2] / n]
}

/**
 * Rotation du vecteur v autour de l'axe unitaire k d'un angle phi (radians),
 * formule de Rodrigues.
 */
export function rotate(v: V3, k: V3, phi: number): V3 {
  const c = Math.cos(phi)
  const s = Math.sin(phi)
  const kxv = cross(k, v)
  const kdv = dot(k, v)
  return [
    v[0] * c + kxv[0] * s + k[0] * kdv * (1 - c),
    v[1] * c + kxv[1] * s + k[1] * kdv * (1 - c),
    v[2] * c + kxv[2] * s + k[2] * kdv * (1 - c),
  ]
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}

export const DEG = 180 / Math.PI
export const RAD = Math.PI / 180

export function isFiniteV3(a: V3): boolean {
  return Number.isFinite(a[0]) && Number.isFinite(a[1]) && Number.isFinite(a[2])
}
