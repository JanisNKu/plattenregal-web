/* Originalcover im Hintergrund suchen – eine Platte nach der anderen, ohne zu stören. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $ } = PR;

  const RETRY_DAYS = 30;
  let running = false;
  let stopRequested = false;
  let done = 0;
  let total = 0;

  function needsCover(r) {
    if (!r.cover) return true;
    if (r.cover.url) return false;
    if (r.cover.none) return !r.cover.checkedAt || Date.now() - Date.parse(r.cover.checkedAt) > RETRY_DAYS * 864e5;
    return true;
  }

  PR.coverStats = function () {
    const recs = PR.records();
    return { total: recs.length, withCover: recs.filter((r) => r.cover && r.cover.url).length, missing: recs.filter((r) => r.cover && r.cover.none).length };
  };

  function status(text) {
    const el = $('#cover-status');
    if (!el) return;
    el.hidden = !text;
    el.innerHTML = text || '';
  }

  PR.startCoverSearch = async function (force) {
    // Auf dem iPhone sucht der Computer die Cover; dort nur beim Öffnen einer Platte
    if (api.platform === 'web') return;
    if (force) {
      for (const r of PR.records()) if (r.cover && r.cover.none) delete r.cover;
    }
    if (running) return;
    // Zuerst die gerade angezeigten Platten, dann der Rest
    const order = (PR.state.current || []).concat(PR.shelfOrder(), PR.allWishes());
    const queue = Array.from(new Set(order.filter(needsCover).map((r) => r.id)));
    if (!queue.length) return;
    running = true;
    stopRequested = false;
    done = 0;
    total = queue.length;
    let failures = 0;
    for (const id of queue) {
      if (stopRequested) break;
      const r = PR.byId(id);
      if (!r || !needsCover(r)) { done++; continue; }
      status(`<span class="spinner"></span><span>Cover werden gesucht … ${done} von ${total}</span>`);
      const key = L.artistKey(r.artist) + '|' + L.albumKey(r.album);
      try {
        const res = await api.findCover({ artist: r.artist, album: r.album, year: r.year, edition: r.edition });
        failures = 0;
        const now = PR.byId(id);
        // Wurde die Platte inzwischen geändert oder gelöscht? Dann Ergebnis verwerfen.
        if (!now || L.artistKey(now.artist) + '|' + L.albumKey(now.album) !== key || (now.cover && now.cover.url)) { done++; continue; }
        const patch = { cover: res.cover || { none: true, checkedAt: new Date().toISOString() } };
        if (res.apple && (!now.apple || !now.apple.manual)) patch.apple = res.apple;
        PR.updateRecord(id, patch, true);
        PR.updateCardCover(id);
        if (PR.onCoverFound) PR.onCoverFound(id);
      } catch (e) {
        failures++;
        if (failures >= 3) {
          status('<span>Cover-Suche pausiert – keine Internetverbindung.</span>');
          setTimeout(() => { running = false; PR.startCoverSearch(); }, 5 * 60 * 1000);
          return;
        }
        await new Promise((s) => setTimeout(s, 4000));
        continue;
      }
      done++;
    }
    running = false;
    const st = PR.coverStats();
    status(st.withCover < st.total ? `<span>Cover für ${st.withCover} von ${st.total} Platten gefunden.</span>` : '');
    setTimeout(() => { if (!running) status(''); }, 8000);
  };

  PR.stopCoverSearch = function () { stopRequested = true; };

  /* ---------- Plattenfarben über Discogs (nur mit Schlüssel) ---------- */
  let vyRunning = false;
  const needsVinyl = (r) => !r.vinyl && (!r.dgAt || Date.now() - Date.parse(r.dgAt) > 180 * 864e5);
  PR.vinylTodo = () => PR.state.doc.records.filter(needsVinyl).length;
  PR.startVinylSearch = async function () {
    const token = PR.getSetting('discogsToken');
    if (api.platform === 'web' || vyRunning || !token) return;
    const el = $('#vinyl-status');
    const say = (t) => { el.hidden = !t; el.innerHTML = t || ''; };
    const queue = PR.state.doc.records.filter(needsVinyl).map((r) => r.id);
    if (!queue.length) return;
    vyRunning = true;
    let done = 0, found = 0, failures = 0;
    for (const id of queue) {
      if (PR.getSetting('discogsToken') !== token) break; // Schlüssel entfernt oder geändert
      const r = PR.byId(id);
      if (!r || !needsVinyl(r)) { done++; continue; }
      say(`<span class="spinner"></span><span>Plattenfarben werden gesucht … ${done} von ${queue.length}</span>`);
      try {
        const g = await api.vinylGuess({ artist: r.artist, album: r.album, barcode: r.pressing && r.pressing.barcode }, token);
        failures = 0;
        const now = PR.byId(id);
        if (now && needsVinyl(now)) {
          const patch = { dgAt: new Date().toISOString() };
          if (g) { const { share, exact, ...v } = g; patch.vinyl = Object.assign(v, exact ? { source: 'auto' } : { source: 'vermutet', share }); found++; }
          PR.updateRecord(id, patch, true);
        }
      } catch (e) {
        if (/Schlüssel/.test(e.message)) { say(`<span>${e.message}</span>`); break; }
        if (++failures >= 3) { say('<span>Farbsuche pausiert – keine Verbindung zu Discogs.</span>'); vyRunning = false; setTimeout(() => PR.startVinylSearch(), 5 * 60 * 1000); return; }
      }
      done++;
    }
    vyRunning = false;
    PR.refresh();
    if (done >= queue.length) { say(`<span>✓ Plattenfarben geprüft${found ? `: ${found} farbige gefunden` : ''}.</span>`); setTimeout(() => say(''), 12000); }
  };

  /* ---------- Titellisten (für die Liedersuche) im Hintergrund laden ---------- */
  let tlRunning = false;
  const needsTracklist = (r) => {
    const f = r.facts;
    if (!f) return true;
    if (f.none) return !f.fetchedAt || Date.now() - Date.parse(f.fetchedAt) > 60 * 864e5;
    return (f.v || 0) < 2;
  };
  function tlStatus(text) {
    const el = $('#tracks-status');
    if (!el) return;
    el.hidden = !text;
    el.innerHTML = text || '';
  }
  PR.startTracklistLoad = async function () {
    if (api.platform === 'web' || tlRunning) return;
    const queue = PR.shelfOrder().concat(PR.allWishes()).filter(needsTracklist).map((r) => r.id);
    if (!queue.length) return;
    tlRunning = true;
    let done = 0, failures = 0;
    for (const id of queue) {
      const r = PR.byId(id);
      if (!r || !needsTracklist(r)) { done++; continue; }
      tlStatus(`<span class="spinner"></span><span>Titellisten für die Liedersuche … ${done} von ${queue.length}</span>`);
      const key = L.artistKey(r.artist) + '|' + L.albumKey(r.album);
      try {
        const facts = await api.albumFacts({ artist: r.artist, album: r.album, year: r.year, edition: r.edition, mbid: (r.facts && r.facts.mbid) || (r.cover && r.cover.mbid) || undefined }, true);
        failures = 0;
        const now = PR.byId(id);
        if (now && L.artistKey(now.artist) + '|' + L.albumKey(now.album) === key) {
          PR.updateRecord(id, { facts: Object.assign({}, facts, { tracks: now.facts && now.facts.tracks }) }, true);
        }
      } catch {
        if (++failures >= 3) { tlStatus('<span>Titellisten pausiert – keine Verbindung.</span>'); tlRunning = false; setTimeout(() => PR.startTracklistLoad(), 5 * 60 * 1000); return; }
        await new Promise((s) => setTimeout(s, 4000));
      }
      done++;
    }
    tlRunning = false;
    tlStatus('<span>✓ Alle Titellisten geladen – Lieder lassen sich jetzt suchen.</span>');
    setTimeout(() => tlStatus(''), 10000);
  };
})();
