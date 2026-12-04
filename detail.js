/* Detailansicht einer Platte mit Reinhören (Apple-Music-Hörproben). */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $, esc } = PR;

  const drawer = $('#drawer');
  const backdrop = $('#drawer-backdrop');
  const audio = $('#audio');
  let currentId = null;
  let loadToken = 0;
  let tracks = [];
  let playingIdx = -1;
  let currentSong = null;

  PR.drawerOpen = () => drawer.classList.contains('open');

  PR.openDetail = function (id, opts = {}) {
    const r = PR.byId(id);
    if (!r) return;
    stopAudio();
    currentId = id;
    currentSong = opts.song || null;
    drawer.innerHTML = `
      <div class="drawer-scroll">
        <div id="d-info"></div>
        <div class="section" id="d-listen">
          <h3>Reinhören</h3>
          <div class="listen-links">
            <button class="btn btn-soft btn-sm" id="d-apple"><span data-icon="external"></span>In Apple Music öffnen</button>
            <button class="btn btn-soft btn-sm" id="d-spotify"><span data-icon="external"></span>In Spotify suchen</button>
          </div>
          <div id="d-tracks"></div>
        </div>
        <div class="section" id="d-facts"></div>
        <div class="section" id="d-fame"></div>
        <div class="section" id="d-more"></div>
        <div class="drawer-foot"></div>
      </div>`;
    PR.fillIcons(drawer);
    renderInfo();
    $('#d-apple').onclick = () => {
      const rec = PR.byId(currentId);
      const url = rec.apple && rec.apple.url ? rec.apple.url : `https://music.apple.com/de/search?term=${encodeURIComponent(rec.artist + ' ' + rec.album)}`;
      api.openExternal(url);
    };
    $('#d-spotify').onclick = () => {
      const rec = PR.byId(currentId);
      api.openExternal(`https://open.spotify.com/search/${encodeURIComponent(rec.artist + ' ' + rec.album)}`);
    };
    backdrop.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => drawer.classList.add('open'));
    drawer.querySelector('.drawer-scroll').scrollTop = 0;
    loadListening(r, opts.autoplay);
    PR.albumInfo.open(r, currentSong);
  };

  PR.closeDetail = function () {
    stopAudio();
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    backdrop.hidden = true;
    currentId = null;
    loadToken++;
    PR.albumInfo.close();
  };
  backdrop.addEventListener('click', () => PR.closeDetail());

  // iPhone: nach rechts wischen schließt die Platte (wie „Zurück“ in iPhone-Apps)
  let sx = 0, sy = 0, dx = 0, swiping = false;
  drawer.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || window.innerWidth > 760) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; swiping = sx < 60 || false;
    swiping = true;
  }, { passive: true });
  drawer.addEventListener('touchmove', (e) => {
    if (!swiping) return;
    dx = e.touches[0].clientX - sx;
    const dy = e.touches[0].clientY - sy;
    if (Math.abs(dy) > Math.abs(dx) || dx < 0) { if (Math.abs(dy) > 12) { swiping = false; drawer.style.transform = ''; } return; }
    if (dx > 12) { drawer.style.transition = 'none'; drawer.style.transform = `translateX(${dx}px)`; }
  }, { passive: true });
  drawer.addEventListener('touchend', () => {
    if (!swiping) return;
    swiping = false;
    drawer.style.transition = '';
    drawer.style.transform = '';
    if (dx > 90) PR.closeDetail();
  });

  PR.onCoverFound = function (id) {
    if (id !== currentId || !PR.drawerOpen()) return;
    const el = drawer.querySelector('.sleeve-art');
    if (el) el.innerHTML = PR.artHtml(PR.byId(id));
  };

  PR.onRefresh = function () {
    if (!currentId || !PR.drawerOpen()) return;
    if (!PR.byId(currentId)) { PR.closeDetail(); return; }
    renderInfo();
    PR.albumInfo.refresh();
  };

  function renderInfo() {
    const r = PR.byId(currentId);
    if (!r) return;
    // Notiz nicht verlieren, falls gerade getippt wird
    const memoEl = document.activeElement && document.activeElement.id === 'd-memo' ? document.activeElement : null;
    const memoState = memoEl ? { v: memoEl.value, s: memoEl.selectionStart, e: memoEl.selectionEnd } : null;
    const color = PR.genreColor(r.genre);
    const order = PR.shelfOrder();
    const idx = order.findIndex((x) => x.id === r.id);
    const before = order[idx - 1], after = order[idx + 1];
    const neighbour = (x) => x ? `„${esc(x.album)}“ <span class="muted">(${esc(x.artist)})</span>` : '';
    let shelfText = `Platz <strong>${idx + 1}</strong> von ${order.length}`;
    if (before && after) shelfText += ` – zwischen ${neighbour(before)} und ${neighbour(after)}`;
    else if (before) shelfText += ` – ganz am Ende, nach ${neighbour(before)}`;
    else if (after) shelfText += ` – ganz am Anfang, vor ${neighbour(after)}`;

    $('#d-info').innerHTML = `
      <div class="d-topbar">
        <button class="d-back" id="d-back" aria-label="Zurück zur Übersicht"><span aria-hidden="true">‹</span> Zurück</button>
        <button class="d-favbtn ${r.favorite ? 'on' : ''}" id="d-fav2" aria-pressed="${!!r.favorite}">${r.favorite ? PR.icons.heartFill : PR.icons.heart}<span>${r.favorite ? 'Liebling' : 'Als Liebling'}</span></button>
      </div>
      <div class="sleeve" style="--g:${color}">
        <div class="sleeve-top">
          <span class="sleeve-year">${r.year || 'Jahr unbekannt'}</span>
          <div style="display:flex;gap:8px">
            <button class="icon-round ${r.favorite ? 'fav' : ''}" id="d-fav" title="${r.favorite ? 'Kein Liebling mehr' : 'Als Liebling markieren'}" aria-pressed="${!!r.favorite}">${r.favorite ? PR.icons.heartFill : PR.icons.heart}</button>
            <button class="icon-round" id="d-close" title="Schließen" aria-label="Schließen">${PR.icons.close}</button>
          </div>
        </div>
        <div class="sleeve-main">
          <div class="art sleeve-art">${PR.artHtml(r)}</div>
          <div class="sleeve-text">
            <h2>${esc(r.album)}</h2>
            <p class="artist"><button class="artist-link" id="d-artist" title="Alle Platten von ${esc(r.artist)}">${esc(r.artist)}</button></p>
            <p class="style">${esc([r.genre, r.style].filter(Boolean).join(' · '))}</p>
            ${r.wish ? '<p class="style" style="margin-top:6px">★ Auf der Wunschliste</p>' : ''}
          </div>
        </div>
      </div>
      <div class="drawer-actions">
        ${r.wish ? '<button class="btn btn-lamp btn-sm" id="d-bought"><span data-icon="shelf"></span>Gekauft – ins Regal stellen</button>' : ''}
        <button class="btn btn-soft btn-sm" id="d-edit"><span data-icon="edit"></span>Bearbeiten</button>
        ${r.status === 'Prüfen' && !r.wish ? '<button class="btn btn-soft btn-sm" id="d-checked"><span data-icon="flag"></span>Geprüft – passt so</button>' : ''}
        <button class="btn btn-ghost btn-sm" id="d-delete"><span data-icon="trash"></span>Löschen</button>
      </div>
      <div class="section">
        <h3>Unsere Bewertung</h3>
        <div class="rate" id="d-rate" role="group" aria-label="Bewertung">${[1, 2, 3, 4, 5].map((n) => `<button data-rate="${n}" class="${(r.rating || 0) >= n ? 'on' : ''}" title="${n} von 5 Sternen" aria-label="${n} Sterne">★</button>`).join('')}</div>
        ${r.rating ? '<button class="link-btn" id="d-rate-clear" style="margin-left:12px">Bewertung entfernen</button>' : ''}
        <h3 style="margin-top:16px">Notizen &amp; Erinnerungen</h3>
        <textarea class="memo" id="d-memo" placeholder="z. B. „Erstes Konzert 1992 in Hamburg“ oder „Seite B ist die bessere“ …">${esc(r.memo || '')}</textarea>
      </div>
      <div class="section">
        <h3>Angaben</h3>
        <dl class="facts">
          <dt>Interpret</dt><dd>${esc(r.artist)}</dd>
          <dt>Album</dt><dd>${esc(r.album)}</dd>
          <dt>Jahr</dt><dd>${r.year || '<span class="muted">unbekannt</span>'}</dd>
          <dt>Genre</dt><dd>${esc(r.genre) || '<span class="muted">–</span>'}</dd>
          <dt>Stil</dt><dd>${esc(r.style) || '<span class="muted">–</span>'}</dd>
          <dt>Ausgabe</dt><dd>${esc(r.edition || 'Studioalbum')}</dd>
          ${r.notes ? `<dt>Hinweise</dt><dd>${esc(r.notes)}</dd>` : ''}
          <dt>Status</dt><dd class="${r.status === 'Prüfen' ? 'check' : ''}">${r.status === 'Prüfen' ? 'Prüfen' : 'Erfasst'}</dd>
          ${r.addedAt ? `<dt>Hinzugefügt</dt><dd>${PR.formatDate(r.addedAt)}</dd>` : ''}
        </dl>
      </div>
      <div class="section"${r.wish ? ' hidden' : ''}>
        <h3>Platz im Regal</h3>
        <div class="shelf-box">
          <p>${r.shelf ? `Abschnitt <strong>${esc(r.shelf)}</strong> · ` : ''}${shelfText}</p>
          <div class="shelf-move">
            <button class="btn btn-soft btn-sm" id="d-move-prev" ${before ? '' : 'disabled'} title="Mit der Platte davor tauschen">◀ Eins nach vorn</button>
            <button class="btn btn-soft btn-sm" id="d-move-next" ${after ? '' : 'disabled'} title="Mit der Platte danach tauschen">Eins nach hinten ▶</button>
            <button class="btn btn-ghost btn-sm" id="d-move-to">Einsortieren hinter …</button>
          </div>
          <button class="link-btn" id="d-section">${r.shelf ? 'Hier beginnt ein neuer Abschnitt …' : 'Hier beginnt ein Regalabschnitt …'}</button>
        </div>
      </div>`;
    PR.fillIcons($('#d-info'));
    $('#d-close').onclick = () => PR.closeDetail();
    $('#d-back').onclick = () => PR.closeDetail();
    $('#d-fav2').onclick = () => $('#d-fav').click();
    $('#d-fav').onclick = () => {
      const fav = PR.toggleFavorite(r.id);
      PR.toast(fav ? 'Als Liebling markiert.' : 'Kein Liebling mehr.');
    };
    $('#d-edit').onclick = () => PR.openForm(r.id);
    if ($('#d-checked')) $('#d-checked').onclick = () => { PR.updateRecord(r.id, { status: 'Erfasst' }); PR.toast('Als geprüft vermerkt.'); };
    $('#d-delete').onclick = async () => {
      const ok = await PR.confirm({
        title: 'Platte löschen?',
        text: `„${esc(r.album)}“ von ${esc(r.artist)} wird ${r.wish ? 'von der Wunschliste' : 'aus der Sammlung'} entfernt.`,
        yes: 'Löschen', danger: true
      });
      if (ok) { PR.closeDetail(); PR.deleteRecord(r.id); }
    };
    $('#d-section').onclick = () => askSection(r);
    if (before) $('#d-move-prev').onclick = () => PR.moveInShelf([r.id], before.id, false);
    if (after) $('#d-move-next').onclick = () => PR.moveInShelf([r.id], after.id, true);
    $('#d-move-to').onclick = () => askMoveTo(r);
    $('#d-artist').onclick = () => PR.openArtist(r.artist);
    if ($('#d-bought')) $('#d-bought').onclick = () => PR.moveWishToShelf(r.id);
    $('#d-rate').querySelectorAll('[data-rate]').forEach((b) => (b.onclick = () => {
      const n = parseInt(b.dataset.rate, 10);
      PR.updateRecord(r.id, { rating: n });
      PR.toast(`${'★'.repeat(n)} gespeichert.`);
    }));
    if ($('#d-rate-clear')) $('#d-rate-clear').onclick = () => PR.updateRecord(r.id, { rating: 0 });
    const memo = $('#d-memo');
    let memoTimer = null;
    const saveMemo = () => { clearTimeout(memoTimer); const rec = PR.byId(r.id); if (rec && (rec.memo || '') !== memo.value) PR.updateRecord(r.id, { memo: memo.value }, true); };
    memo.addEventListener('input', () => { clearTimeout(memoTimer); memoTimer = setTimeout(saveMemo, 700); });
    memo.addEventListener('blur', saveMemo);
    if (memoState) { memo.value = memoState.v; memo.focus(); memo.setSelectionRange(memoState.s, memoState.e); }
    renderMore(r);
  }

  function renderMore(r) {
    const ak = L.artistKey(r.artist);
    const others = PR.records().filter((x) => x.id !== r.id && L.artistKey(x.artist) === ak)
      .sort((a, b) => (a.year || 9999) - (b.year || 9999));
    const box = $('#d-more');
    if (!others.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<h3>Mehr von ${esc(r.artist)} im Regal</h3>
      <ul class="alt-list">${others.map((o) => `<li><button data-open="${esc(o.id)}">${esc(o.album)}<small>${o.year || 'Jahr ?'}${o.edition && o.edition !== 'Studioalbum' ? ' · ' + esc(o.edition) : ''}${o.favorite ? ' · ♥' : ''}</small></button></li>`).join('')}</ul>`;
    box.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => PR.openDetail(b.dataset.open)));
  }

  /** Platte hinter eine andere einsortieren (Auswahl mit Suche) – geht auch auf dem iPhone. */
  function askMoveTo(r) {
    const others = PR.shelfOrder().filter((x) => x.id !== r.id);
    const m = PR.openModal(`
      <div class="modal-head"><h2>Einsortieren hinter …</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <p class="muted" style="margin-top:0">„${esc(r.album)}“ kommt direkt hinter die gewählte Platte (auch in deren Regalabschnitt).</p>
        <div class="alt-search"><input id="mv-q" placeholder="Interpret oder Album suchen …" autocomplete="off" autofocus></div>
        <ul class="alt-list" id="mv-list"></ul>
      </div>
      <div class="modal-foot"><button class="btn btn-ghost" data-close>Abbrechen</button></div>`, { size: 'narrow', label: 'Einsortieren' });
    const draw = () => {
      const tokens = L.tokenize(PR.$('#mv-q', m).value);
      const list = (tokens.length ? others.filter((x) => L.matchQuery(L.buildSearchIndex(x), tokens) > 0) : others).slice(0, 40);
      PR.$('#mv-list', m).innerHTML = list.map((x) => `<li><button data-after="${esc(x.id)}">${esc(x.album)}<small>${esc(x.artist)}${x.shelf ? ' · ' + esc(x.shelf) : ''}</small></button></li>`).join('') || '<li class="muted">Nichts gefunden.</li>';
      m.querySelectorAll('[data-after]').forEach((b) => (b.onclick = () => {
        const t = PR.byId(b.dataset.after);
        PR.closeModal();
        PR.moveInShelf([r.id], t.id, true);
        PR.toast(`„${r.album}“ steht jetzt hinter „${t.album}“.`);
      }));
    };
    PR.$('#mv-q', m).addEventListener('input', draw);
    draw();
  }

  function askSection(r) {
    const sections = [];
    for (const x of PR.shelfOrder()) if (x.shelf && !sections.includes(x.shelf)) sections.push(x.shelf);
    const m = PR.openModal(`
      <div class="modal-head"><h2>Regalabschnitt festlegen</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <p>Ab „${esc(r.album)}“ gehören alle folgenden Platten zu diesem Abschnitt – bis dort, wo der nächste Abschnitt beginnt.</p>
        <label class="field full"><span>Name des Abschnitts (z. B. „Fach 3“ oder „Wohnzimmer links“)</span>
          <input id="sec-name" list="sec-list" value="" autofocus autocomplete="off">
          <datalist id="sec-list">${sections.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
        </label>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" data-close>Abbrechen</button>
        <button class="btn btn-primary" id="sec-ok">Festlegen</button>
      </div>`, { size: 'narrow' });
    const go = () => {
      const name = $('#sec-name', m).value.trim();
      if (!name) { $('#sec-name', m).focus(); return; }
      const n = PR.assignSectionFrom(r.id, name);
      PR.closeModal();
      PR.toast(`${PR.plural(n, 'Platte gehört', 'Platten gehören')} jetzt zu „${name}“.`);
    };
    $('#sec-ok', m).onclick = go;
    $('#sec-name', m).addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }

  /* ================= Reinhören ================= */

  function fmtTime(ms) {
    if (!ms) return '';
    const s = Math.round(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function status(html) {
    $('#d-tracks').innerHTML = `<p class="listen-status">${html}</p>`;
  }

  const recQuery = (r) => ({ artist: r.artist, album: r.album, year: r.year, edition: r.edition });

  function needsMatch(r) {
    const a = r.apple;
    if (!a || !a.id) return true;
    if (a.manual) return false;
    return a.v !== PR.state.matchVersion; // Treffer der alten, ungenaueren Suche neu prüfen
  }

  /** Gewähltes Apple-Album speichern; Cover übernehmen, wenn keins da ist (oder auf Wunsch). */
  function applyApple(id, c, manual) {
    const rec = PR.byId(id);
    if (!rec || !c) return;
    const patch = { apple: { id: c.collectionId, url: c.url, name: `${c.artist} – ${c.album}`, v: PR.state.matchVersion, manual: !!manual } };
    const coverMissing = !rec.cover || !rec.cover.url;
    if (c.artwork && (coverMissing || manual)) patch.cover = { url: c.artwork, source: 'apple', manual: !!manual };
    PR.updateRecord(id, patch, true);
    if (patch.cover) { PR.updateCardCover(id); renderInfo(); }
  }

  async function loadListening(r, autoplay) {
    const token = ++loadToken;
    tracks = [];
    status('<span class="spinner"></span>Titelliste wird bei Apple Music gesucht …');
    try {
      let id = r.apple && r.apple.id;
      if (needsMatch(r)) {
        const found = await api.findAppleAlbum(recQuery(r));
        if (token !== loadToken) return;
        if (!found.best) {
          if (r.apple && !r.apple.manual) PR.updateRecord(r.id, { apple: null }, true);
          showAlternatives(r, found.alternatives, true);
          return;
        }
        id = found.best.collectionId;
        applyApple(r.id, found.best, false);
      }
      const data = await api.appleTracks(id);
      if (token !== loadToken) return;
      if (!data.tracks.length) { status('Für diese Platte gibt es bei Apple Music keine Titelliste.'); return; }
      const rec = PR.byId(r.id);
      if (data.collection && rec && (!rec.cover || !rec.cover.url) && data.collection.artwork) applyApple(r.id, data.collection, rec.apple && rec.apple.manual);
      renderTracks(r, data);
      if (autoplay) playTrack(tracks.findIndex((t) => t.preview));
    } catch (e) {
      if (token !== loadToken) return;
      status(esc(e.message) + ' <button class="link-btn" id="d-retry">Nochmal versuchen</button>');
      $('#d-retry').onclick = () => loadListening(PR.byId(r.id) || r, autoplay);
    }
  }

  function renderTracks(r, data) {
    tracks = data.tracks;
    PR.albumInfo.onTracks(r, data);
    const multiDisc = new Set(tracks.map((t) => t.disc)).size > 1;
    const coll = data.collection;
    const rec = PR.byId(r.id) || r;
    let html = '';
    const hasPreview = tracks.some((t) => t.preview);
    html += `<p class="listen-status small">${hasPreview ? 'Hörproben à 30 Sekunden' : 'Keine Hörproben verfügbar'}${coll ? ` · gefunden: „${esc(coll.album)}“ von ${esc(coll.artist)}${coll.year ? ' (' + coll.year + ')' : ''}` : ''}</p>`;
    html += '<ol class="tracks">';
    let lastDisc = null;
    tracks.forEach((t, i) => {
      if (multiDisc && t.disc !== lastDisc) { html += `<li class="disc-head">Seite / Platte ${t.disc}</li>`; lastDisc = t.disc; }
      html += `<li class="track" data-i="${i}">
        <button class="track-play" data-play="${i}" ${t.preview ? '' : 'disabled'} aria-label="${t.preview ? 'Hörprobe abspielen' : 'keine Hörprobe'}" title="${t.preview ? 'Hörprobe abspielen' : 'Keine Hörprobe vorhanden'}"><span data-icon="play"></span></button>
        <span class="track-no">${t.number || ''}</span>
        <span class="track-title" title="${esc(t.title)}">${esc(t.title)}</span>
        <span class="track-time">${fmtTime(t.duration)}</span>
      </li>`;
    });
    html += '</ol>';
    html += `<button class="link-btn" id="d-other">Falsches Album? Richtiges auswählen</button>`;
    $('#d-tracks').innerHTML = html;
    PR.fillIcons($('#d-tracks'));
    // Über die Liedersuche gekommen? Dann das Lied hervorheben
    if (currentSong) {
      const i = tracks.findIndex((t) => L.matchSong([t.title], currentSong));
      const row = i >= 0 && drawer.querySelector(`.track[data-i="${i}"]`);
      if (row) row.classList.add('song-hit');
    }
    $('#d-tracks').querySelectorAll('[data-play]').forEach((b) => (b.onclick = () => {
      const i = parseInt(b.dataset.play, 10);
      if (i === playingIdx && !audio.paused) pauseAudio(); else playTrack(i);
    }));
    $('#d-other').onclick = async () => {
      stopAudio();
      status('<span class="spinner"></span>Weitere Ausgaben werden gesucht …');
      try {
        const found = await api.findAppleAlbum(recQuery(rec));
        showAlternatives(rec, found.alternatives, false);
      } catch (e) { status(esc(e.message)); }
    };
  }

  function altListHtml(list) {
    return '<ul class="alt-list with-art">' + list.map((a, i) => `<li><button data-alt="${i}">
      ${a.thumb ? `<img src="${PR.imgUrl(a.thumb)}" alt="" loading="lazy">` : '<span class="alt-noart"></span>'}
      <span><strong>${esc(a.album)}</strong><small>${esc(a.artist)}${a.year ? ' · ' + a.year : ''}${a.trackCount ? ' · ' + a.trackCount + ' Titel' : ''}${a.edition ? ' · ' + esc(a.edition) : ''}</small></span>
    </button></li>`).join('') + '</ul>';
  }

  function showAlternatives(r, alternatives, notFound) {
    const box = $('#d-tracks');
    let html = notFound
      ? '<p class="listen-status">Bei Apple Music wurde diese Platte nicht sicher gefunden – lieber nichts Falsches abspielen.</p>'
      : '<p class="listen-status">Welches Album ist das richtige?</p>';
    html += `<div class="alt-search"><input id="alt-q" value="${esc(r.artist + ' ' + r.album)}" placeholder="Interpret und Album …" autocomplete="off" spellcheck="false"><button class="btn btn-soft btn-sm" id="alt-go"><span data-icon="search"></span>Suchen</button></div>`;
    html += '<div id="alt-results">';
    if (alternatives && alternatives.length) {
      html += `<p class="listen-status small">${notFound ? 'Vielleicht ist es eines davon – anklicken zum Übernehmen (auch das Cover):' : 'Anklicken zum Übernehmen (auch das Cover):'}</p>` + altListHtml(alternatives);
    } else {
      html += '<p class="listen-status small">Keine Vorschläge. Oben einen anderen Suchbegriff probieren – oder „In Apple Music öffnen“.</p>';
    }
    html += '</div>';
    box.innerHTML = html;
    PR.fillIcons(box);
    let current = alternatives || [];
    const bind = () => box.querySelectorAll('[data-alt]').forEach((b) => (b.onclick = async () => {
      const a = current[parseInt(b.dataset.alt, 10)];
      applyApple(r.id, a, true);
      status('<span class="spinner"></span>Titelliste wird geladen …');
      const token = ++loadToken;
      try {
        const data = await api.appleTracks(a.collectionId);
        if (token === loadToken) renderTracks(PR.byId(r.id) || r, data);
      } catch (e) { status(esc(e.message)); }
    }));
    bind();
    const search = async () => {
      const q = $('#alt-q').value.trim();
      if (!q) return;
      $('#alt-results').innerHTML = '<p class="listen-status"><span class="spinner"></span>Suche läuft …</p>';
      try {
        current = await api.appleSearch(q);
        $('#alt-results').innerHTML = current.length ? altListHtml(current) : '<p class="listen-status small">Nichts gefunden.</p>';
        bind();
      } catch (e) { $('#alt-results').innerHTML = `<p class="listen-status small">${esc(e.message)}</p>`; }
    };
    $('#alt-go').onclick = search;
    $('#alt-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  }

  function rowOf(i) { return drawer.querySelector(`.track[data-i="${i}"]`); }

  function playTrack(i) {
    if (i < 0 || !tracks[i] || !tracks[i].preview) return;
    clearPlaying();
    playingIdx = i;
    audio.src = tracks[i].preview;
    audio.play().catch(() => PR.toast('Die Hörprobe konnte nicht abgespielt werden.', { error: true }));
    const row = rowOf(i);
    if (row) {
      row.classList.add('playing');
      row.querySelector('.track-play').innerHTML = `<span data-icon="pause">${PR.icons.pause}</span>`;
      if (!row.querySelector('.track-progress')) row.insertAdjacentHTML('beforeend', '<div class="track-progress"><span></span></div>');
      row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function pauseAudio() {
    audio.pause();
    const row = rowOf(playingIdx);
    if (row) row.querySelector('.track-play').innerHTML = `<span data-icon="play">${PR.icons.play}</span>`;
  }

  function clearPlaying() {
    drawer.querySelectorAll('.track.playing').forEach((row) => {
      row.classList.remove('playing');
      row.querySelector('.track-play').innerHTML = `<span data-icon="play">${PR.icons.play}</span>`;
      const p = row.querySelector('.track-progress');
      if (p) p.remove();
    });
  }

  function stopAudio() {
    audio.pause();
    audio.removeAttribute('src');
    try { audio.load(); } catch {}
    clearPlaying();
    playingIdx = -1;
  }

  audio.addEventListener('timeupdate', () => {
    const row = rowOf(playingIdx);
    const bar = row && row.querySelector('.track-progress span');
    if (bar && audio.duration) bar.style.width = (audio.currentTime / audio.duration) * 100 + '%';
  });
  audio.addEventListener('play', () => {
    const row = rowOf(playingIdx);
    if (row) row.querySelector('.track-play').innerHTML = `<span data-icon="pause">${PR.icons.pause}</span>`;
  });
  audio.addEventListener('ended', () => {
    // Nächste Hörprobe automatisch
    let next = playingIdx + 1;
    while (tracks[next] && !tracks[next].preview) next++;
    if (tracks[next]) playTrack(next); else { clearPlaying(); playingIdx = -1; }
  });
})();
