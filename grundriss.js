// Grundriss-Editor (S6): Wände zeichnen, Maße eintippen, Ansicht verschieben und zoomen. S7: Türen, Fenster, To-dos.
// Schnittstelle nach außen: grundrissOeffnen({titel, plan, bearbeitbar, speichern, beiSchliessen, todos, beiTodoNeu, beiTodoTippen}),
// grundrissSchliessen() und grundrissTodos(liste). S9: opts.stockwerkWechsel = {hoch, tief, gehen(richtung)} zeigt ▲/▼ im Kopf. pausiert() = true: ein Formular liegt darüber, der Editor lässt die Tasten in Ruhe. todos = [{id, titel, wichtigkeit, x, y}] (Meter); beiTodoNeu(x, y) und beiTodoTippen(id)
// öffnet die App (das Formular liegt über dem Editor, dessen Stand bleibt also erhalten). To-dos setzen geht auch am Handy.
// Das Rechnen (Einrasten, Länge ändern, Ansicht, Rückgängig) steht in logik.js und ist dort getestet.
// Alles andere liegt in dieser Funktion, damit keine weiteren Namen im globalen Bereich landen.
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const TIPP_PX = 6;      // Bewegung bis hierhin zählt noch als Tippen
  const WAND_PX = 14;     // Tippen so nah an einer Wand wählt sie (also 28 px breit)
  const GRIFF_PX = 16;    // Tippfläche eines Endpunkts (32 px Durchmesser, sichtbar 24 px)
  const RAND_PX = 56;     // Rand beim Einpassen, damit auch die Maßtexte neben den Wänden Platz haben
  const FANG_PX = 14;     // Fangradius für Wand-Endpunkte
  const TODO_PX = 18;     // Tippen so nah an einem To-do-Punkt öffnet es
  const OEFF_PX = 20;     // Tür/Fenster setzen: so nah an einer Wand reicht
  const GITTER = [1, 5, 10, 50, 100, 500];                          // grobe Rasterweite in m, je nach Zoom
  const GITTER_FEIN = { 1: 0.1, 5: 1, 10: 1, 50: 10, 100: 10, 500: 100 };
  const SKALA = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500]; // Längen für den Maßstabsbalken

  const E = {};      // DOM-Elemente, einmal gebaut
  let z = null;      // Zustand der offenen Sitzung
  let zaehler = 0;   // zählt Sitzungen, damit späte Antworten von speichern() ins Leere laufen
  let fokusVorher = null;
  let tastenAn = false;

  const kopie = o => { try { return structuredClone(o); } catch (e) { return JSON.parse(JSON.stringify(o)); } };

  function dom(tag, eigenschaften, eltern, text) {
    const n = document.createElement(tag);
    for (const k in eigenschaften) n.setAttribute(k, eigenschaften[k]);
    if (text != null) n.textContent = text;
    if (eltern) eltern.appendChild(n);
    return n;
  }
  function svg(tag, eigenschaften, eltern, text) {
    const n = document.createElementNS(NS, tag);
    for (const k in eigenschaften) n.setAttribute(k, eigenschaften[k]);
    if (text != null) n.textContent = text;
    if (eltern) eltern.appendChild(n);
    return n;
  }
  const zahl = x => String(Math.round(x * 100) / 100);
  const geaendert = () => JSON.stringify(z.waende) !== z.gespeichert;

  // ---------- Aufbau (einmal) ----------
  // S10: Werkzeugknopf als Symbol. Der Name bleibt als verstecktes Textstück, als aria-label und als Hinweis (CSS zeigt ihn sofort beim Drüberfahren und bei Tab).
  // Ohne die Klasse gr-sym zeigt der Knopf wieder seinen Text (To-do setzen am Handy).
  function symbol(k, pfade) {
    const name = k.textContent;
    k.textContent = '';
    const bild = svg('svg', { class: 'gr-bild', viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, k);
    for (const [tag, a] of pfade) svg(tag, a, bild);
    dom('span', { class: 'gr-name' }, k, name);
    k.classList.add('gr-sym');
    namenSetzen(k, name);
  }
  function namenSetzen(k, name) { k.querySelector('.gr-name').textContent = name; k.setAttribute('aria-label', name); k.dataset.hinweis = name; }

  function bauen() {
    const w = E.wurzel = dom('div', { id: 'grundriss', class: 'gr', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'gr-titel', hidden: '' }, document.body);
    const kopf = dom('div', { class: 'gr-kopf' }, w);
    E.titel = dom('h2', { id: 'gr-titel' }, kopf);
    E.hoch = dom('button', { type: 'button', id: 'gr-hoch', class: 'zweit', 'aria-label': 'Ein Stockwerk höher' }, kopf, '▲');
    E.tief = dom('button', { type: 'button', id: 'gr-tief', class: 'zweit', 'aria-label': 'Ein Stockwerk tiefer' }, kopf, '▼');
    E.speichern = dom('button', { type: 'button', id: 'gr-speichern' }, kopf, 'Speichern');
    E.schliessen = dom('button', { type: 'button', id: 'gr-schliessen', class: 'zweit' }, kopf, 'Schließen');

    const mitte = dom('div', { class: 'gr-mitte' }, w);
    const leiste = dom('div', { class: 'gr-leiste', role: 'toolbar', 'aria-label': 'Werkzeuge' }, mitte);
    E.leiste = leiste;
    E.wand = dom('button', { type: 'button', id: 'gr-wand', 'aria-pressed': 'false' }, leiste, 'Wand zeichnen');
    E.wahl = dom('button', { type: 'button', id: 'gr-wahl', 'aria-pressed': 'false' }, leiste, 'Auswählen');
    E.tuer = dom('button', { type: 'button', id: 'gr-tuer', 'aria-pressed': 'false' }, leiste, 'Tür setzen');
    E.fenster = dom('button', { type: 'button', id: 'gr-fenster', 'aria-pressed': 'false' }, leiste, 'Fenster setzen');
    E.todoKnopf = dom('button', { type: 'button', id: 'gr-todo', 'aria-pressed': 'false' }, leiste, 'To-do setzen');
    E.fertig = dom('button', { type: 'button', id: 'gr-fertig', class: 'zweit' }, leiste, 'Fertig');
    E.rueck = dom('button', { type: 'button', id: 'gr-rueck', class: 'zweit' }, leiste, 'Rückgängig');
    E.vor = dom('button', { type: 'button', id: 'gr-vor', class: 'zweit' }, leiste, 'Wiederholen');
    E.loeschen = dom('button', { type: 'button', id: 'gr-loeschen', class: 'gefahr' }, leiste, 'Wand löschen');
    const lg = E.laengeBox = dom('div', { class: 'gr-laenge' }, leiste);
    E.laengeLabel = dom('label', { for: 'gr-laenge' }, lg, 'Länge in Metern');
    E.laenge = dom('input', { id: 'gr-laenge', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-describedby': 'gr-laengenfehler' }, lg);
    E.nurlesen = dom('p', { class: 'gr-nurlesen' }, leiste, 'Zeichnen geht am PC.');
    symbol(E.wand, [['line', { x1: 5, y1: 19, x2: 19, y2: 5 }], ['circle', { cx: 5, cy: 19, r: 2.5, fill: 'currentColor' }], ['circle', { cx: 19, cy: 5, r: 2.5, fill: 'currentColor' }]]);
    symbol(E.wahl, [['path', { d: 'M6 3L6 19L10.5 15L13.5 21L16 20L13 14L19 14Z', fill: 'currentColor' }]]);
    symbol(E.tuer, [['path', { d: 'M3 20H21' }], ['path', { d: 'M6 20V6' }], ['path', { d: 'M6 6A14 14 0 0 1 20 20', 'stroke-width': 1.5 }]]);
    symbol(E.fenster, [['path', { d: 'M3 12H7M17 12H21', 'stroke-width': 4, 'stroke-linecap': 'butt' }], ['path', { class: 'gr-blau', d: 'M7 12H17', 'stroke-width': 2.5, 'stroke-linecap': 'butt' }]]);
    symbol(E.todoKnopf, [['circle', { cx: 12, cy: 12, r: 6.5, fill: '#1565c0', stroke: '#fff', 'stroke-width': 2 }]]);
    symbol(E.fertig, [['path', { d: 'M5 13L10 18L19 7' }]]);
    symbol(E.rueck, [['path', { d: 'M9 5L4 10L9 15' }], ['path', { d: 'M4 10H15A5 5 0 0 1 15 20H10' }]]);
    symbol(E.vor, [['path', { d: 'M15 5L20 10L15 15' }], ['path', { d: 'M20 10H9A5 5 0 0 0 9 20H14' }]]);
    symbol(E.loeschen, [['path', { d: 'M4 7H20' }], ['path', { d: 'M9 7V4H15V7' }], ['path', { d: 'M6 7L7 20H17L18 7' }], ['path', { d: 'M10 11V16M14 11V16' }]]);

    E.flaeche = dom('div', { class: 'gr-flaeche' }, mitte);
    E.svg = svg('svg', { class: 'gr-svg', role: 'img', 'aria-label': 'Grundriss, Zeichenfläche' }, E.flaeche);
    for (const n of ['gitter', 'waende', 'oeff', 'masse', 'todos', 'auswahl', 'vorschau', 'massstab']) E['g_' + n] = svg('g', { class: 'gr-ebene-' + n }, E.svg);
    const meldungen = dom('div', { class: 'gr-meldungen' }, E.flaeche);
    E.hinweis = dom('p', { class: 'gr-hinweis' }, meldungen);
    E.laengenfehler = dom('p', { id: 'gr-laengenfehler', class: 'gr-fehler', role: 'alert' }, meldungen);
    E.fehler = dom('p', { id: 'gr-fehler', class: 'gr-fehler', role: 'alert' }, meldungen);
    const zoom = dom('div', { class: 'gr-zoom' }, E.flaeche);
    E.plus = dom('button', { type: 'button', id: 'gr-plus', class: 'zweit', 'aria-label': 'Vergrößern' }, zoom, '+');
    E.minus = dom('button', { type: 'button', id: 'gr-minus', class: 'zweit', 'aria-label': 'Verkleinern' }, zoom, '−');
    E.einpassen = dom('button', { type: 'button', id: 'gr-einpassen', class: 'zweit', 'aria-label': 'Ansicht einpassen' }, zoom, 'Einpassen');

    E.schliessen.addEventListener('click', schliessenKnopf);
    E.speichern.addEventListener('click', speichernKnopf);
    E.hoch.addEventListener('click', () => stockwerkWechseln(1));
    E.tief.addEventListener('click', () => stockwerkWechseln(-1));
    E.wand.addEventListener('click', () => werkzeugWaehlen('wand'));
    E.wahl.addEventListener('click', () => werkzeugWaehlen('wahl'));
    E.tuer.addEventListener('click', () => werkzeugWaehlen('tuer'));
    E.fenster.addEventListener('click', () => werkzeugWaehlen('fenster'));
    E.todoKnopf.addEventListener('click', () => werkzeugWaehlen(z.werkzeug === 'todo' ? 'wahl' : 'todo'));
    E.fertig.addEventListener('click', kettenEnde);
    E.rueck.addEventListener('click', rueckgaengig);
    E.vor.addEventListener('click', wiederholen);
    E.loeschen.addEventListener('click', waehlenLoeschen);
    E.plus.addEventListener('click', () => zoomen(1.25));
    E.minus.addEventListener('click', () => zoomen(0.8));
    E.einpassen.addEventListener('click', einpassen);
    E.laenge.addEventListener('change', laengeUebernehmen);
    E.laenge.addEventListener('input', () => { E.laengenfehler.textContent = ''; E.laenge.removeAttribute('aria-invalid'); });

    const f = E.svg;
    f.addEventListener('pointerdown', zeigerRunter);
    f.addEventListener('pointermove', zeigerBewegt);
    f.addEventListener('pointerup', zeigerHoch);
    f.addEventListener('pointercancel', zeigerAbbruch);
    f.addEventListener('pointerleave', e => { if (z && !z.zeiger.has(e.pointerId) && z.hoverPx) { z.hoverPx = null; zeichnen(); } });
    f.addEventListener('wheel', rad, { passive: false });
    f.addEventListener('contextmenu', e => e.preventDefault());

    if (typeof ResizeObserver === 'function') new ResizeObserver(groesseGeaendert).observe(E.flaeche);
  }

  // ---------- Öffnen / Schließen ----------
  function grundrissOeffnen(opts) {
    opts = opts || {};
    if (!E.wurzel) bauen();
    if (E.wurzel.hidden) fokusVorher = document.activeElement;
    const waende = planWaendeLesen(opts.plan);
    const bearbeitbar = !!opts.bearbeitbar;
    z = {
      opts, token: ++zaehler, bearbeitbar,
      plan: opts.plan && typeof opts.plan === 'object' ? kopie(opts.plan) : {},
      waende, gespeichert: JSON.stringify(waende), verlauf: verlaufNeu(100),
      werkzeug: bearbeitbar && !waende.length ? 'wand' : 'wahl',
      start: null, auswahl: -1, oeff: -1, todos: Array.isArray(opts.todos) ? opts.todos : [], ansicht: { ox: 0, oy: 0, s: 40 },
      zeiger: new Map(), pinch: null, ziehen: null, hoverPx: null, alt: false,
      gesperrt: false, laengeFeld: null, groesse: [0, 0],
    };
    E.titel.textContent = String(opts.titel == null ? '' : opts.titel);
    E.nurlesen.textContent = opts.nurlesenText || 'Zeichnen geht am PC.';
    E.fehler.textContent = ''; E.laengenfehler.textContent = ''; E.laenge.removeAttribute('aria-invalid');
    E.wurzel.hidden = false;
    E.wurzel.removeAttribute('aria-busy');
    if (!tastenAn) { document.addEventListener('keydown', taste, true); document.addEventListener('keyup', tasteHoch, true); tastenAn = true; }
    z.groesse = [E.flaeche.clientWidth || 800, E.flaeche.clientHeight || 600];
    z.ansicht = ansichtEinpassen(einpassListe(), z.groesse[0], z.groesse[1], RAND_PX);
    zeichnen();
    try { E.schliessen.focus(); } catch (e) { /* egal */ }
  }

  function zumachen() {
    if (!E.wurzel || E.wurzel.hidden) return;
    if (z) z.token = ++zaehler;
    E.wurzel.hidden = true;
    document.removeEventListener('keydown', taste, true); document.removeEventListener('keyup', tasteHoch, true); tastenAn = false;
    try { if (fokusVorher && fokusVorher.isConnected) fokusVorher.focus(); } catch (e) { /* egal */ }
    fokusVorher = null;
  }

  function grundrissSchliessen() { zumachen(); }

  // Die App meldet geänderte To-dos (nach Speichern, Löschen, Abhaken im Formular): nur neu zeichnen.
  function grundrissTodos(liste) {
    if (!z || !E.wurzel || E.wurzel.hidden) return;
    z.todos = Array.isArray(liste) ? liste : [];
    zeichnen();
  }
  // Einpassen soll auch To-dos außerhalb der Wände zeigen (als Nulllängen-Wände).
  const einpassListe = () => [...z.waende, ...z.todos.map(t => [t.x, t.y, t.x, t.y])];

  // ▲/▼ im Kopf (S9): opts.stockwerkWechsel = {hoch, tief, gehen(richtung)}; richtung 1 = höher. Ungespeicherte Änderungen: dieselbe Rückfrage wie beim Schließen.
  function stockwerkWechseln(richtung) {
    const w = z.opts.stockwerkWechsel;
    if (z.gesperrt || !w || !(richtung > 0 ? w.hoch : w.tief)) return;
    if (z.bearbeitbar && geaendert() && !confirm('Änderungen verwerfen?')) return;
    w.gehen(richtung); // öffnet den Editor neu, der Zustand z wird ersetzt
  }

  function schliessenKnopf() {
    if (z.gesperrt) return;
    if (z.bearbeitbar && geaendert() && !confirm('Änderungen verwerfen?')) return;
    const danach = z.opts.beiSchliessen;
    zumachen();
    if (typeof danach === 'function') danach();
  }

  // ---------- Speichern ----------
  async function speichernKnopf() {
    if (!z.bearbeitbar || z.gesperrt || !geaendert()) return;
    const token = z.token, stand = z.waende;
    z.gesperrt = true; z.start = null; z.ziehen = null; z.zeiger.clear(); z.pinch = null;
    E.fehler.textContent = '';
    E.wurzel.setAttribute('aria-busy', 'true');
    zeichnen();
    let fehler = '';
    try {
      if (typeof z.opts.speichern !== 'function') throw new Error('Speichern ist hier nicht möglich.');
      await z.opts.speichern(planMitWaenden(z.plan, stand));
    } catch (err) {
      fehler = (err && err.message) || 'Speichern hat nicht geklappt.';
    }
    if (!z || z.token !== token) return; // inzwischen geschlossen oder neu geöffnet
    if (fehler) E.fehler.textContent = fehler; else z.gespeichert = JSON.stringify(stand);
    z.gesperrt = false;
    E.wurzel.removeAttribute('aria-busy');
    zeichnen();
  }

  // ---------- Änderungen am Plan ----------
  function aendern(neu) {
    if (JSON.stringify(neu) === JSON.stringify(z.waende)) return;
    verlaufMerken(z.verlauf, z.waende);
    z.waende = neu;
  }
  function stand(neu) {
    if (!neu) return;
    z.waende = neu; z.start = null;
    if (z.auswahl >= neu.length) z.auswahl = -1;
    z.oeff = -1; z.laengeFeld = null;
    zeichnen();
  }
  function rueckgaengig() { if (z.bearbeitbar && !z.gesperrt) stand(verlaufRueckgaengig(z.verlauf, z.waende)); }
  function wiederholen() { if (z.bearbeitbar && !z.gesperrt) stand(verlaufWiederholen(z.verlauf, z.waende)); }

  function waehlenLoeschen() {
    if (!z.bearbeitbar || z.gesperrt || z.auswahl < 0) return;
    if (z.oeff >= 0) { // nur die Tür/das Fenster, die Wand bleibt gewählt
      const neu = oeffnungLoeschen(z.waende, z.auswahl, z.oeff);
      if (neu) aendern(neu);
      z.oeff = -1;
    } else { aendern(z.waende.filter((_, i) => i !== z.auswahl)); z.auswahl = -1; }
    z.laengeFeld = null;
    zeichnen();
  }

  function werkzeugWaehlen(w) {
    if (z.gesperrt || (!z.bearbeitbar && w !== 'todo' && w !== 'wahl') || (w === 'todo' && !z.opts.beiTodoNeu)) return; // am Handy nur Ansehen und To-dos
    z.werkzeug = w; z.start = null; z.hoverPx = null; E.laengenfehler.textContent = '';
    if (w !== 'wahl') { z.auswahl = -1; z.oeff = -1; }
    z.laengeFeld = null;
    zeichnen();
  }
  function kettenEnde() { z.start = null; zeichnen(); }

  function laengeUebernehmen() {
    if (!z.bearbeitbar || z.gesperrt || z.auswahl < 0) return;
    const text = E.laenge.value;
    if (text === z.laengeFeld) return; // nichts getippt
    const l = laengeLesen(text), oe = z.oeff >= 0;
    const neu = l == null ? null : oe ? oeffnungBreite(z.waende, z.auswahl, z.oeff, l) : laengeAendern(z.waende, z.auswahl, l);
    if (!neu) {
      E.laengenfehler.textContent = oe
        ? (l == null ? 'Bitte eine Breite eingeben (mindestens 0,1 Meter).' : 'Diese Breite passt nicht: die Wand ist zu kurz oder es stößt an eine andere Tür/ein anderes Fenster.')
        : (l == null ? 'Bitte eine Länge zwischen 0,01 und 200 Metern eingeben.' : 'Diese Länge geht nicht: eine andere Wand würde dadurch zu kurz (oder eine Tür/ein Fenster passt nicht mehr).');
      E.laenge.setAttribute('aria-invalid', 'true');
      return;
    }
    E.laengenfehler.textContent = ''; E.laenge.removeAttribute('aria-invalid');
    aendern(neu);
    z.laengeFeld = null;
    zeichnen();
  }

  // ---------- Ansicht ----------
  function zoomen(faktor) {
    const [w, h] = z.groesse;
    z.ansicht = ansichtZoomen(z.ansicht, faktor, w / 2, h / 2);
    zeichnen();
  }
  function einpassen() { z.ansicht = ansichtEinpassen(einpassListe(), E.flaeche.clientWidth || 800, E.flaeche.clientHeight || 600, RAND_PX); zeichnen(); }
  function groesseGeaendert() {
    if (!z || E.wurzel.hidden) return;
    const w = E.flaeche.clientWidth, h = E.flaeche.clientHeight;
    if (!w || !h) return;
    if (z.groesse[0] && z.groesse[1]) { z.ansicht = { ...z.ansicht, ox: z.ansicht.ox + (w - z.groesse[0]) / 2, oy: z.ansicht.oy + (h - z.groesse[1]) / 2 }; }
    z.groesse = [w, h];
    zeichnen();
  }
  function rad(e) {
    e.preventDefault();
    if (!z || z.gesperrt) return;
    const p = bildschirmPos(e), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    z.ansicht = ansichtZoomen(z.ansicht, Math.exp(-dy * 0.0015), p[0], p[1]);
    zeichnen();
  }
  function bildschirmPos(e) { const r = E.svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  const zuMeter = p => pixelZuMeter(z.ansicht, p[0], p[1]);

  // ---------- Zeiger (Maus, Finger, Stift) ----------
  function zeigerRunter(e) {
    if (!z || z.gesperrt) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    try { E.svg.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
    const p = bildschirmPos(e);
    z.zeiger.set(e.pointerId, { x: p[0], y: p[1], x0: p[0], y0: p[1], bewegt: e.button === 1 });
    z.alt = e.altKey;
    if (z.zeiger.size === 2) { ziehenAbbrechen(); pinchStart(); return; }
    if (z.zeiger.size === 1 && z.bearbeitbar && z.werkzeug === 'wahl' && z.auswahl >= 0 && z.oeff < 0) {
      const w = z.waende[z.auswahl], a = z.ansicht;
      let beste = -1, bestD = GRIFF_PX;
      for (let i = 0; i < 2; i++) {
        const q = meterZuPixel(a, w[i * 2], w[i * 2 + 1]), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d <= bestD) { beste = i; bestD = d; }
      }
      if (beste >= 0) z.ziehen = { index: z.auswahl, ende: beste, von: [w[beste * 2], w[beste * 2 + 1]], basis: z.waende, fang: null };
    }
  }

  function zeigerBewegt(e) {
    if (!z) return;
    z.alt = e.altKey;
    const zp = z.zeiger.get(e.pointerId), p = bildschirmPos(e);
    if (!zp) { // Maus ohne gedrückte Taste: nur die Vorschau mitführen
      if (e.pointerType === 'mouse' && z.bearbeitbar && z.werkzeug === 'wand' && !z.gesperrt) { z.hoverPx = p; zeichnen(); }
      return;
    }
    const dx = p[0] - zp.x, dy = p[1] - zp.y;
    zp.x = p[0]; zp.y = p[1];
    if (z.pinch) { pinchBewegt(); return; }
    if (z.ziehen) { endpunktZiehen(p); return; }
    if (!zp.bewegt && Math.hypot(p[0] - zp.x0, p[1] - zp.y0) < TIPP_PX) return;
    const erst = !zp.bewegt; // beim Überschreiten der Schwelle die bisherige Strecke nachholen
    zp.bewegt = true;
    z.ansicht = { ...z.ansicht, ox: z.ansicht.ox + (erst ? p[0] - zp.x0 : dx), oy: z.ansicht.oy + (erst ? p[1] - zp.y0 : dy) };
    z.hoverPx = null;
    zeichnen();
  }

  function zeigerHoch(e) {
    if (!z) return;
    const zp = z.zeiger.get(e.pointerId);
    z.zeiger.delete(e.pointerId);
    if (!zp) return;
    if (z.pinch) { if (z.zeiger.size < 2) { z.pinch = null; for (const r of z.zeiger.values()) { r.bewegt = true; r.x0 = r.x; r.y0 = r.y; } } return; }
    if (z.ziehen) { z.ziehen = null; zeichnen(); return; }
    if (zp.bewegt || z.gesperrt) return;
    z.alt = e.altKey;
    tippen(bildschirmPos(e), e.pointerType === 'mouse');
  }

  function zeigerAbbruch(e) {
    if (!z) return;
    z.zeiger.delete(e.pointerId);
    ziehenAbbrechen();
    if (z.zeiger.size < 2) z.pinch = null;
    zeichnen();
  }

  function ziehenAbbrechen() {
    if (!z.ziehen) return;
    if (z.ziehen.gemerkt) { z.waende = z.ziehen.basis; z.verlauf.rueck.pop(); } // Zwischenstand samt Verlaufseintrag zurücknehmen
    z.ziehen = null;
  }

  function pinchWerte() {
    const [a, b] = [...z.zeiger.values()];
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  function pinchStart() { z.pinch = pinchWerte(); z.hoverPx = null; }
  function pinchBewegt() {
    const n = pinchWerte(), alt = z.pinch;
    let a = z.ansicht;
    if (alt.d > 0 && n.d > 0) a = ansichtZoomen(a, n.d / alt.d, alt.mx, alt.my);
    z.ansicht = { ...a, ox: a.ox + n.mx - alt.mx, oy: a.oy + n.my - alt.my };
    z.pinch = n;
    zeichnen();
  }

  // Endpunkt der gewählten Wand ziehen: einrasten wie beim Zeichnen, zusammenliegende Endpunkte wandern mit
  function endpunktZiehen(p) {
    const d = z.ziehen, w = d.basis[d.index], anker = d.ende === 0 ? [w[2], w[3]] : [w[0], w[1]];
    const f = endpunktEinrasten(anker, zuMeter(p), d.basis, z.ansicht.s, { fangPx: FANG_PX, freieRichtung: z.alt, ignoriere: d.von });
    const neu = endpunkteBewegen(d.basis, d.von, [f.x, f.y]);
    if (!neu) return;
    d.fang = f;
    if (JSON.stringify(neu) !== JSON.stringify(z.waende)) {
      if (!d.gemerkt) { verlaufMerken(z.verlauf, d.basis); d.gemerkt = true; }
      z.waende = neu; z.laengeFeld = null;
    }
    zeichnen();
  }

  // Tippen: Wand zeichnen (Start/Ende setzen) oder Wand wählen
  function tippen(p, maus) {
    if (z.werkzeug === 'todo') { // Stelle auf 0,1 m genau; das Formular der App öffnet sich über dem Editor
      const m = zuMeter(p), rund = x => Math.round(x * 10) / 10 + 0;
      z.werkzeug = 'wahl';
      zeichnen();
      if (typeof z.opts.beiTodoNeu === 'function') z.opts.beiTodoNeu(rund(m[0]), rund(m[1]));
      return;
    }
    if (z.bearbeitbar && (z.werkzeug === 'tuer' || z.werkzeug === 'fenster')) { oeffnungPlatzieren(zuMeter(p)); return; }
    if (z.bearbeitbar && z.werkzeug === 'wand') {
      const f = endpunktEinrasten(z.start, zuMeter(p), z.waende, z.ansicht.s, { fangPx: FANG_PX, freieRichtung: z.alt });
      if (!z.start) z.start = [f.x, f.y];
      else if (Math.hypot(f.x - z.start[0], f.y - z.start[1]) >= 0.01) {
        aendern([...z.waende, [z.start[0], z.start[1], f.x, f.y]]);
        z.start = [f.x, f.y];
      }
      z.hoverPx = maus ? p : null;
    } else {
      const t = todoAn(p);
      if (t) { if (typeof z.opts.beiTodoTippen === 'function') z.opts.beiTodoTippen(t.id); return; }
      const m = zuMeter(p);
      const i = wandAnPunkt(m, z.waende, Math.max(WAND_PX / z.ansicht.s, 0.085));
      const o = i >= 0 ? oeffnungAn(z.waende[i], m) : -1;
      if (i !== z.auswahl || o !== z.oeff) z.laengeFeld = null;
      z.auswahl = i; z.oeff = o;
      E.laengenfehler.textContent = ''; E.laenge.removeAttribute('aria-invalid');
    }
    zeichnen();
  }

  // To-do-Punkt unter dem Finger (nächster innerhalb TODO_PX) oder null.
  function todoAn(p) {
    let best = null, bestD = TODO_PX;
    for (const t of z.todos) {
      const q = meterZuPixel(z.ansicht, t.x, t.y), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d <= bestD) { best = t; bestD = d; }
    }
    return best;
  }

  // Tür/Fenster auf die angetippte Wand setzen (Mitte auf 5 cm genau), danach bleibt das Werkzeug aktiv.
  function oeffnungPlatzieren(m) {
    const i = wandAnPunkt(m, z.waende, Math.max(OEFF_PX / z.ansicht.s, 0.1));
    const neu = i < 0 ? null : oeffnungSetzen(z.waende, i, z.werkzeug, Math.round(wandPosition(z.waende[i], m) * 20) / 20);
    if (!neu) { E.laengenfehler.textContent = i < 0 ? 'Bitte auf eine Wand tippen.' : 'Hier passt es nicht: die Wand ist zu kurz oder es stößt an eine andere Tür/ein anderes Fenster.'; zeichnen(); return; }
    E.laengenfehler.textContent = '';
    aendern(neu);
    zeichnen();
  }

  // ---------- Tastatur ----------
  function tasteHoch(e) { if (z && e.key === 'Alt' && z.alt) { z.alt = false; zeichnen(); } }

  function taste(e) {
    if (!z || E.wurzel.hidden) return;
    if (typeof z.opts.pausiert === 'function' && z.opts.pausiert()) return; // das To-do-Formular darüber braucht die Tasten
    if (e.key === 'Tab') { // Fokus bleibt im Editor
      const f = [...E.wurzel.querySelectorAll('button, input')].filter(n => !n.disabled && n.offsetParent !== null);
      if (!f.length) return;
      const erste = f[0], letzte = f[f.length - 1];
      if (!E.wurzel.contains(document.activeElement)) { e.preventDefault(); erste.focus(); }
      else if (e.shiftKey && document.activeElement === erste) { e.preventDefault(); letzte.focus(); }
      else if (!e.shiftKey && document.activeElement === letzte) { e.preventDefault(); erste.focus(); }
      return;
    }
    const imFeld = e.target === E.laenge;
    if (e.key === 'Alt') { e.preventDefault(); if (!z.alt) { z.alt = true; zeichnen(); } return; }
    const strg = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (strg && (k === 'z' || k === 'y') && !imFeld) {
      e.preventDefault(); e.stopPropagation();
      if (k === 'y' || e.shiftKey) wiederholen(); else rueckgaengig();
    } else if (e.key === 'Delete' && !imFeld) {
      e.preventDefault(); e.stopPropagation(); waehlenLoeschen();
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (z.gesperrt) return;
      if (imFeld) { E.laenge.value = z.laengeFeld == null ? '' : z.laengeFeld; E.laengenfehler.textContent = ''; E.laenge.removeAttribute('aria-invalid'); E.laenge.blur(); }
      else if (z.ziehen) { ziehenAbbrechen(); zeichnen(); }
      else if (z.start) kettenEnde();
      else if (z.werkzeug === 'tuer' || z.werkzeug === 'fenster' || z.werkzeug === 'todo') werkzeugWaehlen('wahl');
      else if (z.auswahl >= 0) { z.auswahl = -1; z.oeff = -1; z.laengeFeld = null; zeichnen(); }
    } else if (e.key === 'Enter' && imFeld) {
      e.preventDefault(); laengeUebernehmen();
    }
  }

  // ---------- Zeichnen ----------
  function leeren(g) { while (g.firstChild) g.removeChild(g.firstChild); }

  function zeichnen() {
    if (!z) return;
    const w = E.flaeche.clientWidth || z.groesse[0], h = E.flaeche.clientHeight || z.groesse[1];
    gitterZeichnen(w, h);
    waendeZeichnen();
    oeffnungenZeichnen();
    todosZeichnen();
    auswahlZeichnen();
    vorschauZeichnen();
    massstabZeichnen(h);
    knoepfe();
  }

  function gitterZeichnen(w, h) {
    const a = z.ansicht, g = E.g_gitter;
    leeren(g);
    const grob = GITTER.find(st => st * a.s >= 14) || 1000, fein = GITTER_FEIN[grob] || 0;
    z.gitter = { grob, fein: fein && fein * a.s >= 10 ? fein : 0 };
    const pfad = (schritt, ohneVielfache) => {
      let d = '';
      const x0 = Math.ceil(-a.ox / a.s / schritt), x1 = Math.floor((w - a.ox) / a.s / schritt);
      const y0 = Math.ceil(-a.oy / a.s / schritt), y1 = Math.floor((h - a.oy) / a.s / schritt);
      if (x1 - x0 > 600 || y1 - y0 > 600) return d;
      for (let i = x0; i <= x1; i++) if (!ohneVielfache || i % ohneVielfache) d += `M${zahl(a.ox + i * schritt * a.s)} 0V${h}`;
      for (let i = y0; i <= y1; i++) if (!ohneVielfache || i % ohneVielfache) d += `M0 ${zahl(a.oy + i * schritt * a.s)}H${w}`;
      return d;
    };
    if (z.gitter.fein) svg('path', { class: 'gr-fein', d: pfad(z.gitter.fein, Math.round(grob / z.gitter.fein)) }, g);
    svg('path', { class: 'gr-grob', d: pfad(grob, 0) }, g);
  }

  function dicke() { return Math.max(3, 0.17 * z.ansicht.s); }

  function waendeZeichnen() {
    const a = z.ansicht, g = E.g_waende, gm = E.g_masse;
    leeren(g); leeren(gm);
    const linie = (w, klasse, i) => {
      const p = meterZuPixel(a, w[0], w[1]), q = meterZuPixel(a, w[2], w[3]);
      svg('line', { class: klasse, x1: zahl(p[0]), y1: zahl(p[1]), x2: zahl(q[0]), y2: zahl(q[1]), 'stroke-width': zahl(dicke()), 'data-nr': i }, g);
    };
    const wandGew = z.oeff < 0 ? z.auswahl : -1; // ist eine Tür/ein Fenster gewählt, leuchtet nur dieses
    z.waende.forEach((w, i) => { if (i !== wandGew) linie(w, 'gr-wand', i); });
    if (wandGew >= 0 && z.waende[wandGew]) linie(z.waende[wandGew], 'gr-wand gr-gewaehlt', wandGew);
    z.waende.forEach((w, i) => masszeichnen(gm, w, i === wandGew ? 'gr-mass gr-mass-gewaehlt' : 'gr-mass', i === wandGew));
    if (z.bearbeitbar && z.werkzeug === 'wand') { // Endpunkte als kleine Punkte, damit man sie zum Einrasten sieht
      for (const e of wandEndpunkte(z.waende)) { const p = meterZuPixel(a, e[0], e[1]); svg('circle', { class: 'gr-ende', cx: zahl(p[0]), cy: zahl(p[1]), r: 4 }, g); }
    }
  }

  // Türen (weiße Lücke, Türblatt, Schwenkbogen) und Fenster (weiße Lücke, blaue Linie) auf den Wänden.
  function oeffnungenZeichnen() {
    const a = z.ansicht, g = E.g_oeff;
    leeren(g);
    z.waende.forEach((w, wi) => {
      const o = wandOeffnungen(w);
      if (!o.length) return;
      const p = meterZuPixel(a, w[0], w[1]), q = meterZuPixel(a, w[2], w[3]), l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l, d = dicke();
      o.forEach(([art, pos, breite], oi) => {
        const gew = wi === z.auswahl && oi === z.oeff, r = breite * a.s;
        const von = [p[0] + ux * (pos - breite / 2) * a.s, p[1] + uy * (pos - breite / 2) * a.s], bis = [von[0] + ux * r, von[1] + uy * r];
        const linie = (klasse, x1, y1, x2, y2, breitePx) => svg('line', { class: klasse, x1: zahl(x1), y1: zahl(y1), x2: zahl(x2), y2: zahl(y2), 'stroke-width': zahl(breitePx), 'data-wand': wi, 'data-nr': oi }, g);
        linie('gr-luecke', von[0], von[1], bis[0], bis[1], d + 2);
        const klasse = (art === 'tuer' ? 'gr-tuer' : 'gr-fenster') + (gew ? ' gr-oeff-gewaehlt' : '');
        if (art === 'fenster') linie(klasse, von[0], von[1], bis[0], bis[1], Math.max(2, d * 0.5));
        else { // Türblatt senkrecht zur Wand am Scharnier (Wandanfang der Öffnung), Bogen bis zum anderen Ende
          const hx = von[0] - uy * r, hy = von[1] + ux * r;
          linie(klasse, von[0], von[1], hx, hy, 2.5);
          svg('path', { class: klasse + ' gr-bogen', d: `M${zahl(hx)} ${zahl(hy)}A${zahl(r)} ${zahl(r)} 0 0 0 ${zahl(bis[0])} ${zahl(bis[1])}`, 'stroke-width': 1.5, 'data-wand': wi, 'data-nr': oi }, g);
        }
      });
    });
  }

  // To-dos als Punkt in der Farbe der Wichtigkeit, mit dem Titel daneben (antippbar über todoAn, nicht über das SVG).
  function todosZeichnen() {
    const g = E.g_todos, a = z.ansicht;
    leeren(g);
    for (const t of z.todos) {
      const q = meterZuPixel(a, t.x, t.y);
      svg('circle', { class: 'gr-todo gr-todo-' + t.wichtigkeit, cx: zahl(q[0]), cy: zahl(q[1]), r: 9, 'data-id': t.id }, g);
      svg('text', { class: 'gr-todotext', x: zahl(q[0]), y: zahl(q[1] + 21) }, g, t.titel.length > 24 ? t.titel.slice(0, 23) + '…' : t.titel);
    }
  }

  // Länge als Text neben die Wand: mitgedreht, nie auf dem Kopf, mit Abstand zur Wandkante
  function masszeichnen(g, w, klasse, immer) {
    const a = z.ansicht, p = meterZuPixel(a, w[0], w[1]), q = meterZuPixel(a, w[2], w[3]);
    if (!immer && Math.hypot(q[0] - p[0], q[1] - p[1]) < 20) return;
    const winkel = lesbarerWinkel(w), rad = winkel * Math.PI / 180, abstand = dicke() / 2 + 11;
    const x = (p[0] + q[0]) / 2 + Math.sin(rad) * abstand, y = (p[1] + q[1]) / 2 - Math.cos(rad) * abstand;
    svg('text', { class: klasse, x: zahl(x), y: zahl(y), transform: `rotate(${zahl(winkel)} ${zahl(x)} ${zahl(y)})` }, g, laengeText(wandLaenge(w)));
  }

  function auswahlZeichnen() {
    const g = E.g_auswahl, a = z.ansicht;
    leeren(g);
    if (!z.bearbeitbar || z.werkzeug !== 'wahl' || z.auswahl < 0 || z.oeff >= 0 || !z.waende[z.auswahl]) return;
    const w = z.waende[z.auswahl];
    for (let i = 0; i < 2; i++) { const p = meterZuPixel(a, w[i * 2], w[i * 2 + 1]); svg('circle', { class: 'gr-griff', cx: zahl(p[0]), cy: zahl(p[1]), r: 12 }, g); }
  }

  function vorschauZeichnen() {
    const g = E.g_vorschau, a = z.ansicht;
    leeren(g);
    let f = null;
    if (z.ziehen) f = z.ziehen.fang;
    else if (z.bearbeitbar && z.werkzeug === 'wand' && !z.gesperrt && z.hoverPx) f = endpunktEinrasten(z.start, zuMeter(z.hoverPx), z.waende, a.s, { fangPx: FANG_PX, freieRichtung: z.alt });
    if (z.start && z.werkzeug === 'wand') {
      if (f && Math.hypot(f.x - z.start[0], f.y - z.start[1]) >= 0.01) {
        const w = [z.start[0], z.start[1], f.x, f.y], p = meterZuPixel(a, w[0], w[1]), q = meterZuPixel(a, w[2], w[3]);
        svg('line', { class: 'gr-vorschau', x1: zahl(p[0]), y1: zahl(p[1]), x2: zahl(q[0]), y2: zahl(q[1]), 'stroke-width': zahl(dicke()) }, g);
        masszeichnen(g, w, 'gr-mass gr-mass-vorschau', true);
      }
      const s0 = meterZuPixel(a, z.start[0], z.start[1]);
      svg('circle', { class: 'gr-start', cx: zahl(s0[0]), cy: zahl(s0[1]), r: 7 }, g);
    }
    if (f) {
      const p = meterZuPixel(a, f.x, f.y);
      svg('circle', { class: 'gr-fang gr-fang-' + f.art, cx: zahl(p[0]), cy: zahl(p[1]), r: f.art === 'punkt' ? 11 : 5 }, g);
    }
  }

  // Maßstabsbalken unten links und Rasterweite
  function massstabZeichnen(h) {
    const g = E.g_massstab, a = z.ansicht;
    leeren(g);
    let laenge = SKALA[0];
    for (const l of SKALA) if (l * a.s <= 130) laenge = l;
    const px = laenge * a.s, x = 12, y = h - 30;
    svg('path', { class: 'gr-balken', d: `M${x} ${y - 5}V${y}H${zahl(x + px)}V${y - 5}` }, g);
    svg('text', { class: 'gr-skala', x, y: y - 9 }, g, laengeText(laenge));
    svg('text', { class: 'gr-skala gr-klein', x, y: y + 17 }, g, 'Raster ' + laengeText(z.gitter.grob) + (z.gitter.fein ? ' / ' + laengeText(z.gitter.fein) : ''));
  }

  // Knöpfe, Eingabefeld und Hinweis dem Zustand anpassen
  function knoepfe() {
    const bearb = z.bearbeitbar, sperr = z.gesperrt, sel = z.auswahl >= 0 && z.waende[z.auswahl];
    E.svg.setAttribute('class', 'gr-svg' + (bearb && z.werkzeug === 'wand' ? ' gr-zeichnen' : ''));
    for (const n of [E.wand, E.wahl, E.tuer, E.fenster, E.fertig, E.rueck, E.vor, E.loeschen, E.laengeBox]) n.hidden = !bearb;
    E.todoKnopf.hidden = typeof z.opts.beiTodoNeu !== 'function';
    E.nurlesen.hidden = bearb;
    E.speichern.hidden = !bearb;
    const wechsel = z.opts.stockwerkWechsel;
    E.hoch.hidden = E.tief.hidden = !wechsel;
    E.hoch.disabled = sperr || !(wechsel && wechsel.hoch);
    E.tief.disabled = sperr || !(wechsel && wechsel.tief);
    E.wand.setAttribute('aria-pressed', String(z.werkzeug === 'wand'));
    E.wahl.setAttribute('aria-pressed', String(z.werkzeug === 'wahl'));
    E.tuer.setAttribute('aria-pressed', String(z.werkzeug === 'tuer'));
    E.fenster.setAttribute('aria-pressed', String(z.werkzeug === 'fenster'));
    E.todoKnopf.setAttribute('aria-pressed', String(z.werkzeug === 'todo'));
    E.wand.disabled = E.wahl.disabled = E.tuer.disabled = E.fenster.disabled = E.todoKnopf.disabled = sperr;
    E.fertig.disabled = sperr || !z.start;
    E.rueck.disabled = sperr || !z.verlauf.rueck.length;
    E.vor.disabled = sperr || !z.verlauf.vor.length;
    const oel = sel && z.oeff >= 0 ? wandOeffnungen(sel)[z.oeff] : null; // gewählte Tür/gewähltes Fenster
    E.loeschen.disabled = sperr || !sel;
    namenSetzen(E.loeschen, oel ? (oel[0] === 'tuer' ? 'Tür löschen' : 'Fenster löschen') : 'Wand löschen');
    E.todoKnopf.classList.toggle('gr-sym', bearb); // Symbol am PC, am Handy (nur Ansehen) der Text
    E.laengeLabel.textContent = oel ? 'Breite in Metern' : 'Länge in Metern';
    E.speichern.disabled = sperr || !geaendert();
    E.speichern.textContent = sperr ? 'Speichert …' : 'Speichern';
    E.schliessen.disabled = E.plus.disabled = E.minus.disabled = E.einpassen.disabled = sperr;
    E.laenge.disabled = sperr || !sel || z.werkzeug !== 'wahl';
    const text = sel && z.werkzeug === 'wahl' ? zahl(oel ? oel[2] : wandLaenge(sel)).replace('.', ',') : '';
    if (z.laengeFeld !== text) { E.laenge.value = text; z.laengeFeld = text; }
    E.laenge.placeholder = sel ? '' : 'Wand wählen';
    let hinweis;
    if (z.werkzeug === 'todo') hinweis = 'Tippe auf die Stelle des To-dos.';
    else if (!bearb) hinweis = oel ? (oel[0] === 'tuer' ? 'Tür' : 'Fenster') + ': ' + laengeText(oel[2]) + ' breit' : sel ? 'Wand: ' + laengeText(wandLaenge(sel)) : 'Wand antippen zeigt die Länge, To-do antippen öffnet es.';
    else if (z.werkzeug === 'tuer' || z.werkzeug === 'fenster') hinweis = (z.werkzeug === 'tuer' ? 'Tür' : 'Fenster') + ' setzen: Wand antippen. Esc beendet.';
    else if (z.werkzeug === 'wand') hinweis = z.start ? 'Tippen setzt das Ende, dort beginnt die nächste Wand. „Fertig“/Esc beendet. Alt = frei.' : 'Tippen setzt den Startpunkt der Wand.';
    else hinweis = oel ? 'Breite eintippen oder löschen.' : sel ? 'Endpunkte ziehen oder Länge eintippen.' : 'Wand, Tür, Fenster oder To-do antippen.';
    E.hinweis.textContent = hinweis;
  }

  window.grundrissOeffnen = grundrissOeffnen;
  window.grundrissSchliessen = grundrissSchliessen;
  window.grundrissTodos = grundrissTodos;
})();
