// Fotos vor dem Hochladen verkleinern: höchstens etwa 200 KB als JPEG.
// Das Neuzeichnen entfernt nebenbei alle Zusatzdaten im Foto, auch den Aufnahmeort.
const BILD_ZIEL = 200 * 1024;

async function bildVerkleinern(datei) {
  const bild = await createImageBitmap(datei); // dreht das Foto nach der Kamera-Angabe (EXIF) richtig herum
  const leinwand = document.createElement('canvas');
  let seite = 1600, blob;
  try {
    for (;;) {
      const f = Math.min(1, seite / Math.max(bild.width, bild.height));
      const w = leinwand.width = Math.max(1, Math.round(bild.width * f));
      const h = leinwand.height = Math.max(1, Math.round(bild.height * f));
      const g = leinwand.getContext('2d');
      g.fillStyle = '#fff'; // durchsichtige Stellen (PNG) würden im JPEG sonst schwarz
      g.fillRect(0, 0, w, h);
      g.drawImage(bild, 0, 0, w, h);
      for (const q of [0.82, 0.7, 0.55]) {
        blob = await new Promise((ok, err) => leinwand.toBlob(b => (b ? ok(b) : err(new Error('toBlob'))), 'image/jpeg', q));
        if (blob.size <= BILD_ZIEL) return blob;
      }
      if (seite <= 400) return blob; // 400 px liegen immer weit unter der Speichergrenze von 1 MB
      seite = Math.round(seite * 0.75);
    }
  } finally {
    bild.close();
  }
}
