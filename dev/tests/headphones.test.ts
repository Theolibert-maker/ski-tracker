import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it, mock } from "node:test"
import type { MotionSample } from "../../Ski Tracker/core/types"
import { HeadphoneLink, type HeadphoneDriver, MSG_DISCONNECTED, MSG_NOT_CONNECTED, MSG_NO_DATA } from "../../Ski Tracker/services/headphones"

/** Faux AirPods pilotés par le test. */
class FakeAirPods implements HeadphoneDriver {
  isAvailable = true
  starts = 0
  stops = 0
  handler: ((s: MotionSample) => void) | null = null
  watcher: ((connected: boolean) => void) | null = null
  failWith: string | null = null

  available(): boolean {
    return this.isAvailable
  }
  async start(onSample: (s: MotionSample) => void): Promise<void> {
    this.starts++
    if (this.failWith) throw new Error(this.failWith)
    this.handler = onSample
  }
  stop(): void {
    this.stops++
    this.handler = null
  }
  watch(onChange: (connected: boolean) => void): () => void {
    this.watcher = onChange
    return () => {
      this.watcher = null
    }
  }
  emit(): void {
    this.handler?.({ t: Date.now() / 1000, rotationRate: [0, 0, 0], gravity: [0, 0, -1], userAcceleration: [0, 0, 0], sensor: "rightHeadphone" })
  }
}

const flush = () => new Promise<void>(r => setImmediate(r))

describe("liaison avec l'écouteur", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000_000 }))
  afterEach(() => mock.timers.reset())

  async function advance(seconds: number, pods?: FakeAirPods, emitEvery?: number) {
    for (let i = 0; i < seconds * 10; i++) {
      mock.timers.tick(100)
      if (pods && emitEvery && i % emitEvery === 0) pods.emit()
      await flush()
    }
  }

  it("passe en « streaming » dès qu'une mesure arrive", async () => {
    const pods = new FakeAirPods()
    let n = 0
    const link = new HeadphoneLink(() => n++, pods)
    link.start()
    await flush()
    assert.equal(link.status(Date.now()).state, "starting")
    await advance(1, pods, 1)
    assert.equal(link.status(Date.now()).state, "streaming")
    assert.ok(n >= 9)
    link.stop()
  })

  it("relance de moins en moins souvent quand rien n'arrive (8, 16, 32 puis 60 s)", async () => {
    const pods = new FakeAirPods()
    const link = new HeadphoneLink(() => {}, pods)
    link.start()
    await flush()
    assert.equal(pods.starts, 1)
    await advance(6)
    assert.equal(link.status(Date.now()).state, "noData")
    assert.equal(link.status(Date.now()).message, MSG_NO_DATA)
    await advance(3) // t = 9 s
    assert.equal(pods.starts, 2)
    await advance(16) // t = 25 s
    assert.equal(pods.starts, 3)
    await advance(32) // t = 57 s
    assert.equal(pods.starts, 4)
    await advance(60) // t = 117 s
    assert.equal(pods.starts, 5)
    assert.equal(pods.stops, 0, "pas d'arrêt/relance en boucle")
    link.stop()
  })

  it("explique une coupure et relance tout de suite à la reconnexion", async () => {
    const pods = new FakeAirPods()
    const link = new HeadphoneLink(() => {}, pods)
    link.start()
    await advance(1, pods, 1)
    pods.watcher?.(false)
    assert.equal(link.status(Date.now()).state, "disconnected")
    assert.equal(link.status(Date.now()).message, MSG_DISCONNECTED)
    const before = pods.starts
    pods.watcher?.(true)
    await flush()
    assert.equal(pods.starts, before + 1)
    await advance(1, pods, 1)
    assert.equal(link.status(Date.now()).state, "streaming")
    link.stop()
  })

  it("dit quand les AirPods ne sont pas connectés", async () => {
    const pods = new FakeAirPods()
    pods.isAvailable = false
    pods.failWith = "Headphone motion unavailable"
    const link = new HeadphoneLink(() => {}, pods)
    link.start()
    await flush()
    assert.equal(link.status(Date.now()).state, "notConnected")
    assert.equal(link.status(Date.now()).message, MSG_NOT_CONNECTED)
    link.stop()
  })

  it("ignore les mesures d'une ancienne demande", async () => {
    const pods = new FakeAirPods()
    let n = 0
    const link = new HeadphoneLink(() => n++, pods)
    link.start()
    await flush()
    const old = pods.handler!
    link.retryNow()
    await flush()
    old({ t: 0, rotationRate: [0, 0, 0], gravity: [0, 0, -1], userAcceleration: [0, 0, 0], sensor: "x" })
    assert.equal(n, 0)
    pods.emit()
    assert.equal(n, 1)
    link.stop()
  })
})
