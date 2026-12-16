const $ = id => document.getElementById(id);

// Ansicht umschalten. Beide Ansichten sind anfangs versteckt, daher blitzt nichts auf.
beiSitzungsaenderung(sitzung => {
  $('anmeldung').hidden = !!sitzung;
  $('start').hidden = !sitzung;
  if (sitzung) $('passwort').value = '';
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
