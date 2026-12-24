/*
 * Online-Abfragen für Desktop (Electron) und Web (iPhone) – ohne Konto:
 *  - Apple iTunes Search API: Albumvorschläge, Titellisten, Hörproben, Cover
 *  - MusicBrainz + Cover Art Archive: Erstveröffentlichung, Stil, Originalcover, Album-Infos
 *  - Wikipedia/Wikidata: Kurztext, Charts, Auszeichnungen
 *  - Deezer (Fans)
 *  - Discogs (Pressungen und Plattenfarben, mit eigenem kostenlosen Schlüssel)
 * Die Umgebung liefert nur die Funktion zum Abrufen (fetchJson).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createOnline = factory;
})(typeof self !== 'undefined' ? self : this, function createOnline(env) {
  'use strict';
  const logic = env.logic;
  const fetchJson = env.fetchJson;            // (url, {timeout, headers}) -> Promise<json>, wirft Error('HTTP 404')
  const jsonp = env.jsonp || fetchJson;       // für Deezer im Browser
  const COUNTRY = 'DE';
  const MATCH_VERSION = 2;
  const FACTS_VERSION = 2; // 2: mit Titelliste
  const FAME_VERSION = 1;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------------- Apple: Anfragen mit Rücksicht auf das Limit ---------------- */
  let appleLast = 0;
  let appleInteractive = 0;
  async function appleGet(url, background) {
    if (background) {
      for (;;) {
        const wait = appleLast + 3300 - Date.now();
        if (wait <= 0 && appleInteractive === 0) break;
        await sleep(Math.max(wait, 400));
      }
    } else appleInteractive++;
    appleLast = Date.now();
    try {
      for (let attempt = 0; ; attempt++) {
        try { return await fetchJson(url, { timeout: 10000 }); } catch (e) {
          if (!/HTTP (403|429|503)/.test(e.message) || attempt >= 2) throw e;
          await sleep(background ? 30000 : 2500 * (attempt + 1));
        }
      }
    } finally {
      if (!background) appleInteractive--;
    }
  }

  function artwork(url, size) {
    return url ? url.replace(/\/\d+x\d+(bb)?(-\d+)?\.(jpg|png|webp)$/i, `/${size}x${size}bb.jpg`) : '';
  }

  function cleanAlbumName(name) {
    return String(name || '').replace(/\s+-\s+(Single|EP)$/i, '').trim();
  }

  function mapCollection(c) {
    const isShort = /\s-\s(Single|EP)$/i.test(c.collectionName || '');
    return {
      source: 'apple',
      collectionId: c.collectionId,
      artist: c.artistName,
      album: cleanAlbumName(c.collectionName),
      year: c.releaseDate ? parseInt(c.releaseDate.slice(0, 4), 10) : null,
      releaseDate: c.releaseDate || '',
      copyright: c.copyright || '',
      itunesGenre: c.primaryGenreName || '',
      trackCount: c.trackCount || 0,
      url: c.collectionViewUrl ? c.collectionViewUrl.split('?')[0] : '',
      artwork: artwork(c.artworkUrl100, 600),
      thumb: artwork(c.artworkUrl100, 200),
      edition: isShort ? 'Single/EP' : null,
      explicitness: c.collectionExplicitness
    };
  }

  async function itunesSearch(term, limit, background) {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&country=${COUNTRY}&lang=de_de&limit=${limit}`;
    const data = await appleGet(url, background);
    return (data.results || []).filter((r) => r.wrapperType === 'collection').map(mapCollection);
  }

  async function itunesArtistAlbums(artist, background) {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(artist)}&entity=musicArtist&country=${COUNTRY}&limit=5`;
    const data = await appleGet(url, background);
    const ak = logic.artistKey(artist);
    const hit = (data.results || []).map((a) => ({ a, sim: logic.similarity(logic.artistKey(a.artistName), ak) }))
      .sort((x, y) => y.sim - x.sim)[0];
    if (!hit || hit.sim < 0.8) return [];
    const list = await appleGet(`https://itunes.apple.com/lookup?id=${hit.a.artistId}&entity=album&country=${COUNTRY}&lang=de_de&limit=200`, background);
    return (list.results || []).filter((r) => r.wrapperType === 'collection').map(mapCollection);
  }

  /* ---------------- Bewertung eines Kandidaten ---------------- */
  const JUNK = /karaoke|カラオケ|tribute|made famous|originally performed|in the style of|as made|cover version|covers of|lullaby|lullabies|piano versions?|instrumental versions?|8-?bit|rockabye|string quartet|vitamin string|twinkle|bossa nova versions|relaxing|workout|kids version|re-recorded by/i;
  const LIVE = /\b(live|unplugged|concert|in concert|en directo|bbc session)/i;
  const COMP = /\b(greatest|best of|hits|collection|anthology|essential|gold)\b/i;
  const EXTRA = /deluxe|remaster|edition|anniversary|expanded|bonus|super|legacy/i;

  function titleKeys(title, artist) {
    const raw = String(title || '');
    const keys = new Set();
    const add = (s) => { const k = logic.normalize(s); if (k) keys.add(k.replace(/^(the|a) /, '')); };
    add(raw);
    add(logic.albumKey(raw));
    add(raw.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, ''));
    add(raw.replace(/\s+[-–—:]\s+[^-–—:]*(remaster|edition|version|deluxe|anniversary|mix)[^-–—:]*$/i, ''));
    const ak = logic.normalize(artist);
    for (const k of Array.from(keys)) {
      if (ak && k.startsWith(ak + ' ')) keys.add(k.slice(ak.length + 1));
      const ak2 = ak.replace(/^the /, '');
      if (ak2 && k.startsWith(ak2 + ' ')) keys.add(k.slice(ak2.length + 1));
    }
    return Array.from(keys);
  }

  function bestSim(aKeys, bKeys) {
    let best = 0;
    for (const a of aKeys) for (const b of bKeys) {
      const s = a === b ? 1 : logic.similarity(a, b);
      if (s > best) best = s;
    }
    return best;
  }

  function artistSim(candidateArtist, artist) {
    if (!artist) return 0.7;
    const a = logic.artistKey(candidateArtist), b = logic.artistKey(artist);
    if (a === b) return 1;
    let s = logic.similarity(a, b);
    const parts = (x) => x.split(/\b(?:and|feat|featuring|with|und)\b/).map((p) => p.trim()).filter(Boolean);
    for (const p of parts(a)) for (const q of parts(b)) s = Math.max(s, logic.similarity(p, q) * 0.95);
    if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) s = Math.max(s, 0.86);
    return s;
  }

  function scoreCandidate(c, rec) {
    const aSim = bestSim(titleKeys(c.album, c.artist), titleKeys(rec.album, rec.artist));
    const arSim = artistSim(c.artist, rec.artist);
    let score = aSim * 0.6 + arSim * 0.4;
    const junk = JUNK.test(c.album) || JUNK.test(c.artist);
    if (junk) score -= 0.6;
    if (LIVE.test(c.album) && !LIVE.test(rec.album) && rec.edition !== 'Live') score -= 0.15;
    if (COMP.test(c.album) && !COMP.test(rec.album) && rec.edition !== 'Best-of') score -= 0.12;
    const wantShort = rec.edition === 'Single/EP';
    if (c.edition === 'Single/EP' && !wantShort) score -= 0.1;
    if (c.edition !== 'Single/EP' && wantShort && c.trackCount > 6) score -= 0.05;
    if (EXTRA.test(c.album)) score -= 0.02;
    if (rec.year && c.year) {
      if (c.year === rec.year) score += 0.06;
      else if (c.year < rec.year - 1) score -= 0.05;
    }
    const confident = !junk && aSim >= 0.86 && arSim >= 0.8;
    return { score, aSim, arSim, confident };
  }

  function rank(list, rec) {
    const seen = new Set();
    const out = [];
    for (const c of list) {
      if (seen.has(c.collectionId)) continue;
      seen.add(c.collectionId);
      Object.assign(c, scoreCandidate(c, rec));
      out.push(c);
    }
    return out.sort((a, b) => b.score - a.score || (a.trackCount || 0) - (b.trackCount || 0));
  }

  async function findAppleAlbum(rec, background) {
    rec = Object.assign({ artist: '', album: '', year: null, edition: '' }, rec);
    let list = rank(await itunesSearch(`${rec.artist} ${rec.album}`, 50, background), rec);
    if (!list[0] || !list[0].confident) {
      try { list = rank(list.concat(await itunesArtistAlbums(rec.artist, background)), rec); } catch {}
    }
    if (!list[0] || !list[0].confident) {
      try { list = rank(list.concat(await itunesSearch(rec.album, 50, background)), rec); } catch {}
    }
    const best = list[0] && list[0].confident ? list[0] : null;
    const alternatives = list.filter((c) => !JUNK.test(c.album) && !JUNK.test(c.artist) && c.arSim >= 0.6).slice(0, 12);
    return { best, confident: !!best, alternatives, version: MATCH_VERSION };
  }

  async function appleSearch(term) {
    const list = await itunesSearch(term, 25, false);
    return list.filter((c) => !JUNK.test(c.album) && !JUNK.test(c.artist));
  }

  async function suggestAlbums(album, artist) {
    const term = [artist, album].filter(Boolean).join(' ');
    let list = await itunesSearch(term, 30, false);
    if (!list.length && artist) list = await itunesSearch(album, 30, false);
    const rec = { artist, album, edition: '' };
    list = list.filter((c) => !JUNK.test(c.album) && !JUNK.test(c.artist)).map((c) => {
      const s = scoreCandidate(c, rec);
      c.score = artist ? s.score : s.aSim - (c.edition ? 0.12 : 0);
      return c;
    });
    const byKey = new Map();
    for (const c of list.sort((a, b) => b.score - a.score)) {
      const k = logic.artistKey(c.artist) + '|' + logic.albumKey(c.album);
      const prev = byKey.get(k);
      if (!prev) byKey.set(k, c);
      else if (c.year && (!prev.year || c.year < prev.year)) prev.year = c.year;
    }
    return Array.from(byKey.values()).filter((c) => c.score > 0.45).slice(0, 6);
  }

  async function appleTracks(collectionId) {
    const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(collectionId)}&entity=song&country=${COUNTRY}&lang=de_de&limit=200`;
    const data = await appleGet(url, false);
    const results = data.results || [];
    const coll = results.find((r) => r.wrapperType === 'collection');
    const tracks = results.filter((r) => r.wrapperType === 'track' && r.kind === 'song').map((t) => ({
      disc: t.discNumber || 1,
      number: t.trackNumber || 0,
      title: t.trackName,
      artist: t.artistName,
      duration: t.trackTimeMillis || 0,
      preview: t.previewUrl || null
    })).sort((a, b) => a.disc - b.disc || a.number - b.number);
    return { collection: coll ? mapCollection(coll) : null, tracks };
  }

  /* ---------------- MusicBrainz ---------------- */
  // Höchstens eine Anfrage pro Sekunde (Regel von MusicBrainz). Anfragen, auf die jemand
  // wartet, kommen vor denen der Hintergrund-Cover-Suche dran.
  const mbHigh = [], mbLow = [];
  let mbLast = 0, mbBusy = false;
  function mbGet(url, background) {
    return new Promise((resolve, reject) => {
      (background ? mbLow : mbHigh).push({ url, resolve, reject });
      mbPump();
    });
  }
  async function mbPump() {
    if (mbBusy) return;
    mbBusy = true;
    try {
      for (;;) {
        const task = mbHigh.shift() || mbLow.shift();
        if (!task) break;
        try {
          for (let attempt = 0; ; attempt++) {
            const wait = mbLast + 1100 - Date.now();
            if (wait > 0) await sleep(wait);
            mbLast = Date.now();
            try { task.resolve(await fetchJson(task.url, { timeout: 12000 })); break; } catch (e) {
              if (!/HTTP 503/.test(e.message) || attempt >= 3) { task.reject(e); break; }
              await sleep(1500 * (attempt + 1));
            }
          }
        } catch (e) { task.reject(e); }
      }
    } finally { mbBusy = false; }
  }

  function luceneEscape(s) {
    return String(s).replace(/([+\-!(){}\[\]^"~*?:\\\/]|&&|\|\|)/g, '\\$1');
  }

  function creditName(g) {
    return (g['artist-credit'] || []).map((a) => a.name + (a.joinphrase || '')).join('');
  }

  async function mbFindGroup(artist, album, year, bg, edition) {
    const recKey = logic.albumKey(album);
    const wantSingle = edition === 'Single/EP';
    const pick = (groups) => groups.map((g) => {
      let aSim = bestSim(titleKeys(g.title, creditName(g)), titleKeys(album, artist));
      const arSim = artist ? artistSim(creditName(g), artist) : 0.8;
      const y = g['first-release-date'] ? parseInt(g['first-release-date'].slice(0, 4), 10) : null;
      // Gleiches Jahr und Titel steckt im anderen („Bochum“ = „4630 Bochum“)
      const gKey = logic.albumKey(g.title);
      if (year && y === year && recKey.length >= 4 && (gKey.includes(recKey) || recKey.includes(gKey))) aSim = Math.max(aSim, 0.9);
      let score = aSim * 0.6 + arSim * 0.4;
      if (year && y) score += y === year ? 0.08 : Math.abs(y - year) > 2 ? -0.15 : 0;
      if ((g['secondary-types'] || []).length) score -= 0.03;
      // Singles heißen oft genauso wie das Album („Back in Black“) – gemeint ist die LP, außer bei Single/EP
      const isSingle = /^(Single|EP)$/.test(g['primary-type'] || '');
      if (isSingle !== wantSingle) score -= isSingle ? 0.12 : 0.02;
      return { g, aSim, arSim, score };
    }).filter((x) => x.aSim >= 0.86 && x.arSim >= 0.8).sort((a, b) => b.score - a.score)[0];

    const q1 = `releasegroup:"${luceneEscape(album)}"` + (artist ? ` AND artist:"${luceneEscape(artist)}"` : '');
    let data = await mbGet(`https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(q1)}&fmt=json&limit=10`, bg);
    let hit = pick(data['release-groups'] || []);
    if ((!hit || (year && hit.score < 1)) && year) {
      // Im Jahr der Erstveröffentlichung nach dem Interpreten suchen (abweichender Titel)
      try {
        const qy = (artist ? `artist:"${luceneEscape(artist)}" AND ` : '') + `firstreleasedate:${year} AND releasegroup:(${logic.normalize(album).split(' ').map(luceneEscape).join(' ')})`;
        const d2 = await mbGet(`https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(qy)}&fmt=json&limit=10`, bg);
        const h2 = pick(d2['release-groups'] || []);
        if (h2 && (!hit || h2.score > hit.score)) hit = h2;
      } catch {}
    }
    if (!hit) {
      const words = (s) => logic.normalize(s).split(' ').filter((w) => w.length > 1).map((w) => luceneEscape(w) + (w.length > 3 ? '~1' : '')).join(' ');
      const q2 = `releasegroup:(${words(album)})` + (artist ? ` AND artist:(${words(artist)})` : '');
      data = await mbGet(`https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(q2)}&fmt=json&limit=15`, bg);
      hit = pick(data['release-groups'] || []);
    }
    return hit ? hit.g : null;
  }

  function topNames(genres, tags) {
    const list = (genres && genres.length ? genres : (tags || [])).filter((t) => (t.count || 0) > 0);
    return list.sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 6).map((t) => t.name);
  }

  async function musicbrainzInfo(artist, album) {
    const g = await mbFindGroup(artist, album, null);
    if (!g) return null;
    const out = {
      mbid: g.id,
      year: g['first-release-date'] ? parseInt(g['first-release-date'].slice(0, 4), 10) || null : null,
      primaryType: g['primary-type'] || '',
      secondaryTypes: g['secondary-types'] || [],
      genres: []
    };
    try {
      const rg = await mbGet(`https://musicbrainz.org/ws/2/release-group/${g.id}?inc=genres+tags&fmt=json`);
      out.genres = topNames(rg.genres, rg.tags);
      if (!out.genres.length) {
        const artistId = ((g['artist-credit'] || [])[0] || {}).artist?.id;
        if (artistId) {
          const a = await mbGet(`https://musicbrainz.org/ws/2/artist/${artistId}?inc=genres+tags&fmt=json`);
          out.genres = topNames(a.genres, a.tags);
        }
      }
    } catch { /* Stil bleibt leer */ }
    if (out.secondaryTypes.includes('Live')) out.edition = 'Live';
    else if (out.secondaryTypes.includes('Compilation')) out.edition = 'Best-of';
    else if (out.primaryType === 'Single' || out.primaryType === 'EP') out.edition = 'Single/EP';
    return out;
  }

  async function caaHasFront(mbid) {
    try {
      const data = await fetchJson(`https://coverartarchive.org/release-group/${mbid}`, { timeout: 12000 });
      return (data.images || []).some((i) => i.front);
    } catch { return false; }
  }

  async function findCover(rec) {
    let networkError = null;
    try {
      const g = await mbFindGroup(rec.artist, rec.album, rec.year, true, rec.edition);
      if (g && await caaHasFront(g.id)) {
        return { cover: { url: `https://coverartarchive.org/release-group/${g.id}/front-500`, source: 'caa', mbid: g.id } };
      }
    } catch (e) { networkError = e; }
    try {
      const found = await findAppleAlbum(rec, true);
      if (found.best && found.best.artwork) {
        const b = found.best;
        return {
          cover: { url: b.artwork, source: 'apple' },
          apple: { id: b.collectionId, url: b.url, name: `${b.artist} – ${b.album}`, v: MATCH_VERSION }
        };
      }
      return { cover: null };
    } catch (e) {
      throw networkError || e;
    }
  }

  async function artistAlbums(artist) {
    const list = await itunesArtistAlbums(artist, false);
    const skip = /\b(live|unplugged|greatest|best of|hits|collection|remix(es|ed)?|karaoke|instrumental|acoustic versions?|anthology|essentials?|playlist|in concert|edit|interviews?)\b/i;
    const byKey = new Map();
    for (const c of list) {
      if (c.edition || c.trackCount < 6 || JUNK.test(c.album) || skip.test(c.album)) continue;
      if (artistSim(c.artist, artist) < 0.8) continue;
      const k = logic.albumKey(c.album);
      const prev = byKey.get(k);
      if (!prev || (c.year && prev.year && c.year < prev.year) || (!EXTRA.test(c.album) && EXTRA.test(prev.album))) byKey.set(k, c);
    }
    return Array.from(byKey.values()).sort((a, b) => (a.year || 0) - (b.year || 0));
  }

  /** „2× 12" Vinyl“ statt einer Liste gleicher Formate. */
  function summarizeFormats(formats) {
    const count = new Map();
    for (const f of formats) count.set(f, (count.get(f) || 0) + 1);
    return Array.from(count.entries()).map(([f, n]) => (n > 1 ? n + '× ' : '') + f).join(' + ');
  }

  /** Eine Ausgabe (MusicBrainz-Release) mit Cover, Formaten und – falls beschrieben – Plattenfarbe. */
  function editionOf(r) {
    const formats = (r.media || []).map((m) => m.format || '').filter(Boolean);
    const vinyl = formats.some((f) => /vinyl/i.test(f));
    const note = r.disambiguation || '';
    return {
      id: r.id, title: r.title, year: parseInt((r.date || '').slice(0, 4), 10) || null, country: r.country || '',
      formats: summarizeFormats(formats), vinyl, note, barcode: r.barcode || '',
      color: vinyl ? logic.parseVinylColor(note + ' ' + (r.packaging || '')) : null,
      thumb: `https://coverartarchive.org/release/${r.id}/front-250`, url: `https://coverartarchive.org/release/${r.id}/front-500`
    };
  }

  /* ---------------- Discogs ---------------- */
  // Höchstens etwa 50 Anfragen pro Minute (erlaubt sind 60)
  let dgChain = Promise.resolve(), dgLast = 0;
  function discogsGet(path, token) {
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        const wait = dgLast + 1200 - Date.now();
        if (wait > 0) await sleep(wait);
        dgLast = Date.now();
        try { return await fetchJson('https://api.discogs.com' + path, { timeout: 15000, headers: { Authorization: 'Discogs token=' + token } }); } catch (e) {
          if (/HTTP 401/.test(e.message)) throw new Error('Der Discogs-Schlüssel ist ungültig oder abgelaufen.');
          if (!/HTTP (429|5\d\d)/.test(e.message) || attempt >= 2) throw e;
          await sleep(15000 * (attempt + 1));
        }
      }
    };
    const p = dgChain.then(run, run);
    dgChain = p.catch(() => {});
    return p;
  }

  /** Schlüssel prüfen: liefert den Kontonamen. */
  async function discogsCheck(token) {
    const me = await discogsGet('/oauth/identity', token);
    if (!me || !me.username) throw new Error('Discogs hat den Schlüssel nicht erkannt.');
    return { username: me.username };
  }

  /** Eine Pressung aus der Discogs-Suche. Die Farbe steht im Freitext der Vinyl-Formate („Red Translucent“). */
  function discogsEdition(r) {
    const vinyl = (r.formats || []).filter((f) => f.name === 'Vinyl');
    // Texte über Etikett, Hülle oder Aufkleber beschreiben nicht die Platte
    const texts = vinyl.map((f) => String(f.text || '')).flatMap((t) => t.split(/[,;/]\s+/)).filter((t) => t && !/\b(labels?|sleeves?|covers?|jackets?|stickers?|hype|lettering|obi|text|print)\b/i.test(t));
    const desc = Array.from(new Set(vinyl.flatMap((f) => f.descriptions || [])));
    const qty = vinyl.reduce((n, f) => n + (parseInt(f.qty, 10) || 1), 0);
    const note = Array.from(new Set(texts.concat(desc.filter((d) => /limited|numbered|reissue|remaster|deluxe|anniversary|club|promo|unofficial/i.test(d))))).join(', ');
    return {
      id: 'dg' + r.id, source: 'discogs', title: r.title || '', year: parseInt(r.year, 10) || null, country: r.country || '',
      formats: (qty > 1 ? qty + '× ' : '') + (desc.find((d) => /^(LP|EP|Single|Maxi-Single|12"|10"|7")$/.test(d)) || 'Vinyl'),
      vinyl: true, note, color: logic.parseVinylColor(texts.join(' ')), have: (r.community && r.community.have) || 0,
      catno: r.catno || '', barcode: (r.barcode || [])[0] || '', unofficial: desc.some((d) => /unofficial/i.test(d)) || desc.some((d) => /test pressing/i.test(d)),
      thumb: r.thumb || '', url: r.cover_image || '', link: r.uri ? 'https://www.discogs.com' + r.uri : ''
    };
  }

  let dgSearch = {};
  /** Vinyl-Pressungen eines Albums bei Discogs, die verbreitetsten zuerst. code = Strichcode einer bestimmten Pressung. */
  async function discogsEditions(rec, token, code) {
    if (!token) return [];
    const q = code
      ? 'barcode=' + encodeURIComponent(code)
      : 'artist=' + encodeURIComponent(rec.artist.replace(/[’‘]/g, "'")) + '&release_title=' + encodeURIComponent(rec.album.replace(/[’‘]/g, "'").replace(/\s*[([].*$/, '') || rec.album);
    // Farbe und Etikett derselben Platte fragen kurz hintereinander dasselbe
    if (dgSearch.q !== q || Date.now() - dgSearch.at > 10 * 60e3) {
      const hit = { q, at: Date.now(), data: discogsGet('/database/search?type=release&format=Vinyl&per_page=100&' + q, token) };
      dgSearch = hit;
      hit.data.catch(() => { if (dgSearch === hit) dgSearch = {}; });
    }
    const data = await dgSearch.data;
    const want = logic.albumKey(rec && rec.album);
    return (data.results || []).filter((r) => (r.formats || []).some((f) => f.name === 'Vinyl')).filter((r) => {
      if (code) return true;
      // „Interpret - Titel“: nur dasselbe Album, keine ähnlich heißenden
      const t = logic.albumKey(String(r.title || '').split(' - ').slice(1).join(' - '));
      return t === want || logic.similarity(t, want) >= 0.85 || (want.length >= 6 && t.startsWith(want + ' ') && !/\b(remix(es)?|live|single|demos?|instrumentals?|tribute|sessions?)\b/.test(t.slice(want.length)));
    }).map(discogsEdition).sort((a, b) => b.have - a.have);
  }

  /**
   * Plattenfarbe vermuten: Haben mindestens 60 % der Besitzer bei Discogs Pressungen derselben Farbe, ist sie es wohl.
   * Liefert { color, translucent, pattern, more?, share } oder null (schwarz oder nicht eindeutig).
   */
  function guessVinyl(editions) {
    const sum = new Map();
    let total = 0;
    for (const e of editions) {
      if (e.unofficial || !e.have) continue;
      total += e.have;
      const k = e.color ? JSON.stringify([e.color.color, (e.color.more || []).join()]) : '';
      const s = sum.get(k) || sum.set(k, { have: 0, color: e.color, top: 0 }).get(k);
      s.have += e.have;
      if (e.color && e.have > s.top) { s.top = e.have; s.color = e.color; } // „durchsichtig“/Muster von der verbreitetsten
    }
    if (total < 20) return null;
    const best = Array.from(sum.values()).sort((a, b) => b.have - a.have)[0];
    if (!best || !best.color || best.have / total < 0.6) return null;
    return Object.assign({}, best.color, { share: Math.round((best.have / total) * 100) });
  }
  async function vinylGuess(rec, token) {
    const code = rec.barcode;
    if (code) {
      const exact = await discogsEditions(rec, token, code);
      if (exact.length) return exact[0].color ? Object.assign({}, exact[0].color, { exact: true }) : null;
    }
    return guessVinyl(await discogsEditions(rec, token));
  }

  /*
   * Etikett in der Mitte der Platte: Welche Discogs-Ausgabe zeigt es am ehesten? Die gewählte Pressung oder der
   * Strichcode gelten genau. Sonst die verbreitetste, europäische zuerst (die stehen hier meist im Regal).
   */
  const EUROPE = /europe|germany|\buk\b|netherlands|austria|switzerland|france|italy|spain|scandinavia|worldwide/i;
  async function labelReleases(rec, token) {
    const own = /^dg(\d+)$/.exec((rec.pressing && rec.pressing.release) || '');
    if (own) return { exact: true, ids: [own[1]] };
    const num = (e) => e.id.slice(2);
    const code = rec.pressing && rec.pressing.barcode;
    if (code) { const hit = await discogsEditions(rec, token, code); if (hit.length) return { exact: true, ids: hit.slice(0, 3).map(num) }; }
    const color = rec.vinyl && rec.vinyl.color !== 'black' ? rec.vinyl.color : '';
    const score = (e) => (e.have + 1) * (EUROPE.test(e.country) ? 4 : 1) * (color && e.color && e.color.color === color ? 20 : 1);
    const list = (await discogsEditions(rec, token)).filter((e) => !e.unofficial).sort((a, b) => score(b) - score(a));
    return { exact: false, ids: list.slice(0, 3).map(num) };
  }

  /** Fotos einer Discogs-Ausgabe ohne das Titelbild (das ist die Hülle): [{ url, thumb }]. */
  async function discogsPhotos(id, token) {
    const rel = await discogsGet('/releases/' + encodeURIComponent(id), token);
    return (rel.images || []).filter((x, i) => i > 0 && x.uri && x.uri150 && x.width && Math.max(x.width, x.height) / Math.min(x.width, x.height) < 1.45).slice(0, 16).map((x) => ({ url: x.uri, thumb: x.uri150 }));
  }

  /** Alle Ausgaben eines Albums mit eigenem Cover, Vinyl zuerst (z. B. Deluxe, farbiges Vinyl, Neuauflagen). */
  async function albumEditions(rec) {
    let gid = rec.mbid;
    if (!gid) { const g = await mbFindGroup(rec.artist, rec.album, rec.year, false, rec.edition); gid = g && g.id; }
    if (!gid) return { group: null, editions: [] };
    const data = await mbGet(`https://musicbrainz.org/ws/2/release?release-group=${gid}&inc=media&fmt=json&limit=100`);
    const list = (data.releases || []).filter((r) => r['cover-art-archive'] && r['cover-art-archive'].front).map(editionOf);
    list.sort((a, b) => (b.vinyl - a.vinyl) || (!!b.color - !!a.color) || ((a.year || 9999) - (b.year || 9999)));
    return { group: gid, editions: list.slice(0, 60) };
  }

  /** Strichcode nachschlagen; mit Discogs-Schlüssel kommt die genaue Pressung samt Farbe dazu. */
  async function barcodeLookup(code, discogsToken) {
    const hit = await barcodeAlbum(code);
    const forms = logic.barcodeForms(code);
    code = forms[0];
    let dg = null;
    if (discogsToken) try { for (const f of forms) if (!dg) dg = (await discogsEditions(null, discogsToken, f))[0] || null; } catch {}
    if (!hit && !dg) return null;
    const out = hit || (() => { const [artist, ...rest] = dg.title.split(' - '); return { artist: artist.replace(/\s*\(\d+\)$|\*$/g, ''), album: rest.join(' - '), year: dg.year, edition: null, cover: dg.url ? { url: dg.url, source: 'discogs', chosen: true } : null, source: 'discogs' }; })();
    out.pressing = Object.assign({}, out.pressing, dg ? { year: dg.year, country: dg.country, formats: dg.formats, note: dg.note } : {}, { barcode: code });
    if (dg && dg.color) out.vinyl = Object.assign({}, dg.color, { source: 'auto' });
    return out;
  }

  async function barcodeAlbum(code) {
    const forms = logic.barcodeForms(code);
    if (forms[0].length < 8 || forms[0].length > 14) throw new Error('Das sieht nicht wie ein Strichcode aus (8 bis 14 Ziffern).');
    try {
      const data = await mbGet(`https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent('barcode:(' + forms.join(' OR ') + ')')}&fmt=json&limit=10`);
      const rels = data.releases || [];
      const rel = rels.find((r) => (r.media || []).some((m) => /vinyl/i.test(m.format || ''))) || rels[0];
      if (rel) {
        const rg = rel['release-group'] || {};
        let year = rel.date ? parseInt(rel.date.slice(0, 4), 10) || null : null;
        try {
          if (rg.id) {
            const g = await mbGet(`https://musicbrainz.org/ws/2/release-group/${rg.id}?fmt=json`);
            const y = g['first-release-date'] ? parseInt(g['first-release-date'].slice(0, 4), 10) : null;
            if (y) year = y;
          }
        } catch {}
        // Der Strichcode gehört zu genau einer Ausgabe: deren Cover und Farbe nehmen, sonst das allgemeine
        const ed = editionOf(rel);
        let cover = null;
        if (rel['cover-art-archive'] && rel['cover-art-archive'].front) cover = { url: ed.url, source: 'caa', mbid: rg.id, release: rel.id, chosen: true };
        else if (rg.id && await caaHasFront(rg.id)) cover = { url: `https://coverartarchive.org/release-group/${rg.id}/front-500`, source: 'caa', mbid: rg.id };
        const sec = rg['secondary-types'] || [];
        const edition = sec.includes('Live') ? 'Live' : sec.includes('Compilation') ? 'Best-of' : (rg['primary-type'] === 'Single' || rg['primary-type'] === 'EP') ? 'Single/EP' : null;
        const formats = Array.from(new Set((rel.media || []).map((m) => m.format).filter(Boolean)));
        const pressing = { release: rel.id, year: ed.year, country: ed.country, formats: ed.formats, note: ed.note };
        return Object.assign({ artist: creditName(rel), album: rel.title, year, edition, cover, formats, pressing, source: 'musicbrainz' }, ed.color ? { vinyl: Object.assign({}, ed.color, { source: 'auto' }) } : {});
      }
    } catch { /* weiter mit Apple */ }
    const data = await appleGet(`https://itunes.apple.com/lookup?upc=${forms[0]}&entity=album&country=${COUNTRY}`, false);
    const c = (data.results || []).find((r) => r.wrapperType === 'collection');
    if (!c) return null;
    const m = mapCollection(c);
    return { artist: m.artist, album: m.album, year: m.year, edition: m.edition, cover: m.artwork ? { url: m.artwork, source: 'apple' } : null, source: 'apple' };
  }

  /* ---------------- Album in Zahlen ---------------- */

  /**
   * Erstveröffentlichung, Label, Anzahl Ausgaben, Platz in der Diskografie und Titelliste (MusicBrainz).
   * bg = im Hintergrund (Anfragen, auf die jemand wartet, gehen vor).
   */
  async function albumFacts(rec, bg) {
    const g = rec.mbid ? await mbGet(`https://musicbrainz.org/ws/2/release-group/${rec.mbid}?inc=artist-credits&fmt=json`, bg).catch(() => null)
      : await mbFindGroup(rec.artist, rec.album, rec.year, bg, rec.edition);
    const out = { v: FACTS_VERSION, fetchedAt: new Date().toISOString() };
    if (!g) return Object.assign(out, { none: true });
    out.mbid = g.id;
    out.firstDate = g['first-release-date'] || '';
    const sec = g['secondary-types'] || [];
    out.kind = sec.includes('Live') ? 'Live-Album' : sec.includes('Compilation') ? 'Zusammenstellung' : g['primary-type'] === 'EP' ? 'EP' : g['primary-type'] === 'Single' ? 'Single' : 'Studioalbum';
    let firstRelease = null;
    try {
      const rels = await mbGet(`https://musicbrainz.org/ws/2/release?release-group=${g.id}&inc=labels+media&limit=100&fmt=json`, bg);
      const all = rels.releases || [];
      out.releaseCount = rels['release-count'] || all.length;
      const sorted = all.filter((r) => r.date).sort((a, b) => a.date.localeCompare(b.date));
      const first = sorted[0] || all[0];
      const label = first && (first['label-info'] || []).map((l) => l.label && l.label.name).find(Boolean);
      if (label && !/no label|[no label]/i.test(label)) out.label = label;
      out.vinylCount = all.filter((r) => (r.media || []).some((m) => /vinyl/i.test(m.format || ''))).length;
      // Für die Titelliste: früheste offizielle Ausgabe (am liebsten Vinyl)
      const official = sorted.filter((r) => !r.status || r.status === 'Official');
      firstRelease = official.find((r) => (r.media || []).some((m) => /vinyl/i.test(m.format || ''))) || official[0] || first;
    } catch {}
    try {
      if (firstRelease) {
        const rel = await mbGet(`https://musicbrainz.org/ws/2/release/${firstRelease.id}?inc=recordings&fmt=json`, bg);
        const list = [];
        (rel.media || []).forEach((m, di) => (m.tracks || []).forEach((t) => list.push([t.title || (t.recording && t.recording.title) || '', t.length || (t.recording && t.recording.length) || 0, di + 1])));
        if (list.length) out.tracklist = list.slice(0, 120);
      }
    } catch {}
    try {
      const artistId = ((g['artist-credit'] || [])[0] || {}).artist?.id;
      if (artistId && out.kind === 'Studioalbum') {
        const list = await mbGet(`https://musicbrainz.org/ws/2/release-group?artist=${artistId}&type=album&limit=100&fmt=json`, bg);
        const studio = (list['release-groups'] || [])
          .filter((x) => x['primary-type'] === 'Album' && !(x['secondary-types'] || []).length && x['first-release-date'])
          .sort((a, b) => a['first-release-date'].localeCompare(b['first-release-date']));
        const idx = studio.findIndex((x) => x.id === g.id);
        if (idx >= 0) { out.studioIndex = idx + 1; out.studioTotal = studio.length; out.artistName = creditName(g); }
      }
    } catch {}
    return out;
  }

  /* ---------------- Erfolg & Beliebtheit ---------------- */

  const REGIONS = {
    germany: 'Deutschland', uk: 'Großbritannien', billboard: 'USA', billboard200: 'USA', us: 'USA', austria: 'Österreich',
    switzerland: 'Schweiz', netherlands: 'Niederlande', dutch: 'Niederlande', france: 'Frankreich', canada: 'Kanada', canadarpm: 'Kanada',
    australia: 'Australien', newzealand: 'Neuseeland', sweden: 'Schweden', norway: 'Norwegen', finland: 'Finnland', denmark: 'Dänemark',
    italy: 'Italien', spain: 'Spanien', ireland: 'Irland', belgium: 'Belgien', flanders: 'Belgien (Flandern)', wallonia: 'Belgien (Wallonien)',
    japan: 'Japan', japanoricon: 'Japan', poland: 'Polen', portugal: 'Portugal', hungary: 'Ungarn', czech: 'Tschechien', czechrepublic: 'Tschechien',
    scotland: 'Schottland', greece: 'Griechenland', mexico: 'Mexiko', brazil: 'Brasilien', argentina: 'Argentinien', iceland: 'Island', lithuania: 'Litauen',
    unitedstates: 'USA', unitedkingdom: 'Großbritannien', europe: 'Europa', world: 'Welt', international: 'Welt'
  };
  const MAIN_REGIONS = ['Deutschland', 'Großbritannien', 'USA'];
  const AWARDS = { gold: 'Gold', platinum: 'Platin', diamond: 'Diamant', silver: 'Silber', multiplatinum: 'Platin', double: 'Doppel-Platin' };

  function regionName(raw) {
    const k = String(raw || '').toLowerCase().replace(/<[^>]*>|\[\[|\]\]|'''?/g, '').replace(/[^a-z]/g, '').replace(/\d+$/, '');
    if (REGIONS[k]) return REGIONS[k];
    for (const key of Object.keys(REGIONS)) if (k.startsWith(key)) return REGIONS[key];
    return raw ? String(raw).replace(/\d+$/, '').trim() : '';
  }

  function stripMarkup(s) {
    return String(s || '')
      .replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
      .replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
      .replace(/'''?/g, '').replace(/<[^>]+>/g, '').trim();
  }

  /** Vorlagen eines bestimmten Namens samt Parametern aus Wikitext lesen (verschachtelt-sicher). */
  function templates(text, name) {
    const out = [];
    const re = new RegExp('\\{\\{\\s*' + name + '\\s*\\|', 'gi');
    let m;
    while ((m = re.exec(text))) {
      let depth = 2, i = m.index + 2, start = m.index + m[0].length;
      for (; i < text.length && depth > 0; i++) {
        if (text[i] === '{' && text[i + 1] === '{') { depth += 2; i++; }
        else if (text[i] === '}' && text[i + 1] === '}') { depth -= 2; i++; }
      }
      const body = text.slice(start, i - 2);
      // Parameter auf oberster Ebene trennen
      const params = [];
      let cur = '', d = 0;
      for (let j = 0; j < body.length; j++) {
        const c = body[j], n = body[j + 1];
        if ((c === '{' && n === '{') || (c === '[' && n === '[')) { d++; cur += c + n; j++; continue; }
        if ((c === '}' && n === '}') || (c === ']' && n === ']')) { d--; cur += c + n; j++; continue; }
        if (c === '|' && d === 0) { params.push(cur); cur = ''; continue; }
        cur += c;
      }
      params.push(cur);
      const named = {}, pos = [];
      for (const p of params) {
        const eq = p.indexOf('=');
        if (eq > 0 && /^[\w\s-]+$/.test(p.slice(0, eq))) named[p.slice(0, eq).trim().toLowerCase()] = stripMarkup(p.slice(eq + 1));
        else pos.push(stripMarkup(p));
      }
      out.push({ named, pos });
    }
    return out;
  }

  function sectionText(text, headingRe) {
    const re = new RegExp('^(=+)\\s*' + headingRe + '\\s*\\1\\s*$', 'im');
    const m = re.exec(text);
    if (!m) return '';
    const level = m[1].length;
    const rest = text.slice(m.index + m[0].length);
    const next = new RegExp('^={1,' + level + '}[^=].*?={1,' + level + '}\\s*$', 'm').exec(rest);
    return next ? rest.slice(0, next.index) : rest;
  }

  /** Charts, Auszeichnungen und erfolgreichstes Jahr aus englischem Wikitext. */
  function parseWikiSuccess(text, releaseYear) {
    const result = { charts: [], certs: [], best: null };
    if (!text) return result;
    // Wochencharts (Höchstplatzierungen)
    const weekly = sectionText(text, '(Weekly charts?|Charts|Chart positions|Chart performance)') || text;
    const yearEnd = sectionText(text, 'Year-end charts?');
    const peaks = new Map();
    for (const t of templates(weekly.replace(yearEnd, ''), 'album chart')) {
      const region = regionName(t.pos[0]);
      const peak = parseInt(t.pos[1], 10);
      if (!region || !peak) continue;
      if (!peaks.has(region) || peak < peaks.get(region)) peaks.set(region, peak);
    }
    result.charts = Array.from(peaks.entries()).map(([region, peak]) => ({ region, peak }))
      .sort((a, b) => (MAIN_REGIONS.indexOf(b.region) >= 0) - (MAIN_REGIONS.indexOf(a.region) >= 0) || a.peak - b.peak);
    // Auszeichnungen
    for (const t of templates(text, 'certification table entry')) {
      const n = t.named;
      const awardRaw = (n.award || '').toLowerCase();
      const award = Object.keys(AWARDS).find((k) => awardRaw.includes(k));
      if (!award) continue;
      const number = parseInt(n.number, 10) || 1;
      const units = parseInt(String(n.salesamount || '').replace(/[^\d]/g, ''), 10) || null;
      result.certs.push({
        region: regionName(n.region), award: AWARDS[award], number,
        year: parseInt(n.certyear, 10) || null, units
      });
    }
    result.certs.sort((a, b) => (a.year || 9999) - (b.year || 9999));
    // Jahrescharts: bestes Jahr
    if (yearEnd) {
      const years = new Map();
      const blocks = yearEnd.split(/Chart\s*\((\d{4})\)/i);
      for (let i = 1; i < blocks.length; i += 2) {
        const year = parseInt(blocks[i], 10);
        let region = '';
        const y = years.get(year) || { year, score: 0, best: 999, bestRegion: '', count: 0 };
        for (const line of blocks[i + 1].split('\n')) {
          if (/^!/.test(line) && !/scope="col"/i.test(line)) { region = stripMarkup(line.replace(/^![^|]*\|/, '')); continue; }
          const m = line.match(/^\|\s*(?:[a-z-]+="[^"]*"\s*\|\s*)?(\d{1,3})\s*$/i);
          if (!m) continue;
          const pos = parseInt(m[1], 10);
          if (!pos) continue;
          // Große Märkte (USA, Großbritannien, Deutschland) zählen doppelt
          const main = /\b(US|Billboard|UK|OCC|German|GfK|Offizielle)\b/i.test(region);
          y.score += ((101 - Math.min(pos, 100)) / 100) * (main ? 2 : 1);
          y.count++;
          if (pos < y.best) { y.best = pos; y.bestRegion = region; }
        }
        if (y.count) years.set(year, y);
      }
      // Kurz nach Erscheinen zählt etwas mehr als spätere Jubiläums-Ausgaben
      const near = (yr) => (releaseYear && yr >= releaseYear && yr <= releaseYear + 2 ? 1.5 : 1);
      const list = Array.from(years.values()).sort((a, b) => b.score * near(b.year) - a.score * near(a.year) || a.year - b.year);
      if (list.length) result.best = { year: list[0].year, source: 'yearend', position: list[0].best, region: list[0].bestRegion, entries: list[0].count };
    }
    if (!result.best && result.certs.length && result.certs[0].year) result.best = { year: result.certs[0].year, source: 'cert' };
    if (!result.best && result.charts.length && releaseYear) result.best = { year: releaseYear, source: 'release' };
    return result;
  }

  async function wikiTitleFromMusicBrainz(mbid) {
    if (!mbid) return null;
    const rg = await mbGet(`https://musicbrainz.org/ws/2/release-group/${mbid}?inc=url-rels&fmt=json`);
    const rel = (rg.relations || []).find((r) => r.type === 'wikidata' && r.url && r.url.resource);
    if (!rel) return null;
    const qid = rel.url.resource.split('/').pop();
    const wd = await fetchJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks&sitefilter=enwiki|dewiki&format=json&origin=*`, { timeout: 12000 });
    const links = ((wd.entities || {})[qid] || {}).sitelinks || {};
    return { qid, en: links.enwiki && links.enwiki.title, de: links.dewiki && links.dewiki.title };
  }

  async function wikiSearch(lang, rec) {
    const q = `${rec.album} ${rec.artist} album`;
    const data = await fetchJson(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=5&format=json&origin=*`, { timeout: 12000 });
    const ak = logic.normalize(rec.artist).replace(/^the /, '');
    for (const hit of (data.query && data.query.search) || []) {
      const title = logic.normalize(hit.title.replace(/\s*\([^)]*\)\s*$/, ''));
      const albumOk = bestSim([title], titleKeys(rec.album, rec.artist)) >= 0.86 || title.includes(logic.albumKey(rec.album));
      const snippet = logic.normalize(hit.snippet);
      if (albumOk && (snippet.includes(ak) || logic.normalize(hit.title).includes(ak))) return hit.title;
    }
    return null;
  }

  async function wikiSummary(lang, title) {
    const data = await fetchJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, { timeout: 12000 });
    if (!data || data.type === 'disambiguation' || !data.extract) return null;
    return { lang, title: data.title, extract: data.extract, url: (data.content_urls && data.content_urls.desktop && data.content_urls.desktop.page) || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}` };
  }

  async function wikiText(lang, title) {
    const data = await fetchJson(`https://${lang}.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json&formatversion=2&redirects=1&origin=*`, { timeout: 15000 });
    return (data.parse && data.parse.wikitext) || '';
  }

  async function deezerFans(rec) {
    try {
      const s = await jsonp(`https://api.deezer.com/search/album?q=${encodeURIComponent(rec.artist + ' ' + rec.album)}&limit=15&output=json`, { timeout: 10000 });
      const hit = (s.data || []).map((a) => ({ a, sc: scoreCandidate({ album: a.title, artist: a.artist && a.artist.name, edition: null, trackCount: a.nb_tracks }, rec) }))
        .filter((x) => x.sc.confident).sort((x, y) => y.sc.score - x.sc.score).slice(0, 3);
      if (!hit.length) return null;
      // Mehrere Ausgaben (Remaster, Deluxe): die mit den meisten Fans zählt
      let best = null;
      for (const h of hit) {
        const album = await jsonp(`https://api.deezer.com/album/${h.a.id}?output=json`, { timeout: 10000 });
        if (!best || (album.fans || 0) > best.fans) best = { fans: album.fans || 0, url: album.link || h.a.link || '' };
      }
      return best;
    } catch { return null; }
  }

  /** Erfolg & Beliebtheit einer Platte zusammentragen. */
  async function albumFame(rec, opts) {
    opts = opts || {};
    const out = { v: FAME_VERSION, fetchedAt: new Date().toISOString() };
    let titles = null;
    try {
      let mbid = rec.mbid;
      if (!mbid) { const g = await mbFindGroup(rec.artist, rec.album, rec.year, false, rec.edition); mbid = g && g.id; }
      titles = await wikiTitleFromMusicBrainz(mbid);
    } catch {}
    titles = titles || {};
    try { if (!titles.en) titles.en = await wikiSearch('en', rec); } catch {}
    try { if (!titles.de) titles.de = await wikiSearch('de', rec); } catch {}
    try { out.wiki = (titles.de && await wikiSummary('de', titles.de)) || (titles.en && await wikiSummary('en', titles.en)) || null; } catch { out.wiki = null; }
    try {
      if (titles.en) {
        const parsed = parseWikiSuccess(await wikiText('en', titles.en), rec.year);
        out.charts = parsed.charts;
        out.certs = parsed.certs;
        out.best = parsed.best;
        out.enUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(titles.en.replace(/ /g, '_'))}`;
      }
    } catch {}
    out.deezer = await deezerFans(rec);
    return out;
  }

  return {
    MATCH_VERSION, FACTS_VERSION, FAME_VERSION,
    suggestAlbums, findAppleAlbum, appleTracks, appleSearch, musicbrainzInfo, findCover, artistAlbums, barcodeLookup,
    findGroup: mbFindGroup, albumFacts, albumFame, albumEditions, discogsCheck, discogsEditions, vinylGuess, guessVinyl, labelReleases, discogsPhotos, parseWikiSuccess
  };
});
