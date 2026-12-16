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

if (typeof module !== 'undefined') module.exports = { todosFiltern, offeneSortieren, archivSortieren };
