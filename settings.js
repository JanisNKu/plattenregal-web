/* Einstellungen (fünf Bereiche), Sicherungen, Excel-Export/-Import, Updates, Hilfe. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $, esc } = PR;

  const WEB = api.platform === 'web';
  const TABS = [
    { id: 'display', icon: 'palette', label: 'Darstellung', render: renderDisplay },
    { id: 'sync', icon: 'phone', label: WEB ? 'Verbindung' : 'iPhone & Abgleich', render: (box) => PR.renderSyncSection(box) },
    { id: 'data', icon: 'safe', label: 'Daten & Sicherung', render: renderData, desktop: true },
    { id: 'music', icon: 'music', label: 'Cover & Farben', render: renderMusic, desktop: true },
    { id: 'about', icon: WEB ? 'help' : 'update', label: WEB ? 'Hilfe' : 'Updates & Hilfe', render: renderAbout }
  ].filter((t) => !WEB || !t.desktop);
  let lastTab = 'display';

  /** Einstellungen öffnen. tab: 'display' | 'sync' | 'data' | 'music' | 'about'. */
  PR.openSettings = function (tab) {
    const m = PR.openModal(`
      <div class="modal-head"><h2>Einstellungen</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="st-layout">
        <div class="st-nav" role="tablist" aria-label="Bereiche">${TABS.map((t) => `<button role="tab" id="st-tab-${t.id}" data-st="${t.id}" aria-controls="st-panel"><span data-icon="${t.icon}"></span><span>${esc(t.label)}</span></button>`).join('')}</div>
        <div class="st-panel" id="st-panel" role="tabpanel" tabindex="-1"></div>
      </div>
      <div class="modal-foot"><button class="btn btn-primary" data-close>Fertig</button></div>`, { size: 'settings-size', label: 'Einstellungen', onClose: () => { PR.onDisplayChange = null; PR.onUpdateStatus = null; } });
    const panel = $('#st-panel', m);
    const show = (id) => {
      const t = TABS.find((x) => x.id === id) || TABS[0];
      lastTab = t.id;
      PR.onDisplayChange = null; PR.onUpdateStatus = null;
      m.querySelectorAll('[data-st]').forEach((b) => { const on = b.dataset.st === t.id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
      panel.setAttribute('aria-labelledby', 'st-tab-' + t.id);
      panel.innerHTML = '';
      panel.scrollTop = 0;
      // Eigener Kasten je Bereich: Kommt eine Antwort spät, landet sie nie im falschen Bereich
      const box = document.createElement('div');
      box.className = 'settings-section';
      panel.appendChild(box);
      t.render(box);
      PR.fillIcons(panel);
    };
    const nav = $('.st-nav', m);
    nav.addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) show(b.dataset.st); });
    nav.addEventListener('keydown', (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const i = TABS.findIndex((t) => t.id === lastTab);
      show(TABS[(i + step + TABS.length) % TABS.length].id);
      $('#st-tab-' + lastTab, m).focus();
    });
    show(tab || lastTab);
  };

  /* ---------- Darstellung ---------- */
  function renderDisplay(box) {
    const mod = PR.state.platform === 'darwin' ? '⌘' : 'Strg';
    box.innerHTML = `
      <section class="settings-section">
        <h3>Farben</h3>
        <div class="theme-grid" role="group" aria-label="Farbthema">${PR.themes.map((t) => `
          <button data-theme-id="${t.id}" style="--t0:${t.colors[0]};--t1:${t.colors[1]};--t2:${t.colors[2]};--t3:${t.colors[3]}">
            <span class="tp" aria-hidden="true"><i></i><b></b><b></b><b></b></span>
            <strong>${esc(t.name)}</strong><small>${esc(t.hint)}</small>
          </button>`).join('')}</div>
      </section>
      <section class="settings-section">
        <h3>Schriftgröße</h3>
        <div class="fs-choices" role="group" aria-label="Schriftgröße">${PR.FONT_SIZES.map((n, i) => `<button data-fs="${i + 1}"><b style="font-size:${20 + i * 5}px">Aa</b>${n}</button>`).join('')}</div>
        ${WEB ? '' : `<p class="hint">Geht auch jederzeit mit <span class="kbd">${mod} +</span> und <span class="kbd">${mod} −</span>.</p>`}
      </section>
      <section class="settings-section">
        <button class="switch-row" id="st-contrast"><span><strong>Kräftigere Farben</strong><small>Blasse Schrift und Rahmen werden deutlicher</small></span><i aria-hidden="true"></i></button>
        <p class="hint" style="margin-top:12px">Die Darstellung gilt nur für dieses Gerät.</p>
      </section>`;
    const update = () => {
      const d = PR.display.get();
      box.querySelectorAll('[data-theme-id]').forEach((b) => b.setAttribute('aria-pressed', String(d.theme === b.dataset.themeId)));
      box.querySelectorAll('[data-fs]').forEach((b) => b.setAttribute('aria-pressed', String(String(d.fs) === b.dataset.fs)));
      $('#st-contrast', box).setAttribute('aria-pressed', String(d.contrast));
    };
    box.querySelectorAll('[data-theme-id]').forEach((b) => (b.onclick = () => {
      const go = () => { PR.display.set({ theme: b.dataset.themeId }); update(); };
      // Neues Theme breitet sich als Kreis vom angeklickten Feld aus
      if (!document.startViewTransition || PR.display.get().theme === b.dataset.themeId || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return go();
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      document.startViewTransition(go).ready.then(() => document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(.2, .8, .2, 1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
    }));
    box.querySelectorAll('[data-fs]').forEach((b) => (b.onclick = () => { PR.display.set({ fs: parseInt(b.dataset.fs, 10) }); update(); }));
    $('#st-contrast', box).onclick = () => { PR.display.set({ contrast: !PR.display.get().contrast }); update(); };
    PR.onDisplayChange = update;
    update();
  }

  /* ---------- Daten & Sicherung (nur Computer) ---------- */
  async function renderData(box) {
    box.innerHTML = '<p class="listen-status"><span class="spinner"></span>Wird geladen …</p>';
    let info, backups;
    try { [info, backups] = await Promise.all([api.locationInfo(), api.listBackups()]); } catch (e) { box.innerHTML = `<p>${esc(e.message)}</p>`; return; }
    const current = info.dataDir;
    const cloudList = info.cloud.filter((c) => c.target.toLowerCase() !== current.toLowerCase());
    box.innerHTML = `
      <section class="settings-section">
        <h3>Sicherungen</h3>
        <p>Entstehen von selbst: jeden Tag, beim Beenden und vor größeren Änderungen.</p>
        <div class="btn-row">
          <button class="btn btn-soft btn-sm" id="st-backup"><span data-icon="safe"></span>Jetzt sichern</button>
          <button class="btn btn-ghost btn-sm" id="st-backups-open"><span data-icon="folder"></span>Ordner zeigen</button>
        </div>
        <details class="sy-more"><summary>Ältere Sicherung wiederherstellen</summary><ul class="backup-list" id="st-list"></ul></details>
      </section>
      <section class="settings-section">
        <h3>Excel</h3>
        <p>Die ganze Sammlung zum Ausdrucken oder Weitergeben – oder Platten aus einer Tabelle übernehmen.</p>
        <div class="btn-row">
          <button class="btn btn-soft btn-sm" id="st-export"><span data-icon="sheet"></span>Als Excel-Datei speichern …</button>
          <button class="btn btn-ghost btn-sm" id="st-import">Aus Excel übernehmen …</button>
        </div>
      </section>
      <section class="settings-section">
        <h3>Speicherort</h3>
        <p class="path">${esc(current)}</p>
        <div class="btn-row"><button class="btn btn-soft btn-sm" id="st-open"><span data-icon="folder"></span>Ordner zeigen</button></div>
        <details class="sy-more"><summary>Speicherort ändern</summary>
          <p class="muted small">Liegt die Sammlung in iCloud Drive oder OneDrive, nutzen alle Rechner mit demselben Ordner dieselbe Sammlung.</p>
          <div class="btn-row">
            ${cloudList.map((c, i) => `<button class="btn btn-soft btn-sm" data-cloud="${i}"><span data-icon="${c.isDefault ? 'folder' : 'cloud'}"></span>${c.isDefault ? 'Zurück in „Dokumente“' : 'In ' + esc(c.label)}</button>`).join('')}
            <button class="btn btn-soft btn-sm" id="st-choose"><span data-icon="folder"></span>Anderer Ordner …</button>
          </div>
        </details>
      </section>`;
    PR.fillIcons(box);
    const renderBackups = (list) => {
      $('#st-list', box).innerHTML = list.length ? list.slice(0, 12).map((b) => `<li>
        <div><strong>${PR.formatDate(b.date, true)}</strong><br><small>${b.count !== null ? PR.plural(b.count, 'Platte', 'Platten') : ''}${b.reason ? ' · ' + esc(b.reason) : ''}</small></div>
        <button class="btn btn-ghost btn-sm" data-restore="${esc(b.name)}">Wiederherstellen</button></li>`).join('')
        : '<li><span class="muted">Noch keine Sicherung vorhanden.</span></li>';
      box.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = () => restore(b.dataset.restore, list.find((x) => x.name === b.dataset.restore))));
    };
    renderBackups(backups);
    $('#st-open', box).onclick = () => api.openDataFolder();
    $('#st-backups-open', box).onclick = () => api.openBackupFolder();
    $('#st-backup', box).onclick = async () => {
      await PR.flushSave();
      try { await api.backupNow(); renderBackups(await api.listBackups()); PR.toast('Sicherung erstellt.'); } catch (e) { PR.toast(e.message, { error: true }); }
    };
    $('#st-export', box).onclick = () => PR.exportExcel();
    $('#st-import', box).onclick = () => PR.importExcel();
    $('#st-choose', box).onclick = async () => {
      try {
        const target = await api.chooseLocation();
        if (target) moveTo(target);
      } catch (e) { PR.toast(e.message, { error: true }); }
    };
    box.querySelectorAll('[data-cloud]').forEach((b) => (b.onclick = async () => {
      const c = cloudList[parseInt(b.dataset.cloud, 10)];
      try { moveTo(await api.inspectLocation(c.dir)); } catch (e) { PR.toast(e.message, { error: true }); }
    }));
  }

  /* ---------- Cover und Plattenfarben (nur Computer; gilt über den Abgleich auch auf dem iPhone) ---------- */
  function renderMusic(box) {
    const cs = PR.coverStats();
    box.innerHTML = `
      <section class="settings-section">
        <h3>Cover</h3>
        <p>Originalcover für <strong>${cs.withCover} von ${cs.total}</strong> Platten${cs.missing ? `, für ${cs.missing} gibt es bisher keins` : ''}. Neue werden von selbst gesucht.</p>
        <div class="btn-row"><button class="btn btn-soft btn-sm" id="st-cover"><span data-icon="search"></span>Fehlende Cover erneut suchen</button></div>
        <p class="hint" style="margin-top:10px">Falsches Cover? In der Platte „Anderes Cover / Ausgabe“ öffnen.</p>
      </section>
      <section class="settings-section">
        <h3>Farben der Schallplatten</h3>
        <p>Discogs, die große Datenbank für Plattensammler, kennt die Farben fast aller Pressungen. Mit einem kostenlosen Schlüssel erkennt Plattenregal farbige Platten von selbst und liest von Fotos ab, wie das Etikett in der Mitte aussieht.</p>
        <p class="update-state" id="dg-state" aria-live="polite"></p>
        <div class="manual-code"><input id="dg-token" type="password" placeholder="Discogs-Schlüssel (Token)" autocomplete="off" spellcheck="false"><button type="button" class="btn btn-soft btn-sm" data-paste="#dg-token" data-paste-then="#dg-save"><span data-icon="paste"></span>Einfügen</button><button class="btn btn-soft btn-sm" id="dg-save">Verbinden</button></div>
        <details class="sy-more" id="dg-help"><summary>So bekommt man den Schlüssel (kostenlos, kein Abo)</summary>
          <ol class="steps" style="margin-top:8px"><li><button class="link-btn" id="dg-link">Discogs-Entwicklerseite öffnen</button> und anmelden. Ohne Konto dort zuerst kostenlos registrieren.</li><li>Auf <b>„Generate new token“</b> klicken.</li><li>Die Zeichenfolge kopieren, hier auf <b>„Einfügen“</b> klicken – fertig.</li></ol>
        </details>
        <p class="hint" style="margin-top:10px">Farben und Fotos von Discogs. Plattenregal gehört nicht zu Discogs.</p>
      </section>`;
    const dgState = $('#dg-state', box), dgInput = $('#dg-token', box);
    const showDg = () => {
      const on = !!PR.getSetting('discogsToken'), n = PR.all().filter((r) => r.vinyl && r.vinyl.color !== 'black').length;
      dgState.textContent = on ? `✓ Mit Discogs verbunden – ${PR.plural(n, 'farbige Platte', 'farbige Platten')} erkannt${PR.vinylTodo() ? `, ${PR.vinylTodo()} noch zu prüfen` : ''}.` : '';
      $('#dg-help', box).open = !on;
      $('#dg-save', box).textContent = on ? 'Ändern' : 'Verbinden';
    };
    showDg();
    $('#dg-link', box).onclick = () => api.openExternal('https://www.discogs.com/settings/developers');
    $('#dg-save', box).onclick = async () => {
      const v = dgInput.value.trim();
      if (!v) {
        if (PR.getSetting('discogsToken') && await PR.confirm({ title: 'Verbindung zu Discogs trennen?', text: 'Schon erkannte Farben bleiben erhalten.', yes: 'Trennen' })) PR.setSetting('discogsToken', '');
        if (!document.body.contains(box)) PR.openSettings('music');
        return;
      }
      dgState.innerHTML = '<span class="spinner"></span>Schlüssel wird geprüft …';
      try {
        const me = await api.discogsCheck(v);
        PR.setSetting('discogsToken', v);
        dgInput.value = '';
        showDg();
        PR.toast(`Mit Discogs verbunden (${me.username}). Farben und Etiketten werden jetzt im Hintergrund gesucht.`, { duration: 7000 });
        PR.startVinylSearch();
      } catch (e) { dgState.textContent = '⚠ ' + e.message; }
    };
    $('#st-cover', box).onclick = () => { PR.startCoverSearch(true); PR.toast('Die Cover-Suche läuft im Hintergrund – Fortschritt unten links.'); };
  }

  /* ---------- Updates & Hilfe ---------- */
  function updateText(s) {
    switch (s.state) {
      case 'checking': return '<span class="spinner"></span>Es wird nach einer neuen Version gesucht …';
      case 'downloading': return `<span class="spinner"></span>Version ${esc(s.next)} wird geladen … ${Math.round(s.progress * 100)} %`;
      case 'ready': return `✓ Version ${esc(s.next)} ist geladen und bereit.`;
      case 'current': return '✓ Plattenregal ist auf dem neuesten Stand.';
      case 'error': case 'off': return esc(s.error || '');
      default: return '';
    }
  }

  async function renderAbout(box) {
    const help = `<section class="settings-section"><h3>Hilfe</h3><div class="btn-row"><button class="btn btn-soft btn-sm" id="st-tour"><span data-icon="info"></span>Rundgang zeigen</button><button class="btn btn-soft btn-sm" id="st-help"><span data-icon="help"></span>Kurzanleitung öffnen</button></div></section>`;
    const bindHelp = () => {
      $('#st-help', box).onclick = () => { PR.closeModal(true); PR.openHelp(); };
      $('#st-tour', box).onclick = () => { PR.closeModal(true); setTimeout(() => PR.startTour(), 250); };
    };
    const ver = esc(PR.state.version || '');
    if (WEB) {
      box.innerHTML = `<section class="settings-section"><h3>Plattenregal ${ver}</h3><p>Neue Versionen lädt die App von selbst im Hintergrund. Sie sind beim nächsten Öffnen da.</p></section>${help}`;
      bindHelp();
      return;
    }
    const mac = api.os === 'darwin';
    box.innerHTML = `
      <section class="settings-section">
        <h3>Plattenregal ${ver}</h3>
        <p class="update-state" id="st-up-state" aria-live="polite"></p>
        <div class="btn-row">
          <button class="btn btn-lamp btn-sm" id="st-up-install" hidden>Jetzt aktualisieren</button>
          <button class="btn btn-soft btn-sm" id="st-up-check"><span data-icon="update"></span>Nach Updates suchen</button>
        </div>
      </section>
      <section class="settings-section">
        <button class="switch-row" id="st-up-auto"><span><strong>Automatisch aktualisieren</strong><small>${mac ? 'Lädt neue Versionen von selbst und sagt Bescheid, wenn eine bereitliegt' : 'Lädt neue Versionen von selbst und installiert sie beim Schließen der App'}</small></span><i aria-hidden="true"></i></button>
      </section>${help}`;
    bindHelp();
    const show = (s) => {
      $('#st-up-state', box).innerHTML = updateText(s);
      $('#st-up-state', box).classList.toggle('bad', s.state === 'error');
      $('#st-up-install', box).hidden = s.state !== 'ready';
      $('#st-up-check', box).hidden = s.state === 'ready';
      $('#st-up-check', box).disabled = s.state === 'checking' || s.state === 'downloading';
      $('#st-up-auto', box).setAttribute('aria-pressed', String(s.auto));
    };
    $('#st-up-check', box).onclick = async () => { try { show(await api.updateCheck()); } catch (e) { PR.toast(e.message, { error: true }); } };
    $('#st-up-install', box).onclick = () => PR.installUpdate();
    $('#st-up-auto', box).onclick = async () => { try { show(await api.updateAuto($('#st-up-auto', box).getAttribute('aria-pressed') !== 'true')); } catch (e) { PR.toast(e.message, { error: true }); } };
    PR.onUpdateStatus = show;
    try { show(await api.updateStatus()); } catch (e) { $('#st-up-state', box).textContent = e.message; }
  }

  /** Geladenes Update installieren (Windows: App startet danach neu; Mac: die geladene Datei wird geöffnet). */
  PR.installUpdate = async function () {
    const s = await api.updateStatus();
    if (s.state !== 'ready') return;
    const mac = api.os === 'darwin';
    const ok = await PR.confirm({
      title: `Auf Version ${esc(s.next)} aktualisieren?`,
      text: mac
        ? 'Plattenregal wird beendet und ein Fenster mit der neuen Version geht auf. Dort <strong>Plattenregal in „Programme“ ziehen</strong>, „Ersetzen“ wählen und die App neu öffnen. Die Sammlung bleibt erhalten.'
        : 'Plattenregal schließt sich kurz und öffnet sich nach etwa einer halben Minute von selbst wieder. Die Sammlung bleibt erhalten.',
      yes: 'Jetzt aktualisieren'
    });
    if (!ok) return;
    try { await PR.flushSave(); await api.updateInstall(); } catch (e) { PR.toast(e.message, { error: true }); }
  };

  async function restore(name, b) {
    const ok = await PR.confirm({
      title: 'Sicherung wiederherstellen?',
      text: `Die Sammlung wird auf den Stand vom <strong>${PR.formatDate(b.date, true)}</strong> zurückgesetzt${b.count !== null ? ` (${PR.plural(b.count, 'Platte', 'Platten')})` : ''}. Der jetzige Stand wird vorher noch gesichert.`,
      yes: 'Wiederherstellen'
    });
    if (!ok) return;
    try {
      await PR.flushSave();
      const doc = await api.restoreBackup(name);
      PR.state.doc = doc;
      PR.state.dupIds = L.duplicateIds(doc.records);
      PR.refresh();
      PR.toast('Sicherung wiederhergestellt.');
    } catch (e) { PR.toast(e.message, { error: true }); }
  }

  async function moveTo(target) {
    if (target.same) { PR.toast('Die Sammlung liegt bereits dort.'); return; }
    await PR.flushSave();
    let mode = null;
    if (target.exists && !target.broken) {
      mode = await new Promise((resolve) => {
        let done = false;
        const m = PR.openModal(`
          <div class="modal-head"><h2>Dort liegt schon eine Sammlung</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
          <div class="modal-body">
            <p>Im Ordner <span class="path" style="display:inline;padding:2px 6px">${esc(target.dir)}</span> liegt bereits eine Sammlung mit <strong>${PR.plural(target.count, 'Platte', 'Platten')}</strong> (Stand ${PR.formatDate(target.savedAt, true)}). Das ist typisch, wenn sie schon von einem anderen Rechner aus dort gespeichert wurde.</p>
            <div class="choice-list">
              <button class="choice" data-mode="useExisting"><strong>Diese Sammlung verwenden</strong><small>Empfohlen für den zweiten Rechner. Der Stand hier wird gesichert und nicht mehr verwendet.</small></button>
              <button class="choice" data-mode="merge"><strong>Beide zusammenführen</strong><small>Alle Platten aus beiden Sammlungen; doppelte werden nur einmal übernommen.</small></button>
              <button class="choice" data-mode="move"><strong>Mit der Sammlung von hier ersetzen</strong><small>Die dortige Sammlung wird vorher gesichert.</small></button>
            </div>
          </div>
          <div class="modal-foot"><button class="btn btn-ghost" data-close>Abbrechen</button></div>`, { onClose: () => { if (!done) resolve(null); } });
        m.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { done = true; PR.closeModal(); resolve(b.dataset.mode); }));
      });
      if (!mode) return;
    } else {
      const ok = await PR.confirm({
        title: 'Speicherort ändern?',
        text: `Die Sammlung (mit allen Sicherungen) wird hierhin kopiert und ab sofort dort gespeichert:<br><span class="path" style="display:block;margin-top:8px">${esc(target.dir)}</span>Der alte Ordner bleibt als Kopie erhalten.`,
        yes: 'Speicherort ändern'
      });
      if (!ok) return;
      mode = 'move';
    }
    try {
      const r = await api.changeLocation(target.dir, mode);
      PR.state.doc = r.doc;
      PR.state.dataDir = r.dataDir;
      PR.state.dupIds = L.duplicateIds(r.doc.records);
      PR.refresh();
      PR.toast('Die Sammlung wird jetzt hier gespeichert: ' + r.dataDir, { duration: 6000 });
      PR.openSettings('data');
    } catch (e) { PR.toast(e.message, { error: true, duration: 8000 }); }
  }

  /* ---------- Excel ---------- */
  PR.exportExcel = async function () {
    try {
      // „Liebling“ in der Tabelle = Lieblinge der Person, die gerade dran ist
      const file = await api.exportExcel(PR.all().map((r) => Object.assign({}, r, { favorite: PR.isFav(r) })));
      if (file) PR.toast('Excel-Datei gespeichert.', { action: 'Im Ordner zeigen', onAction: () => api.showFile(file) });
    } catch (e) { PR.toast('Export fehlgeschlagen: ' + e.message, { error: true, duration: 8000 }); }
  };

  PR.importExcel = async function () {
    let result;
    try { result = await api.importExcel(); } catch (e) { PR.toast('Die Datei konnte nicht gelesen werden: ' + e.message, { error: true, duration: 8000 }); return; }
    if (!result) return;
    if (!result.records.length) {
      PR.toast('In der Datei wurden keine Platten gefunden. Es braucht Spalten „Interpret“ und „Album“.', { error: true, duration: 9000 });
      return;
    }
    const existing = PR.records();
    const fresh = [];
    let dupCount = 0;
    const keys = new Set(existing.map((r) => L.artistKey(r.artist) + '|' + L.albumKey(r.album)));
    for (const r of result.records) {
      const k = L.artistKey(r.artist) + '|' + L.albumKey(r.album);
      if (keys.has(k)) { dupCount++; continue; }
      keys.add(k);
      fresh.push(r);
    }
    const ok = await PR.confirm({
      title: 'Platten übernehmen?',
      text: `In „${esc(result.file)}“ stehen ${PR.plural(result.records.length, 'Platte', 'Platten')}. ${dupCount ? `${PR.plural(dupCount, 'davon steht', 'davon stehen')} schon im Regal und ${dupCount === 1 ? 'wird' : 'werden'} übersprungen. ` : ''}<strong>${PR.plural(fresh.length, 'neue Platte wird', 'neue Platten werden')}</strong> hinzugefügt.${fresh.length ? ' Vorher wird automatisch gesichert.' : ''}`,
      yes: fresh.length ? 'Übernehmen' : 'OK'
    });
    if (!ok || !fresh.length) return;
    for (const r of fresh) {
      delete r.id; delete r.position;
      PR.addRecord(r, true);
    }
    PR.refresh();
    PR.toast(`${PR.plural(fresh.length, 'Platte', 'Platten')} übernommen.`);
  };

  /* ---------- Hilfe & Willkommen ---------- */
  PR.openHelp = function () {
    const mod = PR.state.platform === 'darwin' ? '⌘' : 'Strg';
    PR.openModal(`
      <div class="modal-head"><h2>Kurzanleitung</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body help">
        <h3>Personen</h3>
        <p>Oben auf den eigenen Namen klicken, um die Person zu wechseln oder eine neue anzulegen. Jede Person hat eigene Lieblinge und eine eigene Wunschliste, die Sammlung gehört allen. <button class="link-btn" id="h-tour">Rundgang noch einmal zeigen</button></p>
        <h3>Schrift und Farben</h3>
        <p>Unter <b>Einstellungen → Darstellung</b> gibt es sechs Farbthemen und drei Schriftgrößen. „Kräftigere Farben“ macht blasse Schrift deutlicher. Das gilt jeweils für das Gerät, auf dem man es einstellt.</p>
        <h3>Stöbern</h3>
        <ul>
          <li>Oben ins Suchfeld tippen – Tippfehler und Akzente sind egal („beatels“, „bjork“). Auch <b>Lieder</b> lassen sich suchen („teen spirit“) – die Platte erscheint dann mit ♪ und dem Lied.</li>
          <li>Links nach Genre, Stil, Jahrzehnt, Art der Ausgabe oder Regalabschnitt filtern. Mehrere Genres gleichzeitig sind möglich.</li>
          <li>Die Farbe einer Karte zeigt das Genre.</li>
        </ul>
        <h3>Was hören wir heute?</h3>
        <p>Zieht eine zufällige Platte – aus dem, was gerade angezeigt wird. Erst filtern (z. B. nur Jazz oder nur Lieblinge), dann ziehen.</p>
        <h3>Reinhören</h3>
        <p>Eine Karte anklicken: Dort stehen die Titel mit kurzen Hörproben von Apple Music. Dafür ist eine Internetverbindung nötig, ein Konto nicht. Ist sich die App beim Album nicht sicher, spielt sie nichts Falsches ab, sondern bietet eine Auswahl an – das gewählte Album (samt Cover) wird gemerkt.</p>
        <h3>Cover</h3>
        <p>Die Originalcover werden nach und nach automatisch geladen (Fortschritt unten links) und danach auf dem Rechner aufbewahrt.</p>
        <h3>Neu: Sammeln &amp; Ordnen</h3>
        <ul>
          <li><strong>Sterne &amp; Notizen:</strong> in jeder Platte unter „Unsere Bewertung“ – sortierbar nach Bewertung.</li>
          <li><strong>Wunschliste:</strong> links oben umschalten. Ist eine Wunschplatte gekauft: „Gekauft – ins Regal stellen“.</li>
          <li><strong>Interpreten-Seite:</strong> in einer Platte auf den Namen klicken – mit fehlenden Alben zum Wünschen.</li>
          <li><strong>Liste oder Karten:</strong> Umschalter neben „Sortieren“.</li>
          <li><strong>Mehrere auf einmal:</strong> „Auswählen“, Platten anklicken, dann „Gemeinsam bearbeiten“.</li>
          <li><strong>Regal umsortieren:</strong> nach „Regal-Reihenfolge“ sortieren und Platten an ihren Platz ziehen.</li>
          <li><strong>Strichcode:</strong> beim Hinzufügen „Strichcode … scannen“ – die Webcam liest die Hülle.</li>
          <li><strong>Statistik:</strong> oben rechts.</li>
        </ul>
        <h3>Auf dem iPhone</h3>
        <p>Einstellungen → „iPhone &amp; Abgleich“: einmal mit GitHub verbinden, dann den QR-Code mit dem iPhone scannen und „Zum Home-Bildschirm“ hinzufügen. Alles wird verschlüsselt abgeglichen.</p>
        <h3>Album in Zahlen &amp; Erfolg</h3>
        <p>In jeder Platte: Laufzeit, Label, das wievielte Album – und Charts, Auszeichnungen, das erfolgreichste Jahr, Fans und Hörer.</p>
        <h3>Pflegen</h3>
        <ul>
          <li><strong>Platte hinzufügen:</strong> Albumname eintippen und einen Vorschlag anklicken – Jahr, Genre und Stil werden ergänzt.</li>
          <li><strong>Bearbeiten, Löschen, Liebling:</strong> in der Detailansicht einer Platte. Versehentlich gelöscht? Sofort auf „Rückgängig“ klicken.</li>
        </ul>
        <h3>Speichern &amp; Sicherungen</h3>
        <p>Alles wird sofort und dauerhaft gespeichert. Sicherungen entstehen automatisch. Mehr dazu unter <b>Einstellungen → Daten &amp; Sicherung</b>.</p>
        <h3>Tastenkürzel</h3>
        <ul>
          <li><span class="kbd">${mod} F</span> Suchen · <span class="kbd">${mod} N</span> Neue Platte · <span class="kbd">${mod} R</span> Zufallsplatte · <span class="kbd">${mod} E</span> Excel-Export · <span class="kbd">Esc</span> Schließen</li>
          <li><span class="kbd">${mod} +</span> / <span class="kbd">${mod} −</span> Schrift größer oder kleiner</li>
        </ul>
      </div>
      <div class="modal-foot"><button class="btn btn-primary" data-close>Alles klar</button></div>`, { label: 'Kurzanleitung' });
    const t = $('#h-tour');
    if (t) t.onclick = () => { PR.closeModal(true); setTimeout(() => PR.startTour(), 250); };
  };

  PR.openWelcome = function () {
    const n = PR.records().length;
    if (api.platform === 'web') {
      const standalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
      PR.openModal(`
        <div class="random" style="padding-bottom:0">
          <div class="turntable" style="width:130px;height:130px"><div class="platter slowing"><div class="label" style="--g:#8e3b2b"></div></div></div>
        </div>
        <div class="modal-head" style="justify-content:center;padding-top:4px"><h2>Das Plattenregal ist da</h2></div>
        <div class="modal-body" style="text-align:center">
          <p><strong>${PR.plural(n, 'Platte', 'Platten')}</strong> – alles wie am Computer. Änderungen hier und dort werden automatisch abgeglichen.</p>
          ${standalone ? '' : '<p class="notice info" style="text-align:left;display:block"><strong>Tipp:</strong> Unten auf <em>Teilen</em> <span aria-hidden="true">⎋</span> tippen → <em>Zum Home-Bildschirm</em>. Dann startet Plattenregal wie eine App – ohne Passwort.</p>'}
        </div>
        <div class="modal-foot" style="justify-content:center"><button class="btn btn-lamp" data-close>Los geht’s</button></div>`, { size: 'narrow', label: 'Willkommen' });
      return;
    }
    PR.openModal(`
      <div class="random" style="padding-bottom:0">
        <div class="turntable" style="width:150px;height:150px"><div class="platter slowing"><div class="label" style="--g:#8e3b2b"></div></div></div>
      </div>
      <div class="modal-head" style="justify-content:center;padding-top:4px"><h2>Das Plattenregal ist eingeräumt</h2></div>
      <div class="modal-body" style="text-align:center">
        <p><strong>${PR.plural(n, 'Platte', 'Platten')}</strong> aus der Excel-Liste stehen schon im Regal.</p>
        <p class="muted">Jede Änderung wird sofort dauerhaft gespeichert, Sicherungen entstehen automatisch. Wer die Sammlung in iCloud oder OneDrive ablegen möchte: Einstellungen → „Daten &amp; Sicherung“.</p>
      </div>
      <div class="modal-foot" style="justify-content:center">
        <button class="btn btn-ghost" id="w-help">Kurzanleitung</button>
        <button class="btn btn-lamp" data-close>Los geht’s</button>
      </div>`, { size: 'narrow', label: 'Willkommen' });
    $('#w-help').onclick = () => { PR.closeModal(); PR.openHelp(); };
  };
})();
