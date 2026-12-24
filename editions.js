/* „Cover und Platte“: passende Ausgabe mit ihrem Cover wählen, eigenes Foto, Farbe der Schallplatte. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $, esc } = PR;

  const colorOf = (id) => L.VINYL_COLORS.find((c) => c.id === id) || L.VINYL_COLORS[0];
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function shade([r, g, b], f) { return [r, g, b].map((x) => Math.round(f < 0 ? x * (1 + f) : x + (255 - x) * f)); }

  /** CSS-Variablen für die Schallplatte (Rillen, Durchsichtigkeit, Muster). Leer = klassisch schwarz. */
  PR.vinylVars = function (r) {
    const v = r && r.vinyl;
    if (!v || !v.color || (v.color === 'black' && !v.pattern)) return '';
    const base = hexToRgb(colorOf(v.color).hex);
    const a = v.translucent ? 0.78 : 1;
    const c1 = shade(base, -0.28), c2 = base;
    const rgba = (c) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
    let pat = '';
    // Mehrfarbig: weiche Flecken in den übrigen Farben
    if (v.more && v.more.length) {
      const spots = ['22% 24%', '76% 30%', '66% 78%', '26% 74%', '88% 58%', '48% 10%'];
      pat = spots.map((p, i) => { const c = hexToRgb(colorOf(v.more[i % v.more.length]).hex); return `radial-gradient(circle at ${p}, rgba(${c[0]},${c[1]},${c[2]},${a}) 0 ${11 + (i % 3) * 3}%, transparent ${22 + (i % 3) * 3}%)`; }).join(', ');
    } else if (v.pattern === 'marbled') pat = 'conic-gradient(from 20deg, rgba(255,255,255,0.32), transparent 12%, rgba(0,0,0,0.28) 26%, transparent 38%, rgba(255,255,255,0.22) 52%, transparent 64%, rgba(0,0,0,0.22) 78%, transparent 90%, rgba(255,255,255,0.3))';
    if (v.pattern === 'splatter' && !(v.more && v.more.length)) pat = ['18% 26%', '72% 22%', '64% 74%', '24% 70%', '84% 52%', '40% 86%', '14% 48%', '52% 12%'].map((p, i) => `radial-gradient(circle at ${p}, rgba(${i % 2 ? '20,20,20' : '255,255,255'},0.85) 0 ${1.4 + (i % 3)}%, transparent ${1.9 + (i % 3)}%)`).join(', ');
    return `--v1:${rgba(c1)};--v2:${rgba(c2)};${pat ? `--vpat:${pat};` : ''}`;
  };
  PR.vinylLabel = function (v) {
    if (!v || !v.color) return 'Schwarz';
    const parts = [[v.color].concat(v.more || []).map((c) => colorOf(c).name).join('/')];
    if (v.translucent && v.color !== 'clear') parts.push('durchsichtig');
    if (v.pattern === 'marbled') parts.push('marmoriert');
    if (v.pattern === 'splatter') parts.push('gesprenkelt');
    return parts.join(', ');
  };

  /** Eigenes Foto auf 520 Pixel verkleinern (reist verschlüsselt mit der Sammlung, daher klein halten). */
  function shrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const c = document.createElement('canvas');
        c.width = c.height = Math.min(520, side);
        // Quadratisch aus der Mitte
        c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Das Bild konnte nicht gelesen werden.')); };
      img.src = url;
    });
  }

  const query = (r) => ({ artist: r.artist, album: r.album, year: r.year, edition: r.edition, mbid: (r.cover && r.cover.mbid) || (r.facts && r.facts.mbid) || undefined });

  /** Fenster „Cover und Platte“. tab: 'cover' | 'color'. */
  PR.openLook = function (id, tab) {
    const r0 = PR.byId(id);
    if (!r0) return;
    const m = PR.openModal(`
      <div class="modal-head"><h2>Cover und Platte</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <div class="seg look-tabs" role="tablist"><button role="tab" data-lt="cover">Cover und Ausgabe</button><button role="tab" data-lt="color">Farbe der Platte</button></div>
        <div id="lk-panel"></div>
      </div>
      <div class="modal-foot"><button class="btn btn-primary" data-close>Fertig</button></div>`, { size: 'wide', label: 'Cover und Platte' });
    const show = (t) => {
      m.querySelectorAll('[data-lt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lt === t)));
      if (t === 'color') renderColor(m, id); else renderCover(m, id);
    };
    m.querySelectorAll('[data-lt]').forEach((b) => (b.onclick = () => show(b.dataset.lt)));
    show(tab || 'cover');
  };

  /* ---------- Cover und Ausgabe ---------- */
  let editionsCache = new Map();
  async function renderCover(m, id) {
    const r = PR.byId(id);
    const panel = $('#lk-panel', m);
    const custom = r.cover && r.cover.source === 'photo';
    panel.innerHTML = `
      <p class="hint" style="margin:12px 0">Welche Ausgabe steht bei euch im Regal? Anklicken übernimmt das Cover${'' } und – wenn bekannt – die Farbe der Platte. Vinyl-Ausgaben stehen vorne.</p>
      <div id="lk-editions"><p class="listen-status"><span class="spinner"></span>Ausgaben werden gesucht …</p></div>
      <h3 class="section-h">Eigenes Foto</h3>
      <p class="hint" style="margin:4px 0 10px">Ein Foto der eigenen Hülle – zum Beispiel bei einer besonderen Ausgabe, die es sonst nirgends gibt.</p>
      <div class="btn-row">
        <label class="btn btn-soft btn-sm lk-file"><span data-icon="camera"></span>Foto auswählen …<input type="file" accept="image/*" id="lk-photo" hidden></label>
        ${custom || (r.cover && r.cover.chosen) ? '<button class="btn btn-ghost btn-sm" id="lk-reset">Wieder das Standard-Cover verwenden</button>' : ''}
      </div>`;
    PR.fillIcons(panel);
    $('#lk-photo', panel).onchange = async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const url = await shrinkPhoto(f);
        PR.updateRecord(id, { cover: { url, source: 'photo', chosen: true } });
        PR.toast('Eigenes Foto übernommen.');
        renderCover(m, id);
      } catch (err) { PR.toast(err.message, { error: true }); }
    };
    const reset = $('#lk-reset', panel);
    if (reset) reset.onclick = () => {
      const keep = PR.byId(id);
      PR.updateRecord(id, { cover: undefined, pressing: undefined });
      delete keep.cover; delete keep.pressing;
      PR.refresh();
      if (PR.startCoverSearch) PR.startCoverSearch();
      PR.toast('Das Standard-Cover wird wieder gesucht.');
      renderCover(m, id);
    };
    const box = $('#lk-editions', panel);
    let data = editionsCache.get(id);
    if (!data) {
      data = { eds: null, apple: null, dg: null, error: null };
      editionsCache.set(id, data);
      // Neu zeichnen, solange das Fenster mit dem Reiter „Cover“ noch offen ist
      const again = () => { if (document.body.contains(m) && m.querySelector('[data-lt="cover"][aria-pressed="true"]')) renderCover(m, id); };
      api.findAppleAlbum(query(r)).then((a) => { data.apple = ((a && a.alternatives) || []).filter((x) => x.artwork); }, () => { data.apple = []; }).then(again);
      const token = PR.getSetting('discogsToken');
      (token ? api.discogsEditions(query(r), token) : Promise.resolve([])).then((l) => { data.dg = l.filter((e) => !e.unofficial).slice(0, 40); }, () => { data.dg = []; }).then(again);
      api.albumEditions(query(r)).then((e) => { data.eds = e; }, (err) => { data.eds = { group: null, editions: [] }; data.error = err.message; }).then(again);
    }
    if (!document.body.contains(box)) return;
    if (!data.eds && !data.apple && !(data.dg && data.dg.length)) return; // beides noch unterwegs – Hinweis „wird gesucht“ steht schon da
    const pending = !data.eds || !data.dg ? '<p class="listen-status"><span class="spinner"></span>Weitere Ausgaben werden in der Musikdatenbank gesucht …</p>' : '';
    data = { eds: { group: data.eds && data.eds.group, editions: (data.dg || []).concat((data.eds && data.eds.editions) || []) }, apple: data.apple || [], error: data.error, pending };
    const cur = PR.byId(id) || r;
    const curUrl = cur.cover && cur.cover.url;
    const cards = [];
    for (const e of data.eds.editions) {
      cards.push(`<button class="ed-item${curUrl === e.url ? ' on' : ''}" data-ed="${esc(e.id)}">
        <span class="ed-art">${e.thumb ? `<img src="${esc(PR.coverThumb(e.thumb))}" data-orig="${esc(PR.imgUrl(e.thumb))}" alt="" loading="lazy">` : ''}</span>
        <strong>${esc([e.year, e.country].filter(Boolean).join(' · ') || 'Ausgabe')}</strong>
        <small>${esc(e.formats || '')}</small>
        ${e.color ? `<small class="ed-color"><span class="vinyl-dot" style="${PR.vinylVars({ vinyl: e.color })}"></span>${esc(PR.vinylLabel(e.color))}</small>` : ''}
        ${e.note ? `<small class="muted">${esc(e.note)}</small>` : ''}
        ${e.source === 'discogs' ? `<small class="muted">${e.have.toLocaleString('de-DE')} Besitzer bei Discogs</small>` : ''}
      </button>`);
    }
    for (const [i, a] of data.apple.entries()) {
      cards.push(`<button class="ed-item${curUrl === a.artwork ? ' on' : ''}" data-ap="${i}">
        <span class="ed-art"><img src="${esc(PR.imgUrl(a.thumb || a.artwork))}" alt="" loading="lazy"></span>
        <strong>${esc(a.album)}</strong><small>Apple Music${a.year ? ' · ' + a.year : ''}</small>
      </button>`);
    }
    box.innerHTML = (cards.length ? `<div class="ed-grid">${cards.join('')}</div>` : data.pending ? '' : '<p class="listen-status">Zu diesem Album sind keine weiteren Ausgaben mit Cover bekannt. Ein eigenes Foto geht immer.</p>') + data.pending + (data.error && !cards.length ? `<p class="hint">${esc(data.error)}</p>` : '');
    box.querySelectorAll('img').forEach((img) => img.addEventListener('error', () => { if (img.dataset.orig && img.src !== img.dataset.orig) img.src = img.dataset.orig; }, { once: true }));
    box.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => {
      const e = data.eds.editions.find((x) => x.id === b.dataset.ed);
      const dg = e.source === 'discogs';
      const patch = { pressing: { release: e.id, year: e.year, country: e.country, formats: e.formats, note: e.note, barcode: e.barcode || undefined } };
      if (e.url) patch.cover = dg ? { url: e.url, source: 'discogs', mbid: (PR.byId(id).cover || {}).mbid, chosen: true } : { url: e.url, source: 'caa', mbid: data.eds.group, release: e.id, chosen: true };
      const now = PR.byId(id);
      // Discogs nennt die Farbe bei jeder farbigen Pressung – steht nichts da, ist die Platte schwarz
      if ((e.color || dg) && !(now.vinyl && now.vinyl.source === 'manual')) patch.vinyl = Object.assign({}, e.color || { color: 'black', translucent: false, pattern: '' }, { source: 'auto' });
      PR.updateRecord(id, patch);
      PR.toast(e.color ? `Cover übernommen – die Platte ist ${PR.vinylLabel(e.color).toLowerCase()}.` : 'Cover übernommen.');
      renderCover(m, id);
    }));
    box.querySelectorAll('[data-ap]').forEach((b) => (b.onclick = () => {
      const a = data.apple[parseInt(b.dataset.ap, 10)];
      PR.updateRecord(id, { cover: { url: a.artwork, source: 'apple', chosen: true } });
      PR.toast('Cover übernommen.');
      renderCover(m, id);
    }));
  }

  /* ---------- Farbe der Platte ---------- */
  function renderColor(m, id) {
    const r = PR.byId(id);
    const v = Object.assign({ color: 'black', translucent: false, pattern: '' }, r.vinyl || {});
    const panel = $('#lk-panel', m);
    panel.innerHTML = `
      <div class="vinyl-edit">
        <div class="vinyl-preview" style="--g:${PR.genreColor(r.genre)};${PR.vinylVars({ vinyl: v })}"><i></i></div>
        <div>
          <p class="vinyl-name" id="lk-name">${esc(PR.vinylLabel(v))}</p>
          <div class="vinyl-swatches" role="radiogroup" aria-label="Farbe">${L.VINYL_COLORS.map((c) => `<button role="radio" class="vinyl-sw" data-c="${c.id}" style="--c:${c.hex}" aria-checked="${v.color === c.id}" title="${esc(c.name)}" aria-label="${esc(c.name)}"></button>`).join('')}</div>
          <label class="check-line"><input type="checkbox" id="lk-trans" ${v.translucent ? 'checked' : ''}> Durchsichtig</label>
          <div class="seg" role="group" aria-label="Muster"><button data-p="" aria-pressed="${!v.pattern && !(v.more && v.more.length)}">Einfarbig</button><button data-p="marbled" aria-pressed="${v.pattern === 'marbled'}">Marmoriert</button><button data-p="splatter" aria-pressed="${v.pattern === 'splatter'}">Gesprenkelt</button></div>
          ${r.vinyl && r.vinyl.source === 'auto' ? '<p class="hint" style="margin-top:10px">Diese Farbe kam von der gewählten Ausgabe.</p>' : ''}
          ${r.vinyl && r.vinyl.source === 'vermutet' ? `<p class="hint" style="margin-top:10px">Vermutung: ${r.vinyl.share} % der Besitzer bei Discogs haben diese Farbe. Eure ist anders? Einfach oben die richtige wählen.</p>` : ''}
        </div>
      </div>`;
    const save = (patch) => {
      Object.assign(v, patch);
      if (v.color === 'clear') v.translucent = true;
      // Auch „Schwarz“ merken: selbst gewählt gilt immer, die automatische Suche ändert daran nichts
      const { share, ...own } = v;
      PR.updateRecord(id, { vinyl: Object.assign(own, { source: 'manual' }) });
      renderColor(m, id);
    };
    panel.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => save({ color: b.dataset.c, more: undefined })));
    $('#lk-trans', panel).onchange = (e) => save({ translucent: e.target.checked });
    panel.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => save({ pattern: b.dataset.p, more: undefined })));
  }
})();
