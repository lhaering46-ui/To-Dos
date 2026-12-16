// Filtern und Sortieren der To-do-Liste. Ohne Browser, darum mit `node --test` prüfbar (logik.test.js).
const WICHTIG_RANG = { hoch: 0, normal: 1, niedrig: 2 };

// f = {grundstueck: id, wichtigkeit, suche}; leer = nicht filtern. Suche in Titel und Beschreibung, ohne Groß/Klein.
function todosFiltern(liste, f = {}) {
  const s = (f.suche || '').trim().toLowerCase();
  return liste.filter(t => (!f.grundstueck || t.grundstueck_id === f.grundstueck) && (!f.wichtigkeit || t.wichtigkeit === f.wichtigkeit)
    && (!s || t.titel.toLowerCase().includes(s) || (t.beschreibung || '').toLowerCase().includes(s)));
}

// Offene To-dos: früher fällig zuerst, ohne Datum zuletzt, dann wichtigere, dann nach Titel. Ändert die Liste nicht.
function offeneSortieren(liste) {
  return [...liste].sort((a, b) => (a.faellig_am || '9999').localeCompare(b.faellig_am || '9999')
    || WICHTIG_RANG[a.wichtigkeit] - WICHTIG_RANG[b.wichtigkeit] || a.titel.localeCompare(b.titel, 'de'));
}

// Archiv: zuletzt erledigt zuerst (erledigt_am ist ein ISO-Text).
const archivSortieren = liste => [...liste].sort((a, b) => b.erledigt_am.localeCompare(a.erledigt_am));

// ---------- Grundriss-Editor (S6): reines Rechnen, Maße in Metern, y wächst nach unten ----------
// Eine Wand ist [x1, y1, x2, y2]. Alles hier ändert seine Eingaben nie, sondern liefert neue Werte.
const GR_GLEICH = 0.005; // Punkte näher als 0,5 cm gelten als derselbe Punkt

// Auf Zentimeter runden ("+ 0" macht aus -0 eine 0).
const cmRunden = x => Math.round(x * 100) / 100 + 0;

function wandLaenge(w) { return Math.hypot(w[2] - w[0], w[3] - w[1]); }

const gleicherPunkt = (a, b) => Math.abs(a[0] - b[0]) < GR_GLEICH && Math.abs(a[1] - b[1]) < GR_GLEICH;

// "4,35 m": deutsches Komma, höchstens 2 Nachkommastellen, keine überflüssigen Nullen.
function laengeText(m) { return String(cmRunden(m)).replace('.', ',') + ' m'; }

// Eingabe wie "4,35" oder "4.35" in Meter; null bei leer, keiner Zahl, < 1 cm oder > 200 m.
function laengeLesen(text) {
  const t = String(text ?? '').trim();
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(t)) return null;
  const m = Number(t.replace(',', '.'));
  return m >= 0.01 && m <= 200 ? m : null;
}

// Wände aus einem Plan lesen: kaputte Einträge (kein Array, Zahlen fehlen, NaN, Länge 0) fallen weg.
function planWaendeLesen(plan) {
  const liste = plan && typeof plan === 'object' && Array.isArray(plan.waende) ? plan.waende : [];
  const aus = [];
  for (const w of liste) {
    if (!Array.isArray(w) || w.length < 4 || !w.slice(0, 4).every(z => typeof z === 'number' && Number.isFinite(z))) continue;
    const r = w.slice(0, 4).map(cmRunden);
    if (wandLaenge(r) >= 0.01) aus.push(r);
  }
  return aus;
}

// Kopie des Plans mit ersetztem "waende"; alle anderen Schlüssel (später Türen, Fenster ...) bleiben erhalten.
function planMitWaenden(plan, waende) {
  const basis = plan && typeof plan === 'object' && !Array.isArray(plan) ? plan : {};
  return { ...basis, waende: waende.map(w => w.map(cmRunden)) };
}

// Alle Endpunkte (außer `ignoriere`) als [x, y].
function wandEndpunkte(waende, ignoriere = null) {
  const p = [];
  for (const w of waende) for (const e of [[w[0], w[1]], [w[2], w[3]]]) if (!ignoriere || !gleicherPunkt(e, ignoriere)) p.push(e);
  return p;
}

// Einrasten eines Punkts: erst auf den nächsten Wand-Endpunkt (Fangradius optionen.fangPx, Standard 14 Bildschirm-Pixel),
// sonst aufs Raster (optionen.raster, Standard 0,1 m; 0 = kein Raster). optionen.ignoriere = Punkt, der nicht zählt.
// Ergebnis {x, y, art: 'punkt' | 'raster' | 'frei'}.
function punktEinrasten(punkt, wandListe, pixelProMeter, optionen = {}) {
  const { fangPx = 14, raster = 0.1, ignoriere = null } = optionen;
  const radius = fangPx / pixelProMeter;
  let best = null, bestD = radius;
  for (const e of wandEndpunkte(wandListe, ignoriere)) {
    const d = Math.hypot(e[0] - punkt[0], e[1] - punkt[1]);
    if (d <= bestD) { best = e; bestD = d; }
  }
  if (best) return { x: best[0], y: best[1], art: 'punkt' };
  if (!(raster > 0)) return { x: cmRunden(punkt[0]), y: cmRunden(punkt[1]), art: 'frei' };
  return { x: cmRunden(Math.round(punkt[0] / raster) * raster), y: cmRunden(Math.round(punkt[1] / raster) * raster), art: 'raster' };
}

// Richtung von start nach ende auf Vielfache von 45° einrasten, wenn sie höchstens toleranzGrad (4°) daneben liegt.
// Die Länge bleibt, auf das Raster gerundet. Ergebnis {x, y, eingerastet}.
function richtungEinrasten(start, ende, optionen = {}) {
  const { toleranzGrad = 4, raster = 0.1 } = optionen;
  const dx = ende[0] - start[0], dy = ende[1] - start[1], len = Math.hypot(dx, dy);
  if (len < 1e-9) return { x: ende[0], y: ende[1], eingerastet: false };
  const grad = Math.atan2(dy, dx) * 180 / Math.PI;
  const ziel = Math.round(grad / 45) * 45;
  if (Math.abs(grad - ziel) > toleranzGrad) return { x: ende[0], y: ende[1], eingerastet: false };
  const l = raster > 0 ? Math.max(raster, Math.round(len / raster) * raster) : len, rad = ziel * Math.PI / 180;
  return { x: cmRunden(start[0] + l * Math.cos(rad)), y: cmRunden(start[1] + l * Math.sin(rad)), eingerastet: true };
}

// Ganzer Ablauf für einen neuen oder gezogenen Endpunkt (anker = der andere Endpunkt der Wand, oder null):
// 1. Wand-Endpunkt, 2. Richtung 0/45/90°, 3. Raster. optionen.freieRichtung (Alt-Taste) schaltet 2. aus.
function endpunktEinrasten(anker, roh, wandListe, pixelProMeter, optionen = {}) {
  const e = punktEinrasten(roh, wandListe, pixelProMeter, optionen);
  if (e.art === 'punkt' || !anker || optionen.freieRichtung) return e;
  const r = richtungEinrasten(anker, roh, optionen);
  return r.eingerastet ? { x: r.x, y: r.y, art: 'richtung' } : e;
}

// Länge einer Wand ändern: der zweite Endpunkt wandert in Wandrichtung, andere Endpunkte, die genau dort lagen, wandern mit.
// Gibt null zurück bei ungültigem Index oder ungültiger Länge (dann bleibt alles wie es ist).
function laengeAendern(waende, index, laenge) {
  const w = waende[index];
  if (!w || typeof laenge !== 'number' || !(laenge >= 0.01 && laenge <= 200)) return null;
  const l = wandLaenge(w);
  if (l < 0.01) return null;
  const neu = [cmRunden(w[0] + (w[2] - w[0]) / l * laenge), cmRunden(w[1] + (w[3] - w[1]) / l * laenge)];
  return endpunkteBewegen(waende, [w[2], w[3]], neu);
}

// Alle Endpunkte, die auf `alt` liegen, nach `neu` verschieben. null, wenn dadurch eine Wand Länge 0 bekäme.
function endpunkteBewegen(waende, alt, neu) {
  const aus = waende.map(w => {
    const r = w.slice();
    if (gleicherPunkt([r[0], r[1]], alt)) { r[0] = neu[0]; r[1] = neu[1]; }
    if (gleicherPunkt([r[2], r[3]], alt)) { r[2] = neu[0]; r[3] = neu[1]; }
    return r;
  });
  return aus.some(w => wandLaenge(w) < 0.01) ? null : aus;
}

// Abstand eines Punkts von einer Strecke.
function punktStreckeAbstand(p, w) {
  const dx = w[2] - w[0], dy = w[3] - w[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - w[0]) * dx + (p[1] - w[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (w[0] + t * dx), p[1] - (w[1] + t * dy));
}

// Index der nächsten Wand, die höchstens `toleranz` (Meter) vom Punkt entfernt ist, sonst -1.
function wandAnPunkt(p, waende, toleranz) {
  let best = -1, bestD = toleranz;
  waende.forEach((w, i) => { const d = punktStreckeAbstand(p, w); if (d <= bestD) { best = i; bestD = d; } });
  return best;
}

// Drehwinkel (Grad) für Text entlang einer Wand: nie auf dem Kopf, immer in (-90, 90].
function lesbarerWinkel(w) {
  let a = Math.atan2(w[3] - w[1], w[2] - w[0]) * 180 / Math.PI;
  if (a > 90) a -= 180;
  if (a <= -90) a += 180;
  return a;
}

// Ansicht = {ox, oy, s}: Bildschirm = Versatz + Meter * s (s = Pixel pro Meter). Vorbereitet für Türen, Fenster, To-dos.
const GR_ZOOM_MIN = 3, GR_ZOOM_MAX = 600;
const GR_FIT_MAX = 150; // Einpassen zoomt nie weiter hinein (kleiner Plan soll nicht riesig werden)
const meterZuPixel = (a, x, y) => [a.ox + x * a.s, a.oy + y * a.s];
const pixelZuMeter = (a, px, py) => [(px - a.ox) / a.s, (py - a.oy) / a.s];

// Ansicht, die alle Wände in eine Fläche breite × hoehe Pixel einpasst (Rand in Pixel); leerer Plan: etwa 10 × 8 m.
function ansichtEinpassen(waende, breite, hoehe, rand = 24) {
  let x0 = 0, y0 = 0, x1 = 10, y1 = 8;
  if (waende.length) {
    x0 = Math.min(...waende.map(w => Math.min(w[0], w[2]))); x1 = Math.max(...waende.map(w => Math.max(w[0], w[2])));
    y0 = Math.min(...waende.map(w => Math.min(w[1], w[3]))); y1 = Math.max(...waende.map(w => Math.max(w[1], w[3])));
    x0 -= Math.max(0, (2 - (x1 - x0)) / 2); x1 = Math.max(x1, x0 + 2); y0 -= Math.max(0, (2 - (y1 - y0)) / 2); y1 = Math.max(y1, y0 + 2);
  }
  const s = Math.max(GR_ZOOM_MIN, Math.min(GR_FIT_MAX, Math.min((breite - 2 * rand) / (x1 - x0), (hoehe - 2 * rand) / (y1 - y0))));
  return { s, ox: breite / 2 - (x0 + x1) / 2 * s, oy: hoehe / 2 - (y0 + y1) / 2 * s };
}

// Um den Bildschirmpunkt (px, py) mit Faktor zoomen (Punkt bleibt stehen), Zoom begrenzt.
function ansichtZoomen(a, faktor, px, py) {
  const s = Math.max(GR_ZOOM_MIN, Math.min(GR_ZOOM_MAX, a.s * faktor)), f = s / a.s;
  return { s, ox: px - (px - a.ox) * f, oy: py - (py - a.oy) * f };
}

// Rückgängig/Wiederholen: Stände (hier Wandlisten) merken, höchstens `max` Schritte.
const verlaufNeu = (max = 100) => ({ rueck: [], vor: [], max });
function verlaufMerken(v, stand) { v.rueck.push(stand); if (v.rueck.length > v.max) v.rueck.shift(); v.vor.length = 0; }
// Geben den früheren bzw. späteren Stand zurück (null, wenn es keinen gibt); `aktuell` wandert auf die Gegenseite.
function verlaufRueckgaengig(v, aktuell) { if (!v.rueck.length) return null; v.vor.push(aktuell); return v.rueck.pop(); }
function verlaufWiederholen(v, aktuell) { if (!v.vor.length) return null; v.rueck.push(aktuell); return v.vor.pop(); }


if (typeof module !== 'undefined') module.exports = { todosFiltern, offeneSortieren, archivSortieren,
  cmRunden, wandLaenge, gleicherPunkt, laengeText, laengeLesen, planWaendeLesen, planMitWaenden, wandEndpunkte, punktEinrasten, richtungEinrasten, endpunktEinrasten, laengeAendern, endpunkteBewegen, punktStreckeAbstand, wandAnPunkt, lesbarerWinkel, meterZuPixel, pixelZuMeter, ansichtEinpassen, ansichtZoomen, verlaufNeu, verlaufMerken, verlaufRueckgaengig, verlaufWiederholen };
