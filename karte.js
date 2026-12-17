// Alles mit Leaflet. app.js sagt nur, WAS gezeigt wird (Startbereich, Entwurf, Grundstücke, Zeichnung, Tippen).
const HESSEN = L.latLngBounds([49.39, 7.77], [51.66, 10.24]);
const KREISFARBE = '#d97706';
const GRUNDFARBE = '#2f6b4f';

// Kacheln liegen nicht im Service Worker (er fasst nur eigene Dateien an).
const schichten = {
  karte: L.tileLayer('https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png', {
    maxNativeZoom: 19, maxZoom: 21,
    attribution: `© GeoBasis-DE / BKG (${new Date().getFullYear()}) <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>`,
  }),
  luftbild: L.tileLayer.wms('https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows', {
    layers: 'he_dop_rgb', format: 'image/jpeg', version: '1.3.0', maxZoom: 21,
    attribution: 'Luftbild © Hessische Verwaltung für Bodenmanagement und Geoinformation',
  }),
};

let karte, beiTippen;
const bereichKreis = L.layerGroup(); // gespeicherter Startbereich
const entwurfKreis = L.layerGroup(); // Mitte und Umkreis während der Einrichtung
const grundstueckGruppe = L.layerGroup(); // gespeicherte Grundstücke
const zeichnungGruppe = L.layerGroup();   // Umriss, Ecken und Kantenmitten beim Anlegen/Ändern
const gebaeudeGruppe = L.layerGroup();    // Gebäude des ausgewählten Grundstücks (unter den To-do-Punkten)
const todoGruppe = L.layerGroup();        // To-do-Punkte des ausgewählten Grundstücks
let letzteUebersicht = null;              // [liste, beiAuswahl, zahlen]: zoomend zeichnet sie neu
let aktuelleZeichnung = null, zeichnungLinie, zeichnungEcken = [], zeichnungMitten = [];

let aktuelleArt = null, handGewaehlt = false; // handGewaehlt: Karte/Luftbild von Hand umgeschaltet, gilt bis zum Neuladen
function ansichtWaehlen(art) {
  for (const s of Object.values(schichten)) s.remove();
  schichten[art].addTo(karte);
  aktuelleArt = art;
  for (const b of document.querySelectorAll('#umschalter button')) b.setAttribute('aria-pressed', b.dataset.art === art);
}

// S9: Liegt die Kartenmitte in Hessen, zeigt die Karte das Luftbild (gibt es nur dort), sonst die Straßenkarte.
function ansichtAutomatisch() {
  if (handGewaehlt) return;
  const m = karte.getCenter(), art = inHessen(m.lat, m.lng) ? 'luftbild' : 'karte';
  if (art !== aktuelleArt) ansichtWaehlen(art);
}

// Symbol unter +/−: Tipp geht an beiStartknopf (setzt die App), nie an die Karte (sonst würde beim Einrichten eine Mitte gesetzt).
let beiStartknopf = null;
function karteStartknopf(fn) { beiStartknopf = fn; }
const StartSteuerung = L.Control.extend({
  onAdd() {
    const box = L.DomUtil.create('div', 'leaflet-bar'), a = L.DomUtil.create('a', '', box);
    a.href = '#'; a.id = 'zumstart'; a.textContent = '⌂';
    a.setAttribute('role', 'button'); a.title = 'Zum Startbereich'; a.setAttribute('aria-label', 'Zum Startbereich');
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.on(a, 'click', e => { L.DomEvent.preventDefault(e); if (beiStartknopf) beiStartknopf(); });
    return box;
  },
});

// Der Behälter muss beim ersten Aufruf sichtbar sein und eine Größe haben. Mehrfach aufrufbar.
function karteStarten() {
  if (karte) return;
  karte = L.map('karte', { zoomControl: false, maxZoom: 21, zoomSnap: 0.25 }).fitBounds(HESSEN);
  L.control.zoom({ zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(karte);
  new StartSteuerung({ position: 'topleft' }).addTo(karte);
  karte.attributionControl.setPrefix(false);
  // Leaflet merkt nur Fenstergrößen, nicht, dass die Leiste unter der Karte höher oder niedriger wird (oder die Karte wieder sichtbar).
  new ResizeObserver(() => karte.invalidateSize()).observe(document.getElementById('karte'));
  grundstueckGruppe.addTo(karte);
  gebaeudeGruppe.addTo(karte);
  todoGruppe.addTo(karte);
  bereichKreis.addTo(karte);
  entwurfKreis.addTo(karte);
  zeichnungGruppe.addTo(karte);
  // Ob Umriss oder Punkt und welche Kanten lang genug für eine Kantenmitte sind, hängt vom Zoom ab.
  karte.on('zoomend', () => { if (letzteUebersicht) karteGrundstuecke(...letzteUebersicht); kantenmittenZeigen(); });
  ansichtAutomatisch();
  karte.on('moveend', ansichtAutomatisch);
  document.getElementById('umschalter').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) { handGewaehlt = true; ansichtWaehlen(b.dataset.art); }
  });
  // Leaflet meldet "click" nicht, wenn die Karte gezogen wurde: Verschieben setzt also keine Mitte.
  // wrap(): nach weitem Verschieben kann die Länge außerhalb von -180..180 liegen, die Datenbank lehnt das ab.
  karte.on('click', e => beiTippen && beiTippen(e.latlng.wrap()));
}

// Kreis um mitte; voll = Entwurf (kräftig, mit Mitte als Punkt), sonst dezent gestrichelt. mitte null = nichts zeigen.
function kreisZeichnen(gruppe, mitte, km, voll) {
  gruppe.clearLayers();
  if (!mitte) return;
  if (voll) gruppe.addLayer(L.circleMarker(mitte, { radius: 7, color: '#fff', weight: 2, fillColor: KREISFARBE, fillOpacity: 1, interactive: false }));
  if (km) gruppe.addLayer(L.circle(mitte, { radius: km * 1000, color: KREISFARBE, weight: voll ? 3 : 2, dashArray: voll ? null : '6 6', fillOpacity: voll ? .12 : 0, interactive: false }));
}

// bereich = {breite, laenge, umkreis_km} oder null.
function karteZeigen(bereich) {
  if (karte) kreisZeichnen(bereichKreis, bereich && L.latLng(bereich.breite, bereich.laenge), bereich && bereich.umkreis_km, false);
}
// km null = ungültig, dann nur die Mitte.
function karteEntwurf(mitte, km) {
  if (karte) kreisZeichnen(entwurfKreis, mitte, km, true);
}
// fn(latlng) bei jedem Antippen; null = Tippen setzt nichts.
function karteTippen(fn) { beiTippen = fn; }

function karteAusschnitt(bereich) {
  karte.invalidateSize();
  karte.fitBounds(bereich ? L.latLng(bereich.breite, bereich.laenge).toBounds(bereich.umkreis_km * 2000) : HESSEN);
}

// liste = [{id, name, umriss}]; beiAuswahl(id) oder null = nicht antippbar (Tippen geht dann an die Karte).
// zahlen = {grundstueck_id: Zahl der offenen To-dos}, steht hinter dem Namen.
// ohneSchild = id des gewählten Grundstücks: sein Namensschild lässt Tipps durch, sonst läge es über einem To-do in der Mitte.
// Ist der Umriss auf dem Bildschirm in beiden Richtungen kleiner als 40 px, wird er ein Punkt.
function karteGrundstuecke(liste, beiAuswahl, zahlen = {}, ohneSchild = null) {
  if (!karte) return;
  letzteUebersicht = [liste, beiAuswahl, zahlen, ohneSchild];
  grundstueckGruppe.clearLayers();
  const antippbar = !!beiAuswahl;
  for (const g of liste) {
    const rand = L.latLngBounds(g.umriss), nw = karte.latLngToLayerPoint(rand.getNorthWest()), so = karte.latLngToLayerPoint(rand.getSouthEast());
    const punkt = so.x - nw.x < 40 && so.y - nw.y < 40;
    const ebene = punkt
      ? L.marker(rand.getCenter(), { icon: L.divIcon({ className: 'grundstueck-punkt', iconSize: [44, 44] }), interactive: antippbar, keyboard: antippbar })
      : L.polygon(g.umriss, { color: GRUNDFARBE, weight: 2, fillOpacity: .15, interactive: antippbar });
    // Elemente statt String: Leaflet läse einen String als HTML. Der Name wird gekürzt, die Zahl bleibt sichtbar.
    const inhalt = document.createElement('span'), name = document.createElement('span');
    name.className = 'gname';
    name.textContent = g.name;
    inhalt.append(name);
    if (zahlen[g.id]) {
      const zahl = document.createElement('b');
      zahl.className = 'zahl';
      zahl.textContent = zahlen[g.id];
      zahl.title = `${zahlen[g.id]} offene To-dos`;
      inhalt.append(zahl);
    }
    ebene.bindTooltip(inhalt, { permanent: true, direction: punkt ? 'bottom' : 'center', offset: punkt ? [0, 22] : [0, 0], className: 'grundstueck-name', interactive: antippbar && g.id !== ohneSchild });
    if (antippbar) { ebene.on('click', () => beiAuswahl(g.id)); ebene.getTooltip().on('click', () => beiAuswahl(g.id)); }
    ebene.addTo(grundstueckGruppe);
  }
}

// z = {ecken: [[breite, laenge], ...], aktiv: Index oder -1, gesperrt, beiAktiv(i), beiMitte(i, latlng)} oder null = nichts.
// ecken ist das Feld der App: Ziehen ändert es direkt. beiMitte nur beim Ändern (Kantenmitten); gesperrt = Speichern läuft.
// Beim Ziehen werden die Ecken nicht neu erzeugt (sonst bräche das Ziehen ab), die Auswahl wechselt direkt am Element.
function karteZeichnung(z) {
  if (!karte) return;
  aktuelleZeichnung = z;
  zeichnungGruppe.clearLayers();
  zeichnungEcken = []; zeichnungMitten = [];
  if (z) karte.doubleClickZoom.disable(); else karte.doubleClickZoom.enable();
  if (!z) return;
  zeichnungLinie = L.polygon(z.ecken, { color: KREISFARBE, weight: 3, fillOpacity: .12, interactive: false }).addTo(zeichnungGruppe);
  z.ecken.forEach((ecke, i) => {
    const m = L.marker(ecke, { icon: L.divIcon({ className: 'ecke' + (i === z.aktiv ? ' aktiv' : ''), iconSize: [36, 36] }), draggable: !z.gesperrt, interactive: !z.gesperrt, keyboard: false }).addTo(zeichnungGruppe);
    m.on('click dragstart', () => {
      zeichnungEcken.forEach(x => x.getElement().classList.toggle('aktiv', x === m));
      z.beiAktiv(i);
    });
    m.on('drag', () => {
      const ll = m.getLatLng().wrap();
      z.ecken[i] = [ll.lat, ll.lng];
      zeichnungLinie.setLatLngs(z.ecken);
      kantenmittenZeigen();
    });
    zeichnungEcken.push(m);
  });
  kantenmittenZeigen();
}

// Auf jeder Kante ab 60 px Länge ein Punkt; Antippen macht daraus eine Ecke.
function kantenmittenZeigen() {
  const z = aktuelleZeichnung;
  zeichnungMitten.forEach(m => zeichnungGruppe.removeLayer(m));
  zeichnungMitten = [];
  if (!z || !z.beiMitte || z.gesperrt) return;
  const p = z.ecken.map(e => karte.latLngToLayerPoint(e));
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    if (a.distanceTo(b) < 60) return;
    const m = L.marker(karte.layerPointToLatLng(a.add(b).divideBy(2)), { icon: L.divIcon({ className: 'kantenmitte', iconSize: [36, 36] }), keyboard: false }).addTo(zeichnungGruppe);
    m.on('click', () => z.beiMitte(i, m.getLatLng().wrap()));
    zeichnungMitten.push(m);
  });
}

// liste = [{id, titel, wichtigkeit, breite, laenge}]; beiAuswahl(id) oder null = nicht antippbar. Farbe nach Wichtigkeit (stil.css).
function karteTodos(liste, beiAuswahl) {
  if (!karte) return;
  todoGruppe.clearLayers();
  const antippbar = !!beiAuswahl;
  for (const t of liste) {
    const m = L.marker([t.breite, t.laenge], { icon: L.divIcon({ className: 'todo-punkt ' + t.wichtigkeit, iconSize: [44, 44] }), title: t.titel, interactive: antippbar, keyboard: antippbar });
    const titel = document.createElement('span'); // Element statt String, siehe oben
    titel.textContent = t.titel;
    m.bindTooltip(titel, { permanent: true, direction: 'right', offset: [12, 0], className: 'todo-name', interactive: antippbar });
    if (antippbar) { m.on('click', () => beiAuswahl(t.id)); m.getTooltip().on('click', () => beiAuswahl(t.id)); }
    m.addTo(todoGruppe);
  }
}

// liste = [{id, name, breite, laenge}]; beiAuswahl(id) oder null = nicht antippbar. aktiv = id des hervorgehobenen Gebäudes.
// Nur das Symbol ist antippbar, das Namensschild nicht: es läge sonst über To-do-Punkten daneben.
function karteGebaeude(liste, beiAuswahl, aktiv = null) {
  if (!karte) return;
  gebaeudeGruppe.clearLayers();
  const antippbar = !!beiAuswahl;
  for (const g of liste) {
    const m = L.marker([g.breite, g.laenge], { icon: L.divIcon({ className: 'gebaeude-punkt' + (g.id === aktiv ? ' aktiv' : ''), iconSize: [44, 44] }), title: g.name, interactive: antippbar, keyboard: antippbar });
    const name = document.createElement('span'); // Element statt String, siehe oben
    name.textContent = g.name;
    m.bindTooltip(name, { permanent: true, direction: 'bottom', offset: [0, 22], className: 'gebaeude-name', interactive: false });
    if (antippbar) m.on('click', () => beiAuswahl(g.id));
    m.addTo(gebaeudeGruppe);
  }
}

// Sprung aus der Liste: nah an die Stelle eines To-dos.
function karteAufPunkt(breite, laenge) {
  karte.invalidateSize();
  karte.setView([breite, laenge], 19, { animate: false });
}

// Das Grundstück soll den Bildschirm füllen: NAEHER Zoomstufen näher als "passt ganz hinein" (0 = es passt ganz hinein; mit 0,25 fehlten am Handy Ränder),
// aber nie näher als "füllt ganz aus" (sonst läge der Bildschirm ganz im Grundstück).
const NAEHER = 0;
function karteAufUmriss(umriss) {
  karte.invalidateSize();
  const rand = L.latLngBounds(umriss), pad = [20, 20];
  karte.setView(rand.getCenter(), Math.min(karte.getBoundsZoom(rand, false, pad) + NAEHER, karte.getBoundsZoom(rand, true)));
}
