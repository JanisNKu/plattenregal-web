/*
 * Brücke für die iPhone-Web-App: stellt window.plattenregal bereit (wie preload.js am Computer).
 *  - Entsperren: Schlüssel aus dem Link (#k=…), aus dem Gerät oder per QR-Code-Scan
 *  - Zugang (config.enc) und Sammlung sind verschlüsselt; lokal im Gerät zwischengespeichert
 *  - Abgleich mit GitHub über sync-core, Online-Dienste über online-core
 */
(function () {
  'use strict';
  const logic = window.VinylLogic;
  const S = window.createSync({ logic, fetch: (u, i) => window.fetch(u, i), api: window.PLATTENREGAL_API });
  const KEY_LS = 'plattenregal.key';
  const CFG_LS = 'plattenregal.config';
  const VERSION = window.PLATTENREGAL_VERSION || 'web';
  document.documentElement.dataset.env = 'web';

  /* ---------------- kleine Hilfen ---------------- */
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
    del: (k) => { try { localStorage.removeItem(k); } catch {} }
  };

  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('plattenregal', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbGet(key) {
    try {
      const db = await idb();
      return await new Promise((res) => { const r = db.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); });
    } catch { return undefined; }
  }
  async function idbSet(key, value) {
    try {
      const db = await idb();
      await new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(value, key); t.oncomplete = res; t.onerror = res; });
    } catch {}
  }

  async function fetchJson(url, opts = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout || 10000);
    try {
      const res = await window.fetch(url, { signal: ctrl.signal, headers: opts.headers || {} });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      if (e.name === 'AbortError' || e instanceof TypeError) throw new Error('Keine Verbindung zum Internet – bitte später noch einmal versuchen.');
      throw e;
    } finally { clearTimeout(timer); }
  }

  let jsonpN = 0;
  function jsonp(url, opts = {}) {
    return new Promise((resolve, reject) => {
      const name = '__prJsonp' + (++jsonpN);
      const s = document.createElement('script');
      const timer = setTimeout(() => { cleanup(); reject(new Error('Zeitüberschreitung')); }, opts.timeout || 10000);
      function cleanup() { clearTimeout(timer); delete window[name]; s.remove(); }
      window[name] = (data) => { cleanup(); resolve(data); };
      s.onerror = () => { cleanup(); reject(new Error('Keine Verbindung')); };
      s.src = url.replace(/output=json/, 'output=jsonp') + (url.includes('?') ? '&' : '?') + 'callback=' + name;
      document.head.appendChild(s);
    });
  }

  const online = window.createOnline({ logic, fetchJson, jsonp });

  /* ---------------- Entsperren ---------------- */
  function keyFromText(text) {
    const m = String(text || '').match(/[#&?]k=([A-Za-z0-9_-]{40,})/) || String(text || '').trim().match(/^([A-Za-z0-9_-]{43})$/);
    return m ? m[1] : null;
  }

  let config = null;   // { token, owner, repo, branch }

  /** Zugang aus dem Gerätespeicher – damit die Sammlung sofort da ist, ohne aufs Netz zu warten. */
  async function cachedConfig(key) {
    const cached = ls.get(CFG_LS);
    if (!cached) return null;
    try { return await S.decrypt(S.b64ToBytes(cached), key); } catch { return null; }
  }

  /** Im Hintergrund prüfen, ob der Zugang noch gilt (neuer GitHub-Schlüssel oder ausgesperrtes Gerät). */
  async function refreshConfig() {
    let fresh;
    try { fresh = await loadConfig(key); } catch (e) {
      // Am Computer wurde ein neuer Schlüssel erzeugt → neu starten, dann erscheint der Sperrbildschirm
      if (/passt nicht/.test(e.message)) { ls.del(CFG_LS); location.reload(); }
      return;
    }
    if (JSON.stringify(fresh) === JSON.stringify(config)) return;
    config = fresh;
    store = S.createStore({ token: config.token, owner: config.owner, repo: config.repo, branch: config.branch || 'daten', key });
    syncNow(true);
  }

  async function loadConfig(key) {
    let bytes = null;
    try {
      const res = await window.fetch('config.enc?ts=' + Date.now(), { cache: 'no-store' });
      if (res.ok) {
        bytes = new Uint8Array(await res.arrayBuffer());
      } else if (res.status === 404) {
        throw new Error('Noch nicht eingerichtet: Am Computer in Plattenregal unter Einstellungen → „iPhone & Abgleich“ verbinden, dann den QR-Code scannen.');
      }
    } catch (e) { if (/eingerichtet/.test(e.message)) throw e; /* offline */ }
    const fresh = !!bytes;
    if (!bytes) {
      const cached = ls.get(CFG_LS);
      if (!cached) throw new Error('Keine Internetverbindung – zum ersten Öffnen wird Internet gebraucht.');
      bytes = S.b64ToBytes(cached);
    }
    const cfg = await S.decrypt(bytes, key);
    if (fresh) ls.set(CFG_LS, S.bytesToB64(bytes)); // erst merken, wenn der Schlüssel wirklich passt
    return cfg;
  }

  function lockScreen(message) {
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'lock';
      el.innerHTML = `
        <div class="lock-card">
          <div class="brand-disc lock-disc" aria-hidden="true"></div>
          <h1>Plattenregal</h1>
          <p>Diese Sammlung ist privat und verschlüsselt.</p>
          ${message ? `<p class="lock-msg">${message}</p>` : ''}
          <button class="btn btn-lamp" id="lk-scan">QR-Code vom Computer scannen</button>
          <div class="scanner lock-scanner" hidden><video id="lk-video" playsinline muted></video><div class="frame lock-frame"></div></div>
          <p class="muted small">Am Computer: Plattenregal → Einstellungen → „iPhone &amp; Abgleich“. Oder den Link hier einfügen:</p>
          <div class="manual-code"><input id="lk-code" placeholder="Link oder Schlüssel" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn btn-soft btn-sm" id="lk-paste">Einfügen</button><button class="btn btn-soft btn-sm" id="lk-go">Öffnen</button></div>
        </div>`;
      document.body.appendChild(el);
      let unwatch = null, stream = null;
      const stop = () => { if (unwatch) unwatch(); if (stream) stream.getTracks().forEach((t) => t.stop()); };
      const accept = (text) => {
        const k = keyFromText(text);
        if (!k) { el.querySelector('#lk-code').value = ''; el.querySelector('#lk-code').placeholder = 'Das war kein Plattenregal-Code'; return; }
        stop();
        el.remove();
        resolve(k);
      };
      el.querySelector('#lk-go').onclick = () => accept(el.querySelector('#lk-code').value);
      el.querySelector('#lk-paste').onclick = async () => {
        try { const t = await navigator.clipboard.readText(); el.querySelector('#lk-code').value = t; accept(t); } catch { el.querySelector('#lk-code').focus(); }
      };
      const onHash = () => { if (keyFromText(location.hash)) { window.removeEventListener('hashchange', onHash); accept(location.hash); } };
      window.addEventListener('hashchange', onHash);
      el.querySelector('#lk-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') accept(e.target.value); });
      el.querySelector('#lk-scan').onclick = async () => {
        try {
          stream = await window.PR.openCamera();
          el.querySelector('.lock-scanner').hidden = false;
          await window.PR.loadZXing();
          const hints = new Map();
          hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [window.ZXing.BarcodeFormat.QR_CODE]);
          const reader = new window.ZXing.BrowserMultiFormatReader(hints);
          unwatch = window.PR.watchCamera(stream, el.querySelector('#lk-video'), (video) => {
            // Ohne QR-Code im Bild meldet der Leser einen Fehler – das ist der Normalfall
            let hit = null;
            try { hit = reader.decode(video); } catch { reader.reset(); }
            if (hit) accept(hit.getText());
          }, 200);
        } catch {
          stop();
          el.querySelector('.lock-scanner').hidden = true;
          el.querySelector('#lk-scan').textContent = 'Kamera nicht verfügbar – Link unten einfügen';
        }
      };
    });
  }

  async function unlock() {
    let key = keyFromText(location.hash) || ls.get(KEY_LS);
    let message = '';
    for (;;) {
      if (!key) key = await lockScreen(message);
      try {
        config = await cachedConfig(key);
        if (config) setTimeout(refreshConfig, 1500);
        else config = await loadConfig(key);
        ls.set(KEY_LS, key);
        return key;
      } catch (e) {
        message = /passt nicht|Dateiformat|unvollständig/.test(e.message) ? 'Dieser Schlüssel ist nicht (mehr) gültig – bitte den aktuellen QR-Code vom Computer scannen.' : e.message;
        if (/Internet/.test(e.message) && ls.get(KEY_LS) === key) throw e;
        if (/eingerichtet/.test(e.message)) { key = await lockScreen(message); continue; }
        ls.del(KEY_LS);
        key = null;
      }
    }
  }

  /* ---------------- Abgleich ---------------- */
  let key = null;
  let store = null;
  let doc = null;
  let pushTimer = null;
  let syncing = null;
  const status = { lastSync: ls.get('plattenregal.lastSync'), lastError: null };
  const handlers = { remote: [], error: [], status: [], focus: [], menu: [] };
  const emit = (k, v) => handlers[k].forEach((fn) => { try { fn(v); } catch {} });

  async function syncNow(quiet) {
    if (!store) return status;
    if (syncing) return syncing;
    syncing = (async () => {
      try {
        const r = await store.sync(doc);
        if (r.changedLocal) {
          doc = r.doc;
          await idbSet('doc', doc);
          emit('remote', doc);
        }
        status.lastSync = new Date().toISOString();
        status.lastError = null;
        ls.set('plattenregal.lastSync', status.lastSync);
      } catch (e) {
        status.lastError = e.message;
        if (!quiet) emit('error', e.message);
      } finally {
        syncing = null;
        emit('status', status);
      }
      return status;
    })();
    return syncing;
  }

  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => syncNow(true), 3000);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { emit('focus'); syncNow(true); }
    else if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; syncNow(true); }
  });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(true); }, 60000);
  window.addEventListener('online', () => syncNow(true));

  /* ---------------- iPhone: Seite nach der Tastatur zurückschieben ---------------- */
  // iOS schiebt die Seite beim Tippen hoch und vergisst manchmal, sie zurückzuholen
  // (dann bleibt unten ein schwarzer Streifen). Deshalb danach immer an den Anfang.
  function resetViewport() {
    setTimeout(() => {
      if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) {
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      }
    }, 60);
  }
  document.addEventListener('focusout', (e) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) resetViewport(); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resetViewport);
  // Die Seite selbst scrollt nie (alles liegt in festen Bereichen). Ist sie trotzdem verschoben und
  // wird gerade nicht getippt, sofort zurück – sonst schauen versteckte Blätter unten heraus.
  const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); };
  window.addEventListener('scroll', () => { if (!typing()) resetViewport(); }, { passive: true });
  document.addEventListener('scroll', (e) => { if (e.target === document.body && document.body.scrollTop) document.body.scrollTop = 0; }, { passive: true, capture: true });
  if (window.visualViewport) window.visualViewport.addEventListener('scroll', () => { if (!typing()) resetViewport(); });
  window.addEventListener('orientationchange', resetViewport);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resetViewport(); });

  /* ---------------- Apps direkt öffnen ---------------- */
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  /** Apple Music und Spotify direkt in ihrer App öffnen (ohne weißes Browser-Fenster). */
  function openOutside(url) {
    let u;
    try { u = new URL(url); } catch { return; }
    if (isIOS && u.hostname === 'music.apple.com') {
      location.href = 'music://' + u.host + u.pathname + u.search;
      return;
    }
    if (isIOS && u.hostname === 'open.spotify.com') {
      const m = u.pathname.match(/^\/search\/(.+)$/);
      const appUrl = m ? 'spotify:search:' + m[1] : 'spotify:' + u.pathname.slice(1).replace(/\//g, ':');
      // Ist Spotify nicht installiert, nach kurzer Zeit die Webseite öffnen
      const t = setTimeout(() => { if (document.visibilityState === 'visible') window.open(url, '_blank', 'noopener'); }, 1500);
      document.addEventListener('visibilitychange', function once() { if (document.visibilityState === 'hidden') { clearTimeout(t); document.removeEventListener('visibilitychange', once); } });
      location.href = appUrl;
      return;
    }
    window.open(url, '_blank', 'noopener');
  }

  /* ---------------- Brücke ---------------- */
  const notHere = () => Promise.reject(new Error('Das geht nur in der Plattenregal-App am Computer.'));

  window.plattenregal = {
    platform: 'web',
    async getState() {
      key = await unlock();
      store = S.createStore({ token: config.token, owner: config.owner, repo: config.repo, branch: config.branch || 'daten', key });
      doc = await idbGet('doc');
      let problem = null;
      if (!doc) {
        // Erster Start auf diesem Gerät: Sammlung von GitHub holen
        try {
          const r = await store.pull(true);
          if (!r.doc) throw new Error('Auf GitHub liegt noch keine Sammlung – bitte am Computer den Abgleich einrichten.');
          doc = r.doc;
          await idbSet('doc', doc);
          status.lastSync = new Date().toISOString();
        } catch (e) {
          doc = { records: [], deleted: {} };
          problem = e.message;
        }
      } else setTimeout(() => syncNow(true), 800);
      return { doc, dataDir: '', problem, platform: /iPhone|iPad|Mac/.test(navigator.userAgent) ? 'darwin' : 'web', version: VERSION, matchVersion: online.MATCH_VERSION };
    },
    async save(d) {
      doc = d;
      await idbSet('doc', doc);
      schedulePush();
      return { merged: false, doc: null };
    },
    saveSync(d) { doc = d; idbSet('doc', d); schedulePush(); return true; },
    async checkExternal() { syncNow(true); return null; },
    syncNow: () => syncNow(false),
    webStatus: () => Object.assign({}, status),
    forgetDevice() { ls.del(KEY_LS); ls.del(CFG_LS); idbSet('doc', null).then(() => { location.hash = ''; location.reload(); }); },

    listBackups: async () => [],
    backupNow: notHere,
    restoreBackup: notHere,
    openBackupFolder: async () => {},
    locationInfo: async () => ({ dataDir: '', dataFile: '', cloud: [], defaultDir: '' }),
    chooseLocation: notHere,
    inspectLocation: notHere,
    changeLocation: notHere,
    openDataFolder: async () => {},
    exportExcel: notHere,
    importExcel: notHere,
    showFile: async () => {},

    suggestAlbums: (album, artist) => online.suggestAlbums(album, artist),
    musicbrainzInfo: (artist, album) => online.musicbrainzInfo(artist, album),
    findAppleAlbum: (rec) => online.findAppleAlbum(rec, false),
    appleSearch: (term) => online.appleSearch(term),
    appleTracks: (id) => online.appleTracks(id),
    findCover: (rec) => online.findCover(rec),
    artistAlbums: (artist) => online.artistAlbums(artist),
    barcodeLookup: (code, token) => online.barcodeLookup(code, token),
    albumFacts: (rec, bg) => online.albumFacts(rec, bg),
    albumFame: (rec, opts) => online.albumFame(rec, opts),
    albumEditions: (rec) => online.albumEditions(rec),
    discogsCheck: (token) => online.discogsCheck(token),
    discogsEditions: (rec, token) => online.discogsEditions(rec, token),
    vinylGuess: (rec, token) => online.vinylGuess(rec, token),
    cameraAccess: async () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
    openExternal: async (url) => openOutside(url),

    onMenu: (fn) => handlers.menu.push(fn),
    onFocus: (fn) => handlers.focus.push(fn),
    onRemoteDoc: (fn) => handlers.remote.push(fn),
    onSyncError: (fn) => handlers.error.push(fn),
    onSyncStatus: (fn) => handlers.status.push(fn)
  };

  // App-Gerüst offline verfügbar machen
  // Die App startet immer sofort aus dem Gerätespeicher; eine neue Version wird im Hintergrund geholt.
  if ('serviceWorker' in navigator && window.isSecureContext) {
    const hadVersion = !!navigator.serviceWorker.controller;
    let updated = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { updated = hadVersion; });
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const PR = window.PR || {};
      const busy = !doc || typing() || (PR.modalOpen && PR.modalOpen()) || (PR.drawerOpen && PR.drawerOpen()) || (PR.state && PR.state.selecting);
      // Neue Version liegt bereit: beim Zurückkommen übernehmen, aber nie mitten in einer Eingabe
      if (updated && !busy) { location.reload(); return; }
      navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
    });
  }
})();
