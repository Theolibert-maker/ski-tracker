// Pilote une séance : capteurs -> moteur de calcul -> enregistrement + annonces.

import { SkiEngine } from "../core/engine"
import { speakRun, speakTurn } from "../core/format"
import type { Calibration, LiveState, MotionSample, SessionSummary } from "../core/types"
import { HeadphoneLink, type LinkState } from "./headphones"
import { Recorder } from "./recorder"
import {
  backgroundIsActive,
  keepAliveInBackground,
  releaseBackground,
  scriptingHeadphones,
  setScreenAlwaysOn,
  startGps,
  stopGps,
} from "./sensors"
import type { Settings } from "./settings"
import { say } from "./voice"

export type SessionStatus = {
  running: boolean
  live: LiveState | null
  headphones: LinkState
  headphoneMessage: string | null
  gpsMode: "always" | "whenInUse" | null
  gpsError: string | null
  background: boolean
  folder: string | null
  writeError: boolean
}

const FLUSH_EVERY_MS = 15000
const BACKGROUND_CHECK_MS = 10000

class SessionController {
  private engine: SkiEngine | null = null
  private recorder: Recorder | null = null
  private settings: Settings | null = null
  private timer: number | null = null
  private link: HeadphoneLink | null = null
  private busy = false
  private watchdogRunning = false

  private gpsMode: "always" | "whenInUse" | null = null
  private gpsError: string | null = null
  private background = false

  private lastFlush = 0
  private lastBgCheck = 0
  private lastTurnSpeech = 0
  private screenOn = false

  get isRunning(): boolean {
    return this.engine != null
  }

  status(): SessionStatus {
    const now = Date.now()
    const link = this.link?.status(now)
    return {
      running: this.engine != null,
      live: this.engine ? this.engine.live(now) : null,
      headphones: link?.state ?? "starting",
      headphoneMessage: link?.message ?? null,
      gpsMode: this.gpsMode,
      gpsError: this.gpsError,
      background: this.background,
      folder: this.recorder?.dir ?? null,
      writeError: this.recorder?.hasFailed ?? false,
    }
  }

  /** Les options changées pendant la séance s'appliquent tout de suite. */
  applySettings(settings: Settings): void {
    this.settings = settings
    if (!this.engine) return
    if (settings.keepScreenOn !== this.screenOn) {
      setScreenAlwaysOn(settings.keepScreenOn)
      this.screenOn = settings.keepScreenOn
    }
  }

  async start(settings: Settings, calibration: Calibration | null): Promise<void> {
    if (this.engine || this.busy) return
    this.busy = true
    try {
      const startedAt = Date.now()
      this.settings = settings
      this.gpsMode = null
      this.gpsError = null
      this.lastFlush = startedAt
      this.lastBgCheck = startedAt

      const recorder = await Recorder.create(startedAt, calibration)
      this.recorder = recorder
      this.engine = new SkiEngine(calibration, startedAt, {
        onTurn: turn => {
          recorder.addTurn(turn)
          if (this.settings?.voiceTurns) {
            const now = Date.now()
            if (now - this.lastTurnSpeech > 1200) {
              this.lastTurnSpeech = now
              void say(speakTurn(turn))
            }
          }
        },
        onRun: run => {
          if (this.settings?.voiceRuns) void say(speakRun(run))
        },
      })

      this.background = await keepAliveInBackground()
      if (settings.keepScreenOn) {
        setScreenAlwaysOn(true)
        this.screenOn = true
      }

      try {
        this.gpsMode = await startGps(fix => {
          const engine = this.engine
          if (!engine) return
          const wall = Date.now()
          const v = engine.onLocation(fix, wall)
          this.recorder?.addGps(fix, v, wall)
        })
      } catch (e) {
        this.gpsError = e instanceof Error ? e.message : String(e)
      }

      this.link = new HeadphoneLink(s => this.onSample(s), scriptingHeadphones)
      this.link.start()

      this.timer = setInterval(() => void this.watchdog(), 1000)
    } catch (e) {
      // échec du démarrage : on remet tout à zéro
      await this.teardown()
      throw e
    } finally {
      this.busy = false
    }
  }

  /** Arrête la séance, enregistre le résumé et le renvoie. */
  async stop(): Promise<SessionSummary | null> {
    if (!this.engine || this.busy) return null
    this.busy = true
    try {
      const engine = this.engine
      const recorder = this.recorder
      this.engine = null
      this.stopTimersAndSensors()
      const summary = engine.finish(Date.now())
      if (recorder) await recorder.finish(summary)
      await this.releaseResources()
      return summary
    } finally {
      this.busy = false
    }
  }

  /** Relance l'écouteur tout de suite (bouton « Relancer l'écouteur »). */
  retryHeadphones(): void {
    this.link?.retryNow()
  }

  private onSample(s: MotionSample): void {
    const engine = this.engine
    if (!engine) return
    const wall = Date.now()
    const out = engine.onMotion(s, wall)
    this.recorder?.addMotion(s, out, wall)
  }

  private async watchdog(): Promise<void> {
    if (this.watchdogRunning) return
    this.watchdogRunning = true
    try {
      await this.watchdogStep()
    } catch (e) {
      console.error("Surveillance de la séance", e)
    } finally {
      this.watchdogRunning = false
    }
  }

  private async watchdogStep(): Promise<void> {
    const engine = this.engine
    if (!engine) return
    const now = Date.now()
    engine.tick(now)

    if (now - this.lastFlush >= FLUSH_EVERY_MS) {
      this.lastFlush = now
      void this.recorder?.flush()
    }

    if (now - this.lastBgCheck >= BACKGROUND_CHECK_MS) {
      this.lastBgCheck = now
      const active = await backgroundIsActive()
      this.background = active || (await keepAliveInBackground())
    }
  }

  private stopTimersAndSensors(): void {
    if (this.timer != null) clearInterval(this.timer)
    this.timer = null
    this.link?.stop()
    this.link = null
    stopGps()
  }

  private async releaseResources(): Promise<void> {
    await releaseBackground()
    this.background = false
    if (this.screenOn) {
      setScreenAlwaysOn(false)
      this.screenOn = false
    }
    this.recorder = null
  }

  private async teardown(): Promise<void> {
    this.engine = null
    this.stopTimersAndSensors()
    await this.releaseResources()
  }
}

/** Une seule séance à la fois pour tout le script. */
export const session = new SessionController()
