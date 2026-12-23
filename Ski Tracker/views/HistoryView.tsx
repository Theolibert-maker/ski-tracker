import { Button, LabeledContent, List, NavigationStack, Section, Text, useEffect, useState } from "scripting"
import { fmtDateTime, fmtDeg, fmtDuration, fmtKm, fmtKmh } from "../core/format"
import { type SessionEntry, deleteSession, exportSession, listSessions } from "../services/recorder"

function SessionSection(props: { entry: SessionEntry; onExport: () => void; onDelete: () => void; disabled: boolean }) {
  const e = props.entry
  const s = e.summary
  return (
    <Section header={<Text>{s ? fmtDateTime(s.startedAt) : e.name}</Text>}>
      {s ? (
        <LabeledContent title={"Durée"} value={fmtDuration(s.durationS)} />
      ) : (
        <Text font={"footnote"} foregroundStyle={"secondaryLabel"}>Séance interrompue : données brutes seulement.</Text>
      )}
      {s ? <LabeledContent title={"Descentes · virages"} value={`${s.runCount} · ${s.turnCount}`} /> : null}
      {s ? <LabeledContent title={"Vitesse max"} value={fmtKmh(s.maxSpeedKmh)} /> : null}
      {s ? <LabeledContent title={"Carre max G / D"} value={`${fmtDeg(s.maxEdgeLeftTurnDeg)} / ${fmtDeg(s.maxEdgeRightTurnDeg)}`} /> : null}
      {s ? (
        <LabeledContent
          title={"Carre moyenne G / D"}
          value={`${fmtDeg(s.avgPeakEdgeLeftDeg)} / ${fmtDeg(s.avgPeakEdgeRightDeg)}`}
        />
      ) : null}
      {s ? <LabeledContent title={"Distance"} value={fmtKm(s.distanceKm)} /> : null}
      <Button title={"Exporter (.zip)"} systemImage={"square.and.arrow.up"} action={props.onExport} disabled={props.disabled} />
      <Button title={"Supprimer"} systemImage={"trash"} role={"destructive"} action={props.onDelete} disabled={props.disabled} />
    </Section>
  )
}

export function HistoryView(props: { onClose: () => void }) {
  const [entries, setEntries] = useState<SessionEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function reload() {
    try {
      setEntries(await listSessions())
      setError(null)
    } catch (e) {
      setEntries([])
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  async function doExport(entry: SessionEntry) {
    setBusy(true)
    try {
      await exportSession(entry)
    } catch (e) {
      await Dialog.alert({ title: "Export impossible", message: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  async function doDelete(entry: SessionEntry) {
    const ok = await Dialog.confirm({
      title: "Supprimer la séance ?",
      message: "Les données de cette séance seront effacées de l'iPhone. Impossible de revenir en arrière.",
      confirmLabel: "Supprimer",
      cancelLabel: "Annuler",
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteSession(entry)
      await reload()
    } catch (e) {
      await Dialog.alert({ title: "Suppression impossible", message: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <NavigationStack>
      <List
        navigationTitle={"Historique"}
        navigationBarTitleDisplayMode={"inline"}
        toolbar={{
          confirmationAction: <Button title={"OK"} action={props.onClose} />,
        }}
      >
        {entries == null ? <Text>Chargement…</Text> : null}
        {error ? <Text foregroundStyle={"systemRed"}>{error}</Text> : null}
        {entries != null && entries.length === 0 ? (
          <Section footer={<Text>{"Les séances sont aussi dans l'appli Fichiers : Sur mon iPhone > Scripting > Ski Tracker > sessions."}</Text>}>
            <Text>Aucune séance enregistrée.</Text>
          </Section>
        ) : null}
        {(entries ?? []).map(entry => (
          <SessionSection
            key={entry.name}
            entry={entry}
            disabled={busy}
            onExport={() => void doExport(entry)}
            onDelete={() => void doDelete(entry)}
          />
        ))}
      </List>
    </NavigationStack>
  )
}
