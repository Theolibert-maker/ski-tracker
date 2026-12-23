// Liaison avec l'écouteur : démarrage du flux, relances espacées, état lisible.
//
// Points appris sur le terrain par d'autres projets qui fixent un AirPod sur un objet :
//  - arrêter / relancer le flux en boucle empêche souvent les mesures d'arriver :
//    on relance donc de moins en moins souvent (8, 16, 32 puis 60 s) ;
//  - un événement « connexion » de l'écouteur justifie une relance immédiate ;
//  - le flux n'est « actif » que si des mesures arrivent vraiment.

import type { MotionSample } from "../core/types"

/** Accès aux AirPods (fourni par sensors.ts dans l'appli, simulé dans les tests). */
export type HeadphoneDriver = {
  available(): boolean
  start(onSample: (s: MotionSample) => void, onError: (message: string) => void): Promise<void>
  stop(): void
  watch(onChange: (connected: boolean) => void): () => void
}

export type LinkState = "starting" | "streaming" | "noData" | "disconnected" | "notConnected" | "error"

export type LinkStatus = {
  state: LinkState
  message: string | null
  /** mesures reçues depuis le démarrage */
  samples: number
  /** délai depuis la dernière mesure (s), null si aucune */
  lastSampleAgeS: number | null
  /** écouteur qui envoie les mesures */
  sensor: string | null
}

const RETRY_DELAYS_S = [8, 16, 32, 60]

export const MSG_NOT_CONNECTED =
  "AirPods non connectés à cet iPhone. Sors un écouteur du boîtier et vérifie dans Réglages > Bluetooth qu'ils sont connectés."
export const MSG_DISCONNECTED =
  "L'écouteur a coupé. Le plus souvent, « Détection automatique de l'oreille » est encore activée (Réglages > Bluetooth > (i) à côté des AirPods), ou l'écouteur est retourné dans le boîtier."
export const MSG_NO_DATA =
  "Connectés mais aucune mesure. Vérifie que « Détection automatique de l'oreille » est coupée et que le son de l'iPhone sort sur les AirPods (Centre de contrôle, sortie audio)."
export const MSG_PERMISSION =
  "Accès aux mouvements refusé : Réglages > Confidentialité et sécurité > Mouvements et forme > Scripting."

function explain(raw: string): string {
  const m = raw.toLowerCase()
  if (m.includes("denied") || m.includes("authoriz") || m.includes("restricted") || m.includes("permission")) return MSG_PERMISSION
  if (m.includes("unavailable") || m.includes("not available")) return MSG_NOT_CONNECTED
  return `Erreur de l'écouteur : ${raw}`
}

export class HeadphoneLink {
  private readonly onSample: (s: MotionSample) => void
  private readonly driver: HeadphoneDriver
  private epoch = 0
  private active = false
  private state: LinkState = "starting"
  private message: string | null = null
  private lastSampleWall = 0
  private lastStart = 0
  private retryIndex = 0
  private samples = 0
  private sensor: string | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private unwatch: (() => void) | null = null

  constructor(onSample: (s: MotionSample) => void, driver: HeadphoneDriver) {
    this.onSample = onSample
    this.driver = driver
  }

  start(): void {
    if (this.active) return
    this.active = true
    this.retryIndex = 0
    this.unwatch = this.driver.watch(connected => {
      if (!this.active) return
      if (connected) {
        if (this.state !== "streaming") {
          this.retryIndex = 0
          void this.open()
        }
      } else {
        this.state = "disconnected"
        this.message = MSG_DISCONNECTED
      }
    })
    void this.open()
    this.timer = setInterval(() => this.tick(), 1000)
  }

  stop(): void {
    this.active = false
    this.epoch++
    if (this.timer != null) clearInterval(this.timer)
    this.timer = null
    this.unwatch?.()
    this.unwatch = null
    this.driver.stop()
  }

  /** Relance demandée par l'utilisateur : tout de suite, sans attendre. */
  retryNow(): void {
    if (!this.active) return
    this.retryIndex = 0
    void this.open()
  }

  status(nowMs: number): LinkStatus {
    return {
      state: this.state,
      message: this.message,
      samples: this.samples,
      lastSampleAgeS: this.lastSampleWall === 0 ? null : Math.max(0, (nowMs - this.lastSampleWall) / 1000),
      sensor: this.sensor,
    }
  }

  private async open(): Promise<void> {
    const my = ++this.epoch
    this.lastStart = Date.now()
    if (this.driver.available()) {
      if (this.state !== "disconnected") {
        this.state = "starting"
        this.message = null
      }
    } else {
      this.state = "notConnected"
      this.message = MSG_NOT_CONNECTED
    }
    try {
      await this.driver.start(
        s => {
          if (my !== this.epoch || !this.active) return // ancienne demande : on ignore
          this.lastSampleWall = Date.now()
          this.samples++
          this.sensor = s.sensor
          this.state = "streaming"
          this.message = null
          this.retryIndex = 0
          this.onSample(s)
        },
        raw => {
          if (my !== this.epoch || !this.active) return
          this.state = "error"
          this.message = explain(raw)
        },
      )
    } catch (e) {
      if (my !== this.epoch || !this.active) return
      const raw = e instanceof Error ? e.message : String(e)
      this.state = this.driver.available() ? "error" : "notConnected"
      this.message = this.state === "notConnected" ? MSG_NOT_CONNECTED : explain(raw)
    }
  }

  private tick(): void {
    if (!this.active) return
    const now = Date.now()
    const silent = this.lastSampleWall > this.lastStart ? now - this.lastSampleWall : now - this.lastStart
    if (this.state === "streaming" && silent > 2000) {
      this.state = "noData"
      this.message = MSG_NO_DATA
    } else if (this.state === "starting" && silent > 5000) {
      this.state = "noData"
      this.message = MSG_NO_DATA
    }
    if (this.state === "streaming") return
    const delay = RETRY_DELAYS_S[Math.min(this.retryIndex, RETRY_DELAYS_S.length - 1)] * 1000
    if (now - this.lastStart >= delay) {
      this.retryIndex++
      void this.open()
    }
  }
}
