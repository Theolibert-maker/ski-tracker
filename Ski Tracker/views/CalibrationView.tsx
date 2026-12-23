import {
  Button,
  LabeledContent,
  List,
  NavigationStack,
  Section,
  Text,
  useEffect,
  useRef,
  useState,
} from "scripting"
import { computeCalibration, edgeAngleDeg } from "../core/calibration"
import { fmtDeg } from "../core/format"
import { DownTracker } from "../core/orientation"
import type { Calibration, Foot, MotionSample } from "../core/types"
import { type V3, add, norm, normalize, scale } from "../core/vec"
import { HeadphoneLink } from "../services/headphones"
import { scriptingHeadphones } from "../services/sensors"
import { loadCalibration, loadSettings, saveCalibration, saveSettings } from "../services/settings"

const CAPTURE_MS = 1500

function sleep(ms: number): Promise<void> {
  return new Promise<void>(resolve => setTimeout(resolve, ms))
}

function sensorLabel(s: string | null): string {
  if (s === "leftHeadphone") return "écouteur gauche"
  if (s === "rightHeadphone") return "écouteur droit"
  if (s === "default") return "écouteur (non précisé)"
  return "—"
}

type Measure = { down: V3; sensor: string }

/** Moyenne de la gravité sur la mesure, en vérifiant que l'écouteur est immobile. */
function measureStill(samples: MotionSample[]): { ok: true; measure: Measure } | { ok: false; reason: string } {
  if (samples.length < 10) {
    return {
      ok: false,
      reason:
        "Pas assez de données de l'écouteur. Vérifie que la détection automatique de l'oreille est coupée et que l'écouteur est sorti du boîtier.",
    }
  }
  let g: V3 = [0, 0, 0]
  let wSum = 0
  const mags: number[] = []
  for (const s of samples) {
    g = add(g, s.gravity)
    wSum += norm(s.rotationRate)
    mags.push(norm(add(s.gravity, s.userAcceleration)))
  }
  const meanW = wSum / samples.length
  const meanMag = mags.reduce((a, b) => a + b, 0) / mags.length
  const sd = Math.sqrt(mags.reduce((a, b) => a + (b - meanMag) * (b - meanMag), 0) / mags.length)
  if (meanW > 0.25 || sd > 0.06) {
    return { ok: false, reason: "Ça bouge trop pendant la mesure. Reste immobile 2 secondes et recommence." }
  }
  const down = normalize(scale(g, 1 / samples.length))
  if (!down) return { ok: false, reason: "Mesure vide. Recommence." }
  return { ok: true, measure: { down, sensor: samples[samples.length - 1].sensor } }
}

export function CalibrationView(props: { foot: Foot; onClose: () => void }) {
  const [foot, setFoot] = useState<Foot>(props.foot)
  const [rateText, setRateText] = useState("—")
  const [sensorText, setSensorText] = useState("—")
  const [angleText, setAngleText] = useState("—")
  const [message, setMessage] = useState("Choisis le pied, puis fais l'étape 1.")
  const [linkText, setLinkText] = useState("Connexion à l'écouteur…")
  const [flat, setFlat] = useState<Measure | null>(null)
  const [edge, setEdge] = useState<Measure | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<Calibration | null>(loadCalibration())

  const buffer = useRef<MotionSample[]>([])
  const lastSample = useRef<MotionSample | null>(null)
  const tracker = useRef<DownTracker>(new DownTracker())
  const calRef = useRef<Calibration | null>(loadCalibration())
  const angle = useRef<number | null>(null)
  const link = useRef<HeadphoneLink | null>(null)

  useEffect(() => {
    const l = new HeadphoneLink(s => {
      buffer.current.push(s)
      if (buffer.current.length > 300) buffer.current.shift()
      lastSample.current = s
      const d = tracker.current.update(s.t, s.rotationRate, add(s.gravity, s.userAcceleration), s.gravity)
      const cal = calRef.current
      angle.current = cal && d ? edgeAngleDeg(cal, d) : null
    }, scriptingHeadphones)
    link.current = l
    l.start()

    const timer = setInterval(() => {
      const st = l.status(Date.now())
      const b = buffer.current
      const last = lastSample.current
      if (st.state === "streaming" && b.length >= 2 && last) {
        const span = b[b.length - 1].t - b[0].t
        setRateText(span > 0 ? `${((b.length - 1) / span).toFixed(0)} mesures/s` : "—")
        setSensorText(sensorLabel(last.sensor))
        setLinkText("Écouteur prêt.")
      } else {
        setRateText(st.state === "starting" ? "connexion…" : "aucune mesure")
        setLinkText(st.message ?? "Connexion à l'écouteur…")
      }
      const a = angle.current
      setAngleText(a == null ? "—" : `${fmtDeg(Math.abs(a))} ${a >= 0 ? "intérieure" : "extérieure"}`)
    }, 250)

    return () => {
      clearInterval(timer)
      l.stop()
      link.current = null
    }
  }, [])

  async function capture(kind: "flat" | "edge") {
    if (busy) return
    setBusy(true)
    setMessage(kind === "flat" ? "Mesure skis à plat… ne bouge pas" : "Mesure sur la carre… ne bouge pas")
    try {
      buffer.current = []
      await sleep(CAPTURE_MS)
      const r = measureStill(buffer.current.slice())
      if (!r.ok) {
        setMessage(r.reason)
        return
      }
      if (kind === "flat") {
        setFlat(r.measure)
        setEdge(null)
        setMessage("Position à plat enregistrée. Passe à l'étape 2.")
        return
      }
      if (!flat) {
        setMessage("Fais d'abord l'étape 1 (skis à plat).")
        return
      }
      setEdge(r.measure)
      const res = computeCalibration(flat.down, r.measure.down, foot, r.measure.sensor, Date.now())
      if (!res.ok) {
        setMessage(res.reason)
        return
      }
      saveCalibration(res.calibration)
      saveSettings({ ...loadSettings(), foot })
      calRef.current = res.calibration
      tracker.current.reset()
      setSaved(res.calibration)
      setMessage(`Réglage enregistré (penché de ${res.calibration.tiltDeg.toFixed(0)}°). Penche la chaussure : l'angle en bas doit suivre.`)
    } finally {
      setBusy(false)
    }
  }

  function chooseFoot(f: Foot) {
    setFoot(f)
    setFlat(null)
    setEdge(null)
    setMessage(`Pied ${f === "right" ? "droit" : "gauche"}. Fais l'étape 1.`)
  }

  return (
    <NavigationStack>
      <List
        navigationTitle={"Réglage"}
        navigationBarTitleDisplayMode={"inline"}
        toolbar={{
          confirmationAction: <Button title={"OK"} action={props.onClose} />,
        }}
      >
        <Section header={<Text>Écouteur</Text>}>
          <LabeledContent title={"Données"} value={rateText} />
          <LabeledContent title={"Capteur"} value={sensorText} />
          <Text font={"footnote"} foregroundStyle={"secondaryLabel"}>
            {linkText}
          </Text>
          <Button title={"Relancer l'écouteur"} systemImage={"arrow.clockwise"} action={() => link.current?.retryNow()} />
        </Section>

        <Section>
          <Text>{message}</Text>
        </Section>

        <Section
          header={<Text>Pied qui porte l'écouteur</Text>}
          footer={<Text>Sert à savoir si tu es sur la carre intérieure ou extérieure.</Text>}
        >
          <Button
            title={foot === "left" ? "✓ Pied gauche" : "Pied gauche"}
            action={() => chooseFoot("left")}
            disabled={busy}
          />
          <Button
            title={foot === "right" ? "✓ Pied droit" : "Pied droit"}
            action={() => chooseFoot("right")}
            disabled={busy}
          />
        </Section>

        <Section
          header={<Text>Étape 1</Text>}
          footer={<Text>Chaussures aux pieds, debout sur un sol plat, skis (ou semelles) bien à plat. Ne bouge plus, puis appuie.</Text>}
        >
          <Button
            title={flat ? "✓ Skis à plat (refaire)" : "Mesurer skis à plat"}
            systemImage={"level"}
            action={() => void capture("flat")}
            disabled={busy}
          />
        </Section>

        <Section
          header={<Text>Étape 2</Text>}
          footer={<Text>Pousse le genou vers l'intérieur pour mettre la chaussure sur sa carre intérieure (15 à 30°). Tiens la position, puis appuie.</Text>}
        >
          <Button
            title={edge && saved ? "✓ Carre intérieure (refaire)" : "Mesurer sur la carre intérieure"}
            systemImage={"angle"}
            action={() => void capture("edge")}
            disabled={busy || flat == null}
          />
        </Section>

        <Section header={<Text>Vérification</Text>}>
          <LabeledContent title={"Réglage"} value={saved ? `fait, pied ${saved.foot === "right" ? "droit" : "gauche"}` : "pas encore fait"} />
          <LabeledContent title={"Angle de carre"} value={angleText} />
        </Section>
      </List>
    </NavigationStack>
  )
}
