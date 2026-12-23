/* Platte hinzufügen / bearbeiten mit automatischen Vorschlägen und Dublettenprüfung. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $, esc } = PR;

  /* Apple-Genres (deutscher Store) -> Genre/Stil der Sammlung */
  const ITUNES_MAP = {
    'alternative': ['Rock', 'Alternative Rock'],
    'indie rock': ['Rock', 'Indie Rock'],
    'rock': ['Rock', ''],
    'hard rock': ['Rock', 'Hard Rock'],
    'punk': ['Rock', 'Punk Rock'],
    'metal': ['Metal', 'Heavy Metal'],
    'heavy metal': ['Metal', 'Heavy Metal'],
    'pop': ['Pop', ''],
    'deutschpop': ['Pop', 'Deutschpop'],
    'deutsch pop': ['Pop', 'Deutschpop'],
    'schlager': ['Pop', 'Schlager'],
    'franzosischer pop': ['Pop', 'Chanson'],
    'french pop': ['Pop', 'Chanson'],
    'chanson': ['Pop', 'Chanson'],
    'singer songwriter': ['Folk', 'Singer-Songwriter'],
    'liedermacher': ['Folk', 'Singer-Songwriter'],
    'folk': ['Folk', ''],
    'country': ['Country', ''],
    'americana': ['Country', 'Americana'],
    'jazz': ['Jazz', ''],
    'vocal jazz': ['Jazz', 'Vocal Jazz'],
    'r and b soul': ['Soul', ''],
    'soul': ['Soul', 'Soul'],
    'r and b': ['R&B', ''],
    'funk': ['Funk', ''],
    'hip hop rap': ['Hip-Hop', ''],
    'hip hop': ['Hip-Hop', ''],
    'rap': ['Hip-Hop', ''],
    'deutschrap': ['Hip-Hop', 'Deutschrap'],
    'deutscher hip hop': ['Hip-Hop', 'Deutschrap'],
    'electronic': ['Electronic', ''],
    'elektronische musik': ['Electronic', ''],
    'electronica': ['Electronic', ''],
    'dance': ['Electronic', 'House'],
    'house': ['Electronic', 'House'],
    'techno': ['Electronic', 'Techno'],
    'ambient': ['Electronic', 'Ambient'],
    'downtempo': ['Electronic', 'Downtempo'],
    'reggae': ['World', 'Reggae'],
    'latin': ['World', 'Latin'],
    'latino': ['World', 'Latin'],
    'weltmusik': ['World', ''],
    'world': ['World', ''],
    'blues': ['Rock', 'Blues Rock'],
    'soundtrack': ['Soundtrack', ''],
    'klassik': ['Klassik', ''],
    'classical': ['Klassik', '']
  };

  /** Genre und Stil vorschlagen: zuerst die Sammlung selbst, dann MusicBrainz, dann Apple. */
  function classify(artist, mbGenres, itunesGenre) {
    const records = PR.records();
    const profile = L.artistProfile(records, artist);
    if (profile && (profile.genre || profile.style)) {
      return { genre: profile.genre || '', style: profile.style || '', source: 'artist', profile };
    }
    // Bekannte Stile der Sammlung mit ihren Genres (Stil -> {Name, Genre -> Anzahl})
    const styles = new Map();
    for (const r of records) {
      if (!r.style) continue;
      const k = L.normalize(r.style);
      if (!styles.has(k)) styles.set(k, { style: r.style, genres: new Map() });
      if (r.genre) styles.get(k).genres.set(r.genre, (styles.get(k).genres.get(r.genre) || 0) + 1);
    }
    const topGenre = (entry) => [...entry.genres.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const genreNames = new Map();
    for (const r of records) if (r.genre) genreNames.set(L.normalize(r.genre), r.genre);
    const tags = (mbGenres || []).map((g) => L.normalize(g)).filter(Boolean);
    let style = '', genre = '';
    // 1. Genre: erstes Schlagwort, das ein Genre der Sammlung ist
    for (const t of tags) { if (genreNames.has(t)) { genre = genreNames.get(t); break; } }
    // 2. Stil: bekannter Stil, am liebsten einer, der in diesem Genre schon vorkommt
    const known = tags.filter((t) => styles.has(t) && !genreNames.has(t));
    const fitting = genre ? known.find((t) => styles.get(t).genres.has(genre)) : null;
    const pick = fitting || known[0];
    if (pick) {
      style = styles.get(pick).style;
      if (!genre) genre = topGenre(styles.get(pick));
    } else {
      const free = tags.find((t) => !genreNames.has(t));
      if (free) style = free.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bAnd\b/g, '&');
    }
    const it = ITUNES_MAP[L.normalize(itunesGenre)];
    if (!genre) {
      if (it) genre = it[0];
      else if (itunesGenre) genre = itunesGenre;
    }
    if (!style && it && it[1]) style = it[1];
    if (!genre && style && styles.has(L.normalize(style))) genre = topGenre(styles.get(L.normalize(style)));
    return { genre, style, source: mbGenres && mbGenres.length ? 'online' : (itunesGenre ? 'apple' : '') };
  }

  function uniqueSorted(values) {
    return Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de'));
  }

  PR.openForm = function (editId, prefill) {
    const editing = editId ? PR.byId(editId) : null;
    const pre = prefill || {};
    const startWish = editing ? !!editing.wish : !!pre.wish;
    const r = editing || Object.assign({ artist: '', album: '', year: '', genre: '', style: '', edition: 'Studioalbum', notes: '', status: 'Erfasst', shelf: '', favorite: false },
      ['artist', 'album', 'year', 'edition', 'notes'].reduce((o, k) => { if (pre[k]) o[k] = pre[k]; return o; }, {}));
    const records = PR.records();
    const artists = uniqueSorted(records.map((x) => x.artist));
    const genres = uniqueSorted(records.map((x) => x.genre));
    const shelves = uniqueSorted(records.map((x) => x.shelf));

    const m = PR.openModal(`
      <div class="modal-head">
        <h2>${editing ? (startWish ? 'Wunsch bearbeiten' : 'Platte bearbeiten') : (startWish ? 'Neuer Wunsch' : 'Neue Platte')}</h2>
        <button class="close-x" data-close aria-label="Schließen">×</button>
      </div>
      <div class="modal-body">
        <div class="form">
          <label class="field full"><span>Album</span>
            <input id="fm-album" class="big" value="${esc(r.album)}" autocomplete="off" spellcheck="false" placeholder="${editing ? '' : 'Name des Albums eingeben …'}" ${editing ? '' : 'autofocus'}>
          </label>
          ${editing ? '' : '<div style="grid-column:1/-1;margin-top:-8px"><button type="button" class="link-btn" id="fm-scan">Oder: Strichcode der Hülle mit der Kamera scannen</button></div>'}
          <div class="suggest-box" id="fm-suggest" hidden></div>
          <label class="field full"><span>Interpret</span>
            <input id="fm-artist" value="${esc(r.artist)}" list="fm-artists" autocomplete="off" spellcheck="false">
            <datalist id="fm-artists">${artists.map((a) => `<option value="${esc(a)}">`).join('')}</datalist>
          </label>
          <p class="hint full" id="fm-artist-hint" style="grid-column:1/-1;margin-top:-8px" hidden></p>
          <label class="field"><span>Jahr</span>
            <input id="fm-year" value="${esc(r.year || '')}" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="z. B. 1977">
          </label>
          <label class="field"><span>Art der Ausgabe</span>
            <select id="fm-edition" class="select">${L.EDITIONS.map((e) => `<option${e === (r.edition || 'Studioalbum') ? ' selected' : ''}>${e}</option>`).join('')}</select>
          </label>
          <label class="field"><span>Genre</span>
            <input id="fm-genre" value="${esc(r.genre)}" list="fm-genres" autocomplete="off">
            <datalist id="fm-genres">${genres.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
          </label>
          <label class="field"><span>Stil</span>
            <input id="fm-style" value="${esc(r.style)}" list="fm-styles" autocomplete="off">
            <datalist id="fm-styles"></datalist>
          </label>
          <label class="field full"><span>Hinweise (z. B. „2 LPs, farbiges Vinyl, signiert“)</span>
            <input id="fm-notes" value="${esc(r.notes)}" autocomplete="off">
          </label>
          <label class="field"><span>Regalabschnitt</span>
            <input id="fm-shelf" value="${esc(r.shelf)}" list="fm-shelves" autocomplete="off" placeholder="${shelves.length ? '' : 'optional'}">
            <datalist id="fm-shelves">${shelves.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
          </label>
          <div class="field"><span>Status</span>
            <div class="seg" role="group" aria-label="Status">
              <button type="button" data-status="Erfasst" aria-pressed="${r.status !== 'Prüfen'}">Erfasst</button>
              <button type="button" data-status="Prüfen" aria-pressed="${r.status === 'Prüfen'}">Prüfen</button>
            </div>
          </div>
          <label class="check-line"><input type="checkbox" id="fm-fav" ${(editing ? PR.isFav(r) : !!r.favorite) ? 'checked' : ''}> Liebling</label>
          ${editing ? '' : `<label class="check-line"><input type="checkbox" id="fm-wish" ${startWish ? 'checked' : ''}> Auf die Wunschliste (noch nicht im Regal)</label>`}
          <div id="fm-dup" class="notice" hidden></div>
        </div>
      </div>
      <div class="modal-foot">
        <span class="hint left" id="fm-auto-hint"></span>
        <button class="btn btn-ghost" data-close>Abbrechen</button>
        <button class="btn btn-primary" id="fm-save">${editing ? 'Speichern' : 'Hinzufügen'}</button>
      </div>`, { size: 'wide', label: editing ? 'Platte bearbeiten' : 'Neue Platte' });
    if (editing) setTimeout(() => $('#fm-album', m).focus(), 40);
    if ($('#fm-scan', m)) $('#fm-scan', m).onclick = () => PR.openScanner($('#fm-wish', m) && $('#fm-wish', m).checked);

    const f = {
      album: $('#fm-album', m), artist: $('#fm-artist', m), year: $('#fm-year', m), edition: $('#fm-edition', m),
      genre: $('#fm-genre', m), style: $('#fm-style', m), notes: $('#fm-notes', m), shelf: $('#fm-shelf', m), fav: $('#fm-fav', m)
    };
    let status = r.status === 'Prüfen' ? 'Prüfen' : 'Erfasst';
    // Felder, die von Hand geändert wurden, werden von Vorschlägen nicht überschrieben
    const touched = new Set(editing ? ['artist', 'year', 'genre', 'style', 'edition'] : []);
    let editionTouched = !!editing;
    let dupConfirmed = false;

    const setAuto = (name, value) => {
      if (touched.has(name) || value === undefined || value === null || value === '') return false;
      if (String(f[name].value) === String(value)) return false;
      f[name].value = value;
      f[name].classList.add('auto');
      return true;
    };
    ['artist', 'year', 'genre', 'style'].forEach((k) => f[k].addEventListener('input', () => { touched.add(k); f[k].classList.remove('auto'); }));
    f.edition.addEventListener('change', () => { editionTouched = true; touched.add('edition'); });

    m.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => {
      status = b.dataset.status;
      m.querySelectorAll('[data-status]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    }));

    function updateStyleList() {
      const g = L.normalize(f.genre.value);
      const styles = uniqueSorted(PR.records().filter((x) => !g || L.normalize(x.genre) === g).map((x) => x.style));
      $('#fm-styles', m).innerHTML = styles.map((s) => `<option value="${esc(s)}">`).join('');
    }
    f.genre.addEventListener('input', updateStyleList);
    updateStyleList();

    /* ---------- Interpret bekannt? ---------- */
    function applyArtistProfile(fromSuggestion) {
      const hint = $('#fm-artist-hint', m);
      const p = L.artistProfile(PR.records().filter((x) => !editing || x.id !== editing.id), f.artist.value);
      if (!p) { hint.hidden = true; return null; }
      if (!editing) {
        const g = setAuto('genre', p.genre);
        const s = setAuto('style', p.style);
        if (!touched.has('shelf') && !f.shelf.value && p.shelf) f.shelf.value = p.shelf;
        if (g || s) updateStyleList();
      }
      hint.hidden = false;
      hint.className = 'hint ok';
      hint.textContent = `✓ ${p.artist} ist schon ${p.count === 1 ? 'mit einer Platte' : 'mit ' + p.count + ' Platten'} im Regal – eingeordnet als ${[p.genre, p.style].filter(Boolean).join(' · ')}.`;
      return p;
    }
    f.artist.addEventListener('change', () => { applyArtistProfile(); checkDuplicates(); });
    f.artist.addEventListener('blur', () => { applyArtistProfile(); checkDuplicates(); });

    /* ---------- Dubletten ---------- */
    function checkDuplicates() {
      const box = $('#fm-dup', m);
      const album = f.album.value.trim();
      if (!album) { box.hidden = true; return []; }
      const dups = L.findDuplicates(PR.all(), f.artist.value.trim(), album, editing && editing.id);
      if (!dups.length) { box.hidden = true; dupConfirmed = false; $('#fm-save', m).textContent = editing ? 'Speichern' : 'Hinzufügen'; return []; }
      const exact = dups.some((d) => d.exact);
      box.hidden = false;
      box.innerHTML = `<span data-icon="warn">${PR.icons.warn}</span><div>
        <p><strong>${exact ? 'Diese Platte gibt es schon:' : 'Eine sehr ähnliche Platte gibt es schon:'}</strong></p>
        <ul>${dups.slice(0, 4).map((d) => `<li>${esc(d.record.artist)} – „${esc(d.record.album)}“${d.record.year ? ' (' + d.record.year + ')' : ''}${d.record.edition && d.record.edition !== 'Studioalbum' ? ' · ' + esc(d.record.edition) : ''} – <em>${d.record.wish ? 'auf der Wunschliste' : 'im Regal'}</em></li>`).join('')}</ul>
        ${dups.some((d) => d.exact && d.record.wish) && !editing ? '<p class="small" style="margin-top:6px">Beim Hinzufügen ins Regal wird der Wunsch einfach übernommen.</p>' : ''}
        <p class="small" style="margin-top:6px">Wenn es wirklich eine zweite Ausgabe ist, einfach trotzdem speichern – ein Hinweis wie „Zweitpressung“ hilft später.</p>
      </div>`;
      $('#fm-save', m).textContent = editing ? 'Trotzdem speichern' : 'Trotzdem hinzufügen';
      return dups;
    }
    f.album.addEventListener('blur', checkDuplicates);

    /* ---------- Vorschläge (nur beim Hinzufügen) ---------- */
    const box = $('#fm-suggest', m);
    let suggestTimer = null;
    let suggestToken = 0;
    let chosen = null;

    function setAutoHint(text) { $('#fm-auto-hint', m).textContent = text || ''; }

    if (!editing) {
      f.album.addEventListener('input', () => {
        chosen = null;
        clearTimeout(suggestTimer);
        const q = f.album.value.trim();
        if (q.length < 2) { box.hidden = true; return; }
        // Erst in der eigenen Sammlung nachsehen (sofort, auch ohne Internet)
        checkDuplicates();
        suggestTimer = setTimeout(() => runSuggest(q), 550);
      });
      f.album.addEventListener('keydown', (e) => {
        if (box.hidden) return;
        const items = Array.from(box.querySelectorAll('.suggestion'));
        if (!items.length) return;
        let i = items.findIndex((x) => x.classList.contains('active'));
        if (e.key === 'ArrowDown') { e.preventDefault(); i = Math.min(items.length - 1, i + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); i = Math.max(0, i - 1); }
        else if (e.key === 'Enter' && i >= 0) { e.preventDefault(); items[i].click(); return; }
        else return;
        items.forEach((x, k) => x.classList.toggle('active', k === i));
      });
    }

    async function runSuggest(q) {
      const token = ++suggestToken;
      box.hidden = false;
      box.innerHTML = '<p class="listen-status"><span class="spinner"></span>Passende Alben werden gesucht …</p>';
      try {
        const artist = touched.has('artist') ? f.artist.value.trim() : '';
        const list = await api.suggestAlbums(q, artist);
        if (token !== suggestToken || !document.body.contains(f.album)) return;
        if (!list.length) {
          box.innerHTML = '<p class="listen-status">Nichts Passendes gefunden – die Angaben einfach selbst eintragen.</p>';
          return;
        }
        box.innerHTML = `<p class="listen-status small">Vorschläge – zum Übernehmen anklicken:</p>` + list.map((c, i) => {
          const cls = classify(c.artist, [], c.itunesGenre);
          return `<button type="button" class="suggestion" data-i="${i}">
            ${c.thumb ? `<img class="sg-art" src="${PR.imgUrl(c.thumb)}" alt="">` : `<span class="swatch" style="background:${PR.genreColor(cls.genre)}"></span>`}
            <span><strong>${esc(c.album)}</strong><small>${esc(c.artist)}${cls.genre ? ' · ' + esc(cls.genre) : ''}${c.edition ? ' · ' + esc(c.edition) : ''}</small></span>
            <span class="yr">${c.year || ''}</span>
          </button>`;
        }).join('') + '<button type="button" class="link-btn" id="fm-nosuggest" style="margin:4px 10px">Keiner passt – selbst eintragen</button>';
        box.querySelectorAll('.suggestion').forEach((b) => (b.onclick = () => choose(list[parseInt(b.dataset.i, 10)])));
        $('#fm-nosuggest', m).onclick = () => { box.hidden = true; f.artist.focus(); };
      } catch (e) {
        if (token !== suggestToken) return;
        box.innerHTML = `<p class="listen-status">${esc(e.message)} Die Angaben lassen sich auch selbst eintragen.</p>`;
      }
    }

    async function choose(c) {
      chosen = c;
      box.hidden = true;
      f.album.value = c.album;
      touched.delete('artist');
      setAuto('artist', c.artist);
      setAuto('year', c.year);
      if (!editionTouched) {
        const e = c.edition || L.guessEdition(c.album, '', c.artist);
        f.edition.value = e;
      }
      const known = applyArtistProfile(true);
      if (!known) {
        const cls = classify(c.artist, [], c.itunesGenre);
        setAuto('genre', cls.genre);
        setAuto('style', cls.style);
        updateStyleList();
      }
      checkDuplicates();
      // Genauere Angaben (Erstjahr, Stil) von MusicBrainz
      setAutoHint('Angaben werden ergänzt …');
      const token = ++suggestToken;
      try {
        const info = await api.musicbrainzInfo(c.artist, c.album);
        if (token !== suggestToken || !document.body.contains(f.album)) return;
        if (info) {
          if (info.year && (!c.year || info.year < c.year)) { touched.has('year') || (f.year.value = info.year, f.year.classList.add('auto')); }
          if (!editionTouched && info.edition) f.edition.value = info.edition;
          if (!known) {
            const cls = classify(c.artist, info.genres, c.itunesGenre);
            setAuto('genre', cls.genre);
            setAuto('style', cls.style);
            updateStyleList();
          }
        }
        setAutoHint('✓ Vorschlag übernommen – bitte kurz prüfen.');
      } catch {
        setAutoHint('✓ Vorschlag übernommen – bitte kurz prüfen.');
      }
    }

    /* ---------- Speichern ---------- */
    $('#fm-save', m).onclick = () => {
      const album = f.album.value.trim();
      const artist = f.artist.value.trim();
      if (!album) { f.album.focus(); PR.toast('Bitte einen Albumnamen eingeben.', { error: true }); return; }
      if (!artist) { f.artist.focus(); PR.toast('Bitte den Interpreten eingeben.', { error: true }); return; }
      const yearRaw = f.year.value.trim();
      let year = null;
      if (yearRaw) {
        year = parseInt(yearRaw, 10);
        const max = new Date().getFullYear() + 1;
        if (!(year >= 1900 && year <= max)) { f.year.focus(); PR.toast(`Das Jahr sollte zwischen 1900 und ${max} liegen.`, { error: true }); return; }
      }
      const dups = checkDuplicates();
      if (dups.length && !dupConfirmed) {
        dupConfirmed = true;
        $('#fm-dup', m).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      const data = {
        album, artist, year,
        genre: f.genre.value.trim(), style: f.style.value.trim(),
        edition: f.edition.value, notes: f.notes.value.trim(), shelf: f.shelf.value.trim(),
        status, favorite: f.fav.checked,
        ...(pre && pre.pressing && !editing ? { pressing: pre.pressing } : {}),
        ...(pre && pre.vinyl && !editing ? { vinyl: pre.vinyl } : {})
      };
      const asWish = editing ? !!editing.wish : !!($('#fm-wish', m) && $('#fm-wish', m).checked);
      if (!editing) data.wish = asWish;
      if (!editing && chosen && chosen.cover && L.albumKey(chosen.album) === L.albumKey(album)) data.cover = chosen.cover;
      if (!editing && chosen && chosen.collectionId && L.albumKey(chosen.album) === L.albumKey(album)) {
        data.apple = { id: chosen.collectionId, url: chosen.url, name: `${chosen.artist} – ${chosen.album}`, v: PR.state.matchVersion, manual: true };
        if (chosen.artwork) data.cover = { url: chosen.artwork, source: 'apple' };
      }
      if (editing) {
        if (L.artistKey(editing.artist) !== L.artistKey(artist) || L.albumKey(editing.album) !== L.albumKey(album)) { data.apple = null; data.cover = null; }
        PR.updateRecord(editing.id, data);
        PR.closeModal();
        PR.toast('Änderungen gespeichert.');
      } else {
        // Steht die Platte auf der Wunschliste? Dann den Wunsch ins Regal übernehmen.
        const wishDup = !asWish && dups.find((d) => d.exact && d.record.wish);
        let rec;
        if (wishDup) {
          rec = PR.updateRecord(wishDup.record.id, Object.assign({}, data, { wish: false, addedAt: new Date().toISOString(), position: PR.suggestPosition(artist) }));
        } else rec = PR.addRecord(data);
        PR.closeModal();
        PR.toast(asWish ? `„${rec.album}“ steht jetzt auf der Wunschliste.` : `„${rec.album}“ steht jetzt im Regal.`, { action: 'Ansehen', onAction: () => PR.openDetail(rec.id) });
      }
    };
    m.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#fm-save', m).click();
    });
    if (!editing && pre.album && pre.artist) {
      choose({ album: pre.album, artist: pre.artist, year: pre.year || null, itunesGenre: '', edition: pre.edition || null, cover: pre.cover || null });
      setAutoHint('✓ Angaben vom Strichcode übernommen – bitte kurz prüfen.');
    }
  };
})();
