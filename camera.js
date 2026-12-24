/* Kamera: öffnen (auf dem iPhone die Kamera, die auch nah scharf stellt), Bilder laufend auswerten, Strichcode lesen. */
(function () {
  'use strict';
  const PR = (window.PR = window.PR || {});

  /** Rückkamera in guter Auflösung. near = es geht um etwas Kleines aus der Nähe (Strichcode). Liefert den Kamerastrom. */
  PR.openCamera = async function (near) {
    const get = (pick) => navigator.mediaDevices.getUserMedia({ audio: false, video: Object.assign({ width: { ideal: 1920 }, height: { ideal: 1080 } }, pick) });
    let stream = await get({ facingMode: 'environment' });
    if (!near || !matchMedia('(pointer: coarse)').matches) return stream;
    try {
      // Neuere iPhones: Nur die kombinierte Kamera wechselt von selbst auf die Linse, die unter 20 cm scharf stellt
      const cams = await navigator.mediaDevices.enumerateDevices();
      const macro = cams.find((c) => c.kind === 'videoinput' && /triple|dual.?(wide|weit)/i.test(c.label));
      if (macro && macro.label !== stream.getVideoTracks()[0].label) {
        stream.getTracks().forEach((t) => t.stop());
        try { stream = await get({ deviceId: { exact: macro.deviceId } }); } catch { stream = await get({ facingMode: 'environment' }); }
      }
      const track = stream.getVideoTracks()[0], can = track.getCapabilities ? track.getCapabilities() : {};
      const set = {};
      if (can.focusMode && can.focusMode.includes('continuous')) set.focusMode = 'continuous';
      if (can.zoom && can.zoom.max >= 2) set.zoom = 2; // so hält man das Telefon weiter weg, dann wird es scharf
      if (Object.keys(set).length) await track.applyConstraints({ advanced: [set] });
    } catch { /* dann eben ohne Zoom */ }
    return stream;
  };

  /**
   * Strom im Video zeigen und laufend look(video) aufrufen. Ein Fehler in einem einzelnen Bild beendet die Suche nie.
   * Liefert eine Funktion zum Beenden (schaltet auch die Kamera aus).
   */
  PR.watchCamera = function (stream, video, look, pause = 70) {
    let live = true;
    video.srcObject = stream;
    video.muted = true;
    video.setAttribute('playsinline', '');
    const tick = async () => {
      if (!live) return;
      try {
        if (video.paused) await video.play();
        if (live && video.readyState >= 2 && video.videoWidth) await look(video);
      } catch (e) { PR.cameraError = String((e && e.message) || e); }
      if (live) setTimeout(tick, pause);
    };
    tick();
    return () => { live = false; video.pause(); stream.getTracks().forEach((t) => t.stop()); };
  };

  const canvas = document.createElement('canvas');
  /** Helligkeit eines Ausschnitts (Bildpunkte der Quelle). turned = um 90° gedreht auslesen. */
  function lumOf(src, x, y, w, h, turned, max) {
    const k = Math.min(1, max / (turned ? h : w)), cw = Math.round((turned ? h : w) * k), ch = Math.round((turned ? w : h) * k);
    canvas.width = cw; canvas.height = ch;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (turned) g.setTransform(0, 1, 1, 0, 0, 0);
    g.drawImage(src, x, y, w, h, 0, 0, turned ? ch : cw, turned ? cw : ch);
    const px = g.getImageData(0, 0, cw, ch).data, lum = new Uint8Array(cw * ch);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4) lum[i] = (px[p] * 77 + px[p + 1] * 150 + px[p + 2] * 29) >> 8;
    return window.Barcode.read(lum, cw, ch);
  }

  /** Lesung für Kamerabilder: Eine sichere gilt sofort, eine unsichere erst, wenn sie sich dreimal wiederholt. */
  PR.barcodeReader = function () {
    const seen = new Map();
    let n = 0;
    return (video) => {
      // Nur der sichtbare Teil: Das Video füllt den Kasten und wird dafür beschnitten
      const s = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight) || 1;
      const vw = Math.min(video.videoWidth, video.clientWidth / s || video.videoWidth), vh = Math.min(video.videoHeight, video.clientHeight / s || video.videoHeight);
      const turned = ++n % 4 === 0; // ab und zu auch hochkant liegende Strichcodes
      const w = turned ? vw * 0.5 : vw, h = turned ? vh : vh * 0.5;
      const r = lumOf(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, turned, 1200);
      if (!r) return null;
      const c = (seen.get(r.code) || 0) + 1;
      seen.set(r.code, c);
      return r.sure || (c >= 3 && Array.from(seen.values()).every((v) => v <= c)) ? r.code : null;
    };
  };

  /** Strichcode aus einem fertigen Foto lesen (beliebige Lage). Liefert die Zahl oder null. */
  PR.barcodeFromPhoto = async function (file) {
    const im = await createImageBitmap(file);
    let maybe = null;
    for (const max of [1200, 2200, 3200]) for (const turned of [false, true]) for (let p = 0; p <= 0.7; p += 0.14) {
      const r = turned ? lumOf(im, im.width * p, 0, im.width * 0.3, im.height, true, max) : lumOf(im, 0, im.height * p, im.width, im.height * 0.3, false, max);
      if (r && r.sure) return r.code;
      if (r && r.score > 0.9 && (!maybe || r.n > maybe.n)) maybe = r;
    }
    return maybe && maybe.n >= 2 ? maybe.code : null;
  };
})();
