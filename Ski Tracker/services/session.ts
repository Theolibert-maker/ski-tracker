// Pilote une séance : capteurs -> moteur de calcul -> enregistrement + annonces.

import { SkiEngine } from "../core/engine"
import { speakRun, speakTurn } from "../core/format"
import type { Calibration, LiveState, MotionSample, SessionSummary } from "../core/types"
import { Recorder } from "./recorder"
import {
  backgroundIsActive,
  keepAliveInBackground,
  releaseBackground,
  setScreenAlwaysOn,
  startGps,
  startHeadphoneMotion,
  stopGps,
  stopHeadphoneMotion,
  watchHeadphones,
} from "./sensors"
import type { Settings } from "./settings"
import { say } from "./voice"

export type HeadphoneState = "streaming" | "waiting" | "unavailable"

export type SessionStatus = {
  running: boolean
  live: LiveState | null
  headphones: HeadphoneState
  headphoneMessage: string | null
  gpsMode: "always" | "whenInUse" | null
  gpsError: string | null
  background: boolean
  folder: string | null
  writeError: boolean
}

const FLUSH_EVERY_MS = 15000
const NO_DATA_RESTART_MS = 4000
const RESTART_COOLDOWN_MS = 8000
const BACKGROUND_CHECK_MS = 10000

class SessionController {
  private engine: SkiEngine | null = null
  private recorder: Recorder | null = null
  private settings: Settings | null = null
  private timer: number | null = null
  private unwatch: (() => void) | null = null
  private busy = false
  private watchdogRunning = false

  private headphones: HeadphoneState = "waiting"
  private headphoneMessage: string | null = null
  private gpsMode: "always" | "whenInUse" | null = null
  private gpsError: string | null = null
  private background = false

  private lastSampleWall = 0
  private lastRestart = 0
  private lastFlush = 0
  private lastBgCheck = 0
  private lastTurnSpeech = 0
  private screenOn = false

  get isRunning(): boolean {
    return this.engine != null
  }

  status(): SessionStatus {
    const now = Date.now()
    return {
      running: this.engine != null,
      live: this.engine ? this.engine.live(now) : null,
      headphones: this.headphones,
      headphoneMessage: this.headphoneMessage,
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
      this.headphones = "waiting"
      this.headphoneMessage = null
      this.gpsMode = null
      this.gpsError = null
      this.lastSampleWall = 0
      this.lastRestart = startedAt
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

      this.unwatch = watchHeadphones(connected => {
        if (!this.engine) return
        if (connected) {
          void this.startMotion()
        } else {
          this.headphones = "waiting"
          this.headphoneMessage = "AirPods déconnectés"
        }
      })
      await this.startMotion()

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

  private async startMotion(): Promise<void> {
    this.lastRestart = Date.now()
    try {
      await startHeadphoneMotion(
        s => this.onSample(s),
        message => {
          this.headphones = "waiting"
          this.headphoneMessage = message
        },
      )
      if (this.headphones !== "streaming") this.headphones = "waiting"
    } catch (e) {
      this.headphones = "unavailable"
      this.headphoneMessage = e instanceof Error ? e.message : String(e)
    }
  }

  private onSample(s: MotionSample): void {
    const engine = this.engine
    if (!engine) return
    const wall = Date.now()
    const out = engine.onMotion(s, wall)
    this.recorder?.addMotion(s, out, wall)
    this.lastSampleWall = wall
    this.headphones = "streaming"
    this.headphoneMessage = null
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

    const silent = this.lastSampleWall === 0 ? now - this.lastRestart : now - this.lastSampleWall
    if (silent > NO_DATA_RESTART_MS && now - this.lastRestart > RESTART_COOLDOWN_MS) {
      if (this.headphones === "streaming") this.headphones = "waiting"
      stopHeadphoneMotion()
      await this.startMotion()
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
    this.unwatch?.()
    this.unwatch = null
    stopHeadphoneMotion()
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
