/* Statistik, Interpreten-Seite, gemeinsames Bearbeiten und Strichcode-Scanner. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $, esc } = PR;

  const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);
  function countBy(list, fn) {
    const m = new Map();
    for (const r of list) { const k = fn(r); if (k === null || k === undefined || k === '') continue; m.set(k, (m.get(k) || 0) + 1); }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }

  /* ================= Statistik ================= */
  PR.openStats = function () {
    const recs = PR.records();
    const total = recs.length;
    if (!total) { PR.toast('Noch keine Platten im Regal.'); return; }
    const artists = countBy(recs, (r) => L.artistKey(r.artist));
    const artistName = new Map();
    for (const r of recs) if (!artistName.has(L.artistKey(r.artist))) artistName.set(L.artistKey(r.artist), r.artist);
    const favs = recs.filter(PR.isFav).length;
    const rated = recs.filter((r) => r.rating);
    const avg = rated.length ? (rated.reduce((s, r) => s + r.rating, 0) / rated.length) : 0;
    const withYear = recs.filter((r) => r.year).sort((a, b) => a.year - b.year);
    const oldest = withYear[0], newest = withYear[withYear.length - 1];
    const covers = recs.filter((r) => r.cover && r.cover.url).length;
    const genres = countBy(recs, (r) => r.genre);
    const styles = countBy(recs, (r) => r.style).slice(0, 10);
    const editions = countBy(recs, (r) => r.edition || 'Studioalbum');
    const decadeMap = new Map();
    for (const r of recs) { const d = L.decadeOf(r.year); if (d !== null) decadeMap.set(d, (decadeMap.get(d) || 0) + 1); }
    const decades = Array.from(decadeMap.entries()).sort((a, b) => a[0] - b[0]);
    const maxDec = Math.max(...decades.map((d) => d[1]), 1);
    const maxGenre = genres.length ? genres[0][1] : 1;
    const maxStyle = styles.length ? styles[0][1] : 1;
    const topArtists = artists.slice(0, 10);

    const hbar = (label, n, max, attrs, swatch) => `<button class="hbar" ${attrs} title="${esc(label)}: ${PR.plural(n, 'Platte', 'Platten')} (${pct(n, total)} %)">
      <span class="name">${swatch ? `<span class="swatch-mini" style="background:${swatch}"></span>` : ''}${esc(label)}</span>
      <span class="bar"><span style="width:${Math.max(2, (n / max) * 100)}%"></span></span>
      <span class="num">${n}</span></button>`;

    const m = PR.openModal(`
      <div class="modal-head"><h2>Unsere Sammlung in Zahlen</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <div class="kpis">
          <div class="kpi"><b>${total.toLocaleString('de-DE')}</b><span>Platten im Regal</span></div>
          <div class="kpi"><b>${artists.length.toLocaleString('de-DE')}</b><span>verschiedene Interpreten</span></div>
          <div class="kpi"><b>${favs}</b><span>Lieblinge</span></div>
          <div class="kpi"><b>${rated.length ? avg.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' ★' : '–'}</b><span>${rated.length ? `Ø Bewertung (${rated.length} bewertet)` : 'noch nichts bewertet'}</span></div>
        </div>
        <div class="stat-cols">
          <div class="stat-block">
            <h3>Platten pro Genre</h3>
            ${genres.map(([g, n]) => hbar(g, n, maxGenre, `data-genre="${esc(g)}"`, PR.genreColor(g))).join('')}
          </div>
          <div class="stat-block">
            <h3>Platten pro Jahrzehnt <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">(nach Erscheinungsjahr)</span></h3>
            <div class="vbars">${decades.map(([d, n]) => `<button class="vbar" data-decade="${d}" title="${L.decadeLabel(d)}: ${PR.plural(n, 'Platte', 'Platten')} (${pct(n, total)} %)"><span class="col" style="height:${Math.max(3, (n / maxDec) * 100)}%"><i>${n}</i></span>${L.decadeLabel(d)}</button>`).join('')}</div>
            <h3 style="margin-top:24px">Die meisten Platten von</h3>
            <ul class="stat-list">${topArtists.map(([k, n]) => `<li><button data-artist="${esc(artistName.get(k))}">${esc(artistName.get(k))}</button><span>${PR.plural(n, 'Platte', 'Platten')}</span></li>`).join('')}</ul>
          </div>
          <div class="stat-block">
            <h3>Häufigste Stile</h3>
            ${styles.map(([s, n]) => hbar(s, n, maxStyle, `data-style="${esc(s)}"`)).join('')}
          </div>
          <div class="stat-block">
            <h3>Dies &amp; das</h3>
            <ul class="stat-list">
              ${oldest ? `<li><span>Älteste Platte</span><span>${esc(oldest.album)} (${oldest.year})</span></li>` : ''}
              ${newest ? `<li><span>Neueste Platte</span><span>${esc(newest.album)} (${newest.year})</span></li>` : ''}
              ${editions.map(([e, n]) => `<li><span>${esc(e)}</span><span>${n} · ${pct(n, total)} %</span></li>`).join('')}
              <li><span>Mit Originalcover</span><span>${covers} von ${total}</span></li>
              <li><span>Auf der Wunschliste</span><span>${PR.wishes().length}</span></li>
            </ul>
          </div>
        </div>
        <p class="hint" style="margin-top:14px">Ein Balken oder Name lässt sich anklicken – dann zeigt das Regal genau diese Platten.</p>
      </div>
      <div class="modal-foot"><button class="btn btn-primary" data-close>Schließen</button></div>`, { size: 'stats-size', label: 'Statistik' });

    const filterTo = (fn) => { PR.closeModal(); PR.setMode('regal'); PR.resetFilters(true); fn(PR.state.filters); PR.refresh(); };
    m.querySelectorAll('[data-genre]').forEach((b) => (b.onclick = () => filterTo((f) => f.genres.add(b.dataset.genre))));
    m.querySelectorAll('[data-decade]').forEach((b) => (b.onclick = () => filterTo((f) => f.decades.add(b.dataset.decade))));
    m.querySelectorAll('[data-style]').forEach((b) => (b.onclick = () => filterTo((f) => { f.style = b.dataset.style; })));
    m.querySelectorAll('[data-artist]').forEach((b) => (b.onclick = () => PR.openArtist(b.dataset.artist)));
  };

  /* ================= Interpreten-Seite ================= */
  function miniHtml(r, extra) {
    return `<div class="mini" data-open="${esc(r.id || '')}" style="--g:${PR.genreColor(r.genre)}">
      <div class="art">${PR.artHtml(r, 300)}</div>
      <p>${esc(r.album)}</p><small>${r.year || ''}${r.edition && r.edition !== 'Studioalbum' ? ' · ' + esc(r.edition) : ''}${r.id && PR.isFav(r) ? ' · ♥' : ''}${r.rating ? ' · ' + '★'.repeat(r.rating) : ''}</small>
      ${extra || ''}
    </div>`;
  }

  PR.openArtist = function (name) {
    const ak = L.artistKey(name);
    const mine = PR.records().filter((r) => L.artistKey(r.artist) === ak).sort((a, b) => (a.year || 9999) - (b.year || 9999));
    const wishes = PR.wishes().filter((r) => L.artistKey(r.artist) === ak);
    const profile = L.artistProfile(PR.records(), name) || {};
    const display = (mine[0] || wishes[0] || {}).artist || name;
    const m = PR.openModal(`
      <div class="modal-head"><div class="artist-head"><h2>${esc(display)}</h2><span class="muted">${PR.plural(mine.length, 'Platte', 'Platten')} im Regal${profile.genre ? ' · ' + esc([profile.genre, profile.style].filter(Boolean).join(' · ')) : ''}</span></div><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        ${mine.length ? `<div class="mini-grid">${mine.map((r) => miniHtml(r)).join('')}</div>` : '<p class="muted">Noch keine Platte im Regal.</p>'}
        ${wishes.length ? `<h3 class="section-h">Auf der Wunschliste</h3><div class="mini-grid">${wishes.map((r) => miniHtml(r)).join('')}</div>` : ''}
        <h3 class="section-h">Weitere Alben bei Apple Music</h3>
        <div id="ar-more"><p class="listen-status"><span class="spinner"></span>Diskografie wird geladen …</p></div>
      </div>
      <div class="modal-foot"><button class="btn btn-primary" data-close>Schließen</button></div>`, { size: 'stats-size', label: 'Interpret' });
    const bindOpen = () => m.querySelectorAll('.mini[data-open]').forEach((el) => {
      if (!el.dataset.open) return;
      el.onclick = (e) => { if (e.target.closest('button')) return; PR.closeModal(); PR.openDetail(el.dataset.open); };
    });
    bindOpen();

    api.artistAlbums(display).then((list) => {
      const box = $('#ar-more', m);
      if (!box) return;
      const owned = PR.all();
      const missing = list.filter((c) => !L.findDuplicates(owned, c.artist, c.album).length);
      if (!missing.length) {
        box.innerHTML = `<p class="muted">${list.length ? 'Alle Studioalben, die Apple Music kennt, sind schon da oder auf der Wunschliste.' : 'Bei Apple Music wurden keine weiteren Alben gefunden.'}</p>`;
        return;
      }
      box.innerHTML = '<p class="hint" style="margin:0 0 4px">Diese Alben fehlen noch im Regal:</p><div class="mini-grid">' + missing.map((c, i) => miniHtml(
        { album: c.album, artist: c.artist, year: c.year, genre: profile.genre, cover: c.artwork ? { url: c.artwork, source: 'apple' } : null },
        `<button class="btn btn-soft btn-sm wish-btn" data-wish="${i}"><span data-icon="gift"></span>Wünschen</button>`
      )).join('') + '</div>';
      PR.fillIcons(box);
      box.querySelectorAll('[data-wish]').forEach((b) => (b.onclick = () => {
        const c = missing[parseInt(b.dataset.wish, 10)];
        PR.addRecord({
          wish: true, artist: display, album: c.album, year: c.year, genre: profile.genre || '', style: profile.style || '',
          edition: 'Studioalbum', cover: c.artwork ? { url: c.artwork, source: 'apple' } : undefined,
          apple: { id: c.collectionId, url: c.url, name: `${c.artist} – ${c.album}`, v: PR.state.matchVersion, manual: true }
        });
        b.disabled = true;
        b.innerHTML = '✓ Gewünscht';
        PR.toast(`„${c.album}“ steht auf der Wunschliste.`);
      }));
    }).catch((e) => { const box = $('#ar-more', m); if (box) box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
  };

  /* ================= Gemeinsam bearbeiten ================= */
  PR.openBulkEdit = function (ids) {
    if (!ids.length) return;
    const recs = ids.map(PR.byId).filter(Boolean);
    const all = PR.records();
    const uniq = (f) => Array.from(new Set(all.map(f).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de'));
    const common = (f) => { const v = recs.map(f); return v.every((x) => x === v[0]) ? v[0] : ''; };
    const anyWish = recs.some((r) => r.wish);
    const rows = [
      ['genre', 'Genre', `<input type="text" data-f="genre" list="bk-genres" value="${esc(common((r) => r.genre) || '')}"><datalist id="bk-genres">${uniq((r) => r.genre).map((g) => `<option value="${esc(g)}">`).join('')}</datalist>`],
      ['style', 'Stil', `<input type="text" data-f="style" list="bk-styles" value="${esc(common((r) => r.style) || '')}"><datalist id="bk-styles">${uniq((r) => r.style).map((g) => `<option value="${esc(g)}">`).join('')}</datalist>`],
      ['edition', 'Art der Ausgabe', `<select data-f="edition">${L.EDITIONS.map((e) => `<option${e === common((r) => r.edition || 'Studioalbum') ? ' selected' : ''}>${e}</option>`).join('')}</select>`],
      ...(anyWish ? [] : [['shelf', 'Regalabschnitt', `<input type="text" data-f="shelf" list="bk-shelves" value="${esc(common((r) => r.shelf) || '')}"><datalist id="bk-shelves">${uniq((r) => r.shelf).map((g) => `<option value="${esc(g)}">`).join('')}</datalist>`]]),
      ...(anyWish ? [] : [['status', 'Status', '<select data-f="status"><option>Erfasst</option><option>Prüfen</option></select>']]),
      ['favorite', 'Liebling', '<select data-f="favorite"><option value="1">ja</option><option value="0">nein</option></select>'],
      ['rating', 'Bewertung', `<select data-f="rating">${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}">${n ? '★'.repeat(n) : 'keine'}</option>`).join('')}</select>`]
    ];
    const m = PR.openModal(`
      <div class="modal-head"><h2>${PR.plural(recs.length, 'Platte', 'Platten')} gemeinsam bearbeiten</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <p class="muted" style="margin-top:0">Nur die angehakten Angaben werden bei allen ausgewählten Platten geändert.</p>
        ${rows.map(([k, label, ctl]) => `<div class="bulk-row off" data-row="${k}"><input type="checkbox" data-on="${k}" aria-label="${esc(label)} ändern"><span>${esc(label)}</span>${ctl}</div>`).join('')}
      </div>
      <div class="modal-foot"><button class="btn btn-ghost" data-close>Abbrechen</button><button class="btn btn-primary" id="bk-ok" disabled>Übernehmen</button></div>`, { size: 'narrow', label: 'Gemeinsam bearbeiten' });
    const update = () => {
      m.querySelectorAll('.bulk-row').forEach((row) => row.classList.toggle('off', !row.querySelector('[data-on]').checked));
      $('#bk-ok', m).disabled = !m.querySelector('[data-on]:checked');
    };
    m.querySelectorAll('[data-on]').forEach((c) => c.addEventListener('change', update));
    m.querySelectorAll('[data-f]').forEach((el) => {
      const on = () => { m.querySelector(`[data-on="${el.dataset.f}"]`).checked = true; update(); };
      el.addEventListener('input', on);
      el.addEventListener('change', on);
    });
    $('#bk-ok', m).onclick = () => {
      const patch = {};
      m.querySelectorAll('[data-on]:checked').forEach((c) => {
        const k = c.dataset.on;
        const v = m.querySelector(`[data-f="${k}"]`).value;
        if (k === 'favorite') patch.favorite = v === '1';
        else if (k === 'rating') patch.rating = parseInt(v, 10) || 0;
        else patch[k] = v.trim();
      });
      const n = PR.bulkUpdate(ids, patch);
      PR.closeModal();
      PR.toast(`${PR.plural(n, 'Platte', 'Platten')} geändert.`);
    };
  };

  /* ================= Strichcode-Scanner ================= */
  let scanStop = null;
  PR.openScanner = async function (asWish) {
    const m = PR.openModal(`
      <div class="modal-head"><h2>Strichcode scannen</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <div class="scanner"><video id="sc-video" playsinline muted></video><div class="frame"></div><p class="scan-msg" id="sc-msg">Kamera wird gestartet …</p></div>
        ${api.platform === 'web' ? '<label class="btn btn-soft lk-file sc-photo"><span data-icon="camera"></span>Lieber ein Foto machen<input type="file" accept="image/*" capture="environment" id="sc-photo" hidden></label>' : ''}
        <p class="muted small" style="margin:0 0 8px">Der Strichcode ist meist hinten unten auf der Hülle. Etwa 20 cm Abstand halten, bis er scharf ist. Klappt es nicht, die Zahl darunter eintippen:</p>
        <div class="manual-code"><input id="sc-code" inputmode="numeric" placeholder="z. B. 0602537340355" autocomplete="off"><button class="btn btn-soft btn-sm" id="sc-go">Suchen</button></div>
        <p class="listen-status" id="sc-status" hidden></p>
      </div>
      <div class="modal-foot"><button class="btn btn-ghost" data-close>Abbrechen</button><button class="btn btn-soft" id="sc-manual">Ohne Strichcode eintragen</button></div>`,
    { size: 'narrow', label: 'Strichcode scannen', onClose: () => stopCamera() });

    let busy = false;
    const lookup = async (code) => {
      if (busy) return;
      busy = true;
      stopCamera();
      const st = $('#sc-status', m);
      st.hidden = false;
      st.innerHTML = `<span class="spinner"></span>Platte zu ${esc(code)} wird gesucht …`;
      try {
        const hit = await api.barcodeLookup(code, PR.getSetting('discogsToken'));
        // Fenster inzwischen geschlossen? Dann nicht ungefragt das Formular öffnen
        if (!PR.modalOpen() || !$('#sc-code', m)) return;
        if (!hit) {
          st.innerHTML = 'Zu diesem Strichcode wurde leider nichts gefunden. Einfach Album und Interpret selbst eintragen.';
          busy = false;
          return;
        }
        PR.closeModal();
        PR.openForm(null, Object.assign({ wish: !!asWish, notes: hit.formats && hit.formats.length ? hit.formats.join(', ') : '' }, hit));
      } catch (e) {
        st.textContent = e.message;
        busy = false;
      }
    };
    $('#sc-go', m).onclick = () => lookup($('#sc-code', m).value);
    $('#sc-code', m).addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup($('#sc-code', m).value); });
    $('#sc-manual', m).onclick = () => { PR.closeModal(); PR.openForm(null, { wish: !!asWish }); };

    const msg = (t) => { const el = $('#sc-msg', m); if (el) el.textContent = t; };
    const loading = PR.loadScript((api.platform === 'web' ? '' : '../') + 'shared/barcode.js').then(() => true, () => false);
    if ($('#sc-photo', m)) $('#sc-photo', m).onchange = async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      msg('Foto wird gelesen …');
      const code = (await loading) ? await PR.barcodeFromPhoto(file).catch(() => null) : null;
      if (!$('#sc-code', m)) return;
      if (code) { found(code); return; }
      msg('Auf dem Foto war kein Strichcode zu lesen.');
    };
    const found = (code) => {
      const c = window.VinylLogic.barcodeForms(code)[0];
      $('#sc-code', m).value = c;
      msg('Erkannt: ' + c);
      lookup(c);
    };
    try {
      const ok = await api.cameraAccess();
      if (!ok) throw new Error('denied');
      const stream = await PR.openCamera(true);
      if (!document.body.contains(m) || !$('#sc-video', m)) { stream.getTracks().forEach((t) => t.stop()); return; }
      scanStop = () => { stream.getTracks().forEach((t) => t.stop()); scanStop = null; };
      const ready = await loading;
      if (!scanStop || !$('#sc-video', m)) { stream.getTracks().forEach((t) => t.stop()); return; }
      if (!ready) { stopCamera(); msg('Der Strichcode-Leser konnte nicht geladen werden. Die Zahl lässt sich unten eintippen.'); return; }
      msg('Strichcode in den Rahmen halten …');
      const look = PR.barcodeReader(), t0 = Date.now();
      let hinted = false;
      const stop = PR.watchCamera(stream, $('#sc-video', m), (video) => {
        const code = busy ? null : look(video);
        if (code) { found(code); return; }
        if (!hinted && !busy && Date.now() - t0 > 9000) { hinted = true; msg('Noch nichts erkannt: etwas weiter weg halten und Licht anmachen.'); }
      });
      scanStop = () => { stop(); scanStop = null; };
    } catch (e) {
      msg(/denied|NotAllowed|Permission/i.test(String(e && (e.name || e.message))) ? 'Kein Zugriff auf die Kamera – bitte in den Systemeinstellungen erlauben.' : 'Keine Kamera gefunden. Die Zahl lässt sich unten eintippen.');
    }
  };

  function stopCamera() { if (scanStop) scanStop(); }
})();
