// Format des fichiers d'une séance (partagé entre l'appli et les outils sur PC).

import type { GpsFix, MotionOutput, MotionSample, Turn } from "./types"

export const MOTION_HEADER =
  "wall_ms,t,rot_x,rot_y,rot_z,grav_x,grav_y,grav_z,user_x,user_y,user_z,edge_deg,edge_apple_deg,yaw_rate,incl_deg,speed_ms,sensor"
export const GPS_HEADER = "wall_ms,fix_ms,lat,lon,speed_ms"
export const TURNS_HEADER =
  "index,at_ms,t_start,t_end,duration_s,direction,edge,peak_edge_deg,peak_incl_deg,speed_kmh,max_g"

function n(v: number | null | undefined, digits: number): string {
  return v == null || !Number.isFinite(v) ? "" : v.toFixed(digits)
}

export function chunkName(prefix: "motion" | "gps", i: number): string {
  return `${prefix}_${String(i).padStart(4, "0")}.csv`
}

export function motionLine(s: MotionSample, out: MotionOutput, wallMs: number): string {
  return [
    Math.round(wallMs),
    n(s.t, 4),
    n(s.rotationRate[0], 5), n(s.rotationRate[1], 5), n(s.rotationRate[2], 5),
    n(s.gravity[0], 5), n(s.gravity[1], 5), n(s.gravity[2], 5),
    n(s.userAcceleration[0], 5), n(s.userAcceleration[1], 5), n(s.userAcceleration[2], 5),
    n(out.edgeDeg, 2),
    n(out.edgeAppleDeg, 2),
    n(out.yawRate, 4),
    n(out.inclDeg, 2),
    n(out.speed, 3),
    s.sensor,
  ].join(",")
}

export function gpsLine(fix: GpsFix, speed: number | null, wallMs: number): string {
  return [Math.round(wallMs), Math.round(fix.timeMs), n(fix.latitude, 7), n(fix.longitude, 7), n(speed, 3)].join(",")
}

export function turnLine(t: Turn): string {
  return [
    t.index, Math.round(t.atMs), n(t.tStart, 3), n(t.tEnd, 3), n(t.durationS, 2), t.direction, t.edge,
    n(t.peakEdgeDeg, 1), n(t.peakInclDeg, 1), n(t.speedKmh, 1), n(t.maxG, 2),
  ].join(",")
}

export function turnsCsv(turns: readonly Turn[]): string {
  return [TURNS_HEADER, ...turns.map(turnLine)].join("\n") + "\n"
}
