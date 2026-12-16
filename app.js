const $ = id => document.getElementById(id);

// Der Startbereich gehört zu einem Konto. onAuthStateChange feuert auch bei Tab-Wechsel und Token-Erneuerung (gleiches Konto):
// dann darf nichts zurückgesetzt werden, auch keine angefangene Einrichtung. Nur eine andere Konto-ID (oder Abmelden) beginnt von vorn.
let konto = null;   // Konto-ID
let stand = 0;      // zählt bei jedem Kontowechsel hoch: eine verspätete Antwort des alten Kontos wird verworfen
let bereich = null; // gespeicherter Startbereich {breite, laenge, umkreis_km}; null = noch keiner
let mitte = null;   // angetippte Mitte in der Einrichtung
let speichert = false;

// Ansicht umschalten. Beide Ansichten sind anfangs versteckt, daher blitzt nichts auf.
beiSitzungsaenderung(sitzung => {
  $('anmeldung').hidden = !!sitzung;
  $('start').hidden = !sitzung;
  if (sitzung) $('passwort').value = '';
  const neu = sitzung ? sitzung.user.id : null;
  if (neu === konto) return;
  konto = neu; stand++; bereich = mitte = null; speichert = false;
  if (neu) karteStarten();
  karteTippen(null); karteZeigen(null); karteEntwurf(null);
  if (!neu) return;
  karteAusschnitt(null);
  // Nicht im Rückruf abwarten: supabase-js verklemmt sich sonst (Supabase-Doku).
  const mein = stand;
  setTimeout(() => mein === stand && bereichLaden(), 0);
});

// Unter der Karte zeigt die Leiste genau eine dieser Gruppen.
function leisteZeigen(name) {
  for (const id of ['laden', 'bereichsknoepfe', 'einrichten']) $(id).hidden = id !== name;
}

async function bereichLaden() {
  const mein = stand;
  leisteZeigen('laden');
  $('ladetext').textContent = 'Startbereich wird geladen …';
  $('nochmal').hidden = true;
  let geladen, fehler;
  try { geladen = await startbereichLaden(); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  if (fehler) { // Fehler ist nicht "noch kein Startbereich": nichts einrichten, sonst würde man ihn überschreiben
    $('ladetext').textContent = fehler;
    $('nochmal').hidden = false;
    return;
  }
  bereich = geladen;
  if (bereich) ansehen(); else einrichten();
}

function ansehen() {
  leisteZeigen('bereichsknoepfe'); // zuerst: die Karte wird dadurch höher, der Ausschnitt braucht die neue Größe
  karteTippen(null); karteEntwurf(null); karteZeigen(bereich); karteAusschnitt(bereich);
}

function einrichten() {
  mitte = bereich && { lat: bereich.breite, lng: bereich.laenge };
  $('umkreis').value = bereich ? bereich.umkreis_km : 2;
  $('speicherfehler').textContent = '';
  $('abbrechen').hidden = !bereich;
  karteZeigen(null);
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

// Service Worker: nach einem Update lädt sich die Seite einmal selbst neu (nicht beim ersten Besuch).
if ('serviceWorker' in navigator) {
  const hatteWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hatteWorker) location.reload(); });
  navigator.serviceWorker.register('sw.js');
}
