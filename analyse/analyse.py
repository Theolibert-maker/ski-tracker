#!/usr/bin/env python3
"""
Analyse d'une séance Ski Tracker sur PC.

Usage :
    python analyse.py <dossier de séance ou fichier .zip exporté>

Crée un rapport HTML (graphiques, descentes, virages) à côté de la séance et
l'ouvre dans le navigateur. Aucune installation nécessaire : Python 3.8+ suffit.
"""

from __future__ import annotations

import csv
import html
import json
import math
import sys
import tempfile
import webbrowser
import zipfile
from datetime import datetime
from pathlib import Path

# --------------------------------------------------------------------------- lecture


def find_session_dir(root: Path) -> Path:
    """Le dossier qui contient meta.json ou des fichiers motion_*.csv."""
    if (root / "meta.json").exists() or any(root.glob("motion_*.csv")):
        return root
    for p in sorted(root.rglob("meta.json")):
        return p.parent
    for p in sorted(root.rglob("motion_*.csv")):
        return p.parent
    raise SystemExit(f"Aucune séance Ski Tracker trouvée dans {root}")


def read_csv_files(files: list[Path]) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    for f in files:
        with f.open(newline="", encoding="utf-8") as fh:
            rows.extend(csv.DictReader(fh))
    return rows


def num(v: str | None) -> float | None:
    if v is None or v == "":
        return None
    try:
        x = float(v)
    except ValueError:
        return None
    return x if math.isfinite(x) else None


class Session:
    def __init__(self, folder: Path):
        self.folder = folder
        self.meta = self._json("meta.json") or {}
        self.summary = self._json("summary.json")
        self.motion = read_csv_files(sorted(folder.glob("motion_*.csv")))
        self.gps = read_csv_files(sorted(folder.glob("gps_*.csv")))
        turns_file = folder / "turns.csv"
        self.turns = read_csv_files([turns_file]) if turns_file.exists() else []
        if not self.motion and not self.gps:
            raise SystemExit("La séance ne contient aucune donnée (motion_*.csv / gps_*.csv).")
        self.motion.sort(key=lambda r: num(r.get("wall_ms")) or 0)
        self.gps.sort(key=lambda r: num(r.get("wall_ms")) or 0)
        starts = [num(self.meta.get("startedAt")) if isinstance(self.meta.get("startedAt"), (int, float)) else None]
        if self.motion:
            starts.append(num(self.motion[0]["wall_ms"]))
        if self.gps:
            starts.append(num(self.gps[0]["wall_ms"]))
        self.t0 = min(s for s in starts if s is not None)

    def _json(self, name: str):
        p = self.folder / name
        if not p.exists():
            return None
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def minutes(self, wall_ms: float) -> float:
        return (wall_ms - self.t0) / 60000.0


# --------------------------------------------------------------------------- calculs


def series(rows: list[dict[str, str]], key: str, session: Session) -> list[tuple[float, float]]:
    out = []
    for r in rows:
        t = num(r.get("wall_ms"))
        v = num(r.get(key))
        if t is not None and v is not None:
            out.append((session.minutes(t), v))
    return out


def quality(session: Session) -> dict[str, object]:
    ts = [num(r.get("t")) for r in session.motion]
    ts = [t for t in ts if t is not None]
    gaps = 0
    gap_total = 0.0
    for a, b in zip(ts, ts[1:]):
        if b - a > 0.5:
            gaps += 1
            gap_total += b - a
    rate = None
    if len(ts) > 1 and ts[-1] > ts[0]:
        rate = (len(ts) - 1) / (ts[-1] - ts[0] - gap_total) if ts[-1] - ts[0] - gap_total > 0 else None
    sensors = sorted({r.get("sensor", "") for r in session.motion if r.get("sensor")})
    return {"samples": len(ts), "rate": rate, "gaps": gaps, "gap_s": gap_total, "sensors": sensors, "gps": len(session.gps)}


def decimate(points: list[tuple[float, float]], buckets: int = 1500) -> list[tuple[float, float]]:
    """Réduit le nombre de points en gardant les minimums et maximums (les pics restent visibles)."""
    if len(points) <= buckets * 2:
        return points
    lo, hi = points[0][0], points[-1][0]
    width = (hi - lo) / buckets or 1
    out: list[tuple[float, float]] = []
    bucket: list[tuple[float, float]] = []
    current = 0
    for p in points:
        b = min(buckets - 1, int((p[0] - lo) / width))
        if b != current and bucket:
            out.extend(sorted([min(bucket, key=lambda q: q[1]), max(bucket, key=lambda q: q[1])], key=lambda q: q[0]))
            bucket = []
        current = b
        bucket.append(p)
    if bucket:
        out.extend(sorted([min(bucket, key=lambda q: q[1]), max(bucket, key=lambda q: q[1])], key=lambda q: q[0]))
    return out


# --------------------------------------------------------------------------- SVG

W, H = 960, 300
ML, MR, MT, MB = 56, 16, 16, 40
BLUE, RED, GREY, LIGHT = "#1f6feb", "#d1242f", "#8c959f", "#d0d7de"


def nice_ticks(lo: float, hi: float, n: int = 6) -> list[float]:
    if hi <= lo:
        hi = lo + 1
    raw = (hi - lo) / n
    mag = 10 ** math.floor(math.log10(raw))
    step = min((m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw), default=raw)
    start = math.ceil(lo / step) * step
    ticks = []
    v = start
    while v <= hi + 1e-9:
        ticks.append(round(v, 10))
        v += step
    return ticks


def line_chart(lines: list[tuple[list[tuple[float, float]], str, float]], y_label: str, x_label: str = "minutes",
               dots: list[tuple[float, float, str]] | None = None, y_range: tuple[float, float] | None = None) -> str:
    pts = [p for pl, _, _ in lines for p in pl] + [(d[0], d[1]) for d in (dots or [])]
    if not pts:
        return "<p><em>Pas de données.</em></p>"
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    if y_range:
        y0, y1 = y_range
    else:
        y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
        pad = (y1 - y0) * 0.05 or 1
        y0, y1 = y0 - pad, y1 + pad
    if x1 <= x0:
        x1 = x0 + 1
    pw, ph = W - ML - MR, H - MT - MB

    def sx(x: float) -> float:
        return ML + (x - x0) / (x1 - x0) * pw

    def sy(y: float) -> float:
        return MT + (1 - (y - y0) / (y1 - y0)) * ph

    parts = [f'<svg viewBox="0 0 {W} {H}" class="chart" role="img">']
    for t in nice_ticks(y0, y1):
        parts.append(f'<line x1="{ML}" x2="{W - MR}" y1="{sy(t):.1f}" y2="{sy(t):.1f}" stroke="{LIGHT}" stroke-width="1"/>')
        parts.append(f'<text x="{ML - 6}" y="{sy(t) + 4:.1f}" text-anchor="end">{t:g}</text>')
    for t in nice_ticks(x0, x1, 8):
        parts.append(f'<line x1="{sx(t):.1f}" x2="{sx(t):.1f}" y1="{MT}" y2="{H - MB}" stroke="{LIGHT}" stroke-width="1" stroke-dasharray="2,4"/>')
        parts.append(f'<text x="{sx(t):.1f}" y="{H - MB + 16}" text-anchor="middle">{t:g}</text>')
    if y0 < 0 < y1:
        parts.append(f'<line x1="{ML}" x2="{W - MR}" y1="{sy(0):.1f}" y2="{sy(0):.1f}" stroke="{GREY}" stroke-width="1"/>')
    for pl, color, width in lines:
        if not pl:
            continue
        # coupe la ligne quand il manque des données (plus de 10 s)
        seg: list[str] = []
        prev = None
        for x, y in pl:
            if prev is not None and x - prev > 10 / 60:
                if len(seg) > 1:
                    parts.append(f'<polyline fill="none" stroke="{color}" stroke-width="{width}" points="{" ".join(seg)}"/>')
                seg = []
            seg.append(f"{sx(x):.1f},{sy(max(y0, min(y1, y))):.1f}")
            prev = x
        if len(seg) > 1:
            parts.append(f'<polyline fill="none" stroke="{color}" stroke-width="{width}" points="{" ".join(seg)}"/>')
    for x, y, color in dots or []:
        parts.append(f'<circle cx="{sx(x):.1f}" cy="{sy(max(y0, min(y1, y))):.1f}" r="3" fill="{color}"/>')
    parts.append(f'<text x="{ML + pw / 2:.0f}" y="{H - 6}" text-anchor="middle" class="axis">{html.escape(x_label)}</text>')
    parts.append(f'<text x="14" y="{MT + ph / 2:.0f}" text-anchor="middle" class="axis" transform="rotate(-90 14 {MT + ph / 2:.0f})">{html.escape(y_label)}</text>')
    parts.append("</svg>")
    return "".join(parts)


def histogram(groups: list[tuple[list[float], str, str]], bin_deg: float = 5) -> str:
    values = [v for vs, _, _ in groups for v in vs]
    if not values:
        return "<p><em>Aucun virage.</em></p>"
    top = max(60.0, math.ceil(max(values) / bin_deg) * bin_deg)
    bins = int(top / bin_deg)
    counts = []
    for vs, _, _ in groups:
        c = [0] * bins
        for v in vs:
            c[min(bins - 1, int(v / bin_deg))] += 1
        counts.append(c)
    cmax = max(max(c) for c in counts) or 1
    pw, ph = W - ML - MR, H - MT - MB
    bw = pw / bins
    parts = [f'<svg viewBox="0 0 {W} {H}" class="chart" role="img">']
    for t in nice_ticks(0, cmax, 5):
        y = MT + (1 - t / cmax) * ph
        parts.append(f'<line x1="{ML}" x2="{W - MR}" y1="{y:.1f}" y2="{y:.1f}" stroke="{LIGHT}"/>')
        parts.append(f'<text x="{ML - 6}" y="{y + 4:.1f}" text-anchor="end">{t:g}</text>')
    gw = bw * 0.8 / len(groups)
    for gi, (c, (_, color, _)) in enumerate(zip(counts, groups)):
        for b, k in enumerate(c):
            if k == 0:
                continue
            h = k / cmax * ph
            x = ML + b * bw + bw * 0.1 + gi * gw
            parts.append(f'<rect x="{x:.1f}" y="{MT + ph - h:.1f}" width="{gw:.1f}" height="{h:.1f}" fill="{color}"/>')
    for b in range(0, bins + 1, 2):
        x = ML + b * bw
        parts.append(f'<text x="{x:.1f}" y="{H - MB + 16}" text-anchor="middle">{b * bin_deg:g}°</text>')
    parts.append(f'<text x="{ML + pw / 2:.0f}" y="{H - 6}" text-anchor="middle" class="axis">angle de carre maximal du virage</text>')
    parts.append("</svg>")
    return "".join(parts)


def track_map(session: Session) -> str:
    pts = []
    for r in session.gps:
        lat, lon, v = num(r.get("lat")), num(r.get("lon")), num(r.get("speed_ms"))
        if lat is not None and lon is not None:
            pts.append((lat, lon, v))
    if len(pts) < 2:
        return "<p><em>Pas assez de points GPS.</em></p>"
    lat0 = sum(p[0] for p in pts) / len(pts)
    k = math.cos(math.radians(lat0))
    xy = [((p[1]) * k * 111320, p[0] * 110540, p[2]) for p in pts]
    xs, ys = [p[0] for p in xy], [p[1] for p in xy]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    span = max(x1 - x0, y1 - y0, 1)
    size = 560
    m = 20

    def sx(x: float) -> float:
        return m + (x - x0) / span * (size - 2 * m)

    def sy(y: float) -> float:
        return size - m - (y - y0) / span * (size - 2 * m)

    vmax = max((p[2] for p in xy if p[2] is not None), default=1) or 1
    parts = [f'<svg viewBox="0 0 {size} {size}" class="map" role="img">']
    for a, b in zip(xy, xy[1:]):
        v = a[2] if a[2] is not None else 0
        f = max(0.0, min(1.0, v / vmax))
        color = f"rgb({int(40 + 200 * f)},{int(110 - 70 * f)},{int(235 - 190 * f)})"
        parts.append(f'<line x1="{sx(a[0]):.1f}" y1="{sy(a[1]):.1f}" x2="{sx(b[0]):.1f}" y2="{sy(b[1]):.1f}" stroke="{color}" stroke-width="3" stroke-linecap="round"/>')
    scale_m = nice_ticks(0, span / 3, 1)[-1] or 100
    sl = scale_m / span * (size - 2 * m)
    parts.append(f'<line x1="{m}" y1="{size - 8}" x2="{m + sl:.1f}" y2="{size - 8}" stroke="#333" stroke-width="2"/>')
    parts.append(f'<text x="{m + sl + 6:.1f}" y="{size - 4}">{scale_m:g} m</text>')
    parts.append("</svg>")
    return "".join(parts)


# --------------------------------------------------------------------------- rapport


def fmt(v, digits=0, unit=""):
    if v is None:
        return "—"
    try:
        return f"{float(v):.{digits}f}{unit}"
    except (TypeError, ValueError):
        return "—"


def clock(ms) -> str:
    try:
        return datetime.fromtimestamp(float(ms) / 1000).strftime("%H:%M:%S")
    except (TypeError, ValueError, OSError):
        return "—"


def build_report(session: Session) -> str:
    s = session.summary or {}
    q = quality(session)
    foot = {"right": "droit", "left": "gauche"}.get(str(s.get("foot") or (session.meta.get("calibration") or {}).get("foot")), "—")
    start = datetime.fromtimestamp(session.t0 / 1000)

    edge = decimate(series(session.motion, "edge_deg", session))
    edge_apple = decimate(series(session.motion, "edge_apple_deg", session))
    incl = decimate(series(session.motion, "incl_deg", session))
    speed = [(x, y * 3.6) for x, y in series(session.gps, "speed_ms", session)]

    left = [num(t.get("peak_edge_deg")) for t in session.turns if t.get("direction") == "gauche"]
    right = [num(t.get("peak_edge_deg")) for t in session.turns if t.get("direction") == "droite"]
    left = [v for v in left if v is not None]
    right = [v for v in right if v is not None]
    dots = []
    for t in session.turns:
        at, peak = num(t.get("at_ms")), num(t.get("peak_edge_deg"))
        if at is None or peak is None:
            continue
        inside = t.get("edge") == "intérieure"
        dots.append((session.minutes(at), peak if inside else -peak, BLUE if t.get("direction") == "gauche" else RED))

    def row(label, value):
        return f"<tr><th>{html.escape(label)}</th><td>{html.escape(value)}</td></tr>"

    summary_rows = "".join([
        row("Début", start.strftime("%d/%m/%Y %H:%M")),
        row("Durée", fmt((s.get("durationS") or 0) / 60, 0, " min") if s else "—"),
        row("Pied équipé", foot),
        row("Descentes", str(s.get("runCount", "—"))),
        row("Virages", str(s.get("turnCount", len(session.turns)))),
        row("Vitesse max", fmt(s.get("maxSpeedKmh"), 1, " km/h")),
        row("Distance", fmt(s.get("distanceKm"), 2, " km")),
        row("Carre max, virage gauche", fmt(s.get("maxEdgeLeftTurnDeg"), 1, "°")),
        row("Carre max, virage droit", fmt(s.get("maxEdgeRightTurnDeg"), 1, "°")),
        row("Carre moyenne, virage gauche", fmt(s.get("avgPeakEdgeLeftDeg"), 1, "°")),
        row("Carre moyenne, virage droit", fmt(s.get("avgPeakEdgeRightDeg"), 1, "°")),
        row("Inclinaison du corps max", fmt(s.get("maxInclDeg"), 1, "°")),
    ])
    rate = q["rate"]
    quality_rows = "".join([
        row("Mesures de l'écouteur", f"{q['samples']} ({fmt(rate, 1, ' par seconde')})"),
        row("Coupures de l'écouteur", f"{q['gaps']} ({fmt(q['gap_s'], 1, ' s')} au total)"),
        row("Écouteur utilisé", ", ".join(q["sensors"]) or "—"),
        row("Points GPS", str(q["gps"])),
    ])

    runs = s.get("runs") or []
    runs_html = "<p><em>Aucune descente détectée (il faut au moins 3 virages).</em></p>"
    if runs:
        lines = []
        for r in runs:
            dur = ((r.get("endMs") or 0) - (r.get("startMs") or 0)) / 1000
            lines.append(
                "<tr>" + "".join(f"<td>{html.escape(c)}</td>" for c in [
                    str(r.get("index")), clock(r.get("startMs")), f"{dur / 60:.1f} min", str(r.get("turns")),
                    fmt(r.get("maxSpeedKmh"), 1, " km/h"), fmt(r.get("maxEdgeDeg"), 1, "°"), fmt(r.get("distanceM"), 0, " m"),
                ]) + "</tr>"
            )
        runs_html = ("<table class='grid'><tr><th>#</th><th>Départ</th><th>Durée</th><th>Virages</th><th>Vitesse max</th>"
                     "<th>Carre max</th><th>Distance</th></tr>" + "".join(lines) + "</table>")

    best = sorted(session.turns, key=lambda t: num(t.get("peak_edge_deg")) or 0, reverse=True)[:10]
    best_html = "<p><em>Aucun virage.</em></p>"
    if best:
        best_html = ("<table class='grid'><tr><th>Heure</th><th>Sens</th><th>Carre</th><th>Angle max</th><th>Inclinaison</th>"
                     "<th>Vitesse</th><th>Charge</th></tr>" + "".join(
                         "<tr>" + "".join(f"<td>{html.escape(c)}</td>" for c in [
                             clock(t.get("at_ms")), t.get("direction", ""), t.get("edge", ""), fmt(num(t.get("peak_edge_deg")), 1, "°"),
                             fmt(num(t.get("peak_incl_deg")), 1, "°"), fmt(num(t.get("speed_kmh")), 0, " km/h"), fmt(num(t.get("max_g")), 2, " g"),
                         ]) + "</tr>" for t in best) + "</table>")

    edge_chart = line_chart(
        [(edge_apple, LIGHT, 1.0), (edge, "#24292f", 1.2)],
        "carre (°), + = intérieure",
        dots=dots,
    )
    speed_chart = line_chart([(speed, BLUE, 1.6)], "vitesse (km/h)")
    incl_chart = line_chart([(incl, "#8250df", 1.2)], "inclinaison (°), + = gauche")
    hist = histogram([(left, BLUE, "gauche"), (right, RED, "droite")])

    return f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ski Tracker — {start.strftime('%d/%m/%Y %H:%M')}</title>
<style>
body {{ font-family: -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif; margin: 24px auto; max-width: 1000px; color: #1f2328; padding: 0 12px; }}
h1 {{ font-size: 26px; margin-bottom: 4px; }} h2 {{ font-size: 19px; margin-top: 34px; border-bottom: 1px solid #d0d7de; padding-bottom: 4px; }}
.sub {{ color: #57606a; margin-top: 0; }}
table {{ border-collapse: collapse; }} th, td {{ text-align: left; padding: 4px 12px 4px 0; }}
table.grid th, table.grid td {{ border-bottom: 1px solid #eaeef2; padding: 5px 14px 5px 0; }}
.cols {{ display: flex; gap: 48px; flex-wrap: wrap; }}
svg.chart {{ width: 100%; height: auto; }} svg.map {{ width: 100%; max-width: 560px; height: auto; border: 1px solid #eaeef2; }}
svg text {{ font-size: 12px; fill: #57606a; }} svg text.axis {{ font-size: 13px; fill: #1f2328; }}
.legend span {{ display: inline-block; margin-right: 16px; }} .sw {{ display: inline-block; width: 12px; height: 12px; margin-right: 5px; vertical-align: -1px; }}
.note {{ color: #57606a; font-size: 14px; }}
</style></head><body>
<h1>Séance de ski du {start.strftime('%d/%m/%Y')}</h1>
<p class="sub">Théo Libert · Ski Tracker · {html.escape(session.folder.name)}{' · données simulées' if session.meta.get('simulated') else ''}</p>
<div class="cols"><div><h2>Résumé</h2><table>{summary_rows}</table></div>
<div><h2>Qualité des données</h2><table>{quality_rows}</table></div></div>
<h2>Angle de carre</h2>
<p class="legend"><span><span class="sw" style="background:#24292f"></span>angle calculé</span>
<span><span class="sw" style="background:{LIGHT}"></span>gravité d'Apple (comparaison)</span>
<span><span class="sw" style="background:{BLUE}"></span>sommet d'un virage à gauche</span>
<span><span class="sw" style="background:{RED}"></span>sommet d'un virage à droite</span></p>
{edge_chart}
<p class="note">L'angle est mesuré par rapport à la verticale. Si la courbe grise s'écarte beaucoup de la noire en virage,
c'est que la gravité estimée par Apple se laisse tromper par la force centrifuge.</p>
<h2>Vitesse</h2>{speed_chart}
<h2>Inclinaison du corps</h2>{incl_chart}
<p class="note">Calculée avec la physique du virage : tan(angle) = vitesse × rotation / g.</p>
<h2>Répartition des virages</h2>
<p class="legend"><span><span class="sw" style="background:{BLUE}"></span>virages à gauche ({len(left)})</span>
<span><span class="sw" style="background:{RED}"></span>virages à droite ({len(right)})</span></p>
{hist}
<h2>Descentes</h2>{runs_html}
<h2>Les 10 virages les plus penchés</h2>{best_html}
<h2>Trace GPS</h2>{track_map(session)}
<p class="note">Couleur : bleu = lent, rouge = rapide.</p>
</body></html>"""


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 1
    src = Path(argv[1]).expanduser().resolve()
    if not src.exists():
        print(f"Introuvable : {src}")
        return 1
    tmp = None
    if src.is_file() and src.suffix.lower() == ".zip":
        tmp = tempfile.TemporaryDirectory()
        with zipfile.ZipFile(src) as z:
            for member in z.namelist():
                target = (Path(tmp.name) / member).resolve()
                if not str(target).startswith(str(Path(tmp.name).resolve())):
                    raise SystemExit("Archive invalide.")
            z.extractall(tmp.name)
        folder = find_session_dir(Path(tmp.name))
        out = src.with_suffix(".html")
    else:
        folder = find_session_dir(src)
        out = folder / "rapport.html"
    session = Session(folder)
    report = build_report(session)
    out.write_text(report, encoding="utf-8")
    print(f"Rapport créé : {out}")
    if "--pas-de-navigateur" not in argv:
        webbrowser.open(out.as_uri())
    if tmp:
        tmp.cleanup()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
