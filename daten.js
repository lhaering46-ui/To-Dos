// Einzige Datei, die mit Supabase spricht (Plan: späterer Umzug soll möglich bleiben).
// Beide Werte kommen aus dem Supabase-Dashboard (Project Settings > API). Nur der ÖFFENTLICHE Schlüssel
// (sb_publishable_... bzw. "anon"), niemals der geheime (sb_secret_... / service_role).
const SUPABASE_URL = 'https://pphqopzeqgvgzjmphjnx.supabase.co';
const SUPABASE_SCHLUESSEL = 'sb_publishable_dlCeWXvc2xDG_I-e0ofJXA_ePhkhXCv';

// Eigener Speichername, weil unter derselben Adresse andere Apps liegen.
const SPEICHERNAME = 'todos-sitzung';
const db = SUPABASE_URL && SUPABASE_SCHLUESSEL
  ? supabase.createClient(SUPABASE_URL, SUPABASE_SCHLUESSEL, { auth: { storageKey: SPEICHERNAME } })
  : null;

const NICHT_EINGERICHTET = 'Die App ist noch nicht eingerichtet: Supabase-Adresse und Schlüssel fehlen in daten.js.';

// Gemeinsam für Anmeldung und Daten: Server weg oder kein Netz.
function verbindungsText() {
  return navigator.onLine
    ? 'Der Server ist nicht erreichbar. Vielleicht ist das Supabase-Projekt pausiert (nach einer Woche ohne Nutzung). Dann auf der Supabase-Webseite neu starten.'
    : 'Kein Internet. Bitte prüfe die Verbindung und versuche es noch einmal.';
}

function fehlerText(e) {
  if (e.code === 'invalid_credentials') return 'E-Mail oder Passwort stimmt nicht.';
  if (e.status === 429) return 'Zu viele Versuche. Bitte warte ein paar Minuten und versuche es dann noch einmal.';
  if (e.name === 'AuthRetryableFetchError' || e.name === 'AuthUnknownError' || e.status >= 500) return verbindungsText();
  return 'Die Anmeldung hat nicht geklappt. Bitte versuche es noch einmal.';
}

// Wirft einen Error mit deutschem Text.
async function anmelden(email, passwort) {
  if (!db) throw new Error(NICHT_EINGERICHTET);
  let fehler;
  try {
    ({ error: fehler } = await db.auth.signInWithPassword({ email, password: passwort }));
  } catch (e) { fehler = e; }
  if (fehler) throw new Error(fehlerText(fehler));
}

// Nur dieses Gerät; die Sitzung wird vor der Anfrage lokal gelöscht, es geht also auch ohne Netz.
async function abmelden() {
  zwischenLoeschen();
  if (db) await db.auth.signOut({ scope: 'local' });
}

// Zwischenspeicher für "Ansehen ohne Internet": der zuletzt geladene Stand eines Kontos (Startbereich, Grundstücke, offene To-dos,
// Gebäude, Stockwerke mit Plänen) im Speicher des Browsers. Ohne Bilder und ohne Archiv. Beim Abmelden wird er gelöscht.
const ZWISCHENNAME = 'todos-zwischenspeicher';
function zwischenSpeichern(konto, daten) {
  try { localStorage.setItem(ZWISCHENNAME, JSON.stringify({ konto, zeit: Date.now(), daten })); } catch { /* voll oder gesperrt: dann eben ohne */ }
}
// {zeit, daten} oder null, wenn nichts da ist oder der Speicher zu einem anderen Konto gehört.
function zwischenLesen(konto) {
  try { const z = JSON.parse(localStorage.getItem(ZWISCHENNAME)); return z && z.konto === konto && Array.isArray(z.daten) && z.daten[0] ? z : null; } catch { return null; }
}
function zwischenLoeschen() {
  try { localStorage.removeItem(ZWISCHENNAME); } catch { /* egal */ }
}

// Gespeicherte Sitzung ohne Netz lesen. supabase-js behält sie auch dann, wenn die Erneuerung nur am Netz scheitert.
function gespeicherteSitzung() {
  try { const s = JSON.parse(localStorage.getItem(SPEICHERNAME)); return s && s.refresh_token ? s : null; } catch { return null; }
}

// fn(sitzung) läuft sofort mit der gespeicherten Sitzung (supabase-js würde ohne Netz bis zu 30 Sekunden
// mit der Erneuerung eines abgelaufenen Tokens warten) und danach bei jeder Änderung. null = nicht angemeldet.
// Wird die Erneuerung vom Server abgelehnt, kommt SIGNED_OUT und die Anmeldeseite erscheint.
function beiSitzungsaenderung(fn) {
  fn(db ? gespeicherteSitzung() : null);
  if (db) db.auth.onAuthStateChange((ereignis, sitzung) => fn(sitzung || (ereignis === 'INITIAL_SESSION' ? gespeicherteSitzung() : null)));
}

// Antwort von Supabase auswerten: Daten oder Error mit deutschem Text. fehler = Satz für "sonstiger Fehler".
// Kein Netz liefert status 0, ein abgelaufenes Login 401.
async function datenAnfrage(fehler, anfrage) {
  if (!db) throw new Error(NICHT_EINGERICHTET);
  let r;
  try { r = await anfrage(); } catch (e) { r = { error: e, status: 0 }; }
  if (!r.error) return r.data;
  const status = r.status || r.error.status; // Datenbank: r.status, Bildspeicher: error.status
  if (!status || status >= 500) throw Object.assign(new Error(verbindungsText()), { verbindung: true }); // verbindung: dann zeigt die App den Zwischenspeicher
  if (status === 401) throw new Error('Die Anmeldung ist abgelaufen. Bitte melde dich ab und wieder an.');
  throw new Error(`${fehler} Bitte versuche es noch einmal.`);
}

// {breite, laenge, umkreis_km} oder null, wenn noch kein Startbereich gespeichert ist (Fehler werfen, nie null).
function startbereichLaden() {
  return datenAnfrage('Der Startbereich konnte nicht geladen werden.', () => db.from('einstellungen').select('breite, laenge, umkreis_km').maybeSingle());
}

// "konto" setzt die Datenbank selbst (auth.uid()); der Upsert trifft damit die eigene Zeile.
// "adresse" ist in der Tabelle Pflicht, gebraucht wird sie ohne Adresssuche nicht: leer lassen.
function startbereichSpeichern(breite, laenge, umkreis_km) {
  return datenAnfrage('Der Startbereich konnte nicht gespeichert werden.', () =>
    db.from('einstellungen').upsert({ adresse: '', breite, laenge, umkreis_km }, { onConflict: 'konto' }));
}

// [{id, name, umriss}], nach Name sortiert. umriss = [[breite, laenge], ...], mindestens 3 Ecken, nicht geschlossen.
function grundstueckeLaden() {
  return datenAnfrage('Die Grundstücke konnten nicht geladen werden.', () => db.from('grundstuecke').select('id, name, umriss').order('name'));
}

// Anlegen und Ändern in einem: die id kommt aus der App, ein zweiter Versuch nach verlorener Antwort legt also nichts doppelt an.
function grundstueckSpeichern({ id, name, umriss }) {
  return datenAnfrage('Das Grundstück konnte nicht gespeichert werden.', () => db.from('grundstuecke').upsert({ id, name, umriss }, { onConflict: 'id' }));
}

// Die Datenbank löscht die To-dos mit, ihre Bilder aber nicht: die Pfade vorher holen (auch erledigte To-dos).
async function grundstueckLoeschen(id) {
  const fehler = 'Das Grundstück konnte nicht gelöscht werden.';
  const bilder = await datenAnfrage(fehler, () => db.from('todos').select('bildpfad').eq('grundstueck_id', id).not('bildpfad', 'is', null));
  await datenAnfrage(fehler, () => db.from('grundstuecke').delete().eq('id', id));
  bilderWeg(bilder.map(b => b.bildpfad));
}

// [{id, grundstueck_id, name, breite, laenge}], nach Name sortiert.
function gebaeudeLaden() {
  return datenAnfrage('Die Gebäude konnten nicht geladen werden.', () => db.from('gebaeude').select('id, grundstueck_id, name, breite, laenge').order('name'));
}

// Anlegen und Ändern in einem, die id kommt aus der App (wie bei Grundstücken). g hat genau die Felder von oben.
function gebaeudeSpeichern(g) {
  return datenAnfrage('Das Gebäude konnte nicht gespeichert werden.', () => db.from('gebaeude').upsert(g, { onConflict: 'id' }));
}

// Die Datenbank löscht Stockwerke und To-dos mit, die Bilder der To-dos aber nicht: die Pfade vorher holen.
async function gebaeudeLoeschen(id) {
  const fehler = 'Das Gebäude konnte nicht gelöscht werden.';
  const ids = (await datenAnfrage(fehler, () => db.from('stockwerke').select('id').eq('gebaeude_id', id))).map(s => s.id);
  const pfade = await bildpfadeVon(fehler, ids);
  await datenAnfrage(fehler, () => db.from('gebaeude').delete().eq('id', id));
  bilderWeg(pfade);
}

// Bildpfade aller To-dos (auch erledigter) in den Stockwerken mit diesen ids.
async function bildpfadeVon(fehler, stockwerkIds) {
  if (!stockwerkIds.length) return [];
  const z = await datenAnfrage(fehler, () => db.from('todos').select('bildpfad').in('stockwerk_id', stockwerkIds).not('bildpfad', 'is', null));
  return z.map(b => b.bildpfad);
}

// [{id, grundstueck_id, gebaeude_id, name, reihenfolge, plan}], nach reihenfolge (unten zuerst).
function stockwerkeLaden() {
  return datenAnfrage('Die Stockwerke konnten nicht geladen werden.', () =>
    db.from('stockwerke').select('id, grundstueck_id, gebaeude_id, name, reihenfolge, plan').order('reihenfolge'));
}

// Anlegen und Ändern von Name und Reihenfolge. s = Stockwerk {id, grundstueck_id, gebaeude_id, name, reihenfolge} oder eine Liste davon
// (eine Anfrage, also alles oder nichts). OHNE plan: der Upsert lässt die Spalte dann unangetastet, ein neues Stockwerk bekommt {}.
function stockwerkSpeichern(s) {
  return datenAnfrage('Das Stockwerk konnte nicht gespeichert werden.', () => db.from('stockwerke').upsert(s, { onConflict: 'id' }));
}

// Nur der Grundriss ändert sich.
function stockwerkPlanSpeichern(id, plan) {
  return datenAnfrage('Der Grundriss konnte nicht gespeichert werden.', () => db.from('stockwerke').update({ plan }).eq('id', id));
}

async function stockwerkLoeschen(id) {
  const fehler = 'Das Stockwerk konnte nicht gelöscht werden.';
  const pfade = await bildpfadeVon(fehler, [id]);
  await datenAnfrage(fehler, () => db.from('stockwerke').delete().eq('id', id));
  bilderWeg(pfade);
}

// Karte: stockwerk_id, plan_x und plan_y sind null und breite/laenge gesetzt. Im Grundriss umgekehrt (die Datenbank erzwingt das).
const TODO_SPALTEN = 'id, grundstueck_id, stockwerk_id, titel, beschreibung, bildpfad, faellig_am, wichtigkeit, material, breite, laenge, plan_x, plan_y';

// Alle offenen To-dos (Karte und Grundrisse), älteste zuerst.
function todosLaden() {
  return datenAnfrage('Die To-dos konnten nicht geladen werden.', () =>
    db.from('todos').select(TODO_SPALTEN).is('erledigt_am', null).order('erstellt_am'));
}

// Anlegen und Ändern in einem, die id kommt aus der App (wie bei Grundstücken). t hat genau die Felder aus TODO_SPALTEN.
function todoSpeichern(t) {
  return datenAnfrage('Das To-do konnte nicht gespeichert werden.', () => db.from('todos').upsert(t, { onConflict: 'id' }));
}

// wann = ISO-Zeit (abhaken) oder null (aus dem Archiv zurückholen). Nur diese Spalte ändert sich.
function todoErledigtSetzen(id, wann) {
  return datenAnfrage('Das To-do konnte nicht geändert werden.', () => db.from('todos').update({ erledigt_am: wann }).eq('id', id));
}

// Alle erledigten To-dos (Karte und Grundrisse) mit erledigt_am.
function archivLaden() {
  return datenAnfrage('Das Archiv konnte nicht geladen werden.', () =>
    db.from('todos').select(TODO_SPALTEN + ', erledigt_am').not('erledigt_am', 'is', null).order('erledigt_am', { ascending: false }));
}

async function todoLoeschen(id, bildpfad) {
  await datenAnfrage('Das To-do konnte nicht gelöscht werden.', () => db.from('todos').delete().eq('id', id));
  if (bildpfad) bilderWeg([bildpfad]);
}

// pfad = "<konto>/<datei>.jpg". upsert: ein zweiter Versuch mit demselben Pfad überschreibt, statt abzulehnen.
function bildHochladen(pfad, blob) {
  return datenAnfrage('Das Bild konnte nicht hochgeladen werden.', () =>
    db.storage.from('bilder').upload(pfad, blob, { contentType: 'image/jpeg', upsert: true }));
}

// Der Bildspeicher ist privat: eine Adresse, die eine Stunde gilt.
async function bildAdresse(pfad) {
  const d = await datenAnfrage('Das Bild konnte nicht geladen werden.', () => db.storage.from('bilder').createSignedUrl(pfad, 3600));
  return d.signedUrl;
}

// shortcut: scheitert das Löschen, bleibt die Bilddatei im Speicher liegen (nur Platz, keine Daten sichtbar). Aufräumen, falls der Speicher knapp wird.
function bilderWeg(pfade) {
  if (pfade.length) db.storage.from('bilder').remove(pfade).catch(() => {});
}
