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
let todos = [];         // offene To-dos auf der Karte, Felder wie TODO_SPALTEN in daten.js
// Offenes To-do-Formular: {id, neu, breite, laenge, bildpfad (gespeichertes Bild), bild, start}.
// bild: null = unverändert, 'weg' = entfernen, {pfad, blob} = neues Foto. start = Formularstand beim Öffnen (für "Änderungen verwerfen?").
let bearbeitet = null;
let listeAnsicht = 'offen'; // 'offen' | 'archiv'
let archiv = null;      // erledigte To-dos, null = noch nicht geladen (wird bei jedem Öffnen der Liste neu geholt)
let bildArbeit = 0;     // Fotos, die gerade verkleinert werden
let vorschauUrl = null; // Adresse des neuen Fotos im Speicher des Browsers

// Ansicht umschalten. Beide Ansichten sind anfangs versteckt, daher blitzt nichts auf.
beiSitzungsaenderung(sitzung => {
  $('anmeldung').hidden = !!sitzung;
  $('start').hidden = !sitzung;
  if (sitzung) $('passwort').value = '';
  const neu = sitzung ? sitzung.user.id : null;
  if (neu === konto) return;
  konto = neu; stand++; bereich = mitte = gewaehlt = zeichnung = bearbeitet = null; grundstuecke = []; todos = []; archiv = null; speichert = false;
  $('liste').hidden = true;
  $('name').value = $('gname').textContent = $('zfehler').textContent = $('gfehler').textContent = '';
  vorschauWeg();
  if (neu) karteStarten();
  karteTippen(null); karteZeigen(null); karteEntwurf(null); karteGrundstuecke([]); karteZeichnung(null); karteTodos([], null);
  if (!neu) return;
  karteAusschnitt(null);
  // Nicht im Rückruf abwarten: supabase-js verklemmt sich sonst (Supabase-Doku).
  const mein = stand;
  setTimeout(() => mein === stand && bereichLaden(), 0);
});

// Unter der Karte zeigt die Leiste genau eine dieser Gruppen.
function leisteZeigen(name) {
  for (const id of ['laden', 'bereichsknoepfe', 'grundstueck', 'zeichnen', 'setzen', 'einrichten', 'todo']) $(id).hidden = id !== name;
}

// {grundstueck_id: Zahl der offenen To-dos}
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
  let geladen, fehler;
  try { geladen = await Promise.all([startbereichLaden(), grundstueckeLaden(), todosLaden()]); } catch (x) { fehler = x.message; }
  if (mein !== stand) return;
  if (fehler) { // Fehler ist nicht "noch kein Startbereich": nichts einrichten, sonst würde man ihn überschreiben
    $('ladetext').textContent = fehler;
    $('nochmal').hidden = false;
    return;
  }
  [bereich, grundstuecke, todos] = geladen;
  if (bereich) ansehen(); else einrichten();
}

// Übersicht: Startbereich und alle Grundstücke, antippbar.
function ansehen() {
  gewaehlt = zeichnung = null;
  leisteZeigen('bereichsknoepfe'); // zuerst: die Karte wird dadurch höher, der Ausschnitt braucht die neue Größe
  karteTippen(null); karteEntwurf(null); karteZeichnung(null); karteTodos([], null); karteZeigen(bereich);
  karteGrundstuecke(grundstuecke, auswaehlen, offeneZahlen()); karteAusschnitt(bereich);
}

const gewaehltesGrundstueck = () => grundstuecke.find(g => g.id === gewaehlt);

function auswaehlen(id) {
  if (speichert) return; // während des Löschens
  gewaehlt = id; zeichnung = null;
  const g = gewaehltesGrundstueck(), n = todosHier().length;
  $('gname').textContent = g.name;
  $('gzahl').textContent = n ? `${n} offene${n === 1 ? 's' : ''} To-do${n === 1 ? '' : 's'}` : 'Noch keine To-dos.';
  $('gfehler').textContent = '';
  grundstueckKnoepfeSperren(); // Abmelden mitten im Löschen ließe sie sonst gesperrt
  leisteZeigen('grundstueck');
  karteTippen(null); karteEntwurf(null); karteZeichnung(null); karteGrundstuecke(grundstuecke, auswaehlen, offeneZahlen(), id);
  karteTodos(todosHier(), formOeffnen);
  karteAufUmriss(g.umriss);
}

const todosHier = () => todos.filter(t => t.grundstueck_id === gewaehlt);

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
  todos = todos.filter(t => t.grundstueck_id !== g.id);
  ansehen();
});

// ---------- To-dos ----------

// Stelle antippen: für ein neues To-do (aus dem Grundstück) oder "Stelle ändern" (aus dem offenen Formular).
function setzenStarten() {
  leisteZeigen('setzen');
  karteGrundstuecke(grundstuecke, null, offeneZahlen()); // nicht antippbar, das Tippen geht an die Karte
  karteTodos(todosHier().filter(t => !bearbeitet || t.id !== bearbeitet.id), null);
  karteEntwurf(bearbeitet && [bearbeitet.breite, bearbeitet.laenge]);
  karteTippen(l => {
    if (!bearbeitet) return formOeffnen(null, l);
    bearbeitet.breite = l.lat; bearbeitet.laenge = l.lng;
    formZeigen();
  });
}

// id = vorhandenes To-do öffnen; ohne id ein neues an der Stelle stelle ({lat, lng}).
function formOeffnen(id, stelle) {
  if (speichert) return;
  const t = id && todos.find(x => x.id === id);
  bearbeitet = t
    ? { id: t.id, neu: false, breite: t.breite, laenge: t.laenge, bildpfad: t.bildpfad, bild: null }
    : { id: crypto.randomUUID(), neu: true, breite: stelle.lat, laenge: stelle.lng, bildpfad: null, bild: null };
  $('tkopf').textContent = t ? 'To-do' : 'Neues To-do';
  $('ttitel').value = t ? t.titel : '';
  $('tbeschreibung').value = (t && t.beschreibung) || '';
  $('tfaellig').value = (t && t.faellig_am) || '';
  $('twichtig').value = t ? t.wichtigkeit : 'normal';
  $('tmaterial').replaceChildren(...(t ? t.material : []).map(m => materialZeile(m.text, m.erledigt)));
  $('tfehler').textContent = '';
  $('tloeschen').hidden = $('terledigt').hidden = !t;
  bildZeigen();
  formZeigen();
  bearbeitet.start = formStand();
  $('todo').scrollTop = 0;
}

function formZeigen() {
  karteTippen(null); karteEntwurf(null);
  leisteZeigen('todo');
  todoKnoepfe();
}

function formSchliessen() {
  bearbeitet = null;
  vorschauWeg();
  auswaehlen(gewaehlt);
}

function todoKnoepfe() {
  $('tfelder').disabled = speichert;
  $('tspeichern').disabled = speichert || bildArbeit > 0 || !$('ttitel').value.trim();
}

function materialZeile(text = '', erledigt = false) {
  const li = document.createElement('li');
  const haken = Object.assign(document.createElement('input'), { type: 'checkbox', checked: erledigt });
  const feld = Object.assign(document.createElement('input'), { type: 'text', value: text, maxLength: 100, autocomplete: 'off' });
  const weg = Object.assign(document.createElement('button'), { type: 'button', className: 'zweit', textContent: '✕' });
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
  materialListe(), bearbeitet.breite, bearbeitet.laenge, bearbeitet.bild && (bearbeitet.bild.pfad || bearbeitet.bild)]);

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
    id: b.id, grundstueck_id: gewaehlt, titel, beschreibung: $('tbeschreibung').value.trim() || null,
    bildpfad: b.bild === 'weg' ? null : b.bild ? b.bild.pfad : b.bildpfad,
    faellig_am: $('tfaellig').value || null, wichtigkeit: $('twichtig').value, material: materialListe(),
    breite: b.breite, laenge: b.laenge,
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
  const knopf = Object.assign(document.createElement('button'), { type: 'button', className: 'zweit', textContent: knopfText, disabled: speichert });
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
    ? listenZeile(t, [grundstueckName(t.grundstueck_id), t.faellig_am && `fällig ${datum(t.faellig_am)}${t.faellig_am < heute ? ' (überfällig)' : ''}`].filter(Boolean).join(' · '),
      () => springen(t), '✓', 'Als erledigt abhaken', () => erledigtSetzen(t, true))
    : listenZeile(t, `${grundstueckName(t.grundstueck_id)} · erledigt am ${datum(t.erledigt_am)}`,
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
  karteAufPunkt(t.breite, t.laenge);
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
    if (hatteWorker && $('zeichnen').hidden && $('todo').hidden && $('setzen').hidden && $('liste').hidden) location.reload();
  });
  navigator.serviceWorker.register('sw.js');
}
