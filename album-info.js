/* „Album in Zahlen“ und „Erfolg & Beliebtheit“ in der Detailansicht. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { esc } = PR;

  const FACTS_DAYS = 180;
  const FAME_DAYS = 90;
  let currentId = null;
  let currentSong = null;
  let token = 0;
  const loading = new Set();

  const fmtNum = (n) => Number(n || 0).toLocaleString('de-DE');
  const fmtCompact = (n) => new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
  const fmtDur = (ms) => {
    const s = Math.round((ms || 0) / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const fmtMinutes = (ms) => {
    const m = Math.round((ms || 0) / 60000);
    return m >= 60 ? `${Math.floor(m / 60)} Std. ${m % 60} Min.` : `${m} Min.`;
  };
  const stale = (obj, days) => !obj || !obj.fetchedAt || Date.now() - Date.parse(obj.fetchedAt) > days * 864e5;

  function formatDate(s) {
    if (!s) return '';
    const parts = s.split('-');
    if (parts.length === 3) return new Date(s + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    if (parts.length === 2) return new Date(s + '-15T12:00:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    return s;
  }

  function query(r) {
    return { artist: r.artist, album: r.album, year: r.year, edition: r.edition, mbid: (r.facts && r.facts.mbid) || (r.cover && r.cover.mbid) || undefined };
  }

  /* ---------------- Öffnen ---------------- */
  PR.albumInfo = {
    open(r, song) {
      currentId = r.id;
      currentSong = song || null;
      const my = ++token;
      render();
      if ((stale(r.facts, FACTS_DAYS) || (r.facts && (r.facts.v || 0) < 2)) && !loading.has('f' + r.id)) loadFacts(r, my);
      if (stale(r.fame, FAME_DAYS) && !loading.has('m' + r.id)) loadFame(r, my);
      else rankSiblings(r);
    },
    close() { currentId = null; token++; },
    refresh() { if (currentId) render(); },
    /** Titelliste von Apple ist da: Laufzeit usw. merken. */
    onTracks(r, data) {
      const t = (data && data.tracks) || [];
      if (!t.length) return;
      const withTime = t.filter((x) => x.duration);
      const total = withTime.reduce((s, x) => s + x.duration, 0);
      const longest = withTime.slice().sort((a, b) => b.duration - a.duration)[0];
      const stats = {
        count: t.length,
        discs: new Set(t.map((x) => x.disc)).size,
        total,
        avg: withTime.length ? Math.round(total / withTime.length) : 0,
        longest: longest ? { title: longest.title, duration: longest.duration } : null,
        label: data.collection && data.collection.copyright ? data.collection.copyright.replace(/^[℗©(Pp)\s\d,–-]+/, '').trim() : ''
      };
      const rec = PR.byId(r.id);
      if (!rec) return;
      const prev = rec.facts && rec.facts.tracks;
      if (!prev || prev.count !== stats.count || prev.total !== stats.total) {
        PR.updateRecord(r.id, { facts: Object.assign({}, rec.facts || {}, { tracks: stats }) }, true);
      }
      if (r.id === currentId) render();
    }
  };

  async function loadFacts(r, my) {
    loading.add('f' + r.id);
    render();
    try {
      const facts = await api.albumFacts(query(r));
      const rec = PR.byId(r.id);
      if (rec) PR.updateRecord(r.id, { facts: Object.assign({}, facts, { tracks: rec.facts && rec.facts.tracks }) }, true);
    } catch (e) {
      if (my === token) PR.toast('Album-Infos: ' + e.message, { error: true });
    } finally {
      loading.delete('f' + r.id);
      if (r.id === currentId) render();
    }
  }

  async function loadFame(r, my, silent) {
    loading.add('m' + r.id);
    if (!silent) render();
    try {
      const fame = await api.albumFame(query(r), { lastfmKey: PR.getSetting('lastfmKey') });
      if (PR.byId(r.id)) PR.updateRecord(r.id, { fame }, true);
    } catch (e) {
      if (!silent && my === token) PR.toast('Erfolgsdaten: ' + e.message, { error: true });
    } finally {
      loading.delete('m' + r.id);
      if (!silent && r.id === currentId) { render(); rankSiblings(PR.byId(r.id)); }
      else if (currentId) render();
    }
  }

  /** Für den Vergleich „beliebteste eurer Platten“ die anderen Platten des Interpreten still nachladen. */
  async function rankSiblings(r) {
    if (!r) return;
    const ak = L.artistKey(r.artist);
    const sibs = PR.records().filter((x) => x.id !== r.id && L.artistKey(x.artist) === ak && stale(x.fame, FAME_DAYS)).slice(0, 8);
    const my = token;
    for (const s of sibs) {
      if (my !== token) return;
      if (loading.has('m' + s.id)) continue;
      await loadFame(s, my, true);
    }
  }

  /* ---------------- Anzeige ---------------- */
  function render() {
    const r = PR.byId(currentId);
    const fBox = document.getElementById('d-facts');
    const mBox = document.getElementById('d-fame');
    if (!r || !fBox || !mBox) return;
    fBox.innerHTML = '<h3>Album in Zahlen</h3>' + factsHtml(r);
    mBox.innerHTML = '<h3>Erfolg &amp; Beliebtheit</h3>' + fameHtml(r);
    bind(r);
  }

  function factsHtml(r) {
    const f = r.facts || {};
    const t = f.tracks || statsFromTracklist(f.tracklist);
    const rows = [];
    const first = f.firstDate || (r.year ? String(r.year) : '');
    if (first) {
      const y = parseInt(first.slice(0, 4), 10);
      const age = new Date().getFullYear() - y;
      rows.push(['Erschienen', `${esc(formatDate(first))}${age > 0 ? ` · vor ${age} ${age === 1 ? 'Jahr' : 'Jahren'}` : ''}`]);
    }
    if (f.studioIndex) rows.push(['In der Diskografie', `${f.studioIndex}. von ${f.studioTotal} Studioalben von ${esc(f.artistName || r.artist)}`]);
    else if (f.kind && f.kind !== 'Studioalbum') rows.push(['Art', esc(f.kind)]);
    const label = f.label || (t && t.label);
    if (label) rows.push(['Plattenlabel', esc(label)]);
    if (t) {
      rows.push(['Laufzeit', `${fmtMinutes(t.total)} · ${t.count} Titel${t.discs > 1 ? ` · ${t.discs} Platten` : ''}`]);
      if (t.longest) rows.push(['Längster Titel', `${esc(t.longest.title)} <span class="muted">(${fmtDur(t.longest.duration)})</span>`]);
      if (t.avg) rows.push(['Ø Titellänge', fmtDur(t.avg)]);
    }
    if (f.releaseCount) rows.push(['Ausgaben weltweit', `${f.releaseCount >= 100 ? 'über 100' : fmtNum(f.releaseCount)}${f.vinylCount ? `, davon ${f.vinylCount >= 100 ? 'über 100' : f.vinylCount} auf Vinyl` : ''}`]);
    const same = r.year ? PR.records().filter((x) => x.id !== r.id && x.year === r.year).length : 0;
    if (same) rows.push(['Aus demselben Jahr', `<button class="link-btn" data-year="${r.year}">${same} weitere ${same === 1 ? 'Platte' : 'Platten'} von ${r.year} im Regal</button>`]);
    let html = rows.length ? `<dl class="facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : '';
    if (f.tracklist && f.tracklist.length) {
      const hit = currentSong ? f.tracklist.findIndex((x) => L.matchSong([x], currentSong)) : -1;
      const multi = new Set(f.tracklist.map((x) => x[2])).size > 1;
      html += `<details class="tl"${hit >= 0 ? ' open' : ''}><summary>Titelliste (${f.tracklist.length} Titel)</summary><ol>${f.tracklist.map((x, i) => `<li class="${i === hit ? 'hit' : ''}">${multi ? `<span class="tl-disc">${x[2]}</span>` : ''}<span class="tl-title">${esc(x[0])}</span><span class="tl-len">${x[1] ? fmtDur(x[1]) : ''}</span></li>`).join('')}</ol></details>`;
    }
    if (loading.has('f' + r.id)) html += '<p class="listen-status"><span class="spinner"></span>Album-Infos werden geladen …</p>';
    else if (!t) html += '<p class="hint" style="margin-top:8px">Laufzeit und Titel erscheinen, sobald die Titelliste geladen ist.</p>';
    if (f.none && !rows.length) html += '<p class="muted">Zu dieser Platte gibt es keine weiteren Angaben.</p>';
    return html;
  }

  /** Laufzeit usw. aus der MusicBrainz-Titelliste, falls Apple nichts geliefert hat. */
  function statsFromTracklist(list) {
    if (!list || !list.length) return null;
    const timed = list.filter((x) => x[1]);
    const total = timed.reduce((s, x) => s + x[1], 0);
    const longest = timed.slice().sort((a, b) => b[1] - a[1])[0];
    return { count: list.length, discs: new Set(list.map((x) => x[2])).size, total, avg: timed.length ? Math.round(total / timed.length) : 0, longest: longest ? { title: longest[0], duration: longest[1] } : null };
  }

  function regionShort(name) {
    return { Deutschland: 'DE', Großbritannien: 'UK', USA: 'US' }[name] || name;
  }

  function fameHtml(r) {
    const m = r.fame;
    if (!m) return loading.has('m' + r.id) ? '<p class="listen-status"><span class="spinner"></span>Charts, Auszeichnungen und Beliebtheit werden gesucht …</p>' : '';
    let html = '';
    // Wann am erfolgreichsten
    if (m.best) {
      let detail = '';
      if (m.best.source === 'yearend') detail = `Jahrescharts: Platz ${m.best.position}${m.best.region ? ' · ' + esc(m.best.region) : ''}`;
      else if (m.best.source === 'cert') detail = 'Jahr der ersten Auszeichnung';
      else detail = 'Jahr der Höchstplatzierung';
      html += `<div class="fame-best"><span class="fame-year">${m.best.year}</span><span><strong>Am erfolgreichsten</strong><br><span class="muted">${detail}</span></span></div>`;
    }
    // Charts
    const charts = m.charts || [];
    if (charts.length) {
      const main = ['Deutschland', 'Großbritannien', 'USA'].map((k) => charts.find((c) => c.region === k)).filter(Boolean);
      const ones = charts.filter((c) => c.peak === 1).length;
      html += `<div class="fame-row"><span class="fame-label">Charts</span><div class="chips">${main.map((c) => `<span class="chip chip-static" title="${esc(c.region)}"><b>${regionShort(c.region)}</b> Platz ${c.peak}</span>`).join('')}</div></div>`;
      html += `<p class="hint">In ${charts.length} ${charts.length === 1 ? 'Land' : 'Ländern'} in den Charts${ones ? ` · ${ones}× Platz 1` : ''}${main.length < 3 ? '' : ''}.</p>`;
    }
    // Auszeichnungen
    const certs = m.certs || [];
    if (certs.length) {
      // Große Märkte zuerst, dann die höchsten Auszeichnungen
      const level = (c) => ({ Diamant: 10, Platin: 2, Gold: 1, Silber: 0.5 }[c.award] || 1) * (c.number || 1);
      const mainIdx = (c) => { const i = ['Deutschland', 'USA', 'Großbritannien'].indexOf(c.region); return i < 0 ? 9 : i; };
      const shown = certs.slice().sort((a, b) => mainIdx(a) - mainIdx(b) || level(b) - level(a) || (a.year || 0) - (b.year || 0)).slice(0, 6);
      html += `<div class="fame-row"><span class="fame-label">Auszeichnungen</span><ul class="cert-list">${shown.map((c) => `<li><span class="cert-year">${c.year || '–'}</span><span class="cert-medal cert-${esc(c.award.toLowerCase())}">${c.number > 1 ? c.number + '× ' : ''}${esc(c.award)}</span><span class="muted">${esc(c.region)}</span></li>`).join('')}</ul></div>`;
      if (certs.length > shown.length) html += `<p class="hint">und ${certs.length - shown.length} weitere Auszeichnungen</p>`;
    }
    if (!m.best && !charts.length && !certs.length) html += '<p class="muted">Für diese Platte gibt es keine Chart- oder Verkaufsdaten.</p>';
    // Beliebtheit heute
    const pop = [];
    if (m.lastfm) pop.push(`<span><b>${fmtCompact(m.lastfm.listeners)}</b> Hörer · <b>${fmtCompact(m.lastfm.playcount)}</b> Wiedergaben <button class="link-btn" data-ext="${esc(m.lastfm.url)}">Last.fm</button></span>`);
    if (m.deezer) pop.push(`<span><b>${fmtNum(m.deezer.fans)}</b> Fans <button class="link-btn" data-ext="${esc(m.deezer.url)}">Deezer</button></span>`);
    if (pop.length) html += `<div class="fame-row"><span class="fame-label">Beliebtheit heute</span><div class="pop">${pop.join('')}</div></div>`;
    if (!m.lastfm) html += `<p class="hint">${m.lastfmError ? esc(m.lastfmError) + ' ' : ''}Mit einem kostenlosen Last.fm-Schlüssel erscheinen hier auch Hörer- und Abspielzahlen – <button class="link-btn" data-open-settings>in den Einstellungen eintragen</button>.</p>`;
    // Vergleich mit den eigenen Platten des Interpreten
    const ak = L.artistKey(r.artist);
    const mine = PR.records().filter((x) => L.artistKey(x.artist) === ak && x.fame);
    const metric = (x) => (x.fame.lastfm ? x.fame.lastfm.listeners : x.fame.deezer ? x.fame.deezer.fans : null);
    const scored = mine.filter((x) => metric(x) !== null);
    if (scored.length >= 2 && metric(r) !== null) {
      scored.sort((a, b) => metric(b) - metric(a));
      const pos = scored.findIndex((x) => x.id === r.id) + 1;
      html += `<p class="fame-rank">${pos === 1 ? `★ Beliebteste eurer ${scored.length} Platten von ${esc(r.artist)}` : `Platz ${pos} von ${scored.length} eurer Platten von ${esc(r.artist)}`}</p>`;
    }
    // Wikipedia
    if (m.wiki) {
      html += `<blockquote class="wiki"><p>${esc(m.wiki.extract)}</p><footer>Aus der Wikipedia (CC BY-SA) · <button class="link-btn" data-ext="${esc(m.wiki.url)}">Weiterlesen</button></footer></blockquote>`;
    }
    html += `<p class="hint fame-foot">Stand: ${PR.formatDate(m.fetchedAt)} · <button class="link-btn" data-fame-reload>Neu laden</button>${loading.has('m' + r.id) ? ' <span class="spinner"></span>' : ''}</p>`;
    return html;
  }

  function bind(r) {
    const root = document.getElementById('drawer');
    root.querySelectorAll('[data-ext]').forEach((b) => (b.onclick = () => api.openExternal(b.dataset.ext)));
    root.querySelectorAll('[data-open-settings]').forEach((b) => (b.onclick = () => PR.openSettings('lastfm')));
    root.querySelectorAll('[data-fame-reload]').forEach((b) => (b.onclick = () => loadFame(PR.byId(r.id), token)));
    root.querySelectorAll('[data-year]').forEach((b) => (b.onclick = () => {
      PR.closeDetail();
      PR.setMode('regal');
      PR.resetFilters(true);
      const s = document.getElementById('search');
      s.value = b.dataset.year;
      PR.state.filters.q = b.dataset.year;
      PR.refresh();
    }));
  }
})();
