/*
 * Gemeinsame Logik für Hauptprozess und Oberfläche:
 * Normalisierung, unscharfe Suche, Ausgabe-Erkennung, Dubletten, Zusammenführen.
 * Funktioniert als CommonJS-Modul (Node) und im Browser (window.VinylLogic).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VinylLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EDITIONS = ['Studioalbum', 'Best-of', 'Live', 'Box', 'Single/EP', 'Sampler'];
  const STATUS = ['Erfasst', 'Prüfen'];

  const SPECIAL = { 'ß': 'ss', 'ø': 'o', 'Ø': 'o', 'æ': 'ae', 'Æ': 'ae', 'œ': 'oe', 'Œ': 'oe', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', '×': 'x' };

  /** Kleinbuchstaben, ohne Akzente und Satzzeichen, einfache Leerzeichen. */
  function normalize(value) {
    if (value === null || value === undefined) return '';
    let s = String(value).replace(/[ßøØæÆœŒłđðþ×]/g, (c) => SPECIAL[c] || c);
    s = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    s = s.replace(/&/g, ' and ').replace(/['’`´]/g, '');
    s = s.replace(/[^a-z0-9]+/g, ' ').trim();
    return s;
  }

  function stripArticle(n) {
    return n.replace(/^(the|a) /, '');
  }

  /** Ergebnis je Text merken – beim Sortieren und Vergleichen werden dieselben Namen tausendfach gebraucht. */
  function memo(fn) {
    const cache = new Map();
    return (value) => {
      const key = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
      let v = cache.get(key);
      if (v === undefined) {
        if (cache.size > 20000) cache.clear();
        v = fn(key);
        cache.set(key, v);
      }
      return v;
    };
  }

  /** Schlüssel für den Interpreten (für Vergleich, ohne "The"). */
  const artistKey = memo((artist) => stripArticle(normalize(artist)).replace(/\b(und|and)\b/g, 'and'));

  /** Schlüssel für das Album, ohne Zusätze wie (Remastered) oder Deluxe. */
  const albumKey = memo((album) => {
    let s = album.replace(/\s*[\(\[][^\)\]]*(remaster|deluxe|edition|anniversary|expanded|version|reissue|bonus)[^\)\]]*[\)\]]/gi, '');
    s = s.replace(/\s+-\s+(single|ep)$/i, '');
    return stripArticle(normalize(s)).replace(/\b(und|and)\b/g, 'and');
  });

  /** Sortierschlüssel für Interpreten: "The Cure" steht bei C. */
  const artistSortKey = memo((artist) => stripArticle(normalize(artist)));

  function levenshtein(a, b, max) {
    if (a === b) return 0;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > (max === undefined ? Infinity : max)) return (max || 0) + 1;
    if (!la) return lb;
    if (!lb) return la;
    let prev = new Array(lb + 1), cur = new Array(lb + 1), prev2 = null;
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      cur[0] = i;
      let rowMin = cur[0];
      for (let j = 1; j <= lb; j++) {
        const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        // Vertauschte Buchstaben ("Beatels") zählen als ein Fehler
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (max !== undefined && rowMin > max) return max + 1;
      prev2 = prev.slice();
      const t = prev; prev = cur; cur = t;
    }
    return prev[lb];
  }

  function similarity(a, b) {
    if (!a && !b) return 1;
    const d = levenshtein(a, b);
    return 1 - d / Math.max(a.length, b.length, 1);
  }

  /* ---------------- Unscharfe Suche ---------------- */

  function buildSearchIndex(record) {
    const parts = [record.artist, record.album, record.year, record.style, record.genre, record.notes, record.shelf, record.edition];
    const fields = parts.filter((p) => p !== null && p !== undefined && p !== '').map((p) => normalize(p));
    const text = fields.join(' | ');
    // „acdc“ findet „AC/DC“ – aber nur innerhalb eines Feldes, nicht über Feldgrenzen hinweg
    const compact = fields.map((x) => x.replace(/ /g, '')).join('|');
    return { text, compact, words: Array.from(new Set(fields.join(' ').split(' '))).filter(Boolean) };
  }

  function tokenTolerance(token) {
    if (/^\d+$/.test(token)) return 0; // Jahreszahlen genau
    if (token.length >= 8) return 2;
    if (token.length >= 4) return 1;
    return 0;
  }

  /** Liefert 0 (kein Treffer) oder eine Punktzahl > 0. */
  function matchQuery(index, query) {
    const tokens = Array.isArray(query) ? query : normalize(query).split(' ').filter(Boolean);
    if (!tokens.length) return 1;
    // „r.e.m.“ / „ac dc“: zusammengeschrieben in einem Feld gefunden?
    if (tokens.length > 1 && tokens.some((t) => t.length === 1)) {
      const joined = tokens.join('');
      if (index.compact.split('|').some((f) => f === joined)) return tokens.length * 3;
    }
    let score = 0;
    for (const token of tokens) {
      // Einzelne Buchstaben nur als ganzes Wort (sonst passt fast alles)
      if (token.length === 1) {
        if (index.words.includes(token)) { score += 3; continue; }
        return 0;
      }
      if (index.text.includes(token) || index.compact.includes(token)) {
        score += index.words.includes(token) ? 3 : 2;
        continue;
      }
      const tol = tokenTolerance(token);
      if (!tol) return 0;
      let found = false;
      for (const w of index.words) {
        if (w.length < 3) continue;
        if (levenshtein(token, w, tol) <= tol) { found = true; break; }
        // Beim Tippen: Anfang eines längeren Wortes
        if (w.length > token.length && levenshtein(token, w.slice(0, token.length), tol) <= tol) { found = true; break; }
      }
      if (!found) return 0;
      score += 1;
    }
    return score;
  }

  // Aufbereitete Titellisten (bleiben gültig, solange die Liste dieselbe ist)
  const songCache = new WeakMap();
  function songIndex(tracklist) {
    let ix = songCache.get(tracklist);
    if (!ix || ix.n !== tracklist.length) {
      const songs = [];
      for (const t of tracklist) {
        const title = Array.isArray(t) ? t[0] : t;
        const n = normalize(title);
        if (n) songs.push({ title, n, words: n.split(' ').filter((w) => w.length >= 3) });
      }
      ix = { n: tracklist.length, songs };
      songCache.set(tracklist, ix);
    }
    return ix.songs;
  }

  /**
   * Lied in der Titelliste einer Platte suchen. Alle Suchwörter müssen im selben Liedtitel stehen
   * (Tippfehler bei längeren Wörtern erlaubt). Liefert den Titel oder null.
   */
  function matchSong(tracklist, query) {
    if (!tracklist || !tracklist.length) return null;
    const tokens = Array.isArray(query) ? query : tokenize(query);
    if (!tokens.length || tokens.join('').length < 3) return null;
    for (const { title, n, words } of songIndex(tracklist)) {
      const ok = tokens.every((tok) => {
        if (n.includes(tok)) return true;
        const tol = tokenTolerance(tok);
        if (!tol) return false;
        return words.some((w) => levenshtein(tok, w, tol) <= tol || (w.length > tok.length && levenshtein(tok, w.slice(0, tok.length), tol) <= tol));
      });
      if (ok) return title;
    }
    return null;
  }

  function tokenize(query) {
    return normalize(query).split(' ').filter(Boolean);
  }

  /* ---------------- Ausgabe erkennen ---------------- */

  function guessEdition(album, notes, artist) {
    const a = normalize(album);
    const n = normalize(notes).replace(/\bteil der box\b/g, ' ').trim(); // einzelne Platte aus einer Box, keine Box
    const both = (n + ' ' + a).trim();
    const who = normalize(artist);
    if (/\b(diverse|various|verschiedene|va)\b/.test(who) || /\b(sampler|compilation)\b/.test(both)) return 'Sampler';
    if (/\b(box|boxset|box set|anthology archives|complete recordings|complete studio)\b/.test(both)) return 'Box';
    if (/\b(single|maxi|ep|7 inch|12 inch)\b/.test(n) || /\b(single|maxi single|ep)$/.test(a)) return 'Single/EP';
    if (/\b(live|unplugged|en directo|bbc|royal albert hall|broadcast|in concert|koln concert|live at)\b/.test(both)) return 'Live';
    if (/\b(best of|greatest|hits|collection|collected|anthology|(?<!\bthe )story|mania|very best|ultimate|essential|singles|retrospective|definitive|gold)\b/.test(both)) return 'Best-of';
    if (/\b(live|best of|box|single|ep)\b/.test(n)) return guessEdition(n, '', '');
    return 'Studioalbum';
  }

  function decadeOf(year) {
    const y = parseInt(year, 10);
    if (!y || y < 1900) return null;
    return Math.floor(y / 10) * 10;
  }

  function decadeLabel(decade) {
    if (decade === null || decade === undefined) return 'ohne Jahr';
    if (decade < 2000) return String(decade).slice(2) + 'er';
    return decade + 'er';
  }

  /* ---------------- Dubletten ---------------- */

  /** Sucht mögliche Dubletten. Gibt [{record, exact}] zurück. */
  function findDuplicates(records, artist, album, ignoreId) {
    const ak = artistKey(artist), bk = albumKey(album);
    if (!bk) return [];
    const out = [];
    for (const r of records) {
      if (r.id === ignoreId) continue;
      const rak = artistKey(r.artist), rbk = albumKey(r.album);
      if (rak === ak && rbk === bk) { out.push({ record: r, exact: true }); continue; }
      const albumSim = similarity(rbk, bk);
      const artistSim = ak ? similarity(rak, ak) : 1;
      if (albumSim >= 0.86 && artistSim >= 0.8) out.push({ record: r, exact: false });
    }
    return out;
  }

  /** Alle Gruppen möglicher Dubletten innerhalb der Sammlung. */
  function duplicateIds(records) {
    const ids = new Set();
    const byKey = new Map();
    for (const r of records) {
      const k = artistKey(r.artist) + '|' + albumKey(r.album);
      if (byKey.has(k)) { ids.add(r.id); ids.add(byKey.get(k).id); } else byKey.set(k, r);
    }
    return ids;
  }

  /** Bisherige Einordnung eines Interpreten (häufigstes Genre/Stil). */
  function artistProfile(records, artist) {
    const ak = artistKey(artist);
    if (!ak) return null;
    const mine = records.filter((r) => artistKey(r.artist) === ak);
    if (!mine.length) return null;
    const count = (field) => {
      const m = new Map();
      for (const r of mine) if (r[field]) m.set(r[field], (m.get(r[field]) || 0) + 1);
      let best = null, n = 0;
      for (const [k, v] of m) if (v > n) { best = k; n = v; }
      return best;
    };
    return { artist: mine[0].artist, genre: count('genre'), style: count('style'), shelf: count('shelf'), count: mine.length, records: mine };
  }

  /* ---------------- Schnelle Cover (iPhone) ---------------- */

  /**
   * Das Cover-Archiv (coverartarchive.org → archive.org) braucht pro Bild rund 2 Sekunden.
   * Über das Bild-Netz wsrv.nl kommt dasselbe Bild verkleinert in unter 0,1 s.
   * Feste Parameter-Reihenfolge, damit jedes Cover genau eine Adresse hat (vorgewärmt, im Netz zwischengespeichert).
   */
  function coverProxy(url, width) {
    if (!/^https:\/\/coverartarchive\.org\//.test(String(url || ''))) return url;
    return 'https://wsrv.nl/?url=' + encodeURIComponent(url) + '&w=' + (width || 500) + '&we&output=webp&q=82';
  }

  /* ---------------- Zusammenführen (zwei Rechner, Cloud-Ordner) ---------------- */

  /** Favoriten je Person: { profilId: { on, at } } – je Person gewinnt die jüngere Angabe. */
  function mergeFavs(a, b) {
    if (!a && !b) return undefined;
    const out = Object.assign({}, a || {});
    for (const [k, v] of Object.entries(b || {})) if (!out[k] || (v && (v.at || '') > (out[k].at || ''))) out[k] = v;
    return out;
  }

  /** Profile (Personen): beide Listen vereinen, je Profil gewinnt die jüngere Änderung (auch „gelöscht“). */
  function mergeProfiles(a, b) {
    if (!a && !b) return undefined;
    const map = new Map();
    for (const p of (b || []).concat(a || [])) {
      const o = map.get(p.id);
      if (!o || (p.updatedAt || '') > (o.updatedAt || '')) map.set(p.id, p);
    }
    return Array.from(map.values()).sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || '') || (x.id < y.id ? -1 : 1));
  }

  /** Papierkorb: { id: { rec, at, by, purged? } } – je Eintrag gewinnt die jüngere Angabe. */
  function mergeTrash(a, b) {
    if (!a && !b) return undefined;
    const out = Object.assign({}, a || {});
    for (const [k, v] of Object.entries(b || {})) if (!out[k] || (v && (v.at || '') > (out[k].at || ''))) out[k] = v;
    return out;
  }
  /** Einträge, die älter als „days“ Tage sind, entfernen. */
  function pruneTrash(trash, days) {
    if (!trash) return trash;
    const limit = new Date(Date.now() - (days || 60) * 864e5).toISOString();
    const out = {};
    for (const [k, v] of Object.entries(trash)) if (v && (v.at || '') >= limit) out[k] = v;
    return out;
  }

  /* ---------------- Plattenfarben ---------------- */
  const VINYL_COLORS = [
    { id: 'black', name: 'Schwarz', hex: '#151515', words: ['black', 'schwarz', 'noir'] },
    { id: 'white', name: 'Weiß', hex: '#ecebe6', words: ['white', 'weiss', 'weiß', 'blanc', 'milky'] },
    { id: 'clear', name: 'Durchsichtig', hex: '#d8d3c6', words: ['clear', 'crystal', 'klar', 'glasklar'] },
    { id: 'red', name: 'Rot', hex: '#c62f2f', words: ['red', 'rot', 'rouge', 'crimson', 'blood', 'ruby', 'scarlet'] },
    { id: 'orange', name: 'Orange', hex: '#e8792a', words: ['orange', 'tangerine'] },
    { id: 'amber', name: 'Bernstein', hex: '#d98324', words: ['amber', 'bernstein', 'honey', 'whiskey'] },
    { id: 'yellow', name: 'Gelb', hex: '#f0c419', words: ['yellow', 'gelb', 'canary'] },
    { id: 'gold', name: 'Gold', hex: '#cfa13a', words: ['gold', 'golden'] },
    { id: 'green', name: 'Grün', hex: '#2e9e5b', words: ['green', 'grün', 'gruen', 'emerald', 'mint'] },
    { id: 'blue', name: 'Blau', hex: '#2f6fd6', words: ['blue', 'blau', 'cyan', 'navy', 'turquoise', 'aqua'] },
    { id: 'purple', name: 'Lila', hex: '#8a46b8', words: ['purple', 'violet', 'lila', 'lilac', 'lavender'] },
    { id: 'pink', name: 'Pink', hex: '#e46aa5', words: ['pink', 'rosa', 'magenta'] },
    { id: 'silver', name: 'Silber', hex: '#b8bcc4', words: ['silver', 'silber'] },
    { id: 'grey', name: 'Grau', hex: '#7c8087', words: ['grey', 'gray', 'grau', 'smoke', 'smoky'] },
    { id: 'brown', name: 'Braun', hex: '#7b4a26', words: ['brown', 'braun', 'coffee'] },
    { id: 'cream', name: 'Creme', hex: '#eadcbc', words: ['cream', 'bone', 'beige'] }
  ];
  /**
   * Farbe aus einem Text wie „Red Translucent Vinyl“, „rot-weiß marmoriert“ oder „Green Purple & Red Vinyl“ – oder null.
   * color = Hauptfarbe, more = weitere Farben bei mehrfarbigen Platten.
   */
  function parseVinylColor(text) {
    const t = normalize(text);
    if (!t) return null;
    const words = t.split(' ');
    const translucent = /\b(translucent|transparent|durchsichtig|see through|seethrough|clear|crystal)\b/.test(t);
    const pattern = /\b(marbled?|marmoriert|swirl|swirled|galaxy|smoke|smoky)\b/.test(t) ? 'marbled' : /\b(splatter|splattered|gesprenkelt|spritzer)\b/.test(t) ? 'splatter' : '';
    const all = [];
    for (const w of words) {
      const c = VINYL_COLORS.find((x) => x.words.includes(w));
      if (c && !all.includes(c)) all.push(c);
    }
    // „clear“ heißt neben einer Farbe „durchsichtig“, schwarz neben Farben ist nur ein Beiton
    let colors = all.filter((c) => c.id !== 'clear');
    if (colors.length > 1 && colors[0].id === 'black') colors = colors.slice(1).concat(colors[0]);
    if (!colors.length && translucent) colors = [VINYL_COLORS.find((x) => x.id === 'clear')];
    if (!colors.length || (colors[0].id === 'black' && !pattern)) return null; // schwarz ist der Normalfall
    const out = { color: colors[0].id, translucent: translucent || colors[0].id === 'clear', pattern };
    if (colors.length > 1) out.more = colors.slice(1, 4).map((c) => c.id);
    return out;
  }

  /* ---------------- Strichcode-Nummern ---------------- */
  /** Stimmt die Prüfziffer? (EAN-8, UPC-A, EAN-13) */
  function barcodeOk(code) {
    if (!/^\d{8}$|^\d{12,13}$/.test(code)) return false;
    let sum = 0;
    for (let i = code.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += w * +code[i];
    return (10 - (sum % 10)) % 10 === +code[code.length - 1];
  }

  /** Prüfziffer zu einer Zahl ohne Prüfziffer */
  const checkDigit = (s) => { for (let d = 0; d < 10; d++) if (barcodeOk(s + d)) return String(d); return ''; };
  /**
   * Schreibweisen derselben Nummer: US-Codes haben 12 Ziffern, manche Datenbanken setzen eine 0 davor. Auf der Hülle
   * stehen die erste und letzte Ziffer oft klein daneben – fehlen sie beim Eintippen, werden sie ergänzt.
   */
  function barcodeForms(text) {
    let c = String(text || '').replace(/\D/g, '');
    if (c.length === 10) c = '0' + c + checkDigit('0' + c);
    else if (c.length === 11) c = barcodeOk('0' + c) ? '0' + c : c + checkDigit(c);
    else if (c.length === 12 && !barcodeOk(c) && checkDigit(c) && /^[4-9]/.test(c)) c += checkDigit(c);
    if (c.length === 13 && c[0] === '0') c = c.slice(1);
    return c.length === 12 ? [c, '0' + c] : [c];
  }

  /**
   * Etikett in der Mitte: record.label = { hex, exact, release, key } oder { none, key }, automatisch gefunden.
   * Der Schlüssel ändert sich mit Album, Ausgabe und Plattenfarbe – dann wird neu gesucht.
   */
  function labelKey(r) {
    const p = r.pressing || {}, color = r.vinyl && r.vinyl.color !== 'black' ? r.vinyl.color : '';
    let h = 5381;
    for (const c of [1, artistKey(r.artist), albumKey(r.album), /^dg/.test(p.release || '') ? p.release : p.barcode || '', color].join('|')) h = ((h * 33) ^ c.codePointAt(0)) >>> 0;
    return h.toString(36);
  }

  /**
   * Zwei Stände derselben Platte zusammenführen. Grundsätzlich gewinnt der jüngere Stand. Weiß der ältere aber
   * (über record.mod = { feld: Zeitpunkt }), dass er ein Feld später geändert hat, behält er dieses Feld –
   * so geht z. B. die Notiz des einen nicht verloren, wenn der andere gleichzeitig die Farbe ändert.
   */
  function mergeRecord(a, b) {
    const newer = (a.updatedAt || '') >= (b.updatedAt || '') ? a : b;
    const older = newer === a ? b : a;
    let out = newer;
    if (older.mod) {
      for (const [k, t] of Object.entries(older.mod)) {
        const tn = newer.mod ? (newer.mod[k] || '') : (newer.updatedAt || '');
        if ((t || '') > tn) {
          if (out === newer) out = Object.assign({}, newer);
          if (older[k] === undefined) delete out[k]; else out[k] = older[k];
        }
      }
      if (out !== newer) {
        const mod = Object.assign({}, newer.mod);
        for (const [k, t] of Object.entries(older.mod)) if ((t || '') > (mod[k] || '')) mod[k] = t;
        out.mod = mod;
      }
    }
    // Favoriten verschiedener Personen gehen nie verloren, auch wenn beide gleichzeitig ändern
    if (a.favs || b.favs) {
      const favs = mergeFavs(a.favs, b.favs);
      if (JSON.stringify(favs) !== JSON.stringify(out.favs)) out = Object.assign({}, out, { favs });
    }
    return out;
  }

  function mergeDocs(local, remote) {
    const deleted = Object.assign({}, remote.deleted || {}, local.deleted || {});
    for (const id of Object.keys(remote.deleted || {})) {
      if ((remote.deleted[id] || '') > (deleted[id] || '')) deleted[id] = remote.deleted[id];
    }
    const map = new Map();
    for (const r of remote.records || []) map.set(r.id, r);
    for (const r of local.records || []) {
      const other = map.get(r.id);
      map.set(r.id, other ? mergeRecord(r, other) : r);
    }
    const records = [];
    for (const r of map.values()) {
      const del = deleted[r.id];
      if (del && del >= (r.updatedAt || '')) continue;
      records.push(r);
    }
    const out = Object.assign({}, remote, local, { records, deleted });
    const profiles = mergeProfiles(local.profiles, remote.profiles);
    if (profiles) out.profiles = profiles;
    const trash = mergeTrash(local.trash, remote.trash);
    if (trash) out.trash = trash;
    return out;
  }

  /**
   * Ein weiterer Rechner verbindet sich mit einer vorhandenen Sammlung: Deren Stand gilt. Von hier kommen nur
   * eigene Lieblinge, Wünsche, selbst hinzugefügte Platten und die eigene Person dazu – nie Angaben aus der
   * mitgelieferten Startsammlung (Kennungen p0001 …). Gleichnamige Personen werden zu einer.
   */
  function adoptRemote(local, remote) {
    const pmap = new Map();
    const theirs = (remote.profiles || []).filter((p) => !p.deleted);
    for (const p of local.profiles || []) {
      const twin = theirs.find((q) => normalize(q.name) === normalize(p.name));
      if (twin && twin.id !== p.id) pmap.set(p.id, twin.id);
    }
    const mapFavs = (favs) => (favs ? Object.fromEntries(Object.entries(favs).map(([k, v]) => [pmap.get(k) || k, v])) : favs);
    const map = new Map((remote.records || []).map((r) => [r.id, r]));
    const deleted = Object.assign({}, remote.deleted || {});
    for (const r of local.records || []) {
      const favs = mapFavs(r.favs);
      const there = map.get(r.id);
      if (there) {
        const merged = mergeFavs(there.favs, favs);
        if (favs && JSON.stringify(merged) !== JSON.stringify(there.favs)) map.set(r.id, Object.assign({}, there, { favs: merged, updatedAt: new Date().toISOString() }));
        continue;
      }
      if (/^p\d{4}$/.test(r.id) || deleted[r.id]) continue; // Startsammlung bzw. dort bewusst gelöscht
      const own = Object.assign({}, r);
      if (favs) own.favs = favs;
      if (r.wishOf) own.wishOf = pmap.get(r.wishOf) || r.wishOf;
      map.set(r.id, own);
    }
    const out = Object.assign({}, remote, { records: Array.from(map.values()), deleted });
    const profiles = mergeProfiles((local.profiles || []).filter((p) => !pmap.has(p.id)), remote.profiles);
    if (profiles) out.profiles = profiles;
    return out;
  }

  return {
    EDITIONS, STATUS,
    normalize, artistKey, albumKey, artistSortKey, levenshtein, similarity,
    buildSearchIndex, matchQuery, matchSong, tokenize,
    guessEdition, decadeOf, decadeLabel,
    findDuplicates, duplicateIds, artistProfile, mergeDocs, mergeRecord, adoptRemote, mergeFavs, mergeProfiles, mergeTrash, pruneTrash, VINYL_COLORS, parseVinylColor, labelKey, barcodeOk, barcodeForms, coverProxy
  };
});
