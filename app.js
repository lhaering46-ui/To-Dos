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
let todos = [];         // alle offenen To-dos (Karte und Grundrisse), Felder wie TODO_SPALTEN in daten.js
// Offenes To-do-Formular: {id, neu, breite, laenge (Karte) oder stockwerk, planX, planY (Grundriss), bildpfad (gespeichertes Bild), bild, start}.
// bild: null = unverändert, 'weg' = entfernen, {pfad, blob} = neues Foto. start = Formularstand beim Öffnen (für "Änderungen verwerfen?").
let bearbeitet = null;
let listeAnsicht = 'offen'; // 'offen' | 'archiv'
let archiv = null;      // erledigte To-dos, null = noch nicht geladen (wird bei jedem Öffnen der Liste neu geholt)
let bildArbeit = 0;     // Fotos, die gerade verkleinert werden
let vorschauUrl = null; // Adresse des neuen Fotos im Speicher des Browsers
let gebaeude = [];      // [{id, grundstueck_id, name, breite, laenge}], nach Name sortiert
let stockwerke = [];    // [{id, grundstueck_id, gebaeude_id, name, reihenfolge, plan}]
let gewGeb = null;      // id des ausgewählten Gebäudes
let gebForm = null;     // beim Setzen/Ändern eines Gebäudes: {id, neu, breite, laenge} (breite null = Stelle noch nicht angetippt)
let umbenennen = null;  // id des Stockwerks, dessen Name gerade in der Zeile bearbeitet wird
let neuId = null;       // id des Stockwerks, das gerade angelegt wird (bleibt nach einem Fehler gleich)
let nurAnsicht = false; // ohne Internet: der Zwischenspeicher wird gezeigt, nichts darf sich ändern

// Ansicht umschalten. Beide Ansichten sind anfangs versteckt, daher blitzt nichts auf.
beiSitzungsaenderung(sitzung => {
  $('anmeldung').hidden = !!sitzung;
  $('start').hidden = !sitzung;
  if (sitzung) $('passwort').value = '';
  const neu = sitzung ? sitzung.user.id : null;
  if (neu === konto) return;
  if (!neu) zwischenLoeschen();
  konto = neu; stand++; bereich = mitte = gewaehlt = zeichnung = bearbeitet = null; grundstuecke = []; todos = []; archiv = null; speichert = false;
  nurAnsicht = false; $('offline').hidden = true; document.body.classList.remove('offline');
  gebaeude = []; stockwerke = []; gewGeb = gebForm = umbenennen = neuId = null;
  $('liste').hidden = $('stockwerke').hidden = true;
  grundrissSchliessen(); // ohne Rückfrage
  $('name').value = $('gname').textContent = $('zfehler').textContent = $('gfehler').textContent = '';
  $('gebfname').value = $('sname').value = $('gebffehler').textContent = $('gebfehler').textContent = $('sfehler').textContent = '';
  vorschauWeg();
  if (neu) karteStarten();
  karteTippen(null); karteZeigen(null); karteEntwurf(null); karteGrundstuecke([]); karteZeichnung(null); karteTodos([], null); karteGebaeude([]);
  if (!neu) return;
  karteAusschnitt(null);
  // Nicht im Rückruf abwarten: supabase-js verklemmt sich sonst (Supabase-Doku).
  const mein = stand;
  setTimeout(() => mein === stand && bereichLaden(), 0);
});

// Unter der Karte zeigt die Leiste genau eine dieser Gruppen.
function leisteZeigen(name) {
  for (const m of document.querySelectorAll('.menue:popover-open')) m.hidePopover(); // ein offenes ⋯-Menü schließt mit dem Wechsel
  for (const id of ['laden', 'bereichsknoepfe', 'grundstueck', 'gebaeude', 'gebform', 'zeichnen', 'setzen', 'einrichten', 'todo']) $(id).hidden = id !== name;
}

// {grundstueck_id: Zahl der offenen To-dos}, Karte und Grundrisse zusammen
function offeneZahlen() {
  const z = {};
  for (const t of todos) z[t.grundstueck_id] = (z[t.grundstueck_id] || 0) + 1;
  return z;
}

async function bereichLaden() {
  const mein = stand;
  leisteZeigen('laden');
  $('ladetext').textContent = 'Startbereich wird geladen …';
  $('nochmal').hidden = true;
  let geladen, fehler, alt = zwischenLesen(konto);
  if (!navigator.onLine && alt) geladen = alt.daten; // ohne Netz gar nicht erst anfragen (die Erneuerung der Anmeldung dauert dort lange)
  else try { geladen = await Promise.all([startbereichLaden(), grundstueckeLaden(), todosLaden(), gebaeudeLaden(), stockwerkeLaden()]); }
  catch (x) { if (x.verbindung && alt) geladen = alt.daten; else fehler = x.message; }
  if (mein !== stand) return;
  if (fehler) { // Fehler ist nicht "noch kein Startbereich": nichts einrichten, sonst würde man ihn überschreiben
    $('ladetext').textContent = fehler;
    $('nochmal').hidden = false;
    return;
  }
  nurAnsicht = !!alt && geladen === alt.daten;
  document.body.classList.toggle('offline', nurAnsicht);
  $('offline').hidden = !nurAnsicht;
  if (nurAnsicht) $('offlinetext').textContent = `Keine Verbindung: Du siehst den Stand vom ${new Date(alt.zeit).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} Uhr. Ändern geht erst wieder mit Verbindung.`;
  [bereich, grundstuecke, todos, gebaeude, stockwerke] = geladen;
  if (!nurAnsicht) zwischenSpeichern(konto, geladen);
  if (bereich) ansehen(); else einrichten();
}

// Der Zwischenspeicher soll auch spätere Änderungen enthalten: beim Verlassen der Seite den aktuellen Stand sichern.
function zwischenSichern() {
  if (konto && bereich && !nurAnsicht) zwischenSpeichern(konto, [bereich, grundstuecke, todos, gebaeude, stockwerke]);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') zwischenSichern(); });
addEventListener('pagehide', zwischenSichern);
$('neuverbinden').addEventListener('click', bereichLaden);

// Übersicht: Startbereich und alle Grundstücke, antippbar.
function ansehen() {
  gewaehlt = zeichnung = gewGeb = gebForm = null;
  leisteZeigen('bereichsknoepfe'); // zuerst: die Karte wird dadurch höher, der Ausschnitt braucht die neue Größe
  karteTippen(null); karteEntwurf(null); karteZeichnung(null); karteTodos([], null); karteGebaeude([]); karteZeigen(bereich);
  karteGrundstuecke(grundstuecke, auswaehlen, offeneZahlen()); karteAusschnitt(bereich);
}

const gewaehltesGrundstueck = () => grundstuecke.find(g => g.id === gewaehlt);

function auswaehlen(id) {
  if (speichert) return; // während des Löschens
  gewaehlt = id; zeichnung = gewGeb = gebForm = null;
  const g = gewaehltesGrundstueck(), n = todos.filter(t => t.grundstueck_id === gewaehlt).length;
  $('gname').textContent = g.name;
  $('gzahl').textContent = n ? `${n} offene${n === 1 ? 's' : ''} To-do${n === 1 ? '' : 's'}` : 'Noch keine To-dos.';
  $('gfehler').textContent = '';
  grundstueckKnoepfeSperren(); // Abmelden mitten im Löschen ließe sie sonst gesperrt
  leisteZeigen('grundstueck');
  karteTippen(null); karteEntwurf(null); karteZeichnung(null); karteGrundstuecke(grundstuecke, auswaehlen, offeneZahlen(), id);
  karteGebaeude(gebaeudeHier(), gebaeudeTippen);
  karteTodos(todosHier(), formOeffnen);
  karteAufUmriss(g.umriss);
}

const todosHier = () => todos.filter(t => t.grundstueck_id === gewaehlt && !t.stockwerk_id); // die auf der Karte
// Die To-dos eines Grundrisses für den Editor.
const planTodos = id => todos.filter(t => t.stockwerk_id === id).map(t => ({ id: t.id, titel: t.titel, wichtigkeit: t.wichtigkeit, x: t.plan_x, y: t.plan_y }));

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
  karteTodos([], null); // To-do-Punkte würden Ecken verdecken
  karteGebaeude([]);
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
karteStartknopf(() => karteAusschnitt(bereich)); // Symbol unter +/− auf der Karte

// ⋯-Menüs: das Popover steht rechtsbündig über dem Knopf (ist oben kein Platz, wie beim Handy quer, darunter) und schließt nach dem Tipp auf einen Menüpunkt.
document.addEventListener('beforetoggle', e => {
  if (e.newState !== 'open' || !e.target.classList.contains('menue')) return;
  const knopf = document.querySelector(`[popovertarget="${e.target.id}"]`).getBoundingClientRect();
  const hoehe = [...e.target.children].filter(k => getComputedStyle(k).display !== 'none').length * 44 + 12; // Höhe steht erst nach dem Öffnen fest
  const oben = knopf.top - 6 >= hoehe;
  Object.assign(e.target.style, { right: `${Math.max(4, innerWidth - knopf.right)}px`, top: oben ? 'auto' : `${knopf.bottom + 6}px`, bottom: oben ? `${innerHeight - knopf.top + 6}px` : 'auto' });
}, true);
document.addEventListener('click', e => {
  const menue = e.target.closest('.menue');
  if (menue && e.target.closest('button')) menue.hidePopover();
});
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
  todos = todos.filter(t => t.grundstueck_id !== g.id);
  gebaeude = gebaeude.filter(x => x.grundstueck_id !== g.id); // Gebäude und Stockwerke fallen in der Datenbank mit weg
  stockwerke = stockwerke.filter(s => s.grundstueck_id !== g.id);
  ansehen();
});

// ---------- Gebäude und Stockwerke ----------

const gebaeudeHier = () => gebaeude.filter(g => g.grundstueck_id === gewaehlt);
const gewaehltesGebaeude = () => gebaeude.find(g => g.id === gewGeb);
const stockwerkeVon = id => stockwerke.filter(s => s.gebaeude_id === id);
const nachName = (a, b) => a.name.localeCompare(b.name, 'de');

// Vorschlag für den Namen eines neuen Stockwerks: Erdgeschoss, 1. Obergeschoss, … (der erste, der noch nicht vergeben ist).
function stockwerkVorschlag(liste) {
  const namen = liste.map(s => s.name);
  for (let i = 0; ; i++) {
    const name = i ? `${i}. Obergeschoss` : 'Erdgeschoss';
    if (!namen.includes(name)) return name;
  }
}

const gebaeudeKnoepfeSperren = () => { for (const b of document.querySelectorAll('#grundstueck button, #gebaeude button')) b.disabled = speichert; };

// Gebäude antippen (oder nach dem Speichern): Name, Zahl der Stockwerke, Knöpfe.
function gebaeudeWaehlen(id) {
  const g = gebaeude.find(x => x.id === id);
  if (speichert || !g) return;
  gewGeb = id; gebForm = null;
  const n = stockwerkeVon(id).length;
  $('gebname').textContent = g.name;
  $('gebzahl').textContent = n ? `${n} Stockwerk${n === 1 ? '' : 'e'}` : 'Noch keine Stockwerke.';
  $('gebfehler').textContent = '';
  $('gebgrundriss').hidden = !n && nurAnsicht; // ohne Internet gibt es ohne Stockwerke nichts zu zeigen (Anlegen = schreiben)
  gebaeudeKnoepfeSperren(); // Abmelden mitten im Löschen ließe sie sonst gesperrt
  leisteZeigen('gebaeude');
  karteTippen(null); karteEntwurf(null); karteZeichnung(null);
  karteGrundstuecke(grundstuecke, auswaehlen, offeneZahlen(), gewaehlt);
  karteGebaeude(gebaeudeHier(), gebaeudeTippen, id);
  karteTodos(todosHier(), formOeffnen);
}

// Der Grundriss, der zuerst aufgeht: "Erdgeschoss", sonst das unterste Stockwerk.
function ersterGrundriss(id) {
  const liste = stockwerkeVon(id).sort((a, b) => a.reihenfolge - b.reihenfolge);
  return liste.find(s => s.name.trim().toLowerCase() === 'erdgeschoss') || liste[0];
}

// Knopf "Grundriss" und Antippen eines Gebäudes auf der Karte: Leiste zeigen und gleich den Grundriss öffnen.
// Ohne Stockwerke: online die Stockwerk-Ansicht (Vorschlag "Erdgeschoss"), ohne Internet bleibt es bei der Leiste.
function gebaeudeTippen(id) {
  gebaeudeWaehlen(id);
  if (gewGeb !== id) return; // gesperrt (Speichern läuft)
  const s = ersterGrundriss(id);
  if (s) grundrissStarten(s); else if (!nurAnsicht) stockwerkeOeffnen();
}

// g = Gebäude zum Ändern (Name, Stelle); ohne g wird ein neues angelegt, die Stelle kommt durch Antippen.
function gebaeudeFormStarten(g) {
  if (speichert) return;
  gebForm = { id: g ? g.id : crypto.randomUUID(), neu: !g, breite: g ? g.breite : null, laenge: g ? g.laenge : null };
  gewGeb = g ? g.id : null;
  $('gebfhinweis').textContent = g ? 'Ändere den Namen. Tippe auf die Karte, wenn das Gebäude woandershin soll.' : 'Tippe auf die Stelle des Gebäudes.';
  $('gebfname').value = g ? g.name : '';
  $('gebffehler').textContent = '';
  karteTippen(l => { if (!speichert) { gebForm.breite = l.lat; gebForm.laenge = l.lng; gebaeudeFormZeigen(); } });
  karteGrundstuecke(grundstuecke, null, offeneZahlen(), gewaehlt); // nicht antippbar, das Tippen geht an die Karte
  karteTodos(todosHier(), null);
  leisteZeigen('gebform');
  gebaeudeFormZeigen();
}

// Das Gebäude erscheint (hervorgehoben) an der gewählten Stelle, mit dem Namen aus dem Feld.
function gebaeudeFormZeigen() {
  const f = gebForm, gesetzt = f.breite !== null, name = $('gebfname').value.trim();
  $('gebfspeichern').disabled = speichert || !gesetzt || !name;
  $('gebfname').disabled = $('gebfabbrechen').disabled = speichert;
  karteGebaeude([...gebaeudeHier().filter(g => g.id !== f.id), ...(gesetzt ? [{ id: f.id, name: name || 'Neues Gebäude', breite: f.breite, laenge: f.laenge }] : [])], null, f.id);
}

$('gebneu').addEventListener('click', () => gebaeudeFormStarten());
$('gebaendern').addEventListener('click', () => gebaeudeFormStarten(gewaehltesGebaeude()));
$('gebzurueck').addEventListener('click', () => auswaehlen(gewaehlt));
$('gebfname').addEventListener('input', gebaeudeFormZeigen);
$('gebfabbrechen').addEventListener('click', () => { if (!speichert) gebForm.neu ? auswaehlen(gewaehlt) : gebaeudeWaehlen(gebForm.id); });

$('gebform').addEventListener('submit', async e => {
  e.preventDefault();
  const f = gebForm, name = $('gebfname').value.trim();
  if (speichert || !f || f.breite === null || !name) return;
  const mein = stand;
  const neu = { id: f.id, grundstueck_id: gewaehlt, name, breite: f.breite, laenge: f.laenge };
  speichert = true;
  $('gebffehler').textContent = '';
  gebaeudeFormZeigen();
  let fehler;
  try { await gebaeudeSpeichern(neu); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (fehler) { $('gebffehler').textContent = fehler; gebaeudeFormZeigen(); return; } // Eingaben bleiben stehen
  gebaeude = [...gebaeude.filter(g => g.id !== neu.id), neu].sort(nachName);
  gebaeudeWaehlen(neu.id);
});

$('gebloeschen').addEventListener('click', async () => {
  const g = gewaehltesGebaeude();
  if (speichert || !g || !confirm(`Gebäude „${g.name}“ löschen? Alle Stockwerke, Grundrisse und To-dos darin werden mitgelöscht. Das lässt sich nicht rückgängig machen.`)) return;
  const mein = stand;
  speichert = true;
  $('gebfehler').textContent = '';
  gebaeudeKnoepfeSperren();
  let fehler;
  try { await gebaeudeLoeschen(g.id); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  gebaeudeKnoepfeSperren();
  if (fehler) { $('gebfehler').textContent = fehler; return; }
  const weg = stockwerkeVon(g.id).map(s => s.id);
  todos = todos.filter(t => !weg.includes(t.stockwerk_id)); archiv = null;
  gebaeude = gebaeude.filter(x => x.id !== g.id);
  stockwerke = stockwerke.filter(s => s.gebaeude_id !== g.id);
  auswaehlen(gewaehlt);
});

// ---------- Stockwerke ----------

function stockwerkeOeffnen() {
  const g = gewaehltesGebaeude();
  if (speichert || !g) return;
  umbenennen = neuId = null;
  $('stitel').textContent = `${g.name}: Stockwerke`;
  $('sfehler').textContent = '';
  $('sname').value = stockwerkVorschlag(stockwerkeVon(g.id));
  $('stockwerke').hidden = false;
  $('stockwerke').scrollTop = 0;
  stockwerkeZeigen();
}

function stockwerkeSchliessen() {
  if (speichert) return;
  $('stockwerke').hidden = true;
  gebaeudeWaehlen(gewGeb); // die Zahl der Stockwerke hat sich vielleicht geändert
}

// Sperrt bzw. entsperrt alles in der Ansicht; ↑ am obersten und ↓ am untersten Stockwerk bleiben gesperrt (data-fest).
function stockwerkeSperren() {
  for (const e of $('stockwerke').querySelectorAll('button, input')) e.disabled = speichert || e.dataset.fest === '1';
}

const sKnopf = (text, label, klasse, beiKlick, fest) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: klasse, textContent: text });
  b.setAttribute('aria-label', label);
  if (fest) b.dataset.fest = '1';
  b.addEventListener('click', beiKlick);
  return b;
};

// Von oben nach unten: das höchste Stockwerk zuerst.
function stockwerkeZeigen() {
  const liste = stockwerkeVon(gewGeb).sort((a, b) => b.reihenfolge - a.reihenfolge);
  $('sstatus').textContent = liste.length ? '' : 'Noch keine Stockwerke.';
  $('szeilen').replaceChildren(...liste.map((s, i) => {
    const li = document.createElement('li');
    if (umbenennen === s.id) { // Eingabe in der Zeile statt window.prompt
      const f = document.createElement('form'), feld = Object.assign(document.createElement('input'), { type: 'text', value: s.name, maxLength: 60, autocomplete: 'off' });
      feld.setAttribute('aria-label', 'Neuer Name');
      const ok = Object.assign(document.createElement('button'), { type: 'submit', textContent: 'Speichern' });
      f.addEventListener('submit', async e => { e.preventDefault(); if (feld.value.trim()) stockwerkAendern(s, { name: feld.value.trim() }); });
      f.append(feld, ok, sKnopf('Abbrechen', 'Umbenennen abbrechen', 'zweit', () => { if (!speichert) { umbenennen = null; stockwerkeZeigen(); } }));
      li.append(f);
      setTimeout(() => feld.focus(), 0);
    } else { // S10: der Name öffnet den Grundriss, ↑ ↓ Umbenennen Löschen stehen im ⋯-Menü der Zeile (ohne Internet fällt das ⋯ weg)
      li.className = 'zeile';
      const menuId = `menu-s-${s.id}`;
      const mehr = Object.assign(document.createElement('button'), { type: 'button', className: 'zweit mehr nurOnline', textContent: '⋯' });
      mehr.setAttribute('aria-label', `Mehr zu ${s.name}`);
      mehr.setAttribute('popovertarget', menuId);
      const menue = Object.assign(document.createElement('div'), { id: menuId, className: 'menue' });
      menue.setAttribute('popover', '');
      menue.append(sKnopf('Nach oben', `${s.name} nach oben`, 'nurOnline', () => stockwerkTauschen(s, 1), i === 0),
        sKnopf('Nach unten', `${s.name} nach unten`, 'nurOnline', () => stockwerkTauschen(s, -1), i === liste.length - 1),
        sKnopf('Umbenennen', `${s.name} umbenennen`, 'nurOnline', () => { if (!speichert) { umbenennen = s.id; stockwerkeZeigen(); } }),
        sKnopf('Löschen', `${s.name} löschen`, 'gefahr nurOnline', () => stockwerkLoeschenFragen(s)));
      li.append(sKnopf(s.name, `Grundriss von ${s.name}`, 'sname', () => grundrissStarten(s)), mehr, menue);
    }
    return li;
  }));
  // Ohne Stockwerke: großer Knopf "<Name> anlegen" (Vorschlag Erdgeschoss), darunter klein das Feld für einen anderen Namen
  $('sneu').classList.toggle('leer', !liste.length);
  $('sneulabel').textContent = liste.length ? 'Neues Stockwerk' : 'Oder anderer Name (z. B. nur Keller)';
  sneuBeschriften();
  stockwerkeSperren();
}

function sneuBeschriften() {
  $('shinzu').textContent = $('sneu').classList.contains('leer') ? `${$('sname').value.trim() || 'Stockwerk'} anlegen` : 'Stockwerk hinzufügen';
}
$('sname').addEventListener('input', sneuBeschriften);

// Nur die Felder, die die Datenbank für Name und Reihenfolge braucht; der Plan wird nie mitgeschickt.
const stockwerkFelder = (s, aenderung) => ({ id: s.id, grundstueck_id: s.grundstueck_id, gebaeude_id: s.gebaeude_id, name: s.name, reihenfolge: s.reihenfolge, ...aenderung });

// Speichert Stockwerke (neu oder geändert) in einer Anfrage und übernimmt sie lokal; der Plan eines vorhandenen bleibt, ein neues bekommt {}.
// true = gespeichert. Bei einem Fehler bleibt alles, wie es war (die Meldung steht oben).
async function stockwerkeSpeichernUndUebernehmen(felder) {
  const mein = stand;
  speichert = true;
  $('sfehler').textContent = '';
  stockwerkeSperren();
  let fehler;
  try { await stockwerkSpeichern(felder); } catch (x) { fehler = x.message; }
  if (mein !== stand) return false;
  speichert = false;
  stockwerkeSperren();
  if (fehler) { $('sfehler').textContent = fehler; return false; }
  for (const f of felder) {
    const s = stockwerke.find(x => x.id === f.id);
    if (s) Object.assign(s, f); else stockwerke.push({ ...f, plan: {} });
  }
  return true;
}

async function stockwerkAendern(s, aenderung) {
  if (speichert) return;
  if (await stockwerkeSpeichernUndUebernehmen([stockwerkFelder(s, aenderung)])) { umbenennen = null; stockwerkeZeigen(); }
}

// richtung 1 = nach oben (höhere reihenfolge). Tauscht mit dem Nachbarn; gleiche Werte werden dabei auseinandergezogen.
async function stockwerkTauschen(s, richtung) {
  if (speichert) return;
  const liste = stockwerkeVon(s.gebaeude_id).sort((a, b) => b.reihenfolge - a.reihenfolge);
  const n = liste[liste.indexOf(s) - richtung];
  if (!n) return;
  const felder = s.reihenfolge === n.reihenfolge
    ? [stockwerkFelder(s, { reihenfolge: s.reihenfolge + richtung })]
    : [stockwerkFelder(s, { reihenfolge: n.reihenfolge }), stockwerkFelder(n, { reihenfolge: s.reihenfolge })];
  if (await stockwerkeSpeichernUndUebernehmen(felder)) stockwerkeZeigen();
}

async function stockwerkLoeschenFragen(s) {
  if (speichert || !confirm(`Stockwerk „${s.name}“ löschen? Der Grundriss und alle To-dos darin werden mitgelöscht. Das lässt sich nicht rückgängig machen.`)) return;
  const mein = stand;
  speichert = true;
  $('sfehler').textContent = '';
  stockwerkeSperren();
  let fehler;
  try { await stockwerkLoeschen(s.id); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (fehler) { $('sfehler').textContent = fehler; stockwerkeSperren(); return; }
  stockwerke = stockwerke.filter(x => x.id !== s.id);
  todos = todos.filter(t => t.stockwerk_id !== s.id); archiv = null; // die To-dos darin sind mit weg
  if (umbenennen === s.id) umbenennen = null;
  stockwerkeZeigen();
}

$('gebstock').addEventListener('click', stockwerkeOeffnen);
$('gebgrundriss').addEventListener('click', () => gebaeudeTippen(gewGeb));
$('szu').addEventListener('click', stockwerkeSchliessen);

$('sneu').addEventListener('submit', async e => {
  e.preventDefault();
  const g = gewaehltesGebaeude(), name = $('sname').value.trim();
  if (speichert || !g || !name) return;
  neuId = neuId || crypto.randomUUID(); // bleibt nach einem Fehler gleich: ein zweiter Versuch legt nichts doppelt an
  const liste = stockwerkeVon(g.id);
  const neu = { id: neuId, grundstueck_id: g.grundstueck_id, gebaeude_id: g.id, name, reihenfolge: Math.max(-1, ...liste.map(s => s.reihenfolge)) + 1 };
  if (!(await stockwerkeSpeichernUndUebernehmen([neu]))) return; // Eingabe bleibt stehen
  neuId = null;
  $('sname').value = stockwerkVorschlag(stockwerkeVon(g.id));
  stockwerkeZeigen();
  const s = stockwerke.find(x => x.id === neu.id);
  if (s) grundrissStarten(s); // das neue Stockwerk geht gleich im Grundriss auf
});

// ---------- Grundriss ----------

// Der Editor (grundriss.js) liegt über allem. Er bekommt den Plan, die App speichert, was er zurückgibt.
function grundrissStarten(s) {
  const g = gewaehltesGebaeude();
  if (speichert || !g) return;
  const mein = stand;
  const liste = stockwerkeVon(g.id).sort((a, b) => a.reihenfolge - b.reihenfolge), i = liste.indexOf(s);
  try {
    grundrissOeffnen({
      titel: `${g.name} · ${s.name}`,
      // ▲/▼ im Kopf (nur bei mehr als einem Stockwerk): höher = höhere Reihenfolge
      stockwerkWechsel: liste.length > 1 ? { hoch: i < liste.length - 1, tief: i > 0, gehen: r => grundrissStarten(liste[i + r]) } : null,
      plan: structuredClone(s.plan),
      bearbeitbar: matchMedia('(pointer: fine)').matches && !nurAnsicht, // Zeichnen nur am PC, am Handy nur ansehen (To-dos setzen geht überall)
      nurlesenText: nurAnsicht ? 'Ohne Internet nur ansehen.' : undefined,
      todos: planTodos(s.id),
      beiTodoNeu: nurAnsicht ? undefined : (x, y) => formOeffnen(null, null, { stockwerk: s.id, x, y }),
      beiTodoTippen: id => formOeffnen(id),
      pausiert: () => !$('todo').hidden,
      speichern: async plan => {
        if (speichert) throw new Error('Es läuft schon eine Speicherung. Bitte warte kurz.');
        speichert = true;
        stockwerkeSperren();
        try { await stockwerkPlanSpeichern(s.id, plan); }
        finally { if (mein === stand) { speichert = false; stockwerkeSperren(); } }
        const x = mein === stand && stockwerke.find(y => y.id === s.id);
        if (x) x.plan = structuredClone(plan);
      },
      beiSchliessen: () => { if (mein === stand) stockwerkeZeigen(); },
    });
  } catch (x) { $('sfehler').textContent = $('gebfehler').textContent = x.message; } // ein Fehler muss auch in der Leiste unter der Karte zu sehen sein
}


// ---------- To-dos ----------

// Stelle antippen: für ein neues To-do (aus dem Grundstück) oder "Stelle ändern" (aus dem offenen Formular).
function setzenStarten() {
  leisteZeigen('setzen');
  karteGrundstuecke(grundstuecke, null, offeneZahlen()); // nicht antippbar, das Tippen geht an die Karte
  karteTodos(todosHier().filter(t => !bearbeitet || t.id !== bearbeitet.id), null);
  karteGebaeude(gebaeudeHier(), null);
  karteEntwurf(bearbeitet && [bearbeitet.breite, bearbeitet.laenge]);
  karteTippen(l => {
    if (!bearbeitet) return formOeffnen(null, l);
    bearbeitet.breite = l.lat; bearbeitet.laenge = l.lng;
    formZeigen();
  });
}

// id = vorhandenes To-do öffnen; ohne id ein neues an der Stelle stelle ({lat, lng}) auf der Karte
// oder, mit plan = {stockwerk, x, y}, im Grundriss (der Editor bleibt darunter offen).
function formOeffnen(id, stelle, plan) {
  if (speichert) return;
  const t = id && todos.find(x => x.id === id);
  bearbeitet = t
    ? { id: t.id, neu: false, breite: t.breite, laenge: t.laenge, stockwerk: t.stockwerk_id, planX: t.plan_x, planY: t.plan_y, bildpfad: t.bildpfad, bild: null }
    : { id: crypto.randomUUID(), neu: true, breite: plan ? null : stelle.lat, laenge: plan ? null : stelle.lng, stockwerk: plan ? plan.stockwerk : null, planX: plan ? plan.x : null, planY: plan ? plan.y : null, bildpfad: null, bild: null };
  $('tkopf').textContent = t ? 'To-do' : 'Neues To-do';
  $('ttitel').value = t ? t.titel : '';
  $('tbeschreibung').value = (t && t.beschreibung) || '';
  $('tfaellig').value = (t && t.faellig_am) || '';
  $('twichtig').value = t ? t.wichtigkeit : 'normal';
  $('tmaterial').replaceChildren(...(t ? t.material : []).map(m => materialZeile(m.text, m.erledigt)));
  $('tfehler').textContent = '';
  $('tloeschen').hidden = $('terledigt').hidden = !t;
  $('tstelle').hidden = !!bearbeitet.stockwerk; // im Grundriss: löschen und neu setzen
  $('tabbrechen').textContent = nurAnsicht ? 'Schließen' : 'Abbrechen';
  for (const e of $('tfelder').querySelectorAll('input, textarea, select')) e.disabled = nurAnsicht; // ohne Internet nur lesen (die Knöpfe bleiben, der Schließen-Knopf auch)
  bildZeigen();
  formZeigen();
  bearbeitet.start = formStand();
  $('todo').scrollTop = 0;
}

function formZeigen() {
  if (bearbeitet.stockwerk) $('todo').hidden = false; // Grundriss: Leiste und Karte bleiben, wie sie sind
  else { karteTippen(null); karteEntwurf(null); leisteZeigen('todo'); }
  todoKnoepfe();
}

function formSchliessen() {
  const stockwerk = bearbeitet.stockwerk;
  bearbeitet = null;
  vorschauWeg();
  if (!stockwerk) return auswaehlen(gewaehlt);
  $('todo').hidden = true; // zurück zum Editor, der darunter offen geblieben ist
  grundrissTodos(planTodos(stockwerk));
}

function todoKnoepfe() {
  $('tfelder').disabled = speichert;
  $('tspeichern').disabled = speichert || bildArbeit > 0 || !$('ttitel').value.trim();
}

function materialZeile(text = '', erledigt = false) {
  const li = document.createElement('li');
  const haken = Object.assign(document.createElement('input'), { type: 'checkbox', checked: erledigt });
  const feld = Object.assign(document.createElement('input'), { type: 'text', value: text, maxLength: 100, autocomplete: 'off' });
  const weg = Object.assign(document.createElement('button'), { type: 'button', className: 'zweit nurOnline', textContent: '✕' });
  haken.setAttribute('aria-label', 'Abgehakt');
  feld.setAttribute('aria-label', 'Material');
  weg.setAttribute('aria-label', 'Material entfernen');
  weg.addEventListener('click', () => li.remove());
  li.append(haken, feld, weg);
  return li;
}

// Leere Zeilen fallen beim Speichern weg.
const materialListe = () => [...$('tmaterial').children]
  .map(li => ({ text: li.children[1].value.trim(), erledigt: li.children[0].checked }))
  .filter(m => m.text);

const formStand = () => JSON.stringify([$('ttitel').value, $('tbeschreibung').value, $('tfaellig').value, $('twichtig').value,
  materialListe(), bearbeitet.breite, bearbeitet.laenge, bearbeitet.planX, bearbeitet.planY, bearbeitet.bild && (bearbeitet.bild.pfad || bearbeitet.bild)]);

function vorschauWeg() {
  if (vorschauUrl) URL.revokeObjectURL(vorschauUrl);
  vorschauUrl = null;
}

// Neues Foto aus dem Speicher des Browsers, gespeichertes über eine Adresse vom Bildspeicher.
function bildZeigen() {
  const b = bearbeitet, img = $('tvorschau'), text = $('tbildtext');
  vorschauWeg();
  img.hidden = true; img.removeAttribute('src');
  const hatBild = !!(b.bild ? b.bild.blob : b.bildpfad);
  $('tbildweg').hidden = !hatBild;
  $('tfoto').textContent = hatBild ? 'Anderes Foto' : 'Foto wählen';
  if (b.bild && b.bild.blob) { img.src = vorschauUrl = URL.createObjectURL(b.bild.blob); img.hidden = false; text.textContent = ''; return; }
  if (!hatBild) { text.textContent = 'Kein Bild.'; return; }
  text.textContent = 'Bild wird geladen …';
  const mein = stand;
  bildAdresse(b.bildpfad).then(url => {
    if (mein !== stand || bearbeitet !== b || b.bild) return; // inzwischen anderes Formular oder anderes Bild
    img.src = url; img.hidden = false; text.textContent = '';
  }, x => { if (mein === stand && bearbeitet === b && !b.bild) text.textContent = x.message; });
}

$('tvorschau').addEventListener('error', () => {
  if (!$('tvorschau').getAttribute('src')) return;
  $('tvorschau').hidden = true;
  $('tbildtext').textContent = 'Das Bild konnte nicht geladen werden.';
});

$('tneu').addEventListener('click', () => { if (!speichert) { bearbeitet = null; setzenStarten(); } });
$('sabbrechen').addEventListener('click', () => (bearbeitet ? formZeigen() : auswaehlen(gewaehlt)));
$('tstelle').addEventListener('click', () => { if (!speichert) setzenStarten(); });
$('ttitel').addEventListener('input', todoKnoepfe);
$('tmatneu').addEventListener('click', () => {
  const li = materialZeile();
  $('tmaterial').append(li);
  li.children[1].focus();
});
$('tfoto').addEventListener('click', () => $('tdatei').click());
$('tbildweg').addEventListener('click', () => {
  bearbeitet.bild = bearbeitet.bildpfad ? 'weg' : null;
  bildZeigen();
});

$('tdatei').addEventListener('change', async () => {
  const datei = $('tdatei').files[0], b = bearbeitet;
  $('tdatei').value = ''; // dasselbe Foto noch einmal wählen löst sonst nichts aus
  if (!datei || !b) return;
  bildArbeit++;
  $('tbildtext').textContent = 'Bild wird verkleinert …';
  todoKnoepfe();
  let blob;
  try { blob = await bildVerkleinern(datei); } catch { blob = null; }
  bildArbeit--;
  if (bearbeitet !== b) return;
  // Fester Pfad je Foto: ein zweiter Speicherversuch überschreibt dieselbe Datei.
  if (blob) b.bild = { pfad: `${konto}/${b.id}-${Date.now()}.jpg`, blob };
  bildZeigen();
  if (!blob) $('tbildtext').textContent = 'Das Foto konnte nicht gelesen werden. Bitte ein anderes wählen.';
  todoKnoepfe();
});

$('tabbrechen').addEventListener('click', () => {
  if (speichert || (formStand() !== bearbeitet.start && !confirm('Änderungen verwerfen?'))) return;
  formSchliessen();
});

$('todo').addEventListener('submit', async e => {
  e.preventDefault();
  const b = bearbeitet, titel = $('ttitel').value.trim();
  if (speichert || bildArbeit || !titel) return;
  const mein = stand;
  const neu = {
    id: b.id, grundstueck_id: gewaehlt, stockwerk_id: b.stockwerk, titel, beschreibung: $('tbeschreibung').value.trim() || null,
    bildpfad: b.bild === 'weg' ? null : b.bild ? b.bild.pfad : b.bildpfad,
    faellig_am: $('tfaellig').value || null, wichtigkeit: $('twichtig').value, material: materialListe(),
    breite: b.breite, laenge: b.laenge, plan_x: b.planX, plan_y: b.planY,
  };
  speichert = true;
  $('tfehler').textContent = '';
  todoKnoepfe();
  let fehler;
  try {
    if (b.bild && b.bild.blob) await bildHochladen(b.bild.pfad, b.bild.blob);
    await todoSpeichern(neu);
  } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (fehler) { $('tfehler').textContent = fehler; todoKnoepfe(); return; } // Eingaben bleiben stehen
  if (b.bildpfad && b.bildpfad !== neu.bildpfad) bilderWeg([b.bildpfad]); // ersetztes oder entferntes Bild
  todos = [...todos.filter(t => t.id !== neu.id), neu];
  formSchliessen();
});

$('tloeschen').addEventListener('click', async () => {
  const b = bearbeitet;
  if (speichert || b.neu || !confirm('To-do löschen? Das lässt sich nicht rückgängig machen.')) return;
  const mein = stand;
  speichert = true;
  $('tfehler').textContent = '';
  todoKnoepfe();
  let fehler;
  try { await todoLoeschen(b.id, b.bildpfad); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (fehler) { $('tfehler').textContent = fehler; todoKnoepfe(); return; }
  todos = todos.filter(t => t.id !== b.id);
  formSchliessen();
});

// Als erledigt abhaken (Archiv). Ungespeicherte Eingaben im Formular gehen dabei verloren, darum die Rückfrage.
$('terledigt').addEventListener('click', async () => {
  const b = bearbeitet;
  if (speichert || b.neu || (formStand() !== b.start && !confirm('Ungespeicherte Änderungen gehen verloren. Trotzdem als erledigt abhaken?'))) return;
  const mein = stand;
  speichert = true;
  $('tfehler').textContent = '';
  todoKnoepfe();
  let fehler;
  try { await todoErledigtSetzen(b.id, new Date().toISOString()); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (fehler) { $('tfehler').textContent = fehler; todoKnoepfe(); return; }
  todos = todos.filter(t => t.id !== b.id);
  archiv = null;
  formSchliessen();
});

// ---------- Liste und Archiv ----------

const grundstueckName = id => (grundstuecke.find(g => g.id === id) || {}).name || '';
// "Wiese" oder, für ein To-do im Grundriss, "Wiese · Scheune, Erdgeschoss".
function ortName(t) {
  const s = t.stockwerk_id && stockwerke.find(x => x.id === t.stockwerk_id), g = s && gebaeude.find(x => x.id === s.gebaeude_id);
  return grundstueckName(t.grundstueck_id) + (s ? ` · ${g ? g.name + ', ' : ''}${s.name}` : '');
}
const datum = text => new Date(text.length === 10 ? text + 'T00:00' : text).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); // "2027-01-31" (Ortszeit) und ISO-Zeiten

function listeOeffnen() {
  if (speichert) return;
  listeAnsicht = 'offen'; archiv = null;
  $('lgrund').replaceChildren(new Option('Alle', ''), ...grundstuecke.map(g => new Option(g.name, g.id)));
  $('lwichtig').value = $('lsuche').value = '';
  $('liste').hidden = false;
  $('liste').scrollTop = 0;
  listeZeigen();
}

function listeSchliessen() {
  $('liste').hidden = true;
  archiv = null;
}

// Eine Zeile: Text (antippbar, wenn beiTippen gesetzt) und ein Knopf rechts daneben.
function listenZeile(t, info, beiTippen, knopfText, knopfLabel, beiKnopf) {
  const li = document.createElement('li'), text = document.createElement(beiTippen ? 'button' : 'div');
  text.className = 'ltext';
  if (beiTippen) { text.type = 'button'; text.addEventListener('click', beiTippen); }
  const punkt = document.createElement('span'), titel = document.createElement('b'), zusatz = document.createElement('small');
  punkt.className = 'wpunkt ' + t.wichtigkeit;
  punkt.title = 'Wichtigkeit: ' + t.wichtigkeit;
  titel.textContent = t.titel;
  zusatz.textContent = info;
  text.append(punkt, titel, zusatz);
  const knopf = Object.assign(document.createElement('button'), { type: 'button', className: 'zweit nurOnline', textContent: knopfText, disabled: speichert });
  knopf.setAttribute('aria-label', knopfLabel);
  knopf.addEventListener('click', beiKnopf);
  li.append(text, knopf);
  return li;
}

function listeZeigen() {
  const offen = listeAnsicht === 'offen';
  for (const b of document.querySelectorAll('#lreiter button')) b.setAttribute('aria-pressed', b.dataset.ansicht === listeAnsicht);
  $('lfehler').textContent = '';
  if (!offen && !archiv) return archivHolen();
  const alle = offen ? todos : archiv;
  const liste = todosFiltern(alle, { grundstueck: $('lgrund').value, wichtigkeit: $('lwichtig').value, suche: $('lsuche').value });
  const heute = new Date().toLocaleDateString('sv'); // JJJJ-MM-TT in Ortszeit, vergleichbar mit faellig_am
  $('lstatus').textContent = liste.length ? `${liste.length} To-do${liste.length === 1 ? '' : 's'}`
    : alle.length ? 'Nichts gefunden.' : offen ? 'Keine offenen To-dos.' : 'Das Archiv ist leer.';
  $('lzeilen').replaceChildren(...(offen ? offeneSortieren(liste) : archivSortieren(liste)).map(t => offen
    ? listenZeile(t, [ortName(t), t.faellig_am && `fällig ${datum(t.faellig_am)}${t.faellig_am < heute ? ' (überfällig)' : ''}`].filter(Boolean).join(' · '),
      () => springen(t), '✓', 'Als erledigt abhaken', () => erledigtSetzen(t, true))
    : listenZeile(t, `${ortName(t)} · erledigt am ${datum(t.erledigt_am)}`,
      null, 'Zurückholen', 'Aus dem Archiv zurückholen', () => erledigtSetzen(t, false))));
}

async function archivHolen() {
  const mein = stand;
  $('lstatus').textContent = 'Archiv wird geladen …';
  $('lzeilen').replaceChildren();
  let geladen, fehler;
  try { geladen = await archivLaden(); } catch (x) { fehler = x.message; }
  if (mein !== stand || $('liste').hidden || listeAnsicht !== 'archiv') return;
  if (fehler) { $('lstatus').textContent = ''; $('lfehler').textContent = fehler; return; } // Ladefehler nie als "leeres Archiv" zeigen; der Reiter lädt neu
  archiv = geladen;
  listeZeigen();
}

// Aus der Liste zur Stelle springen: Grundstück öffnen und nah an das To-do zoomen.
function springen(t) {
  if (speichert) return;
  listeSchliessen();
  auswaehlen(t.grundstueck_id);
  const s = t.stockwerk_id && stockwerke.find(x => x.id === t.stockwerk_id);
  if (!s) return karteAufPunkt(t.breite, t.laenge);
  gebaeudeWaehlen(s.gebaeude_id); // To-do im Grundriss: Gebäude, Stockwerke und Grundriss öffnen
  stockwerkeOeffnen();
  grundrissStarten(s);
}

// abhaken = true: aus der offenen Liste ins Archiv; false: zurück in die offene Liste.
async function erledigtSetzen(t, abhaken) {
  if (speichert) return;
  const mein = stand;
  speichert = true;
  listeZeigen();
  let fehler;
  try { await todoErledigtSetzen(t.id, abhaken ? new Date().toISOString() : null); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  speichert = false;
  if (!fehler) {
    if (abhaken) { todos = todos.filter(x => x.id !== t.id); archiv = null; }
    else { archiv = archiv.filter(x => x.id !== t.id); const { erledigt_am, ...offen } = t; todos = [...todos, offen]; }
    karteGrundstuecke(grundstuecke, auswaehlen, offeneZahlen(), gewaehlt); // Zahlen hinter den Namen
  }
  listeZeigen();
  if (fehler) $('lfehler').textContent = fehler;
}

$('lauf').addEventListener('click', listeOeffnen);
$('lzu').addEventListener('click', listeSchliessen);
$('lreiter').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b && !speichert) { listeAnsicht = b.dataset.ansicht; listeZeigen(); }
});
for (const id of ['lgrund', 'lwichtig', 'lsuche']) $(id).addEventListener('input', () => { if (listeAnsicht === 'offen' || archiv) listeZeigen(); });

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

// Service Worker: nach einem Update lädt sich die Seite einmal selbst neu (nicht beim ersten Besuch, nicht mitten in einer Zeichnung oder einem To-do).
if ('serviceWorker' in navigator) {
  const hatteWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hatteWorker && $('zeichnen').hidden && $('todo').hidden && $('setzen').hidden && $('liste').hidden
      && $('gebform').hidden && $('stockwerke').hidden && (!$('grundriss') || $('grundriss').hidden)) location.reload();
  });
  navigator.serviceWorker.register('sw.js');
}
