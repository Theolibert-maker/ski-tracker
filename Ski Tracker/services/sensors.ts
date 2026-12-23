// Accès aux capteurs de l'iPhone et des AirPods via l'appli Scripting.
// Seul ce fichier (avec recorder.ts, voice.ts, settings.ts) parle à l'appli :
// le moteur de calcul (core/) reste testable sur ordinateur.

import type { GpsFix, MotionSample } from "../core/types"
import type { HeadphoneDriver } from "./headphones"

// ---------------------------------------------------------------- AirPods

export function headphonesAvailable(): boolean {
  try {
    return HeadphoneMotionManager.isAvailable
  } catch {
    return false
  }
}

/** Forme d'un échantillon telle que documentée pour HeadphoneMotionManager. */
type HeadphoneMotionLike = {
  timestamp: number
  rotationRate: { x: number; y: number; z: number }
  userAcceleration: { x: number; y: number; z: number }
  gravity: { x: number; y: number; z: number }
  sensorLocation: string
}

function toSample(m: HeadphoneMotionLike): MotionSample {
  return {
    t: m.timestamp,
    rotationRate: [m.rotationRate.x, m.rotationRate.y, m.rotationRate.z],
    gravity: [m.gravity.x, m.gravity.y, m.gravity.z],
    userAcceleration: [m.userAcceleration.x, m.userAcceleration.y, m.userAcceleration.z],
    sensor: m.sensorLocation,
  }
}

/**
 * Démarre le flux de l'écouteur. Un seul flux à la fois : un nouvel appel
 * remplace le précédent. Rejette si les AirPods ne sont pas disponibles ou si
 * l'accès « Mouvements et forme » est refusé.
 */
export async function startHeadphoneMotion(
  onSample: (s: MotionSample) => void,
  onError?: (message: string) => void,
): Promise<void> {
  await HeadphoneMotionManager.startDeviceMotionUpdates({
    onUpdate: motion => {
      try {
        onSample(toSample(motion))
      } catch (e) {
        console.error("Erreur de traitement d'un échantillon", e)
      }
    },
    onError: error => onError?.(error.message),
  })
}

export function stopHeadphoneMotion(): void {
  try {
    HeadphoneMotionManager.stopDeviceMotionUpdates()
  } catch {
    // rien à arrêter
  }
}

/** Écoute la connexion / déconnexion des AirPods. Renvoie une fonction pour arrêter d'écouter. */
export function watchHeadphones(onChange: (connected: boolean) => void): () => void {
  const onConnect = () => onChange(true)
  const onDisconnect = () => onChange(false)
  HeadphoneMotionManager.addListener("connect", onConnect)
  HeadphoneMotionManager.addListener("disconnect", onDisconnect)
  return () => {
    HeadphoneMotionManager.removeListener("connect", onConnect)
    HeadphoneMotionManager.removeListener("disconnect", onDisconnect)
  }
}

/** Les AirPods vus par HeadphoneLink. */
export const scriptingHeadphones: HeadphoneDriver = {
  available: headphonesAvailable,
  start: (onSample, onError) => startHeadphoneMotion(onSample, onError),
  stop: stopHeadphoneMotion,
  watch: watchHeadphones,
}

// ---------------------------------------------------------------- GPS

let gpsListener: ((l: LocationInfo) => void) | null = null

/**
 * Démarre le GPS en continu, précision maximale, aussi écran verrouillé.
 * Renvoie l'autorisation obtenue : "always" (toujours) ou "whenInUse" (pendant l'utilisation).
 */
export async function startGps(onFix: (fix: GpsFix) => void): Promise<"always" | "whenInUse"> {
  stopGps()
  await Location.setAccuracy("bestForNavigation")
  Location.setActivityType("fitness")
  Location.setDistanceFilter(-1)
  Location.setPausesLocationUpdatesAutomatically(false)
  try {
    Location.setAllowsBackgroundLocationUpdates(true)
    Location.setShowsBackgroundLocationIndicator(true)
  } catch (e) {
    console.error("GPS en arrière-plan indisponible", e)
  }
  const result = await Location.startUpdatingLocation({ requestAlwaysAuthorization: true })
  const listener = (l: LocationInfo) => {
    onFix({ timeMs: l.timestamp, latitude: l.latitude, longitude: l.longitude })
  }
  gpsListener = listener
  Location.addLocationListener(listener)
  return result.mode
}

export function stopGps(): void {
  try {
    if (gpsListener) Location.removeLocationListener(gpsListener)
    gpsListener = null
    Location.stopUpdatingLocation()
  } catch {
    // déjà arrêté
  }
}

// ---------------------------------------------------------------- arrière-plan

/** Garde le script actif écran verrouillé. Renvoie false si iOS refuse. */
export async function keepAliveInBackground(): Promise<boolean> {
  try {
    return await BackgroundKeeper.keepAlive()
  } catch (e) {
    console.error("BackgroundKeeper refusé", e)
    return false
  }
}

export async function backgroundIsActive(): Promise<boolean> {
  try {
    return await BackgroundKeeper.isActive
  } catch {
    return false
  }
}

export async function releaseBackground(): Promise<void> {
  try {
    await BackgroundKeeper.stopKeepAlive()
  } catch {
    // déjà relâché
  }
}

export function setScreenAlwaysOn(on: boolean): void {
  try {
    Device.setWakeLockEnabled(on)
  } catch {
    // non disponible
  }
}
