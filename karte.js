// Alles mit Leaflet. app.js sagt nur, WAS gezeigt wird (Startbereich, Entwurf, Tippen).
const HESSEN = L.latLngBounds([49.39, 7.77], [51.66, 10.24]);
const KREISFARBE = '#d97706';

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

function ansichtWaehlen(art) {
  for (const s of Object.values(schichten)) s.remove();
  schichten[art].addTo(karte);
  for (const b of document.querySelectorAll('#umschalter button')) b.setAttribute('aria-pressed', b.dataset.art === art);
}

// Der Behälter muss beim ersten Aufruf sichtbar sein und eine Größe haben. Mehrfach aufrufbar.
function karteStarten() {
  if (karte) return;
  karte = L.map('karte', { zoomControl: false, maxZoom: 21 }).fitBounds(HESSEN);
  L.control.zoom({ zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(karte);
  karte.attributionControl.setPrefix(false);
  // Leaflet merkt nur Fenstergrößen, nicht, dass die Leiste unter der Karte höher oder niedriger wird (oder die Karte wieder sichtbar).
  new ResizeObserver(() => karte.invalidateSize()).observe(document.getElementById('karte'));
  bereichKreis.addTo(karte);
  entwurfKreis.addTo(karte);
  ansichtWaehlen('karte');
  document.getElementById('umschalter').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) ansichtWaehlen(b.dataset.art);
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
