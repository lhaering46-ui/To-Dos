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
    let wand = w.slice(0, 4).map(cmRunden);
    if (wandLaenge(wand) < 0.01) continue;
    for (const o of Array.isArray(w[4]) ? w[4] : []) { // kaputte oder sich überschneidende Türen/Fenster fallen weg
      const neu = Array.isArray(o) && Object.hasOwn(OEFF_BREITE, o[0]) && oeffnungSetzen([wand], 0, o[0], cmRunden(o[1]), cmRunden(o[2]));
      if (neu) wand = neu[0];
    }
    aus.push(wand);
  }
  return aus;
}

// Kopie des Plans mit ersetztem "waende"; alle anderen Schlüssel bleiben erhalten.
function planMitWaenden(plan, waende) {
  const basis = plan && typeof plan === 'object' && !Array.isArray(plan) ? plan : {};
  return { ...basis, waende: waende.map(w => mitOeffnungen(w.slice(0, 4).map(cmRunden), wandOeffnungen(w).map(o => [o[0], cmRunden(o[1]), cmRunden(o[2])]))) };
}

// ---------- Türen und Fenster (S7) ----------
// Sie hängen an der Wand als fünftes Element: [x1, y1, x2, y2, [[art, pos, breite], …]].
// art = 'tuer' | 'fenster', pos = Mitte in Metern ab dem Wandanfang, breite in Metern.
// So wandern sie beim Ändern, Löschen und Rückgängig mit der Wand, ohne dass etwas neu nummeriert wird.
// Ein Plan ohne Türen und Fenster hat weiter nur 4 Zahlen je Wand.
const OEFF_BREITE = { tuer: 0.9, fenster: 1.2 }; // Standardbreite in Metern
const OEFF_MIN = 0.1, OEFF_TOL = 0.005;
const wandOeffnungen = w => (Array.isArray(w[4]) ? w[4] : []);
const mitOeffnungen = (w, liste) => (liste.length ? [w[0], w[1], w[2], w[3], liste] : w.slice(0, 4));

// Passt eine Öffnung (Mitte pos, Breite) in die Wand und überschneidet keine andere (außer Nummer `ignoriere`)?
function oeffnungPasst(w, pos, breite, ignoriere = -1) {
  if (!(breite >= OEFF_MIN) || pos - breite / 2 < -OEFF_TOL || pos + breite / 2 > wandLaenge(w) + OEFF_TOL) return false;
  return !wandOeffnungen(w).some((o, i) => i !== ignoriere && Math.abs(o[1] - pos) < (o[2] + breite) / 2 - OEFF_TOL);
}

// Wie weit vom Wandanfang (Meter) liegt der Fußpunkt des Punkts auf der Wand?
const wandPosition = (w, p) => ((p[0] - w[0]) * (w[2] - w[0]) + (p[1] - w[1]) * (w[3] - w[1])) / wandLaenge(w);

// Neue Wandliste mit einer Tür/einem Fenster an Position pos der Wand wi; null, wenn es nicht passt (Wand zu kurz oder belegt).
// pos wird, wenn nötig, in die Wand geschoben.
function oeffnungSetzen(waende, wi, art, pos, breite = OEFF_BREITE[art]) {
  const w = waende[wi];
  if (!w || !Object.hasOwn(OEFF_BREITE, art) || !Number.isFinite(pos) || !(breite >= OEFF_MIN)) return null;
  const p = cmRunden(Math.max(breite / 2, Math.min(wandLaenge(w) - breite / 2, pos)));
  if (!oeffnungPasst(w, p, breite)) return null;
  return waende.map((x, i) => (i === wi ? mitOeffnungen(x, [...wandOeffnungen(x), [art, p, breite]]) : x));
}

// Breite der Öffnung oi in Wand wi ändern (die Mitte bleibt, wenn möglich); null, wenn sie dann nicht passt.
function oeffnungBreite(waende, wi, oi, breite) {
  const w = waende[wi], o = w && wandOeffnungen(w)[oi];
  if (!o || !(breite >= OEFF_MIN)) return null;
  const b = cmRunden(breite), p = cmRunden(Math.max(b / 2, Math.min(wandLaenge(w) - b / 2, o[1])));
  if (!oeffnungPasst(w, p, b, oi)) return null;
  return waende.map((x, i) => (i === wi ? mitOeffnungen(x, wandOeffnungen(x).map((q, j) => (j === oi ? [q[0], p, b] : q))) : x));
}

function oeffnungLoeschen(waende, wi, oi) {
  const w = waende[wi];
  if (!w || !wandOeffnungen(w)[oi]) return null;
  return waende.map((x, i) => (i === wi ? mitOeffnungen(x, wandOeffnungen(x).filter((_, j) => j !== oi)) : x));
}

// Nummer der Öffnung der Wand, über der der Punkt (Meter) liegt, sonst -1.
const oeffnungAn = (w, punkt) => { const t = wandPosition(w, punkt); return wandOeffnungen(w).findIndex(o => Math.abs(t - o[1]) <= o[2] / 2); };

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

// Alle Endpunkte, die auf `alt` liegen, nach `neu` verschieben. null, wenn dadurch eine Wand Länge 0 bekäme oder eine Tür/ein Fenster nicht mehr passt.
function endpunkteBewegen(waende, alt, neu) {
  const aus = waende.map(w => {
    const r = w.slice();
    if (gleicherPunkt([r[0], r[1]], alt)) { r[0] = neu[0]; r[1] = neu[1]; }
    if (gleicherPunkt([r[2], r[3]], alt)) { r[2] = neu[0]; r[3] = neu[1]; }
    return r;
  });
  return aus.some(w => wandLaenge(w) < 0.01 || wandOeffnungen(w).some((o, i) => !oeffnungPasst(w, o[1], o[2], i))) ? null : aus; // null auch, wenn eine Tür/ein Fenster nicht mehr passt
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

// Grober Umriss von Hessen ([Breite, Länge], vereinfacht aus den Landesgrenzen, Abweichung bis etwa 5 km): Das Luftbild gibt es nur dort.
const HESSEN_UMRISS = [[51.63, 9.5], [51.58, 9.69], [51.35, 9.56], [51.3, 9.73], [51.42, 9.91], [51.19, 10.24], [51.14, 10.12], [51.03, 10.22], [50.95, 9.95], [50.89, 10.06], [50.64, 9.87], [50.63, 10.09], [50.43, 9.96], [50.24, 9.5], [50.09, 9.52], [50.09, 9.02], [49.52, 9.13], [49.4, 8.82], [49.51, 8.9], [49.63, 8.7], [49.52, 8.56], [49.62, 8.39], [49.77, 8.49], [50.02, 8.28], [50.05, 7.79], [50.27, 8.14], [50.41, 7.98], [50.55, 8.16], [50.79, 8.13], [50.91, 8.47], [51.1, 8.54], [51.11, 8.73], [51.26, 8.75], [51.29, 8.57]];
function inHessen(breite, laenge) {
  let drin = false;
  for (let i = 0, j = HESSEN_UMRISS.length - 1; i < HESSEN_UMRISS.length; j = i++) {
    const [bi, li] = HESSEN_UMRISS[i], [bj, lj] = HESSEN_UMRISS[j];
    if ((li > laenge) !== (lj > laenge) && breite < (bj - bi) * (laenge - li) / (lj - li) + bi) drin = !drin;
  }
  return drin;
}

if (typeof module !== 'undefined') module.exports = { inHessen, todosFiltern, offeneSortieren, archivSortieren,
  cmRunden, wandLaenge, gleicherPunkt, laengeText, laengeLesen, planWaendeLesen, planMitWaenden, wandEndpunkte, punktEinrasten, richtungEinrasten, endpunktEinrasten, laengeAendern, endpunkteBewegen, OEFF_BREITE, wandOeffnungen, oeffnungPasst, wandPosition, oeffnungSetzen, oeffnungBreite, oeffnungLoeschen, oeffnungAn, punktStreckeAbstand, wandAnPunkt, lesbarerWinkel, meterZuPixel, pixelZuMeter, ansichtEinpassen, ansichtZoomen, verlaufNeu, verlaufMerken, verlaufRueckgaengig, verlaufWiederholen };
