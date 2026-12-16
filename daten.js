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

function fehlerText(e) {
  if (e.code === 'invalid_credentials') return 'E-Mail oder Passwort stimmt nicht.';
  if (e.status === 429) return 'Zu viele Versuche. Bitte warte ein paar Minuten und versuche es dann noch einmal.';
  if (e.name === 'AuthRetryableFetchError' || e.name === 'AuthUnknownError' || e.status >= 500) {
    return navigator.onLine
      ? 'Der Server ist nicht erreichbar. Vielleicht ist das Supabase-Projekt pausiert (nach einer Woche ohne Nutzung). Dann auf der Supabase-Webseite neu starten.'
      : 'Kein Internet. Bitte prüfe die Verbindung und versuche es noch einmal.';
  }
  return 'Die Anmeldung hat nicht geklappt. Bitte versuche es noch einmal.';
}

// Wirft einen Error mit deutschem Text.
async function anmelden(email, passwort) {
  if (!db) throw new Error('Die App ist noch nicht eingerichtet: Supabase-Adresse und Schlüssel fehlen in daten.js.');
  let fehler;
  try {
    ({ error: fehler } = await db.auth.signInWithPassword({ email, password: passwort }));
  } catch (e) { fehler = e; }
  if (fehler) throw new Error(fehlerText(fehler));
}

// Nur dieses Gerät; die Sitzung wird vor der Anfrage lokal gelöscht, es geht also auch ohne Netz.
async function abmelden() {
  if (db) await db.auth.signOut({ scope: 'local' });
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
