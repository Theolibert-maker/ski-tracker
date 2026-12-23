import {
  Button,
  HStack,
  LabeledContent,
  List,
  Navigation,
  NavigationStack,
  Script,
  Section,
  Spacer,
  Text,
  Toggle,
  VStack,
  useEffect,
  useState,
} from "scripting"
import { fmtDeg, fmtDuration, fmtKm, fmtKmh, summaryLines } from "../core/format"
import type { Calibration, LiveState } from "../core/types"
import { headphonesAvailable } from "../services/sensors"
import { type SessionStatus, session } from "../services/session"
import { type Settings, loadCalibration, loadSettings, saveSettings } from "../services/settings"
import { CalibrationView } from "./CalibrationView"
import { HistoryView } from "./HistoryView"

function edgeText(v: number | null): string {
  if (v == null) return "—"
  return `${fmtDeg(Math.abs(v))} ${v >= 0 ? "int." : "ext."}`
}

function sensorLabel(s: string | null): string {
  if (s === "leftHeadphone") return "gauche"
  if (s === "rightHeadphone") return "droit"
  return "écouteur"
}

function headphoneText(st: SessionStatus): string {
  const live = st.live
  if (st.headphones === "streaming" && live) {
    const hz = live.sampleRateHz == null ? "" : ` · ${live.sampleRateHz.toFixed(0)} mesures/s`
    return `OK (${sensorLabel(live.sensor)})${hz}`
  }
  switch (st.headphones) {
    case "notConnected":
      return "non connectés"
    case "disconnected":
      return "écouteur coupé"
    case "noData":
      return "aucune mesure"
    case "error":
      return "erreur"
    default:
      return "connexion…"
  }
}

function gpsText(st: SessionStatus): string {
  if (st.gpsError) return "erreur"
  if (st.live?.gpsOk) return st.gpsMode === "always" ? "OK" : "OK (écran allumé seulement)"
  return "recherche…"
}

function LiveSection(props: { live: LiveState }) {
  const l = props.live
  const last = l.lastTurn
  return (
    <Section header={<Text>En direct</Text>}>
      <HStack>
        <VStack alignment={"leading"}>
          <Text font={"caption"} foregroundStyle={"secondaryLabel"}>Carre</Text>
          <Text font={48} fontWeight={"bold"} monospacedDigit>{edgeText(l.edgeDeg)}</Text>
        </VStack>
        <Spacer />
        <VStack alignment={"trailing"}>
          <Text font={"caption"} foregroundStyle={"secondaryLabel"}>Vitesse</Text>
          <Text font={36} fontWeight={"bold"} monospacedDigit>{fmtKmh(l.speedKmh)}</Text>
        </VStack>
      </HStack>
      <LabeledContent title={"Inclinaison du corps"} value={l.inclDeg == null ? "—" : fmtDeg(Math.abs(l.inclDeg))} />
      <LabeledContent
        title={"Dernier virage"}
        value={last ? `${last.direction} · ${fmtDeg(last.peakEdgeDeg)}${last.speedKmh == null ? "" : ` · ${fmtKmh(last.speedKmh)}`}` : "—"}
      />
    </Section>
  )
}

function StatsSection(props: { live: LiveState }) {
  const l = props.live
  return (
    <Section header={<Text>Séance</Text>}>
      <LabeledContent title={"Durée"} value={fmtDuration(l.elapsedS)} />
      <LabeledContent title={"Descentes"} value={String(l.runCount)} />
      <LabeledContent title={"Virages"} value={String(l.turnCount)} />
      <LabeledContent title={"Vitesse max"} value={fmtKmh(l.maxSpeedKmh)} />
      <LabeledContent title={"Carre max, virage gauche"} value={fmtDeg(l.maxEdgeLeftTurnDeg)} />
      <LabeledContent title={"Carre max, virage droit"} value={fmtDeg(l.maxEdgeRightTurnDeg)} />
      <LabeledContent title={"Inclinaison max"} value={fmtDeg(l.maxInclDeg)} />
      <LabeledContent title={"Distance"} value={fmtKm(l.distanceKm)} />
    </Section>
  )
}

export function HomeView() {
  const dismiss = Navigation.useDismiss()
  const [settings, setSettings] = useState<Settings>(loadSettings())
  const [calibration, setCalibration] = useState<Calibration | null>(loadCalibration())
  const [status, setStatus] = useState<SessionStatus>(session.status())
  const [busy, setBusy] = useState(false)
  const [calibrationOpen, setCalibrationOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setStatus(session.status()), 300)
    return () => clearInterval(timer)
  }, [])

  function update(patch: Partial<Settings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveSettings(next)
    session.applySettings(next)
  }

  function reloadStored() {
    setCalibration(loadCalibration())
    setSettings(loadSettings())
  }

  async function openCalibration() {
    if (!(await checkPro())) return
    setCalibrationOpen(true)
  }

  function closeCalibration() {
    setCalibrationOpen(false)
    reloadStored()
  }

  /** Les AirPods et le fonctionnement écran verrouillé demandent Scripting Pro. */
  async function checkPro(): Promise<boolean> {
    let pro = true
    try {
      pro = Script.hasFullAccess()
    } catch {
      pro = true
    }
    if (!pro) {
      await Dialog.alert({
        title: "Scripting Pro nécessaire",
        message:
          "L'accès aux capteurs des AirPods et le fonctionnement écran verrouillé font partie de Scripting Pro (achat dans l'appli Scripting, réglages). Sans Pro, seule la vitesse GPS écran allumé fonctionne.",
      })
    }
    return pro
  }

  async function startSession() {
    if (busy) return
    const pro = await checkPro()
    if (pro && !calibration) {
      const goCalibrate = await Dialog.confirm({
        title: "Réglage pas fait",
        message: "Sans réglage, l'appli enregistre la vitesse et les données brutes, mais pas l'angle de carre ni les virages.",
        confirmLabel: "Faire le réglage",
        cancelLabel: "Démarrer quand même",
      })
      if (goCalibrate) {
        setCalibrationOpen(true)
        return
      }
    }
    if (pro && !headphonesAvailable()) {
      await Dialog.alert({
        title: "AirPods pas détectés",
        message:
          "La séance démarre quand même (GPS). Connecte tes AirPods : l'appli récupère l'écouteur toute seule dès qu'il envoie des données.",
      })
    }
    setBusy(true)
    try {
      await session.start(settings, calibration)
      const st = session.status()
      setStatus(st)
      if (st.gpsMode === "whenInUse") {
        await Dialog.alert({
          title: "GPS écran verrouillé",
          message:
            "Pour garder la vitesse quand le téléphone est verrouillé : Réglages > Confidentialité et sécurité > Service de localisation > Scripting > Toujours.",
        })
      }
    } catch (e) {
      await Dialog.alert({ title: "Démarrage impossible", message: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  async function stopSession() {
    if (busy) return
    setBusy(true)
    try {
      const summary = await session.stop()
      setStatus(session.status())
      if (summary) {
        await Dialog.alert({ title: "Séance enregistrée", message: summaryLines(summary).join("\n") })
      }
    } finally {
      setBusy(false)
    }
  }

  async function close() {
    if (session.isRunning) {
      const ok = await Dialog.confirm({
        title: "Séance en cours",
        message: "Arrêter et enregistrer la séance avant de fermer ?",
        confirmLabel: "Arrêter et fermer",
        cancelLabel: "Annuler",
      })
      if (!ok) return
      await stopSession()
    }
    dismiss()
  }

  const running = status.running
  const live = status.live

  return (
    <NavigationStack>
      <List
        navigationTitle={"Ski Tracker"}
        navigationBarTitleDisplayMode={"inline"}
        toolbar={{
          cancellationAction: <Button title={"Fermer"} action={() => void close()} />,
          primaryAction: <Button title={"Historique"} systemImage={"clock"} action={() => setHistoryOpen(true)} disabled={running} />,
        }}
        sheet={[
          {
            isPresented: calibrationOpen,
            onChanged: open => {
              setCalibrationOpen(open)
              if (!open) reloadStored()
            },
            content: calibrationOpen ? <CalibrationView foot={settings.foot} onClose={closeCalibration} /> : <VStack />,
          },
          {
            isPresented: historyOpen,
            onChanged: setHistoryOpen,
            content: historyOpen ? <HistoryView onClose={() => setHistoryOpen(false)} /> : <VStack />,
          },
        ]}
      >
        <Section>
          {running ? (
            <Button title={busy ? "Arrêt…" : "Arrêter la séance"} systemImage={"stop.fill"} role={"destructive"} action={() => void stopSession()} disabled={busy} />
          ) : (
            <Button title={busy ? "Démarrage…" : "Démarrer la séance"} systemImage={"play.fill"} action={() => void startSession()} disabled={busy} />
          )}
        </Section>

        {running && live ? <LiveSection live={live} /> : null}
        {running && live ? <StatsSection live={live} /> : null}

        {running ? (
          <Section
            header={<Text>État</Text>}
            footer={
              <Text>
                {status.writeError
                  ? "Attention : l'enregistrement sur l'iPhone a échoué (stockage plein ?)."
                  : "Tu peux verrouiller le téléphone et le mettre en poche."}
              </Text>
            }
          >
            <LabeledContent title={"AirPods"} value={headphoneText(status)} />
            <LabeledContent title={"GPS"} value={gpsText(status)} />
            <LabeledContent title={"Arrière-plan"} value={status.background ? "OK" : "refusé : garde l'écran allumé"} />
            {status.headphoneMessage ? (
              <Text font={"footnote"} foregroundStyle={"secondaryLabel"}>{status.headphoneMessage}</Text>
            ) : null}
            {status.headphones !== "streaming" ? (
              <Button title={"Relancer l'écouteur"} systemImage={"arrow.clockwise"} action={() => session.retryHeadphones()} />
            ) : null}
            {status.gpsError ? (
              <Text font={"footnote"} foregroundStyle={"secondaryLabel"}>{`GPS : ${status.gpsError}`}</Text>
            ) : null}
          </Section>
        ) : (
          <Section
            header={<Text>Avant de partir</Text>}
            footer={<Text>{"À faire une fois : coupe « Détection automatique de l'oreille » (Réglages > Bluetooth > (i) à côté des AirPods). Sors un seul écouteur, fixe-le sur le haut de la chaussure, laisse l'autre dans le boîtier fermé."}</Text>}
          >
            <Button
              title={calibration ? `Refaire le réglage (pied ${calibration.foot === "right" ? "droit" : "gauche"})` : "Faire le réglage"}
              systemImage={"scope"}
              action={() => void openCalibration()}
              disabled={busy}
            />
          </Section>
        )}

        <Section header={<Text>Options</Text>}>
          <Toggle title={"Annoncer le résumé de chaque descente"} value={settings.voiceRuns} onChanged={v => update({ voiceRuns: v })} />
          <Toggle title={"Annoncer l'angle après chaque virage"} value={settings.voiceTurns} onChanged={v => update({ voiceTurns: v })} />
          <Toggle
            title={"Garder l'écran allumé pendant la séance"}
            value={settings.keepScreenOn}
            onChanged={v => update({ keepScreenOn: v })}
          />
        </Section>
      </List>
    </NavigationStack>
  )
}
