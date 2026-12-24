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
  PR.currentDetail = () => currentId;
  let loadToken = 0;
  let tracks = [];
  let playingIdx = -1;
  let currentSong = null;

  PR.drawerOpen = () => drawer.classList.contains('open');

  let closeTimer = 0, enterTimer = 0;
  const STANDALONE = !!(window.navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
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
    clearTimeout(closeTimer);
    backdrop.classList.remove('closing');
    const wasOpen = drawer.classList.contains('open');
    backdrop.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    // Im Safari-Tab: Zurück-Wischen des Browsers schließt die Platte. Als App auf dem Home-Bildschirm NICHT –
    // dort zeigt iOS sonst beim Wischen alte Standbilder; das Zurück-Wischen übernimmt die App selbst (siehe unten).
    if (api.platform === 'web' && !STANDALONE && !(history.state && history.state.pr === 'detail')) history.pushState({ pr: 'detail' }, '');
    // Hülle, Titel und Abschnitte kommen beim Öffnen leicht nacheinander herein
    clearTimeout(enterTimer);
    drawer.classList.toggle('entering', !wasOpen);
    if (!wasOpen) enterTimer = setTimeout(() => drawer.classList.remove('entering'), 900);
    requestAnimationFrame(() => drawer.classList.add('open'));
    drawer.querySelector('.drawer-scroll').scrollTop = 0;
    loadListening(r, opts.autoplay);
    PR.albumInfo.open(r, currentSong);
  };

  PR.closeDetail = function (fromHistory) {
    if (!fromHistory && api.platform === 'web' && history.state && history.state.pr === 'detail') history.back();
    stopAudio();
    drawer.classList.remove('open', 'entering');
    drawer.setAttribute('aria-hidden', 'true');
    // Hintergrund blendet mit der Schublade aus statt schlagartig zu verschwinden
    backdrop.classList.add('closing');
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { backdrop.hidden = true; backdrop.classList.remove('closing'); }, 260);
    currentId = null;
    loadToken++;
    PR.albumInfo.close();
  };
  backdrop.addEventListener('click', () => PR.closeDetail());

  // iPhone: vom linken Rand nach rechts wischen schließt die Platte – wie „Zurück“ in iPhone-Apps
  const EDGE = 44;
  let sx = 0, sy = 0, dx = 0, st = 0, edge = false, dragging = false;
  drawer.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || window.innerWidth > 760 || !PR.drawerOpen()) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; st = Date.now();
    edge = sx <= EDGE;
    dragging = false;
  }, { passive: true });
  drawer.addEventListener('touchmove', (e) => {
    if (!edge) return;
    const x = e.touches[0].clientX, y = e.touches[0].clientY;
    dx = Math.max(0, x - sx);
    if (!dragging) {
      if (Math.abs(y - sy) > 14 && Math.abs(y - sy) > dx) { edge = false; return; }   // doch senkrecht gescrollt
      if (dx < 8) return;
      dragging = true;
      drawer.style.transition = 'none';
      backdrop.style.transition = 'none';
    }
    e.preventDefault();
    drawer.style.transform = `translateX(${dx}px)`;
    backdrop.style.opacity = String(Math.max(0, 1 - dx / window.innerWidth));
  }, { passive: false });
  const endSwipe = () => {
    if (!edge) return;
    edge = false;
    if (!dragging) return;
    dragging = false;
    const fast = dx / Math.max(1, Date.now() - st) > 0.5;
    drawer.style.transition = 'transform .22s ease-out';
    backdrop.style.transition = 'opacity .22s ease-out';
    if (dx > window.innerWidth * 0.33 || (fast && dx > 40)) {
      drawer.style.transform = 'translateX(100%)';
      backdrop.style.opacity = '0';
      setTimeout(() => { PR.closeDetail(); backdrop.hidden = true; backdrop.classList.remove('closing'); drawer.style.transform = ''; drawer.style.transition = ''; backdrop.style.opacity = ''; backdrop.style.transition = ''; }, 220);
    } else {
      drawer.style.transform = '';
      backdrop.style.opacity = '';
      setTimeout(() => { drawer.style.transition = ''; backdrop.style.transition = ''; }, 230);
    }
  };
  drawer.addEventListener('touchend', endSwipe);
  drawer.addEventListener('touchcancel', endSwipe);

  // Browser-/Wisch-Zurück (z. B. in Safari) schließt die Platte statt die Seite zu verlassen
  window.addEventListener('popstate', () => { if (PR.drawerOpen()) PR.closeDetail(true); });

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

  /**
   * Kleines Abbild des echten Regals: weißer, hochkanter Schrank mit den Reihen als Fächer übereinander,
   * die Platten als Rücken – die gesuchte leuchtet an ihrer Stelle.
   */
  PR.shelfMapHtml = function (spot) {
    const rows = spot.rows.map((row, i) => {
      const here = i === spot.rowIdx;
      const mark = here ? `<span class="sm-mark" style="left:${(spot.frac * 100).toFixed(1)}%"></span>` : '';
      return `<div class="sm-fach${here ? ' here' : ''}"><span class="sm-spines"></span>${mark}</div>`;
    }).join('');
    return `<div class="shelf-map" aria-hidden="true" style="--rows:${spot.rows.length};--high:${Math.min(8, spot.rows.length + 1)}">${rows}</div>`;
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
    const prevTools = $('#d-info .shelf-tools');
    const toolsOpen = !!(prevTools && prevTools.open && prevTools.dataset.id === r.id);
    const spot = r.wish ? null : PR.shelfSpot(r);
    const shelfMap = spot ? PR.shelfMapHtml(spot) : '';
    let spotText = '', nearText = '';
    if (spot) {
      const rowName = spot.row.name;
      spotText = rowName
        ? `<strong>${esc(rowName)}</strong> – die <strong>${spot.pos}.</strong> Platte von links (von ${spot.count}), ${spot.where}`
        : `Platz <strong>${spot.index + 1}</strong> von ${spot.total}, ${spot.where}`;
      const parts = [];
      parts.push(before && spot.pos > 1 ? `links daneben ${neighbour(before)}` : 'ganz am Anfang der Reihe');
      parts.push(after && spot.pos < spot.count ? `rechts daneben ${neighbour(after)}` : 'ganz am Ende der Reihe');
      nearText = parts.join(' · ');
      nearText = nearText.charAt(0).toUpperCase() + nearText.slice(1);
    }

    $('#d-info').innerHTML = `
      <div class="d-topbar">
        <button class="d-back" id="d-back" aria-label="Zurück zur Übersicht"><span aria-hidden="true">‹</span> Zurück</button>
        <button class="d-favbtn ${PR.isFav(r) ? 'on' : ''}" id="d-fav2" aria-pressed="${PR.isFav(r)}">${PR.isFav(r) ? PR.icons.heartFill : PR.icons.heart}<span>${PR.isFav(r) ? 'Liebling' : 'Als Liebling'}</span></button>
      </div>
      <div class="sleeve" style="--g:${color}">
        <div class="sleeve-top">
          <span class="sleeve-year">${r.year || 'Jahr unbekannt'}</span>
          <div style="display:flex;gap:8px">
            <button class="icon-round labeled ${PR.isFav(r) ? 'fav' : ''}" id="d-fav" title="${PR.isFav(r) ? 'Kein Liebling mehr' : 'Als Liebling markieren'}" aria-pressed="${PR.isFav(r)}">${PR.isFav(r) ? PR.icons.heartFill : PR.icons.heart}<span>${PR.isFav(r) ? 'Liebling' : 'Als Liebling'}</span></button>
            <button class="icon-round labeled" id="d-close" title="Schließen">${PR.icons.close}<span>Schließen</span></button>
          </div>
        </div>
        <div class="sleeve-main">
          <div class="sleeve-wrap"><span class="sleeve-disc" aria-hidden="true" style="${PR.vinylVars(r)}${PR.labelVars(r)}"><i></i></span><div class="art sleeve-art">${PR.artHtml(r)}</div></div>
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
      <div class="section shelf-section"${r.wish ? ' hidden' : ''}>
        <h3>Wo steht sie im Regal?</h3>
        <div class="shelf-box">
          ${shelfMap}
          <div class="spot-text">
          <p class="spot-main">${spotText}</p>
          <p class="spot-near">${nearText}</p>
          <details class="shelf-tools" data-id="${esc(r.id)}"${toolsOpen ? ' open' : ''}>
            <summary>Im Regal umstellen …</summary>
            <div class="shelf-move">
              <button class="btn btn-soft btn-sm" id="d-move-prev" ${before ? '' : 'disabled'} title="Mit der Platte davor tauschen">◀ Eins nach links</button>
              <button class="btn btn-soft btn-sm" id="d-move-next" ${after ? '' : 'disabled'} title="Mit der Platte danach tauschen">Eins nach rechts ▶</button>
              <button class="btn btn-ghost btn-sm" id="d-move-to">Einsortieren hinter …</button>
            </div>
            <button class="link-btn" id="d-section">${r.shelf ? 'Hier beginnt eine neue Reihe …' : 'Hier beginnt eine Regalreihe …'}</button>
          </details>
          </div>
        </div>
      </div>
      <div class="section">
        <h3>${r.wish ? 'Gewünschte Ausgabe' : 'Eure Ausgabe'}</h3>
        <div class="pressing-box">
          <span class="vinyl-preview vinyl-mini" style="--g:${color};${PR.vinylVars(r)}${PR.labelVars(r)}" aria-hidden="true"><i></i></span>
          <div class="pressing-text">
            <p><strong>Platte: ${esc(PR.vinylLabel(r.vinyl))}</strong>${r.vinyl && r.vinyl.source === 'vermutet' ? ' <span class="muted">(vermutlich)</span>' : ''}</p>
            <p class="muted">${r.pressing ? esc([r.pressing.year, r.pressing.country, r.pressing.formats, r.pressing.note].filter(Boolean).join(' · ')) : r.notes ? esc(r.notes) : r.cover && r.cover.source === 'photo' ? 'Cover: eigenes Foto' : 'Standard-Cover'}</p>
            <div class="btn-row" style="margin-top:8px">
              <button class="btn btn-soft btn-sm" id="d-look"><span data-icon="camera"></span>Anderes Cover / Ausgabe</button>
              <button class="btn btn-ghost btn-sm" id="d-color">Farbe der Platte</button>
            </div>
          </div>
        </div>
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
      </div>`;
    PR.fillIcons($('#d-info'));
    if (!PR.labelHex(r)) PR.loadLabel(r).then((h) => { if (h && currentId === r.id) document.querySelectorAll('#d-info .sleeve-disc, #d-info .vinyl-mini').forEach((el) => el.style.setProperty('--lab', h)); });
    $('#d-close').onclick = () => PR.closeDetail();
    $('#d-look').onclick = () => PR.openLook(r.id, 'cover');
    $('#d-color').onclick = () => PR.openLook(r.id, 'color');
    $('#d-back').onclick = () => PR.closeDetail();
    $('#d-fav2').onclick = () => $('#d-fav').click();
    $('#d-fav').onclick = () => {
      const fav = PR.toggleFavorite(r.id);
      if (fav) ['#d-fav', '#d-fav2'].forEach((s) => { const b = $(s); if (b) b.classList.add('pop'); });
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
      <div class="modal-head"><h2>Neue Regalreihe beginnen</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <p>Ab „${esc(r.album)}“ gehören alle folgenden Platten zu dieser Reihe – bis dort, wo die nächste Reihe beginnt.</p>
        <label class="field full"><span>Name der Reihe (z. B. „Reihe 4 · Boden“ oder „Wohnzimmer links“)</span>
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

  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
  let resume = null;          // { idx, time } nach einer Pause
  let internalPause = false;

  function setMediaSession(i) {
    if (!ms) return;
    try {
      const r = PR.byId(currentId), t = tracks[i];
      const art = r && r.cover && r.cover.url ? [{ src: r.cover.url, sizes: '600x600', type: 'image/jpeg' }] : [];
      ms.metadata = new window.MediaMetadata({ title: t.title, artist: t.artist || (r ? r.artist : ''), album: r ? r.album : '', artwork: art });
      ms.playbackState = 'playing';
      ms.setActionHandler('pause', () => pauseAudio());
      ms.setActionHandler('play', () => playTrack(resume ? resume.idx : i));
      ms.setActionHandler('stop', () => stopAudio());
      ms.setActionHandler('nexttrack', () => step(1));
      ms.setActionHandler('previoustrack', () => step(-1));
    } catch {}
  }

  function clearMediaSession() {
    if (!ms) return;
    try {
      ms.metadata = null;
      ms.playbackState = 'none';
      ['play', 'pause', 'stop', 'nexttrack', 'previoustrack'].forEach((a) => { try { ms.setActionHandler(a, null); } catch {} });
    } catch {}
  }

  /** Ton ganz abschalten – dann verschwindet auch die Anzeige auf dem Sperrbildschirm. */
  function unloadAudio() {
    internalPause = true;
    audio.pause();
    audio.removeAttribute('src');
    try { audio.load(); } catch {}
    internalPause = false;
    playingIdx = -1;
    clearMediaSession();
  }

  function step(dir) {
    const from = playingIdx >= 0 ? playingIdx : resume ? resume.idx : -1;
    let i = from + dir;
    while (tracks[i] && !tracks[i].preview) i += dir;
    if (tracks[i]) { resume = null; playTrack(i); }
  }

  function playTrack(i) {
    if (i < 0 || !tracks[i] || !tracks[i].preview) return;
    const startAt = resume && resume.idx === i ? resume.time : 0;
    resume = null;
    clearPlaying();
    playingIdx = i;
    audio.src = tracks[i].preview;
    if (startAt) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = startAt; } catch {} }, { once: true });
    audio.play().catch(() => PR.toast('Die Hörprobe konnte nicht abgespielt werden.', { error: true }));
    setMediaSession(i);
    const row = rowOf(i);
    if (row) {
      row.classList.add('playing');
      row.querySelector('.track-play').innerHTML = `<span data-icon="pause">${PR.icons.pause}</span>`;
      if (!row.querySelector('.track-progress')) row.insertAdjacentHTML('beforeend', '<div class="track-progress"><span></span></div>');
      row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function pauseAudio() {
    if (playingIdx < 0) return;
    const idx = playingIdx;
    resume = { idx, time: audio.currentTime || 0 };
    unloadAudio();
    const row = rowOf(idx);
    if (row) {
      row.classList.remove('playing');
      row.classList.add('paused');
      row.querySelector('.track-play').innerHTML = `<span data-icon="play">${PR.icons.play}</span>`;
    }
  }

  function clearPlaying() {
    drawer.querySelectorAll('.track.playing, .track.paused').forEach((row) => {
      row.classList.remove('playing', 'paused');
      row.querySelector('.track-play').innerHTML = `<span data-icon="play">${PR.icons.play}</span>`;
      const p = row.querySelector('.track-progress');
      if (p) p.remove();
    });
  }

  function stopAudio() {
    resume = null;
    unloadAudio();
    clearPlaying();
  }

  audio.addEventListener('timeupdate', () => {
    const row = rowOf(playingIdx);
    const bar = row && row.querySelector('.track-progress span');
    if (bar && audio.duration) bar.style.width = (audio.currentTime / audio.duration) * 100 + '%';
  });
  // Schallplatte in der Detailansicht dreht sich, solange eine Hörprobe läuft
  audio.addEventListener('playing', () => drawer.classList.add('spinning'));
  ['pause', 'ended', 'emptied', 'error'].forEach((ev) => audio.addEventListener(ev, () => drawer.classList.remove('spinning')));
  audio.addEventListener('play', () => {
    const row = rowOf(playingIdx);
    if (row) row.querySelector('.track-play').innerHTML = `<span data-icon="pause">${PR.icons.pause}</span>`;
    if (ms) try { ms.playbackState = 'playing'; } catch {}
  });
  // Pause von außen (Sperrbildschirm, Kopfhörer, Kontrollzentrum): ebenfalls ganz abschalten
  audio.addEventListener('pause', () => {
    if (internalPause || audio.ended || !audio.getAttribute('src')) return;
    pauseAudio();
  });
  audio.addEventListener('ended', () => {
    // Nächste Hörprobe automatisch
    let next = playingIdx + 1;
    while (tracks[next] && !tracks[next].preview) next++;
    if (tracks[next]) playTrack(next); else stopAudio();
  });
})();
