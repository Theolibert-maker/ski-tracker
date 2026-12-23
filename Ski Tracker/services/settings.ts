import { isCalibration } from "../core/calibration"
import type { Calibration, Foot } from "../core/types"

export type Settings = {
  /** pied qui porte l'écouteur */
  foot: Foot
  /** annonce vocale à la fin de chaque descente */
  voiceRuns: boolean
  /** annonce de l'angle après chaque virage */
  voiceTurns: boolean
  /** garder l'écran allumé pendant la séance */
  keepScreenOn: boolean
}

const KEY_SETTINGS = "settings.v1"
const KEY_CALIBRATION = "calibration.v1"

export const DEFAULT_SETTINGS: Settings = {
  foot: "right",
  voiceRuns: true,
  voiceTurns: false,
  keepScreenOn: false,
}

export function loadSettings(): Settings {
  try {
    const raw = Storage.get<Partial<Settings>>(KEY_SETTINGS)
    if (raw == null || typeof raw !== "object") return { ...DEFAULT_SETTINGS }
    return {
      foot: raw.foot === "left" || raw.foot === "right" ? raw.foot : DEFAULT_SETTINGS.foot,
      voiceRuns: typeof raw.voiceRuns === "boolean" ? raw.voiceRuns : DEFAULT_SETTINGS.voiceRuns,
      voiceTurns: typeof raw.voiceTurns === "boolean" ? raw.voiceTurns : DEFAULT_SETTINGS.voiceTurns,
      keepScreenOn: typeof raw.keepScreenOn === "boolean" ? raw.keepScreenOn : DEFAULT_SETTINGS.keepScreenOn,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(s: Settings): void {
  Storage.set(KEY_SETTINGS, s)
}

export function loadCalibration(): Calibration | null {
  try {
    const raw = Storage.get<unknown>(KEY_CALIBRATION)
    return isCalibration(raw) ? raw : null
  } catch {
    return null
  }
}

export function saveCalibration(c: Calibration): void {
  Storage.set(KEY_CALIBRATION, c)
}

export function clearCalibration(): void {
  Storage.remove(KEY_CALIBRATION)
}
