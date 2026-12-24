/* Hauptlogik: Sammlung laden/speichern, Filtern, Sortieren, Anzeigen, Auswählen, Zufallsplatte. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $, esc } = PR;

  const state = (PR.state = {
    doc: null,
    dataDir: '',
    platform: '',
    mode: 'regal',          // 'regal' = Sammlung, 'wunsch' = Wunschliste
    view: 'cards',          // 'cards' oder 'list'
    selecting: false,
    selected: new Set(),
    filters: { q: '', genres: new Set(), style: '', decades: new Set(), editions: new Set(), shelf: '', fav: false, check: false, dup: false },
    sort: 'artist',
    dupIds: new Set()
  });

  const indexCache = new Map();
  function indexOf(r) {
    const key = r.id + '|' + (r.updatedAt || '');
    let ix = indexCache.get(r.id);
    if (!ix || ix.key !== key) { ix = Object.assign(L.buildSearchIndex(r), { key }); indexCache.set(r.id, ix); }
    return ix;
  }

  /* ================= Personen (Profile) =================
   * Gemeinsam: die Sammlung mit allem Drum und Dran. Je Person: Favoriten (record.favs[id]) und Wünsche (record.wishOf).
   * Solange es keine Profile gibt, gilt wie früher record.favorite für alle. */
  const PROFILE_LS = 'plattenregal.profile';
  let curPid = null;
  try { curPid = localStorage.getItem(PROFILE_LS) || null; } catch {}
  let profSrc, profList = [];
  PR.profiles = () => {
    const src = state.doc && state.doc.profiles;
    if (src !== profSrc) { profSrc = src; profList = (src || []).filter((p) => !p.deleted); }
    return profList;
  };
  PR.profile = () => PR.profiles().find((p) => p.id === curPid) || null;
  const shared = () => !PR.profiles().length;
  const me = () => (PR.profile() || {}).id || null;
  /** Wem gehört ein Wunsch? Wünsche ohne (gültige) Person gehören der ersten Person. */
  PR.wishOwner = (r) => (r.wishOf && PR.profiles().some((p) => p.id === r.wishOf) ? r.wishOf : (PR.profiles()[0] || {}).id);
  PR.isMine = (r) => !r.wish || shared() || PR.wishOwner(r) === me();
  PR.isFav = (r) => {
    if (shared()) return !!r.favorite;
    const f = r.favs && r.favs[me()];
    return !!(f && f.on);
  };
  function setFav(r, on) {
    if (shared()) { r.favorite = !!on; return; }
    const id = me();
    if (!id) return;
    r.favs = Object.assign({}, r.favs, { [id]: { on: !!on, at: new Date().toISOString() } });
  }
  /** „favorite“ in Änderungen gilt für die aktive Person. */
  function takeFav(r, patch) {
    if (!patch || !('favorite' in patch)) return patch;
    const rest = Object.assign({}, patch);
    delete rest.favorite;
    setFav(r, patch.favorite);
    return rest;
  }
  PR.useProfile = function (id) {
    curPid = id || null;
    try { localStorage.setItem(PROFILE_LS, curPid || ''); } catch {}
    state.selected.clear();
    if (PR.closeDetail && PR.drawerOpen && PR.drawerOpen()) PR.closeDetail();
    refresh();
    if (PR.maybeTour) setTimeout(() => PR.maybeTour(), 450);
  };
  PR.addProfile = function ({ name, color }) {
    const now = new Date().toISOString();
    const first = shared();
    // Das allererste Profil hat die App schon benutzt und braucht keinen Rundgang
    const p = Object.assign({ id: PR.newId(), name, color, createdAt: now, updatedAt: now }, first ? { tourDone: true } : {});
    state.doc.profiles = (state.doc.profiles || []).concat([p]);
    // Das erste Profil übernimmt die bisherigen (gemeinsamen) Favoriten und Wünsche
    if (first) {
      for (const r of state.doc.records) {
        let changed = false;
        if (r.favorite) { r.favs = Object.assign({}, r.favs, { [p.id]: { on: true, at: now } }); changed = true; }
        if (r.wish && !r.wishOf) { r.wishOf = p.id; changed = true; }
        if (changed) touch(r);
      }
    }
    afterChange(true);
    return p;
  };
  PR.updateProfile = function (id, patch) {
    state.doc.profiles = (state.doc.profiles || []).map((p) => (p.id === id ? Object.assign({}, p, patch, { updatedAt: new Date().toISOString() }) : p));
    afterChange();
  };
  /** Person löschen: ihre Wünsche verschwinden mit, die Sammlung bleibt. */
  PR.removeProfile = function (id) {
    const now = new Date().toISOString();
    const gone = state.doc.records.filter((r) => r.wish && PR.wishOwner(r) === id).map((r) => r.id);
    state.doc.profiles = (state.doc.profiles || []).map((p) => (p.id === id ? Object.assign({}, p, { deleted: true, updatedAt: now }) : p));
    state.doc.deleted = state.doc.deleted || {};
    for (const rid of gone) state.doc.deleted[rid] = now;
    state.doc.records = state.doc.records.filter((r) => !gone.includes(r.id));
    if (curPid === id) curPid = null;
    afterChange();
  };

  /** Alle Einträge, die diese Person sieht (Sammlung + eigene Wünsche) */
  PR.all = () => state.doc.records.filter(PR.isMine);
  /** Nur die Platten im Regal */
  PR.records = () => state.doc.records.filter((r) => !r.wish);
  /** Nur die eigene Wunschliste */
  PR.wishes = () => state.doc.records.filter((r) => r.wish && PR.isMine(r));
  /** Wünsche aller Personen (für die Cover-Suche im Hintergrund) */
  PR.allWishes = () => state.doc.records.filter((r) => r.wish);
  /** Was gerade angezeigt wird (Sammlung oder Wunschliste) */
  const pool = () => (state.mode === 'wunsch' ? PR.wishes() : PR.records());
  PR.byId = (id) => state.doc.records.find((r) => r.id === id);
  /** Gemeinsame Einstellungen (werden mit der Sammlung gespeichert und abgeglichen). */
  PR.getSetting = (key) => ((state.doc && state.doc.settings) || {})[key];
  PR.setSetting = function (key, value) {
    state.doc.settings = Object.assign({}, state.doc.settings || {}, { [key]: value, updatedAt: new Date().toISOString() });
    scheduleSave();
  };
  PR.newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  /* ================= Speichern ================= */
  let saveTimer = null;
  let pending = false;
  let saving = false;

  function scheduleSave() {
    pending = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 450);
  }

  async function flushSave() {
    if (saving) { saveTimer = setTimeout(flushSave, 200); return; }
    clearTimeout(saveTimer);
    if (!pending) return;
    saving = true;
    pending = false;
    try {
      const r = await api.save(state.doc);
      if (r.merged && r.doc) {
        state.doc = r.doc;
        refresh();
        if (PR.nudgeSearch) PR.nudgeSearch();
        PR.toast('Änderungen vom anderen Gerät wurden übernommen.');
      }
    } catch (e) {
      pending = true;
      PR.toast('Speichern hat nicht geklappt: ' + e.message, { error: true, duration: 8000 });
      saveTimer = setTimeout(flushSave, 5000);
    } finally {
      saving = false;
    }
  }
  PR.flushSave = flushSave;

  window.addEventListener('beforeunload', () => {
    if (pending) { clearTimeout(saveTimer); api.saveSync(state.doc); pending = false; }
  });

  async function checkExternal() {
    if (pending || saving || !state.doc) return;
    try {
      const doc = await api.checkExternal();
      if (doc && !pending) {
        state.doc = doc;
        refresh();
        if (PR.nudgeSearch) PR.nudgeSearch();
        PR.toast('Die Sammlung wurde aktualisiert (Änderung von einem anderen Gerät).');
      }
    } catch { /* ignorieren */ }
  }

  /* ================= Ändern ================= */
  function touch(r) { r.updatedAt = new Date().toISOString(); }
  /** Geänderte Felder mit Zeitpunkt merken (für das feldweise Zusammenführen beim Abgleich). */
  const TRACK_SKIP = new Set(['id', 'updatedAt', 'mod', 'favs']);
  function stampChanges(r, before) {
    const now = new Date().toISOString();
    let mod = null;
    for (const k of new Set(Object.keys(before).concat(Object.keys(r)))) {
      if (TRACK_SKIP.has(k)) continue;
      if (JSON.stringify(before[k]) !== JSON.stringify(r[k])) (mod = mod || Object.assign({}, r.mod))[k] = now;
    }
    if (mod) r.mod = mod;
    r.updatedAt = now;
  }
  function stamp(r, keys) {
    const now = new Date().toISOString();
    r.mod = Object.assign({}, r.mod);
    for (const k of keys) r.mod[k] = now;
    r.updatedAt = now;
  }

  PR.addRecord = function (rec, silent) {
    const now = new Date().toISOString();
    const r = Object.assign({
      id: PR.newId(), artist: '', album: '', year: null, genre: '', style: '', edition: 'Studioalbum', notes: '',
      status: 'Erfasst', shelf: '', rating: 0, memo: ''
    }, rec, { addedAt: now, updatedAt: now });
    delete r.favorite;
    takeFav(r, rec);
    if (r.wish && !shared() && me()) r.wishOf = me();
    if (!r.wish && (r.position === undefined || r.position === null)) r.position = PR.suggestPosition(r.artist);
    fitShelf(r, rec.shelf);
    state.doc.records.push(r);
    if (state.doc.deleted) delete state.doc.deleted[r.id];
    afterChange(silent);
    if (PR.nudgeSearch) PR.nudgeSearch();
    return r;
  };

  PR.updateRecord = function (id, patch, silent) {
    const r = PR.byId(id);
    if (!r) return null;
    const oldShelf = r.shelf || '';
    const before = Object.assign({}, r);
    patch = takeFav(r, patch);
    Object.assign(r, patch);
    // Reihen bleiben lückenlos: neue Reihe → ans Ende dieser Reihe, neuer Platz → Reihe von dort übernehmen
    if ('shelf' in patch && (patch.shelf || '') !== oldShelf) fitShelf(r, patch.shelf || '');
    else if ('position' in patch || patch.wish === false) fitShelf(r, '');
    stampChanges(r, before);
    afterChange(silent);
    return r;
  };

  /** Mehrere Einträge auf einmal ändern. */
  PR.bulkUpdate = function (ids, patch) {
    let n = 0;
    for (const id of ids) {
      const r = PR.byId(id);
      if (!r) continue;
      const before = Object.assign({}, r);
      Object.assign(r, takeFav(r, typeof patch === 'function' ? patch(r) : patch));
      stampChanges(r, before);
      n++;
    }
    afterChange();
    return n;
  };

  /** Löschen (eine oder mehrere) mit „Rückgängig“. */
  PR.deleteRecords = function (ids) {
    const removed = [];
    const now = new Date().toISOString();
    state.doc.deleted = state.doc.deleted || {};
    for (const id of ids) {
      const idx = state.doc.records.findIndex((r) => r.id === id);
      if (idx < 0) continue;
      removed.push({ idx, rec: state.doc.records[idx] });
    }
    state.doc.records = state.doc.records.filter((r) => !ids.includes(r.id));
    // In den Papierkorb (60 Tage, für alle Geräte); Albuminfos werden beim Zurückholen neu geladen
    const trash = L.pruneTrash(Object.assign({}, state.doc.trash), 60);
    const by = (PR.profile() || {}).name || '';
    for (const { rec } of removed) {
      state.doc.deleted[rec.id] = now;
      const copy = Object.assign({}, rec);
      delete copy.facts; delete copy.fame;
      trash[rec.id] = { rec: copy, at: now, by };
    }
    state.doc.trash = trash;
    afterChange();
    if (!removed.length) return;
    const label = removed.length === 1 ? `„${removed[0].rec.album}“ liegt jetzt im Papierkorb.` : `${removed.length} Einträge liegen jetzt im Papierkorb.`;
    PR.toast(label, {
      action: 'Rückgängig',
      onAction: () => {
        for (const { idx, rec } of removed.sort((a, b) => a.idx - b.idx)) {
          delete state.doc.deleted[rec.id];
          touch(rec);
          state.doc.records.splice(Math.min(idx, state.doc.records.length), 0, rec);
        }
        afterChange();
        PR.toast('Wiederhergestellt.');
      }
    });
  };
  PR.deleteRecord = (id) => PR.deleteRecords([id]);

  /** Papierkorb: was diese Person zurückholen kann (fremde Wünsche nicht), neueste zuerst. */
  PR.trashList = function () {
    const have = new Set(state.doc.records.map((r) => r.id));
    return Object.entries(state.doc.trash || {})
      .filter(([id, e]) => e && e.rec && !e.purged && !have.has(id) && (!e.rec.wish || shared() || PR.wishOwner(e.rec) === me()))
      .map(([id, e]) => Object.assign({ id }, e))
      .sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  };
  PR.restoreFromTrash = function (ids) {
    const now = new Date().toISOString();
    const trash = Object.assign({}, state.doc.trash);
    let n = 0;
    for (const id of ids) {
      const e = trash[id];
      if (!e || !e.rec || PR.byId(id)) continue;
      const r = Object.assign({}, e.rec, { updatedAt: now });
      if (r.wish && !shared() && !PR.profiles().some((p) => p.id === r.wishOf)) r.wishOf = me();
      if (state.doc.deleted) delete state.doc.deleted[id];
      state.doc.records.push(r);
      fitShelf(r, '');
      trash[id] = Object.assign({}, e, { purged: true, at: now });
      n++;
    }
    state.doc.trash = trash;
    afterChange();
    return n;
  };
  /** Papierkorb leeren (auf allen Geräten). */
  PR.emptyTrash = function () {
    const now = new Date().toISOString();
    const trash = Object.assign({}, state.doc.trash);
    for (const e of PR.trashList()) trash[e.id] = { at: now, purged: true };
    state.doc.trash = trash;
    afterChange();
  };

  PR.toggleFavorite = function (id) {
    const r = PR.byId(id);
    if (!r) return;
    PR.updateRecord(id, { favorite: !PR.isFav(r) });
    return PR.isFav(r);
  };

  /** Platte von der Wunschliste ins Regal stellen. */
  PR.moveWishToShelf = function (id) {
    const r = PR.byId(id);
    if (!r) return;
    PR.updateRecord(id, { wish: false, addedAt: new Date().toISOString(), position: PR.suggestPosition(r.artist), status: r.status || 'Erfasst' });
    PR.toast(`„${r.album}“ steht jetzt im Regal.`, { action: 'Zum Regal', onAction: () => PR.setMode('regal') });
  };

  /** Neue Platten stehen im Regal hinter den anderen Platten desselben Interpreten. */
  PR.suggestPosition = function (artist) {
    const sorted = PR.shelfOrder();
    const ak = L.artistKey(artist);
    let lastIdx = -1;
    sorted.forEach((r, i) => { if (ak && L.artistKey(r.artist) === ak) lastIdx = i; });
    const maxPos = sorted.length ? sorted[sorted.length - 1].position || sorted.length : 0;
    if (lastIdx < 0 || lastIdx === sorted.length - 1) return maxPos + 1;
    const a = sorted[lastIdx].position, b = sorted[lastIdx + 1].position;
    return (a + b) / 2;
  };

  /** Reihe (Regalabschnitt), in die eine Platte an dieser Stelle fällt: die der Platte links davon. */
  function sectionAtPosition(pos, ignoreId) {
    const order = PR.shelfOrder().filter((x) => x.id !== ignoreId);
    let prev = null;
    for (const x of order) { if ((x.position || 0) < pos) prev = x; else break; }
    return ((prev || order[0]) || {}).shelf || '';
  }

  /** Platz direkt hinter der letzten Platte einer Reihe. */
  function endOfSection(name, ignoreId) {
    const order = PR.shelfOrder().filter((x) => x.id !== ignoreId);
    let li = -1;
    order.forEach((x, i) => { if ((x.shelf || '') === name) li = i; });
    if (li < 0) return null;
    const a = order[li].position || 0;
    const b = order[li + 1] ? order[li + 1].position : a + 2;
    return (a + b) / 2;
  }

  /** Platz und Reihe einer Platte zueinander passend machen. */
  function fitShelf(r, wanted) {
    if (r.wish || r.position === undefined || r.position === null) return;
    const known = new Set(PR.records().filter((x) => x.id !== r.id).map((x) => x.shelf || ''));
    if (wanted && !known.has(wanted)) { r.shelf = wanted; return; } // ganz neuer Name: so lassen
    if (wanted && sectionAtPosition(r.position, r.id) !== wanted) {
      const p = endOfSection(wanted, r.id);
      if (p !== null) r.position = p;
    }
    r.shelf = sectionAtPosition(r.position, r.id);
  }

  PR.shelfOrder = function () {
    return PR.records().sort((a, b) => (a.position || 0) - (b.position || 0));
  };

  /**
   * Wo steht die Platte? Reihen = Regalabschnitte in Regal-Reihenfolge.
   * Liefert Reihe, Platz von links in der Reihe und eine grobe Ortsangabe.
   */
  PR.shelfSpot = function (r) {
    const order = PR.shelfOrder();
    const rows = [];
    for (const x of order) {
      const name = x.shelf || '';
      if (!rows.length || rows[rows.length - 1].name !== name) rows.push({ name, count: 0, ids: [] });
      const row = rows[rows.length - 1];
      row.count++; row.ids.push(x.id);
    }
    const rowIdx = rows.findIndex((row) => row.ids.includes(r.id));
    if (rowIdx < 0) return null;
    const row = rows[rowIdx];
    const pos = row.ids.indexOf(r.id) + 1;
    const frac = (pos - 0.5) / row.count;
    const where = frac < 0.12 ? 'ganz links' : frac < 0.38 ? 'im linken Teil' : frac < 0.62 ? 'etwa in der Mitte' : frac < 0.88 ? 'im rechten Teil' : 'ganz rechts';
    return { rows, rowIdx, row, pos, count: row.count, frac, where, index: order.findIndex((x) => x.id === r.id), total: order.length };
  };

  /** Platte im Regal vor oder hinter eine andere stellen. */
  PR.moveInShelf = function (ids, targetId, after) {
    const order = PR.shelfOrder().filter((r) => !ids.includes(r.id));
    const ti = order.findIndex((r) => r.id === targetId);
    if (ti < 0) return;
    const prev = after ? order[ti] : order[ti - 1];
    const next = after ? order[ti + 1] : order[ti];
    const lo = prev ? prev.position : (next.position - ids.length - 1);
    const hi = next ? next.position : (prev.position + ids.length + 1);
    const target = order[ti];
    ids.forEach((id, k) => {
      const r = PR.byId(id);
      if (!r) return;
      r.position = lo + ((hi - lo) * (k + 1)) / (ids.length + 1);
      if (target.shelf !== undefined && (r.shelf || '') !== (target.shelf || '')) r.shelf = target.shelf || '';
      stamp(r, ['position', 'shelf']);
    });
    normalizePositions();
    afterChange();
  };

  /** Positionen gelegentlich wieder auf ganze Zahlen bringen. */
  function normalizePositions() {
    const order = PR.shelfOrder();
    const needs = order.some((r, i) => i > 0 && r.position - order[i - 1].position < 1e-6);
    if (!needs) return;
    order.forEach((r, i) => { if (r.position !== i + 1) { r.position = i + 1; stamp(r, ['position']); } });
  }

  /** Regalabschnitt ab dieser Platte bis zum nächsten Abschnitt festlegen. */
  PR.assignSectionFrom = function (id, name) {
    const order = PR.shelfOrder();
    const start = order.findIndex((r) => r.id === id);
    if (start < 0) return 0;
    const old = order[start].shelf || '';
    let n = 0;
    for (let i = start; i < order.length; i++) {
      if ((order[i].shelf || '') !== old) break;
      order[i].shelf = name;
      stamp(order[i], ['shelf']);
      n++;
    }
    afterChange();
    return n;
  };

  function afterChange(silent) {
    state.dupIds = L.duplicateIds(PR.records());
    scheduleSave();
    if (!silent) refresh();
  }

  /* ================= Filtern & Sortieren ================= */

  function passes(r, f, skip) {
    if (skip !== 'genre' && f.genres.size && !f.genres.has(r.genre || '')) return false;
    if (skip !== 'style' && f.style && (r.style || '') !== f.style) return false;
    if (skip !== 'decade' && f.decades.size && !f.decades.has(String(L.decadeOf(r.year)))) return false;
    if (skip !== 'edition' && f.editions.size && !f.editions.has(r.edition || 'Studioalbum')) return false;
    if (skip !== 'shelf' && f.shelf && (r.shelf || '') !== f.shelf) return false;
    if (skip !== 'fav' && f.fav && !PR.isFav(r)) return false;
    if (skip !== 'check' && f.check && r.status !== 'Prüfen') return false;
    if (skip !== 'dup' && f.dup && !state.dupIds.has(r.id)) return false;
    return true;
  }

  const exactHit = new Set();
  const songHit = new Map();   // Platte → gefundenes Lied
  PR.songHit = (id) => songHit.get(id) || null;
  function searchMatches() {
    const tokens = L.tokenize(state.filters.q);
    const list = pool();
    exactHit.clear();
    songHit.clear();
    if (!tokens.length) return list;
    return list.filter((r) => {
      const score = L.matchQuery(indexOf(r), tokens);
      // Genaue Treffer stehen vor Treffern mit Tippfehler-Toleranz
      if (score >= tokens.length * 2) exactHit.add(r.id);
      if (score > 0) return true;
      // Sonst: steckt das gesuchte Lied auf dieser Platte?
      const song = L.matchSong(r.facts && r.facts.tracklist, tokens);
      if (song) { songHit.set(r.id, song); return true; }
      return false;
    });
  }
  const hitRank = (r) => (exactHit.has(r.id) ? 2 : songHit.has(r.id) ? 0 : 1);
  function sortList(list) {
    const cmp = SORTS[state.sort] || SORTS.artist;
    if (!state.filters.q) return list.sort(cmp);
    return list.sort((a, b) => (hitRank(b) - hitRank(a)) || cmp(a, b));
  }

  const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
  const SORTS = {
    artist: (a, b) => collator.compare(L.artistSortKey(a.artist), L.artistSortKey(b.artist)) || (a.year || 9999) - (b.year || 9999) || collator.compare(a.album, b.album),
    album: (a, b) => collator.compare(L.albumKey(a.album), L.albumKey(b.album)) || collator.compare(a.artist, b.artist),
    year: (a, b) => (a.year || 9999) - (b.year || 9999) || SORTS.artist(a, b),
    'year-desc': (a, b) => (b.year || 0) - (a.year || 0) || SORTS.artist(a, b),
    genre: (a, b) => collator.compare(a.genre || '~', b.genre || '~') || collator.compare(a.style || '', b.style || '') || SORTS.artist(a, b),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || SORTS.artist(a, b),
    added: (a, b) => (b.addedAt || '').localeCompare(a.addedAt || '') || (b.position || 0) - (a.position || 0),
    shelf: (a, b) => (a.position || 0) - (b.position || 0)
  };
  PR.SORTS = SORTS;

  /** Liefert die Funktion, die jeder Platte ihre Überschrift in der Übersicht gibt. */
  function groupOf() {
    if (state.mixedHits) return (r) => (songHit.has(r.id) ? '♪ In Liedern gefunden' : exactHit.has(r.id) ? 'Treffer' : 'Ähnlich geschrieben');
    const hasShelves = state.mode === 'regal' && state.doc.records.some((x) => !x.wish && x.shelf);
    return (r) => groupName(r, hasShelves);
  }
  function groupName(r, hasShelves) {
    switch (state.sort) {
      case 'artist': {
        const c = (L.artistSortKey(r.artist)[0] || '#').toUpperCase();
        return /[A-Z]/.test(c) ? c : '0–9';
      }
      case 'album': {
        const c = (L.albumKey(r.album)[0] || '#').toUpperCase();
        return /[A-Z]/.test(c) ? c : '0–9';
      }
      case 'year': case 'year-desc': return L.decadeLabel(L.decadeOf(r.year));
      case 'genre': return r.genre || 'Ohne Genre';
      case 'rating': return r.rating ? '★'.repeat(r.rating) : 'Noch nicht bewertet';
      case 'shelf': return hasShelves ? (r.shelf || 'Ohne Abschnitt') : null;
      default: return null;
    }
  }

  PR.currentSelection = function () {
    const base = searchMatches();
    return sortList(base.filter((r) => passes(r, state.filters)));
  };

  /* ================= Anzeige ================= */

  /** Bildadresse eines Covers (über den lokalen Zwischenspeicher). */
  PR.coverSrc = function (r, size) {
    if (!r || !r.cover || !r.cover.url) return '';
    let u = r.cover.url;
    if (/^data:image\//.test(u)) return u; // eigenes Foto
    // Am Computer immer das gespeicherte Originalbild: Es liegt schon auf dem Rechner und ist sofort da.
    // (Eine kleinere Fassung wäre eine eigene Datei – beim Cover-Archiv dauert die je Bild 3–5 Sekunden.)
    if (api.platform !== 'web') return 'cover://img/?u=' + encodeURIComponent(u);
    // iPhone: kleinere Fassungen sparen Datenvolumen
    if (size && r.cover.source === 'apple') u = u.replace(/\/\d+x\d+bb\.jpg$/, '/' + size + 'x' + size + 'bb.jpg');
    if (size && size <= 250 && r.cover.source === 'caa') u = u.replace(/front-500$/, 'front-250');
    return L.coverProxy(u, size && size <= 250 ? 160 : 500);
  };

  /** Kleines Vorschaubild (Auswahl der Ausgabe): iPhone über das Bild-Netz, Computer über den Zwischenspeicher. */
  PR.coverThumb = (u) => (api.platform === 'web' ? L.coverProxy(u, 250) : 'cover://img/?u=' + encodeURIComponent(u));
  /** Bildadresse für beliebige Cover-URLs (Computer: lokaler Zwischenspeicher, iPhone: direkt). */
  PR.imgUrl = (u) => (api.platform === 'web' ? u : 'cover://img/?u=' + encodeURIComponent(u));

  PR.artHtml = artHtml;
  function artHtml(r, size) {
    const src = PR.coverSrc(r, size);
    const orig = api.platform === 'web' && src && r.cover.url !== src ? ` data-orig="${esc(r.cover.url)}"` : '';
    return `<div class="fallback"><p class="fb-title">${esc(r.album)}</p><p class="fb-artist">${esc(r.artist)}</p></div>${src ? `<img src="${src}"${orig} loading="lazy" decoding="async" alt="">` : ''}`;
  }

  PR.starsHtml = function (n, cls) {
    n = n || 0;
    if (!n) return '';
    return `<span class="stars ${cls || ''}" aria-label="${n} von 5 Sternen">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;
  };

  function badgesHtml(r) {
    const b = [];
    if (r.edition && r.edition !== 'Studioalbum') b.push(`<span class="badge">${esc(r.edition)}</span>`);
    if (r.status === 'Prüfen' && !r.wish) b.push('<span class="badge badge-check">prüfen</span>');
    return b.join('');
  }

  function selectBox(r) {
    return state.selecting ? `<span class="sel-box${state.selected.has(r.id) ? ' on' : ''}" aria-hidden="true">${PR.icons.check}</span>` : '';
  }

  const canDrag = () => state.mode === 'regal' && state.sort === 'shelf' && !state.selecting;

  function cardHtml(r) {
    const color = PR.genreColor(r.genre);
    const meta = [r.year || 'Jahr ?', r.style || r.genre].filter(Boolean).join(' · ');
    const sel = state.selecting && state.selected.has(r.id);
    return `<div class="card${sel ? ' selected' : ''}" role="listitem" tabindex="0" data-id="${esc(r.id)}" style="--g:${color};${PR.vinylVars ? PR.vinylVars(r) : ''}${PR.labelVars ? PR.labelVars(r) : ''}" title="${esc(r.artist)} – ${esc(r.album)}"${canDrag() ? ' draggable="true"' : ''}>
      <div class="art">${artHtml(r)}<span class="card-marks">${badgesHtml(r)}${PR.isFav(r) ? `<span class="card-heart" aria-label="Liebling">${PR.icons.heartFill}</span>` : ''}</span>${selectBox(r)}</div>
      <div class="caption">
        <p class="card-title">${esc(r.album)}</p>
        <p class="card-artist">${esc(r.artist)}</p>
        <p class="card-meta"><span class="gdot"></span><span>${esc(meta)}</span></p>
        ${r.rating ? `<p class="card-rating">${PR.starsHtml(r.rating)}</p>` : ''}
        ${spotMap && spotMap.has(r.id) ? `<p class="card-spot" title="Hier steht sie im Regal">${PR.icons.shelf}<span>${esc(spotMap.get(r.id))}</span></p>` : ''}
        ${songHit.has(r.id) ? `<p class="card-song" title="Lied auf dieser Platte">♪ ${esc(songHit.get(r.id))}</p>` : ''}
      </div>
    </div>`;
  }

  function rowHtml(r) {
    const color = PR.genreColor(r.genre);
    const sel = state.selecting && state.selected.has(r.id);
    return `<div class="row${sel ? ' selected' : ''}" role="listitem" tabindex="0" data-id="${esc(r.id)}" style="--g:${color}"${canDrag() ? ' draggable="true"' : ''}>
      ${state.selecting ? `<span class="row-sel">${selectBox(r)}</span>` : ''}
      <span class="row-art art">${artHtml(r, 100)}</span>
      <span class="row-main"><strong>${esc(r.album)}</strong><span>${esc(r.artist)}${songHit.has(r.id) ? ` · <em class="row-song">♪ ${esc(songHit.get(r.id))}</em>` : ''}</span></span>
      <span class="row-year">${r.year || '–'}</span>
      <span class="row-style"><span class="gdot"></span>${esc(r.style || r.genre || '')}</span>
      <span class="row-badges">${badgesHtml(r)}</span>
      <span class="row-rating">${PR.starsHtml(r.rating)}</span>
      <span class="row-fav">${PR.isFav(r) ? PR.icons.heartFill : ''}</span>
    </div>`;
  }

  /** Cover einer einzelnen Karte aktualisieren, ohne alles neu zu zeichnen. */
  PR.updateCardCover = function (id) {
    const r = PR.byId(id);
    if (!r) return;
    const el = document.querySelector('[data-id="' + CSS.escape(id) + '"] .art');
    if (!el) return;
    const keep = Array.from(el.querySelectorAll('.card-marks, .sel-box'));
    el.innerHTML = artHtml(r, el.classList.contains('row-art') ? 100 : undefined);
    keep.forEach((k) => el.appendChild(k));
    forgetCard(id);
  };

  // Geladene Cover sanft einblenden, fehlerhafte entfernen
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('loaded'); }, true);
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    // Bild-Netz nicht erreichbar → direkt beim Cover-Archiv laden
    if (img.dataset.orig) { const o = img.dataset.orig; delete img.dataset.orig; img.src = o; return; }
    // Beim nächsten Zeichnen noch einmal versuchen (z. B. wenn wieder Internet da ist)
    const item = img.closest('#grid [data-id]');
    if (item) forgetCard(item.dataset.id);
    if (img.src.startsWith('cover:')) img.remove();
  }, true);

  /**
   * Sanftes Hereingleiten der ersten Karten – nur wenn sich die Ansicht wirklich ändert
   * (Regal/Wünsche, Filter, Sortierung, Karten/Liste), nicht beim Tippen in der Suche oder bei Kleinigkeiten.
   */
  let lastGridKey = null, gridAnimTimer = 0, animated = [];
  function animateGridEntry(grid) {
    const f = state.filters;
    const key = JSON.stringify([state.mode, state.view, state.sort, [...f.genres], f.style, [...f.decades], [...f.editions], f.shelf, f.fav, f.check, f.dup]);
    if (key === lastGridKey) return;
    lastGridKey = key;
    for (const el of animated) el.style.removeProperty('--i');
    animated = Array.from(grid.children).filter((el) => !el.classList.contains('row-head')).slice(0, 24);
    animated.forEach((el, i) => el.style.setProperty('--i', i));
    grid.classList.add('entering');
    clearTimeout(gridAnimTimer);
    gridAnimTimer = setTimeout(() => grid.classList.remove('entering'), 900);
  }

  /** Beim Suchen: Regal-Ort jeder Platte („Reihe 2 · 3. von links“) direkt auf der Karte. */
  let spotMap = null;
  function buildSpotMap() {
    if (!state.filters.q || state.mode !== 'regal') return null;
    const m = new Map();
    let name = null, n = 0;
    for (const x of PR.shelfOrder()) {
      if ((x.shelf || '') !== name) { name = x.shelf || ''; n = 0; }
      n++;
      m.set(x.id, name ? `${name.split(' · ')[0]} · ${n}. von links` : `Platz ${n}`);
    }
    return m;
  }

  /*
   * Fertige Karten werden aufgehoben und weiterverwendet: Beim Suchen, Filtern oder Markieren entsteht nur neu,
   * was sich wirklich geändert hat. Das ist schneller, und geladene Cover blenden nicht jedes Mal neu ein.
   */
  const cardCache = new Map();   // Kennung → { html, el }
  function forgetCard(id) { cardCache.delete('cards|' + id); cardCache.delete('list|' + id); }

  function showItems(grid, items) {
    const fresh = items.filter((it) => { const c = cardCache.get(it.key); return !c || c.html !== it.html; });
    if (fresh.length) {
      const t = document.createElement('template');
      t.innerHTML = fresh.map((it) => it.html).join('');
      const els = Array.from(t.content.children);
      fresh.forEach((it, i) => cardCache.set(it.key, { html: it.html, el: els[i] }));
    }
    const wanted = items.map((it) => cardCache.get(it.key).el);
    const keep = new Set(wanted);
    for (const el of Array.from(grid.children)) if (!keep.has(el)) el.remove();
    let at = grid.firstElementChild;
    for (const el of wanted) {
      if (el === at) at = at.nextElementSibling;
      else grid.insertBefore(el, at);
    }
    // Karten gelöschter Platten nicht ewig aufheben
    if (cardCache.size > state.doc.records.length * 2 + 200) {
      const used = new Set(items.map((it) => it.key));
      for (const k of Array.from(cardCache.keys())) if (!used.has(k)) cardCache.delete(k);
    }
  }

  function renderGrid(list) {
    const grid = $('#grid');
    spotMap = buildSpotMap();
    const asList = state.view === 'list';
    grid.classList.toggle('as-list', asList);
    grid.classList.toggle('selecting-mode', state.selecting);
    const view = asList ? 'list|' : 'cards|';
    const items = [];
    const groupBy = groupOf();
    if (asList && list.length) {
      items.push({ key: 'head', html: `<div class="row row-head" aria-hidden="true">${state.selecting ? '<span class="row-sel"></span>' : ''}<span></span><span>Album / Interpret</span><span>Jahr</span><span>Stil</span><span>Ausgabe</span><span>Bewertung</span><span></span></div>` });
    }
    let lastGroup;
    const groupCounts = new Map();
    for (const r of list) { const g = groupBy(r); groupCounts.set(g, (groupCounts.get(g) || 0) + 1); }
    const noun = state.mode === 'wunsch' ? ['Wunsch', 'Wünsche'] : ['Platte', 'Platten'];
    let nGroup = 0;
    for (const r of list) {
      const g = groupBy(r);
      if (g !== null && g !== lastGroup) {
        const swatch = state.sort === 'genre' ? `<span class="swatch" style="background:${PR.genreColor(r.genre)}"></span>` : '';
        items.push({ key: 'group|' + nGroup++, html: `<div class="group-head">${swatch}<h3>${esc(g)}</h3><span>${PR.plural(groupCounts.get(g), noun[0], noun[1])}</span></div>` });
        lastGroup = g;
      }
      items.push({ key: view + r.id, html: asList ? rowHtml(r) : cardHtml(r) });
    }
    showItems(grid, items);
    animateGridEntry(grid);
    $('#empty').hidden = list.length > 0;
    const emptyTitle = $('.empty-title');
    if (state.mode === 'wunsch' && !pool().length) {
      emptyTitle.textContent = 'Die Wunschliste ist noch leer';
      $('#empty-text').textContent = 'Über „Platte hinzufügen“ → „Auf die Wunschliste“ oder auf der Seite eines Interpreten Wünsche sammeln.';
    } else if (state.mode === 'regal' && state.filters.fav && !pool().some(PR.isFav)) {
      emptyTitle.textContent = 'Noch keine Favoriten';
      $('#empty-text').textContent = 'Öffne eine Platte und tippe auf „♡ Liebling“ – dann erscheint sie hier.';
    } else {
      emptyTitle.textContent = 'Keine Platte gefunden';
      $('#empty-text').textContent = pool().length ? 'Vielleicht ein anderer Suchbegriff oder weniger Filter?' : 'Das Regal ist noch leer – oben auf „Platte hinzufügen“ klicken.';
    }
    $('#drag-hint').hidden = !canDrag() || !list.length;
  }

  function countBy(list, fn) {
    const m = new Map();
    for (const r of list) { const k = fn(r); m.set(k, (m.get(k) || 0) + 1); }
    return m;
  }

  function renderSidebar(base) {
    const f = state.filters;
    const all = pool();

    // Sammlung / Wunschliste
    const nWish = PR.wishes().length;
    $('#mode-regal').setAttribute('aria-pressed', state.mode === 'regal' && !f.fav);
    $('#mode-fav').setAttribute('aria-pressed', state.mode === 'regal' && f.fav);
    $('#mode-wunsch').setAttribute('aria-pressed', state.mode === 'wunsch');
    $('#c-wish').textContent = nWish || '';
    $('#c-regal').textContent = PR.records().length || '';
    // Mit Personen: klar machen, dass Wunschliste und Lieblinge jedem selbst gehören
    $('#lbl-wish').textContent = shared() ? 'Wunschliste' : 'Meine Wunschliste';
    $('#lbl-fav').textContent = shared() ? 'Lieblinge' : 'Meine Lieblinge';
    const modes = $('.modes'), on = modes.querySelector('[aria-pressed="true"]');
    if (on) {
      if (!modes.style.getPropertyValue('--mode-y')) { modes.classList.add('no-anim'); requestAnimationFrame(() => requestAnimationFrame(() => modes.classList.remove('no-anim'))); }
      modes.style.setProperty('--mode-y', on.offsetTop + 'px');
      modes.style.setProperty('--mode-h', on.offsetHeight + 'px');
    }

    // Genres
    const allGenres = Array.from(countBy(all, (r) => r.genre || '').keys()).filter(Boolean)
      .sort((a, b) => collator.compare(a, b));
    for (const g of f.genres) if (!allGenres.includes(g)) allGenres.push(g);
    const gCounts = countBy(base.filter((r) => passes(r, f, 'genre')), (r) => r.genre || '');
    const gl = $('#f-genres');
    gl.classList.toggle('has-active', f.genres.size > 0);
    gl.innerHTML = allGenres.map((g) => `<button class="genre-item" data-genre="${esc(g)}" aria-pressed="${f.genres.has(g)}">
      <span class="dot" style="background:${PR.genreColor(g)}"></span>${esc(g)}<span class="n">${gCounts.get(g) || 0}</span></button>`).join('');

    // Stile
    const sCounts = countBy(base.filter((r) => passes(r, f, 'style')), (r) => r.style || '');
    const styles = Array.from(sCounts.keys()).filter(Boolean).sort((a, b) => collator.compare(a, b));
    if (f.style && !styles.includes(f.style)) styles.unshift(f.style);
    $('#f-style').innerHTML = '<option value="">Alle Stile</option>' + styles.map((s) => `<option value="${esc(s)}"${s === f.style ? ' selected' : ''}>${esc(s)} (${sCounts.get(s) || 0})</option>`).join('');

    // Jahrzehnte
    const dCounts = countBy(base.filter((r) => passes(r, f, 'decade')), (r) => String(L.decadeOf(r.year)));
    const decades = Array.from(countBy(all, (r) => L.decadeOf(r.year)).keys()).sort((a, b) => (a === null) - (b === null) || a - b);
    $('#f-decades').innerHTML = decades.map((d) => {
      const k = String(d);
      const n = dCounts.get(k) || 0;
      return `<button class="chip" data-decade="${k}" aria-pressed="${f.decades.has(k)}" ${!n && !f.decades.has(k) ? 'disabled' : ''} title="${PR.plural(n, 'Platte', 'Platten')}">${L.decadeLabel(d)}</button>`;
    }).join('');

    // Ausgaben
    const eCounts = countBy(base.filter((r) => passes(r, f, 'edition')), (r) => r.edition || 'Studioalbum');
    $('#f-editions').innerHTML = L.EDITIONS.filter((e) => all.some((r) => (r.edition || 'Studioalbum') === e) || f.editions.has(e)).map((e) => {
      const n = eCounts.get(e) || 0;
      return `<button class="chip" data-edition="${esc(e)}" aria-pressed="${f.editions.has(e)}" ${!n && !f.editions.has(e) ? 'disabled' : ''} title="${PR.plural(n, 'Platte', 'Platten')}">${esc(e)}</button>`;
    }).join('');

    // Regalabschnitte
    const shelves = [];
    for (const r of PR.shelfOrder()) if (r.shelf && !shelves.includes(r.shelf)) shelves.push(r.shelf);
    const shCounts = countBy(base.filter((r) => passes(r, f, 'shelf')), (r) => r.shelf || '');
    $('#f-shelf').innerHTML = '<option value="">Ganzes Regal</option>' + shelves.map((s) => `<option value="${esc(s)}"${s === f.shelf ? ' selected' : ''}>${esc(s)} (${shCounts.get(s) || 0})</option>`).join('');
    $('#f-shelf').hidden = !shelves.length;
    $('#shelf-hint').hidden = shelves.length > 0;
    $('#g-shelf').hidden = state.mode === 'wunsch';

    // Schnellfilter
    const favN = PR.records().filter(PR.isFav).length;
    const chkN = base.filter((r) => passes(r, f, 'check') && r.status === 'Prüfen').length;
    const dupN = base.filter((r) => passes(r, f, 'dup') && state.dupIds.has(r.id)).length;
    $('#c-fav').textContent = favN || '';
    $('#c-check').textContent = chkN || '';
    const trashN = PR.trashList().length;
    $('#f-trash').hidden = !trashN;
    $('#c-trash').textContent = trashN || '';
    $('#c-dup').textContent = dupN || '';
    $('#f-check').setAttribute('aria-pressed', f.check);
    $('#f-check').hidden = state.mode === 'wunsch';
    $('#f-dup').setAttribute('aria-pressed', f.dup);
    $('#f-dup').hidden = state.mode === 'wunsch' || (!state.dupIds.size && !f.dup);

    $('#f-reset').hidden = !anyFilter() && !state.filters.q;
    const nF = f.genres.size + (f.style ? 1 : 0) + f.decades.size + f.editions.size + (f.shelf ? 1 : 0) + (f.check ? 1 : 0) + (f.dup ? 1 : 0);
    $('#btn-filter-n').textContent = nF ? '(' + nF + ')' : '';
  }

  /** Filter innerhalb der Ansicht („Lieblinge“ ist eine eigene Ansicht, kein Filter). */
  function anyFilter() {
    const f = state.filters;
    return !!(f.genres.size || f.style || f.decades.size || f.editions.size || f.shelf || f.check || f.dup);
  }

  function renderSelectionBar() {
    const bar = $('#selbar');
    bar.hidden = !state.selecting;
    $('#btn-select').setAttribute('aria-pressed', state.selecting);
    $('#btn-select').querySelector('.lbl').textContent = state.selecting ? 'Auswahl beenden' : 'Auswählen';
    if (!state.selecting) return;
    const n = state.selected.size;
    $('#sel-count').textContent = n ? PR.plural(n, 'Platte ausgewählt', 'Platten ausgewählt') : 'Platten anklicken, um sie auszuwählen';
    ['#sel-edit', '#sel-fav', '#sel-delete', '#sel-none', '#sel-shelf'].forEach((s) => { const b = $(s); if (b) b.disabled = !n; });
    $('#sel-shelf').hidden = state.mode !== 'wunsch';
  }

  function refresh() {
    // Reihe umbenannt oder aufgelöst: gemerkten Filter lösen, sonst bliebe die Übersicht leer
    const fs = state.filters.shelf;
    if (fs && state.doc && !PR.records().some((r) => r.shelf === fs)) state.filters.shelf = '';
    if (!state.doc) return;
    const base = searchMatches();
    const list = sortList(base.filter((r) => passes(r, state.filters)));
    state.current = list;
    state.mixedHits = !!state.filters.q && new Set(list.map(hitRank)).size > 1;
    // Auswahl bereinigen (gelöschte Einträge)
    for (const id of Array.from(state.selected)) if (!PR.byId(id)) state.selected.delete(id);
    renderSidebar(base);
    renderGrid(list);
    renderSelectionBar();
    const total = pool().length;
    const nRegal = PR.records().length;
    $('#brand-count').textContent = PR.plural(nRegal, 'Platte', 'Platten') + ' im Regal';
    const noun = state.mode === 'wunsch' ? ['Wunsch', 'Wünsche'] : ['Platte', 'Platten'];
    const onlyFavs = state.mode === 'regal' && state.filters.fav && !anyFilter() && !state.filters.q;
    $('#result-count').innerHTML = onlyFavs ? `<strong>${list.length}</strong> ${list.length === 1 ? 'Liebling' : 'Lieblinge'}` : list.length === total
      ? `<strong>${state.mode === 'wunsch' ? '' : 'Alle '}${total.toLocaleString('de-DE')}</strong> ${total === 1 ? noun[0] : noun[1]}${state.mode === 'wunsch' ? ' auf der Wunschliste' : ''}`
      : `<strong>${list.length.toLocaleString('de-DE')}</strong> von ${total.toLocaleString('de-DE')} ${noun[1]}`;
    $('#btn-random').disabled = state.mode === 'wunsch' || list.length === 0;
    $('#search-clear').hidden = !state.filters.q;
    const favTab = state.mode === 'regal' && state.filters.fav;
    $('#tabbar [data-tab="regal"]').setAttribute('aria-pressed', state.mode === 'regal' && !favTab);
    $('#tabbar [data-tab="wunsch"]').setAttribute('aria-pressed', state.mode === 'wunsch');
    $('#tabbar [data-tab="fav"]').setAttribute('aria-pressed', favTab);
    $('#view-cards').setAttribute('aria-pressed', state.view === 'cards');
    $('#view-list').setAttribute('aria-pressed', state.view === 'list');
    $('#sort').value = state.sort;
    $('#sort option[value="shelf"]').hidden = state.mode === 'wunsch';
    savePrefs();
    if (PR.renderProfileChip) PR.renderProfileChip();
    if (PR.onRefresh) PR.onRefresh();
  }
  PR.refresh = refresh;

  PR.setMode = function (mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    state.selected.clear();
    if (mode === 'wunsch' && state.sort === 'shelf') state.sort = 'added';
    state.filters.shelf = '';
    state.filters.check = false;
    state.filters.dup = false;
    refresh();
    $('.main').scrollTop = 0;
  };

  /* ================= Einstellungen der Ansicht merken ================= */
  function savePrefs() {
    try {
      const f = state.filters;
      localStorage.setItem('plattenregal.view', JSON.stringify({
        sort: state.sort, view: state.view, genres: [...f.genres], style: f.style, decades: [...f.decades], editions: [...f.editions], shelf: f.shelf, fav: f.fav, check: f.check
      }));
    } catch {}
  }
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem('plattenregal.view') || 'null');
      if (!p) return;
      if (SORTS[p.sort]) state.sort = p.sort;
      if (p.view === 'list' || p.view === 'cards') state.view = p.view;
      const f = state.filters;
      f.genres = new Set(p.genres || []); f.style = p.style || ''; f.decades = new Set(p.decades || []);
      f.editions = new Set(p.editions || []); f.shelf = p.shelf || ''; f.fav = !!p.fav; f.check = !!p.check;
    } catch {}
  }

  PR.resetFilters = function (alsoSearch, keepFav) {
    const f = state.filters;
    f.genres.clear(); f.style = ''; f.decades.clear(); f.editions.clear(); f.shelf = ''; f.check = false; f.dup = false;
    if (!keepFav) f.fav = false;
    if (alsoSearch) { f.q = ''; $('#search').value = ''; }
    refresh();
  };

  /* ================= Auswählen ================= */
  PR.setSelecting = function (on) {
    state.selecting = on;
    if (!on) state.selected.clear();
    refresh();
  };

  function toggleSelect(id) {
    state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
    const el = document.querySelector('#grid [data-id="' + CSS.escape(id) + '"]');
    forgetCard(id);
    if (el) {
      el.classList.toggle('selected', state.selected.has(id));
      const box = el.querySelector('.sel-box');
      if (box) box.classList.toggle('on', state.selected.has(id));
    }
    renderSelectionBar();
  }

  /* ================= Ereignisse ================= */
  let searchTimer = null;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.filters.q = e.target.value; refresh(); $('.main').scrollTop = 0; }, 120);
  });
  $('#search').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); e.target.value = ''; state.filters.q = ''; refresh(); }
    if (e.key === 'Enter' && state.current && state.current.length === 1) PR.openDetail(state.current[0].id);
  });
  $('#search-clear').addEventListener('click', () => { $('#search').value = ''; state.filters.q = ''; refresh(); $('#search').focus(); });

  /** Ansicht wählen: 'regal', 'wunsch' oder 'fav' (Lieblinge). Liefert false, wenn sie schon offen ist. */
  function showView(view) {
    const fav = view === 'fav';
    const mode = view === 'wunsch' ? 'wunsch' : 'regal';
    if (state.mode === mode && (mode === 'wunsch' || state.filters.fav === fav)) return false;
    state.filters.fav = fav;
    if (state.mode !== mode) PR.setMode(mode); else { refresh(); $('.main').scrollTop = 0; }
    return true;
  }
  $('#mode-regal').addEventListener('click', () => showView('regal'));
  $('#mode-wunsch').addEventListener('click', () => showView('wunsch'));
  $('#mode-fav').addEventListener('click', () => showView('fav'));

  $('#f-genres').addEventListener('click', (e) => {
    const b = e.target.closest('[data-genre]');
    if (!b) return;
    const g = b.dataset.genre;
    const set = state.filters.genres;
    set.has(g) ? set.delete(g) : set.add(g);
    if (state.filters.style && set.size) {
      const stillThere = pool().some((r) => r.style === state.filters.style && set.has(r.genre));
      if (!stillThere) state.filters.style = '';
    }
    refresh();
  });
  $('#f-decades').addEventListener('click', (e) => {
    const b = e.target.closest('[data-decade]');
    if (!b) return;
    const s = state.filters.decades; const k = b.dataset.decade;
    s.has(k) ? s.delete(k) : s.add(k);
    refresh();
  });
  $('#f-editions').addEventListener('click', (e) => {
    const b = e.target.closest('[data-edition]');
    if (!b) return;
    const s = state.filters.editions; const k = b.dataset.edition;
    s.has(k) ? s.delete(k) : s.add(k);
    refresh();
  });
  $('#f-style').addEventListener('change', (e) => { state.filters.style = e.target.value; refresh(); });
  $('#f-shelf').addEventListener('change', (e) => { state.filters.shelf = e.target.value; refresh(); });
  $('#f-check').addEventListener('click', () => { state.filters.check = !state.filters.check; refresh(); });
  $('#f-trash').addEventListener('click', () => PR.openTrash());
  $('#f-dup').addEventListener('click', () => { state.filters.dup = !state.filters.dup; refresh(); });
  $('#f-reset').addEventListener('click', () => { PR.resetFilters(true, true); PR.toast('Alle Filter zurückgesetzt.'); });
  $('#empty-reset').addEventListener('click', () => PR.resetFilters(true, anyFilter() || !!state.filters.q));
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; refresh(); $('.main').scrollTop = 0; });
  $('#view-cards').addEventListener('click', () => { state.view = 'cards'; refresh(); });
  $('#view-list').addEventListener('click', () => { state.view = 'list'; refresh(); });
  $('#btn-select').addEventListener('click', () => PR.setSelecting(!state.selecting));

  $('#sel-all').addEventListener('click', () => { (state.current || []).forEach((r) => state.selected.add(r.id)); refresh(); });
  $('#sel-none').addEventListener('click', () => { state.selected.clear(); refresh(); });
  $('#sel-done').addEventListener('click', () => PR.setSelecting(false));
  $('#sel-edit').addEventListener('click', () => PR.openBulkEdit(Array.from(state.selected)));
  $('#sel-fav').addEventListener('click', () => {
    const ids = Array.from(state.selected);
    const allFav = ids.every((id) => PR.byId(id) && PR.isFav(PR.byId(id)));
    PR.bulkUpdate(ids, { favorite: !allFav });
    PR.toast(allFav ? 'Keine Lieblinge mehr.' : `${PR.plural(ids.length, 'Platte', 'Platten')} als Liebling markiert.`);
  });
  $('#sel-shelf').addEventListener('click', () => {
    const ids = Array.from(state.selected);
    ids.forEach((id) => PR.moveWishToShelf(id));
    state.selected.clear();
    refresh();
  });
  $('#sel-delete').addEventListener('click', async () => {
    const ids = Array.from(state.selected);
    const ok = await PR.confirm({ title: `${PR.plural(ids.length, 'Eintrag', 'Einträge')} löschen?`, text: 'Die ausgewählten Platten werden entfernt. Direkt danach lässt sich das noch rückgängig machen.', yes: 'Löschen', danger: true });
    if (!ok) return;
    state.selected.clear();
    PR.deleteRecords(ids);
  });

  $('#grid').addEventListener('click', (e) => {
    const item = e.target.closest('.card, .row:not(.row-head)');
    if (!item) return;
    if (state.selecting) toggleSelect(item.dataset.id);
    else PR.openDetail(item.dataset.id, { song: songHit.get(item.dataset.id) });
  });
  $('#grid').addEventListener('keydown', (e) => {
    const item = e.target.closest('.card, .row:not(.row-head)');
    if (item && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (state.selecting) toggleSelect(item.dataset.id); else PR.openDetail(item.dataset.id);
    }
  });

  /* ---------- Ziehen in der Regal-Reihenfolge ---------- */
  let dragId = null;
  const grid = $('#grid');
  function dropSide(el, e) {
    const rect = el.getBoundingClientRect();
    return el.classList.contains('row') ? e.clientY > rect.top + rect.height / 2 : e.clientX > rect.left + rect.width / 2;
  }
  function clearDrop() { grid.querySelectorAll('.drop-before, .drop-after, .dragging').forEach((el) => el.classList.remove('drop-before', 'drop-after', 'dragging')); }
  grid.addEventListener('dragstart', (e) => {
    const item = e.target.closest('[draggable="true"]');
    if (!item) return;
    dragId = item.dataset.id;
    item.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  grid.addEventListener('dragover', (e) => {
    if (!dragId) return;
    const item = e.target.closest('[draggable="true"]');
    if (!item || item.dataset.id === dragId) return;
    e.preventDefault();
    const after = dropSide(item, e);
    grid.querySelectorAll('.drop-before, .drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'));
    item.classList.add(after ? 'drop-after' : 'drop-before');
  });
  grid.addEventListener('drop', (e) => {
    if (!dragId) return;
    const item = e.target.closest('[draggable="true"]');
    e.preventDefault();
    const id = dragId;
    dragId = null;
    clearDrop();
    if (!item || item.dataset.id === id) return;
    const target = PR.byId(item.dataset.id);
    const after = dropSide(item, e);
    PR.moveInShelf([id], item.dataset.id, after);
    const r = PR.byId(id);
    PR.toast(`„${r.album}“ steht jetzt ${after ? 'hinter' : 'vor'} „${target.album}“.`);
  });
  grid.addEventListener('dragend', () => { dragId = null; clearDrop(); });

  $('#btn-random').addEventListener('click', () => PR.openRandom());
  $('#btn-add').addEventListener('click', () => PR.openForm(null, state.mode === 'wunsch' ? { wish: true } : null));
  $('#btn-settings').addEventListener('click', () => PR.openSettings());
  $('#btn-stats').addEventListener('click', () => PR.openStats());

  $('#tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    const t = b.dataset.tab;
    const toTop = () => $('.main').scrollTo({ top: 0, behavior: 'smooth' });
    if (t === 'regal' || t === 'wunsch' || t === 'fav') {
      PR.closeDetail && PR.drawerOpen && PR.drawerOpen() && PR.closeDetail();
      showView(t);
      toTop();
    } else if (t === 'add') { if (PR.drawerOpen && PR.drawerOpen()) PR.closeDetail(); PR.openForm(null, state.mode === 'wunsch' ? { wish: true } : null); }
    else if (t === 'random') { if (state.mode === 'wunsch') PR.setMode('regal'); PR.openRandom(); }
    else if (t === 'more') PR.openMore();
  });

  /** „Mehr“-Blatt auf dem iPhone. */
  PR.openMore = function () {
    const m = PR.openModal(`
      <div class="modal-head"><h2>Mehr</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body more-list">
        <button data-more="random"><span data-icon="dice"></span><span><strong>Was hören wir heute?</strong><small>Eine zufällige Platte, auf Wunsch zur Stimmung</small></span></button>
        ${PR.profile() ? `<button data-more="profile"><span data-icon="user"></span><span><strong>Person wechseln</strong><small>Gerade: ${esc(PR.profile().name)}</small></span></button>` : ''}
        <button data-more="stats"><span data-icon="chart"></span><span><strong>Statistik</strong><small>Genres, Jahrzehnte, Top-Interpreten</small></span></button>
        <button data-more="select"><span data-icon="select"></span><span><strong>Mehrere auswählen</strong><small>Gemeinsam bearbeiten oder löschen</small></span></button>
        <button data-more="view"><span data-icon="${state.view === 'list' ? 'grid' : 'list'}"></span><span><strong>${state.view === 'list' ? 'Als Karten zeigen' : 'Als Liste zeigen'}</strong><small>Ansicht wechseln</small></span></button>
        ${PR.trashList().length ? `<button data-more="trash"><span data-icon="trash"></span><span><strong>Papierkorb</strong><small>${PR.plural(PR.trashList().length, 'gelöschte Platte', 'gelöschte Platten')} zurückholen</small></span></button>` : ''}
        <button data-more="settings"><span data-icon="gear"></span><span><strong>Einstellungen</strong><small>Farben, Schriftgröße, Verbindung</small></span></button>
        <button data-more="help"><span data-icon="help"></span><span><strong>Kurzanleitung</strong><small>So funktioniert das Plattenregal</small></span></button>
      </div>
      <div class="modal-foot"><button class="btn btn-ghost" data-close>Schließen</button></div>`, { size: 'narrow', label: 'Mehr' });
    m.querySelectorAll('[data-more]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.more;
      PR.closeModal();
      if (k === 'random') { if (state.mode === 'wunsch') PR.setMode('regal'); PR.openRandom(); }
      else if (k === 'profile') PR.openProfiles();
      else if (k === 'trash') PR.openTrash();
      else if (k === 'stats') PR.openStats();
      else if (k === 'select') PR.setSelecting(true);
      else if (k === 'view') { state.view = state.view === 'list' ? 'cards' : 'list'; refresh(); }
      else if (k === 'settings') PR.openSettings();
      else if (k === 'help') PR.openHelp();
    }));
  };

  /* ---------- Filter-Blatt auf kleinen Bildschirmen ---------- */
  PR.toggleFilters = function (open) {
    const sb = $('#sidebar');
    const on = open === undefined ? !sb.classList.contains('open') : open;
    sb.classList.toggle('open', on);
    $('#filter-backdrop').hidden = !on;
  };
  $('#btn-filter').addEventListener('click', () => PR.toggleFilters());
  $('#filter-close').addEventListener('click', () => PR.toggleFilters(false));
  $('#filter-backdrop').addEventListener('click', () => PR.toggleFilters(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (PR.modalOpen()) PR.closeModal();
      else if (PR.drawerOpen && PR.drawerOpen()) PR.closeDetail();
      else if (state.selecting) PR.setSelecting(false);
      return;
    }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (!typing && !PR.modalOpen() && e.key === '/') { e.preventDefault(); $('#search').focus(); }
    if (!typing && !PR.modalOpen() && state.selecting && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); $('#sel-all').click(); }
  });

  api.onMenu((cmd) => {
    if (cmd === 'add') PR.openForm(null, state.mode === 'wunsch' ? { wish: true } : null);
    else if (cmd === 'random') PR.openRandom();
    else if (cmd === 'search') { PR.closeModal(); $('#search').focus(); $('#search').select(); }
    else if (cmd === 'export') PR.exportExcel();
    else if (cmd === 'import') PR.importExcel();
    else if (cmd === 'settings') PR.openSettings();
    else if (cmd === 'stats') PR.openStats();
    else if (cmd === 'help') PR.openHelp();
    else if (cmd === 'fontUp' || cmd === 'fontDown' || cmd === 'fontReset') {
      const now = PR.display.get().fs;
      const next = cmd === 'fontReset' ? 1 : Math.min(3, Math.max(1, now + (cmd === 'fontUp' ? 1 : -1)));
      PR.display.set({ fs: next });
      if (PR.onDisplayChange) PR.onDisplayChange();
      PR.toast('Schriftgröße: ' + PR.FONT_SIZES[next - 1], { duration: 1800, key: 'font' });
    }
  });
  api.onFocus(() => checkExternal());
  if (api.onRemoteDoc) api.onRemoteDoc((doc) => {
    // Neuer Stand von einem anderen Gerät (über GitHub)
    state.doc = pending ? L.mergeDocs(state.doc, doc) : doc;
    state.dupIds = L.duplicateIds(PR.records());
    refresh();
    if (PR.profileGate) PR.profileGate(true); // eigene Person woanders gelöscht?
    PR.toast('Änderungen von einem anderen Gerät übernommen.');
  });
  if (api.onSyncError) api.onSyncError((msg) => PR.toast('Abgleich: ' + msg, { error: true, duration: 9000 }));
  // Neue Version geladen → Knopf oben in der Fensterleiste (stört nicht, bleibt aber sichtbar)
  if (api.onUpdateStatus) api.onUpdateStatus((s) => {
    const b = $('#btn-update');
    b.hidden = s.state !== 'ready';
    if (s.state === 'ready') b.textContent = `Version ${s.next} ist da – jetzt aktualisieren`;
    if (PR.onUpdateStatus) PR.onUpdateStatus(s);
  });
  $('#btn-update').addEventListener('click', () => PR.installUpdate());
  if (api.onSyncStatus) api.onSyncStatus((s) => { PR.state.sync = s; if (PR.onSyncStatus) PR.onSyncStatus(s); });
  setInterval(checkExternal, 45000);

  /* ================= Zufallsplatte mit Stimmung ================= */
  const MOODS = [
    { id: 'alle', label: 'Egal – überrasch uns' },
    { id: 'ruhig', label: 'Ruhig & entspannt', re: /ambient|downtempo|trip.?hop|dream pop|slowcore|chamber|singer.?songwriter|acoustic|vocal jazz|jazz pop|solo piano|soft rock|shoegaze|indie folk|chanson|nu jazz|folk/ },
    { id: 'sonntag', label: 'Sonntagmorgen', re: /jazz|soul|folk|chanson|singer.?songwriter|acoustic|neo.?soul|chamber|americana|dream pop|indie pop|downtempo|bossa/ },
    { id: 'abend', label: 'Abendessen', re: /jazz|soul|chanson|trip.?hop|downtempo|neo.?soul|r&b|chamber pop|vocal|acid jazz|singer.?songwriter|latin/ },
    { id: 'party', label: 'Party & tanzen', re: /funk|disco|house|big beat|synth.?pop|electropop|new wave|britpop|ska|garage|hip.?hop|deutschrap|dance|acid jazz|uk garage|latin reggae|reggae|pop rock|electronic/ },
    { id: 'laut', label: 'Laut & wild', re: /hard rock|grunge|punk|metal|garage|noise|industrial|hardcore|blues rock|alternative rock|post.?punk|gothic/ },
    { id: 'mitsingen', label: 'Zum Mitsingen', re: /deutsch|hamburger schule|pop rock|heartland|britpop|classic rock|indie pop|singer.?songwriter|soul|country/ },
    { id: 'lieblinge', label: 'Nur Lieblinge', test: (r) => PR.isFav(r) },
    { id: 'top', label: 'Gut bewertet (4–5 ★)', test: (r) => (r.rating || 0) >= 4 }
  ];
  const moodMatch = (mood, r) => {
    if (mood.test) return mood.test(r);
    if (!mood.re) return true;
    return mood.re.test(((r.style || '') + ' ' + (r.genre || '')).toLowerCase());
  };
  let lastRandom = null;
  let rollToken = 0;
  let moodId = 'alle';
  try { moodId = localStorage.getItem('plattenregal.mood') || 'alle'; } catch {}

  PR.openRandom = function () {
    if (state.mode === 'wunsch') return;
    const base = state.current && state.current.length ? state.current : [];
    if (!base.length) return;
    const myToken = ++rollToken;
    const mood = MOODS.find((m) => m.id === moodId) || MOODS[0];
    let pool = base.filter((r) => moodMatch(mood, r));
    const filtered = base.length !== PR.records().length;
    const m = PR.openModal(`
      <div class="random rolling" id="random">
        <div class="moods" role="group" aria-label="Stimmung">${MOODS.map((x) => `<button class="chip" data-mood="${x.id}" aria-pressed="${x.id === mood.id}">${esc(x.label)}</button>`).join('')}</div>
        <p class="random-kicker">${pool.length ? `${mood.id === 'alle' ? '' : esc(mood.label) + ' · '}${filtered || mood.id !== 'alle' ? `aus ${PR.plural(pool.length, 'Platte', 'Platten')}` : 'aus dem ganzen Regal'}` : 'Dazu passt keine Platte in der aktuellen Auswahl'}</p>
        <div class="turntable"><div class="platter spinning" id="platter"><div class="label" id="r-label"><span id="r-year"></span></div></div></div>
        <p class="random-title" id="r-title">&nbsp;</p>
        <p class="random-artist" id="r-artist">&nbsp;</p>
        <p class="random-meta" id="r-meta">&nbsp;</p>
      </div>
      <div class="modal-foot" style="justify-content:center">
        <button class="btn btn-ghost" data-close>Schließen</button>
        <button class="btn btn-soft" id="r-again" disabled><span data-icon="dice"></span>Noch eine</button>
        <button class="btn btn-lamp" id="r-open" disabled><span data-icon="music"></span>Ansehen &amp; reinhören</button>
      </div>`, { size: 'random-size', label: 'Was hören wir heute?' });

    m.querySelectorAll('[data-mood]').forEach((b) => (b.onclick = () => {
      moodId = b.dataset.mood;
      try { localStorage.setItem('plattenregal.mood', moodId); } catch {}
      PR.openRandom();
    }));
    $('#r-again', m).onclick = () => PR.openRandom();
    if (!pool.length) {
      $('#platter', m).classList.remove('spinning');
      $('#random', m).classList.remove('rolling');
      $('#r-title', m).textContent = 'Nichts Passendes';
      $('#r-artist', m).textContent = 'Andere Stimmung wählen oder Filter lockern.';
      return;
    }
    let pick = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && lastRandom && pick.id === lastRandom) pick = pool[(pool.indexOf(pick) + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length];
    lastRandom = pick.id;

    const show = (r, final) => {
      $('#r-title', m).textContent = r.album;
      $('#r-artist', m).textContent = r.artist;
      $('#r-year', m).textContent = r.year || '';
      $('#r-label', m).style.setProperty('--g', (final && PR.labelHex(r)) || PR.genreColor(r.genre));
      $('#platter', m).style.cssText = final && PR.vinylVars ? PR.vinylVars(r) : '';
      const cs = final ? PR.coverSrc(r, 300) : '';
      $('#r-label', m).classList.toggle('with-cover', !!cs);
      $('#r-label', m).style.backgroundImage = cs ? 'url("' + cs + '")' : '';
      $('#r-meta', m).innerHTML = final ? esc([r.style || r.genre, r.edition !== 'Studioalbum' ? r.edition : '', r.shelf ? 'Regal: ' + r.shelf : ''].filter(Boolean).join(' · ')) + (r.rating ? ' ' + PR.starsHtml(r.rating) : '') : '&nbsp;';
    };
    let steps = 0;
    const total = Math.min(14, Math.max(4, pool.length));
    const roll = () => {
      if (myToken !== rollToken || !document.body.contains(m) || !$('#random', m)) return;
      steps++;
      if (steps >= total) {
        show(pick, true);
        $('#random', m).classList.remove('rolling');
        $('#platter', m).classList.replace('spinning', 'slowing');
        $('#r-again', m).disabled = pool.length < 2;
        $('#r-open', m).disabled = false;
        $('#r-open', m).focus();
        return;
      }
      show(pool[Math.floor(Math.random() * pool.length)], false);
      setTimeout(roll, 45 + steps * steps * 1.8);
    };
    roll();
    $('#r-open', m).onclick = () => { PR.closeModal(); PR.openDetail(pick.id, { autoplay: true }); };
  };

  /* ================= Start ================= */
  async function start() {
    const s = await api.getState();
    state.doc = s.doc;
    state.dataDir = s.dataDir;
    state.platform = s.platform;
    state.version = s.version;
    state.matchVersion = s.matchVersion;
    state.dupIds = L.duplicateIds(PR.records());
    document.documentElement.dataset.platform = s.platform;
    loadPrefs();
    refresh();
    if (PR.profileGate) PR.profileGate();
    if (PR.maybeTour) setTimeout(() => PR.maybeTour(), 1200);
    if (s.problem) PR.toast(s.problem, { duration: 12000 });
    if (s.updatedFrom) PR.toast(`Plattenregal wurde auf Version ${s.version} aktualisiert.`, { duration: 7000 });
    setTimeout(() => PR.startCoverSearch && PR.startCoverSearch(), 2500);
    setTimeout(() => PR.startVinylSearch && PR.startVinylSearch(), 9000);
    setTimeout(() => PR.startTracklistLoad && PR.startTracklistLoad(), 20000);
    let welcomed = false;
    try { welcomed = localStorage.getItem('plattenregal.welcomed') === '1'; } catch {}
    if (!welcomed) {
      try { localStorage.setItem('plattenregal.welcomed', '1'); } catch {}
      PR.openWelcome && PR.openWelcome();
    }
  }
  PR.start = start;
  window.addEventListener('DOMContentLoaded', () => start().catch((e) => PR.toast('Fehler beim Laden: ' + e.message, { error: true, duration: 20000 })));
  // Auf dem iPhone ist das Suchfeld schmal – kurzer, vollständig lesbarer Platzhalter
  if (window.matchMedia('(max-width: 760px)').matches) { const si = document.getElementById('search'); if (si) si.placeholder = 'Platte, Interpret oder Lied …'; }
})();
