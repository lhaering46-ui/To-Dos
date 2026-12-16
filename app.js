const $ = id => document.getElementById(id);

// Der Startbereich gehört zu einem Konto. onAuthStateChange feuert auch bei Tab-Wechsel und Token-Erneuerung (gleiches Konto):
// dann darf nichts zurückgesetzt werden, auch keine angefangene Einrichtung. Nur eine andere Konto-ID (oder Abmelden) beginnt von vorn.
let konto = null;   // Konto-ID
let stand = 0;      // zählt bei jedem Kontowechsel hoch: eine verspätete Antwort des alten Kontos wird verworfen
let bereich = null; // gespeicherter Startbereich {breite, laenge, umkreis_km}; null = noch keiner
let mitte = null;   // angetippte Mitte in der Einrichtung
let speichert = false; // Speichern oder Löschen läuft
let grundstuecke = [];  // [{id, name, umriss}], nach Name sortiert
let gewaehlt = null;    // id des ausgewählten Grundstücks
let zeichnung = null;   // beim Anlegen/Ändern: {id, neu, ecken, aktiv (Index oder -1)}

// Ansicht umschalten. Beide Ansichten sind anfangs versteckt, daher blitzt nichts auf.
beiSitzungsaenderung(sitzung => {
  $('anmeldung').hidden = !!sitzung;
  $('start').hidden = !sitzung;
  if (sitzung) $('passwort').value = '';
  const neu = sitzung ? sitzung.user.id : null;
  if (neu === konto) return;
  konto = neu; stand++; bereich = mitte = gewaehlt = zeichnung = null; grundstuecke = []; speichert = false;
  $('name').value = $('gname').textContent = $('zfehler').textContent = $('gfehler').textContent = '';
  if (neu) karteStarten();
  karteTippen(null); karteZeigen(null); karteEntwurf(null); karteGrundstuecke([]); karteZeichnung(null);
  if (!neu) return;
  karteAusschnitt(null);
  // Nicht im Rückruf abwarten: supabase-js verklemmt sich sonst (Supabase-Doku).
  const mein = stand;
  setTimeout(() => mein === stand && bereichLaden(), 0);
});

// Unter der Karte zeigt die Leiste genau eine dieser Gruppen.
function leisteZeigen(name) {
  for (const id of ['laden', 'bereichsknoepfe', 'grundstueck', 'zeichnen', 'einrichten']) $(id).hidden = id !== name;
}

async function bereichLaden() {
  const mein = stand;
  leisteZeigen('laden');
  $('ladetext').textContent = 'Startbereich wird geladen …';
  $('nochmal').hidden = true;
  let geladen, fehler;
  try { geladen = await Promise.all([startbereichLaden(), grundstueckeLaden()]); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  if (fehler) { // Fehler ist nicht "noch kein Startbereich": nichts einrichten, sonst würde man ihn überschreiben
    $('ladetext').textContent = fehler;
    $('nochmal').hidden = false;
    return;
  }
  [bereich, grundstuecke] = geladen;
  if (bereich) ansehen(); else einrichten();
}

// Übersicht: Startbereich und alle Grundstücke, antippbar.
function ansehen() {
  gewaehlt = zeichnung = null;
  leisteZeigen('bereichsknoepfe'); // zuerst: die Karte wird dadurch höher, der Ausschnitt braucht die neue Größe
  karteTippen(null); karteEntwurf(null); karteZeichnung(null); karteZeigen(bereich);
  karteGrundstuecke(grundstuecke, auswaehlen); karteAusschnitt(bereich);
}

const gewaehltesGrundstueck = () => grundstuecke.find(g => g.id === gewaehlt);

function auswaehlen(id) {
  if (speichert) return; // während des Löschens
  gewaehlt = id; zeichnung = null;
  const g = gewaehltesGrundstueck();
  $('gname').textContent = g.name;
  $('gfehler').textContent = '';
  grundstueckKnoepfeSperren(); // Abmelden mitten im Löschen ließe sie sonst gesperrt
  leisteZeigen('grundstueck');
  karteTippen(null); karteZeichnung(null); karteGrundstuecke(grundstuecke, auswaehlen); karteAufUmriss(g.umriss);
}

const grundstueckKnoepfeSperren = () => { for (const b of $('grundstueck').querySelectorAll('button')) b.disabled = speichert; };

// g = Grundstück zum Ändern; ohne g wird ein neues angelegt.
function zeichnungStarten(g) {
  zeichnung = { id: g ? g.id : crypto.randomUUID(), neu: !g, ecken: g ? g.umriss.map(e => [...e]) : [], aktiv: -1 };
  $('zhinweis').textContent = g ? 'Ziehe die Ecken. Ein kleiner Punkt wird durch Antippen zur neuen Ecke.' : 'Tippe nacheinander auf die Ecken. Ecken kannst du verschieben.';
  $('name').value = g ? g.name : '';
  $('zfehler').textContent = '';
  karteTippen(g ? null : l => {
    if (speichert) return;
    zeichnung.ecken.push([l.lat, l.lng]);
    zeichnung.aktiv = zeichnung.ecken.length - 1;
    zeichnungZeigen();
  });
  karteGrundstuecke(grundstuecke.filter(x => !g || x.id !== g.id), null); // das geänderte nur als Zeichnung
  leisteZeigen('zeichnen');
  zeichnungZeigen();
}

function zeichnungZeigen() {
  const z = zeichnung;
  karteZeichnung({
    ecken: z.ecken, aktiv: z.aktiv, gesperrt: speichert,
    beiAktiv: i => { z.aktiv = i; zeichnungKnoepfe(); },
    beiMitte: z.neu ? null : (i, ll) => { z.ecken.splice(i + 1, 0, [ll.lat, ll.lng]); z.aktiv = i + 1; zeichnungZeigen(); },
  });
  zeichnungKnoepfe();
}

function zeichnungKnoepfe() {
  const z = zeichnung;
  $('zspeichern').disabled = speichert || z.ecken.length < 3 || !$('name').value.trim();
  $('eckeweg').disabled = speichert || z.aktiv < 0 || (!z.neu && z.ecken.length <= 3);
  $('name').disabled = $('zabbrechen').disabled = speichert;
}

function einrichten() {
  mitte = bereich && { lat: bereich.breite, lng: bereich.laenge };
  $('umkreis').value = bereich ? bereich.umkreis_km : 2;
  $('speicherfehler').textContent = '';
  $('abbrechen').hidden = !bereich;
  karteZeigen(null); karteGrundstuecke(grundstuecke, null);
  karteTippen(l => { if (!speichert) { mitte = l; entwurfZeigen(); } });
  leisteZeigen('einrichten');
  if (!bereich) karteAusschnitt(null); // erst jetzt hat die Karte ihre endgültige Höhe
  entwurfZeigen();
}

const umkreisGueltig = () => $('umkreis').valueAsNumber >= 0.1 && $('umkreis').valueAsNumber <= 50;

// Kreis neu zeichnen, Speichern nur mit Mitte und gültigem Umkreis.
function entwurfZeigen() {
  const gueltig = umkreisGueltig();
  karteEntwurf(mitte, gueltig ? $('umkreis').valueAsNumber : null);
  $('speichern').disabled = speichert || !mitte || !gueltig;
  $('umkreis').disabled = $('abbrechen').disabled = speichert;
}

$('nochmal').addEventListener('click', bereichLaden);
$('zurueck').addEventListener('click', () => karteAusschnitt(bereich));
$('aendern').addEventListener('click', einrichten);
$('neu').addEventListener('click', () => zeichnungStarten());
$('gzurueck').addEventListener('click', ansehen);
$('gaendern').addEventListener('click', () => zeichnungStarten(gewaehltesGrundstueck()));
$('name').addEventListener('input', zeichnungKnoepfe);
$('zabbrechen').addEventListener('click', () => { if (!speichert) zeichnung.neu ? ansehen() : auswaehlen(zeichnung.id); });
$('eckeweg').addEventListener('click', () => {
  const z = zeichnung;
  if (speichert || z.aktiv < 0 || (!z.neu && z.ecken.length <= 3)) return;
  z.ecken.splice(z.aktiv, 1);
  z.aktiv = z.neu ? z.ecken.length - 1 : -1;
  zeichnungZeigen();
});

$('zeichnen').addEventListener('submit', async e => {
  e.preventDefault();
  const z = zeichnung, name = $('name').value.trim();
  if (speichert || z.ecken.length < 3 || !name) return;
  const mein = stand;
  const neu = { id: z.id, name, umriss: z.ecken.map(ecke => [...ecke]) };
  speichert = true;
  $('zfehler').textContent = '';
  zeichnungZeigen();
  let fehler;
  try { await grundstueckSpeichern(neu); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (fehler) { $('zfehler').textContent = fehler; zeichnungZeigen(); return; } // Eingaben bleiben stehen
  grundstuecke = [...grundstuecke.filter(g => g.id !== neu.id), neu].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  auswaehlen(neu.id);
});

$('gloeschen').addEventListener('click', async () => {
  const g = gewaehltesGrundstueck();
  if (speichert || !g || !confirm(`Grundstück „${g.name}“ löschen? Alle Gebäude und To-dos darauf werden mitgelöscht. Das lässt sich nicht rückgängig machen.`)) return;
  const mein = stand;
  speichert = true;
  $('gfehler').textContent = '';
  grundstueckKnoepfeSperren();
  let fehler;
  try { await grundstueckLoeschen(g.id); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  grundstueckKnoepfeSperren();
  if (fehler) { $('gfehler').textContent = fehler; return; }
  grundstuecke = grundstuecke.filter(x => x.id !== g.id);
  ansehen();
});
$('abbrechen').addEventListener('click', ansehen);
$('umkreis').addEventListener('input', entwurfZeigen);

$('einrichten').addEventListener('submit', async e => {
  e.preventDefault();
  if (speichert || !mitte || !umkreisGueltig()) return;
  const mein = stand;
  const neu = { breite: mitte.lat, laenge: mitte.lng, umkreis_km: $('umkreis').valueAsNumber };
  speichert = true;
  $('speicherfehler').textContent = '';
  entwurfZeigen();
  let fehler;
  try { await startbereichSpeichern(neu.breite, neu.laenge, neu.umkreis_km); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (fehler) { $('speicherfehler').textContent = fehler; entwurfZeigen(); return; } // Eingaben bleiben stehen
  bereich = neu;
  ansehen();
});

$('formular').addEventListener('submit', async e => {
  e.preventDefault();
  $('fehler').textContent = '';
  $('knopf').disabled = true;
  try {
    await anmelden($('email').value.trim(), $('passwort').value);
  } catch (x) {
    $('fehler').textContent = x.message;
  } finally {
    $('knopf').disabled = false;
  }
});

$('abmelden').addEventListener('click', abmelden);

// Service Worker: nach einem Update lädt sich die Seite einmal selbst neu (nicht beim ersten Besuch, nicht mitten in einer Zeichnung).
if ('serviceWorker' in navigator) {
  const hatteWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hatteWorker && $('zeichnen').hidden) location.reload(); });
  navigator.serviceWorker.register('sw.js');
}
