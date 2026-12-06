/* Speicherort, Sicherungen, Excel-Export/-Import, Hilfe. */
(function () {
  'use strict';
  const PR = window.PR;
  const L = window.VinylLogic;
  const api = window.plattenregal;
  const { $, esc } = PR;

  PR.openSettings = async function (focusSection) {
    let info, backups;
    try {
      [info, backups] = await Promise.all([api.locationInfo(), api.listBackups()]);
    } catch (e) { PR.toast(e.message, { error: true }); return; }
    const current = info.dataDir;
    const cloudButtons = info.cloud.filter((c) => c.target.toLowerCase() !== current.toLowerCase())
      .map((c, i) => `<button class="btn btn-soft btn-sm" data-cloud="${i}"><span data-icon="${c.isDefault ? 'folder' : 'cloud'}"></span>${c.isDefault ? 'Zurück in „Dokumente“' : 'In ' + esc(c.label) + ' speichern'}</button>`).join('');
    const cloudList = info.cloud.filter((c) => c.target.toLowerCase() !== current.toLowerCase());

    const m = PR.openModal(`
      <div class="modal-head"><h2>Einstellungen</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body">
        <section class="settings-section" id="st-display">
          <h3>Darstellung</h3>
          <p>Gilt für dieses Gerät. Die Änderung ist sofort zu sehen.</p>
          <div class="fs-choices" role="group" aria-label="Schriftgröße">
            <button data-fs="1"><b style="font-size:20px">Aa</b>Normal</button>
            <button data-fs="2"><b style="font-size:25px">Aa</b>Groß</button>
            <button data-fs="3"><b style="font-size:30px">Aa</b>Sehr groß</button>
          </div>
          <button class="switch-row" id="st-contrast"><span><strong>Kräftigere Farben</strong><small>Hellere Schrift und deutlichere Rahmen – leichter zu lesen</small></span><i aria-hidden="true"></i></button>
        </section>
        <section class="settings-section" id="st-sync"></section>
        <section class="settings-section desktop-only">
          <h3>Hier liegt die Sammlung</h3>
          <p>Jede Änderung wird sofort gespeichert. Liegt die Sammlung in iCloud Drive oder OneDrive, ist sie auf allen Rechnern aktuell, auf denen Plattenregal denselben Ordner verwendet.</p>
          <p class="path">${esc(current)}</p>
          <div class="btn-row">
            <button class="btn btn-soft btn-sm" id="st-open"><span data-icon="folder"></span>Ordner zeigen</button>
            ${cloudButtons}
            <button class="btn btn-soft btn-sm" id="st-choose"><span data-icon="folder"></span>Anderen Ordner wählen …</button>
          </div>
        </section>
        <section class="settings-section desktop-only">
          <h3>Sicherungen</h3>
          <p>Automatisch einmal am Tag, beim Beenden und vor größeren Änderungen. Die letzten 40 Sicherungen werden aufbewahrt.</p>
          <div class="btn-row">
            <button class="btn btn-soft btn-sm" id="st-backup"><span data-icon="restore"></span>Jetzt sichern</button>
            <button class="btn btn-ghost btn-sm" id="st-backups-open"><span data-icon="folder"></span>Sicherungsordner zeigen</button>
          </div>
          <ul class="backup-list" id="st-list"></ul>
        </section>
        <section class="settings-section desktop-only">
          <h3>Cover</h3>
          <p id="st-cover-text"></p>
          <div class="btn-row"><button class="btn btn-soft btn-sm" id="st-cover"><span data-icon="search"></span>Fehlende Cover erneut suchen</button></div>
        </section>
        <section class="settings-section" id="st-services">
          <h3>Musikdienste</h3>
          <p>Hörer- und Abspielzahlen kommen von Last.fm. Dafür braucht es einen kostenlosen API-Schlüssel: bei Last.fm anmelden, <button class="link-btn" id="st-lastfm-link">API-Konto anlegen</button> (Name z. B. „Plattenregal“, sonst nichts nötig) und den „API key“ hier einfügen. Er gilt dann auch auf dem iPhone.</p>
          <div class="manual-code"><input id="st-lastfm" placeholder="Last.fm API key (32 Zeichen)" autocomplete="off" spellcheck="false" value=""><button type="button" class="btn btn-soft btn-sm" data-paste="#st-lastfm" data-paste-then="#st-lastfm-save"><span data-icon="paste"></span>Einfügen</button><button class="btn btn-soft btn-sm" id="st-lastfm-save">Speichern</button></div>
          <p class="hint" id="st-lastfm-state" style="margin-top:6px"></p>
        </section>
        <section class="settings-section desktop-only">
          <h3>Excel</h3>
          <p>Die ganze Sammlung als Excel-Datei speichern – zum Ausdrucken, Weitergeben oder Weiterverarbeiten.</p>
          <div class="btn-row">
            <button class="btn btn-soft btn-sm" id="st-export"><span data-icon="sheet"></span>Als Excel-Datei exportieren …</button>
            <button class="btn btn-ghost btn-sm" id="st-import"><span data-icon="sheet"></span>Platten aus Excel-Datei übernehmen …</button>
          </div>
        </section>
      </div>
      <div class="modal-foot"><span class="hint left">Plattenregal ${esc(PR.state.version || '')}</span><button class="btn btn-primary" data-close>Fertig</button></div>`, { size: 'wide', label: 'Speicherort und Sicherungen' });

    const renderBackups = (list) => {
      $('#st-list', m).innerHTML = list.length ? list.slice(0, 12).map((b) => `<li>
        <div><strong>${PR.formatDate(b.date, true)}</strong><br><small>${b.count !== null ? PR.plural(b.count, 'Platte', 'Platten') : ''}${b.reason ? ' · ' + esc(b.reason) : ''}</small></div>
        <button class="btn btn-ghost btn-sm" data-restore="${esc(b.name)}">Wiederherstellen</button></li>`).join('')
        : '<li><span class="muted">Noch keine Sicherung vorhanden.</span></li>';
      m.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = () => restore(b.dataset.restore, list.find((x) => x.name === b.dataset.restore))));
    };
    renderBackups(backups);

    const cs = PR.coverStats();
    $('#st-cover-text', m).textContent = `Originalcover werden automatisch gesucht (Cover Art Archive und Apple Music) und auf diesem Rechner zwischengespeichert. Gefunden: ${cs.withCover} von ${cs.total} Platten${cs.missing ? `, für ${cs.missing} gibt es bisher keins` : ''}. Ein falsches Cover lässt sich in der Platte unter „Falsches Album? Richtiges auswählen“ ändern.`;
    $('#st-cover', m).onclick = () => { PR.startCoverSearch(true); PR.toast('Die Cover-Suche läuft im Hintergrund – Fortschritt unten links.'); };
    const lf = $('#st-lastfm', m);
    const lfKey = PR.getSetting('lastfmKey') || '';
    lf.value = lfKey;
    $('#st-lastfm-state', m).textContent = lfKey ? '✓ Schlüssel ist eingetragen.' : 'Noch kein Schlüssel eingetragen.';
    $('#st-lastfm-link', m).onclick = () => api.openExternal('https://www.last.fm/api/account/create');
    $('#st-lastfm-save', m).onclick = () => {
      const v = lf.value.trim();
      if (v && !/^[0-9a-f]{32}$/i.test(v)) { PR.toast('Ein Last.fm-Schlüssel besteht aus 32 Zeichen (0–9, a–f).', { error: true }); return; }
      PR.setSetting('lastfmKey', v);
      // Zwischengespeicherte Erfolgsdaten neu laden lassen
      for (const r of PR.all()) if (r.fame && !r.fame.lastfm) delete r.fame;
      $('#st-lastfm-state', m).textContent = v ? '✓ Schlüssel gespeichert.' : 'Schlüssel entfernt.';
      PR.toast(v ? 'Last.fm-Schlüssel gespeichert.' : 'Last.fm-Schlüssel entfernt.');
    };
    const renderDisplay = () => {
      const d = PR.display.get();
      m.querySelectorAll('[data-fs]').forEach((b) => b.setAttribute('aria-pressed', String(String(d.fs) === b.dataset.fs)));
      $('#st-contrast', m).setAttribute('aria-pressed', String(d.contrast));
    };
    m.querySelectorAll('[data-fs]').forEach((b) => (b.onclick = () => { PR.display.set({ fs: parseInt(b.dataset.fs, 10) }); renderDisplay(); }));
    $('#st-contrast', m).onclick = () => { PR.display.set({ contrast: !PR.display.get().contrast }); renderDisplay(); };
    renderDisplay();
    PR.renderSyncSection($('#st-sync', m));
    if (focusSection === 'lastfm') setTimeout(() => { $('#st-services', m).scrollIntoView({ block: 'center' }); lf.focus(); }, 60);
    $('#st-open', m).onclick = () => api.openDataFolder();
    $('#st-backups-open', m).onclick = () => api.openBackupFolder();
    $('#st-backup', m).onclick = async () => {
      await PR.flushSave();
      try { await api.backupNow(); renderBackups(await api.listBackups()); PR.toast('Sicherung erstellt.'); } catch (e) { PR.toast(e.message, { error: true }); }
    };
    $('#st-export', m).onclick = () => PR.exportExcel();
    $('#st-import', m).onclick = () => PR.importExcel();
    $('#st-choose', m).onclick = async () => {
      try {
        const target = await api.chooseLocation();
        if (target) moveTo(target);
      } catch (e) { PR.toast(e.message, { error: true }); }
    };
    m.querySelectorAll('[data-cloud]').forEach((b) => (b.onclick = async () => {
      const c = cloudList[parseInt(b.dataset.cloud, 10)];
      try { moveTo(await api.inspectLocation(c.dir)); } catch (e) { PR.toast(e.message, { error: true }); }
    }));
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
      PR.openSettings();
    } catch (e) { PR.toast(e.message, { error: true, duration: 8000 }); }
  }

  /* ---------- Excel ---------- */
  PR.exportExcel = async function () {
    try {
      const file = await api.exportExcel(PR.all());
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
        <h3>Schrift zu klein?</h3>
        <p>Unter <b>Einstellungen → Darstellung</b> die Schrift auf „Groß“ oder „Sehr groß“ stellen. „Kräftigere Farben“ macht blasse Schrift heller. Das gilt jeweils für das Gerät, auf dem man es einstellt.</p>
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
          <li><strong>Statistik:</strong> Balken-Symbol oben rechts.</li>
        </ul>
        <h3>Auf dem iPhone</h3>
        <p>Zahnrad → „iPhone &amp; Abgleich“: einmal mit GitHub verbinden, dann den QR-Code mit dem iPhone scannen und „Zum Home-Bildschirm“ hinzufügen. Alles wird verschlüsselt abgeglichen.</p>
        <h3>Album in Zahlen &amp; Erfolg</h3>
        <p>In jeder Platte: Laufzeit, Label, das wievielte Album – und Charts, Auszeichnungen, das erfolgreichste Jahr, Fans und Hörer.</p>
        <h3>Pflegen</h3>
        <ul>
          <li><strong>Platte hinzufügen:</strong> Albumname eintippen und einen Vorschlag anklicken – Jahr, Genre und Stil werden ergänzt.</li>
          <li><strong>Bearbeiten, Löschen, Liebling:</strong> in der Detailansicht einer Platte. Versehentlich gelöscht? Sofort auf „Rückgängig“ klicken.</li>
        </ul>
        <h3>Speichern &amp; Sicherungen</h3>
        <p>Alles wird sofort und dauerhaft gespeichert. Sicherungen entstehen automatisch. Speicherort, Sicherungen und Excel-Export über das Zahnrad oben rechts.</p>
        <h3>Tastenkürzel</h3>
        <ul>
          <li><span class="kbd">${mod} F</span> Suchen · <span class="kbd">${mod} N</span> Neue Platte · <span class="kbd">${mod} R</span> Zufallsplatte · <span class="kbd">${mod} E</span> Excel-Export · <span class="kbd">Esc</span> Schließen</li>
          <li><span class="kbd">${mod} +</span> / <span class="kbd">${mod} −</span> Schrift größer oder kleiner</li>
        </ul>
      </div>
      <div class="modal-foot"><button class="btn btn-primary" data-close>Alles klar</button></div>`, { label: 'Kurzanleitung' });
  };

  PR.openWelcome = function () {
    const n = PR.records().length;
    if (api.platform === 'web') {
      const standalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
      PR.openModal(`
        <div class="random" style="padding-bottom:0">
          <div class="turntable" style="width:130px;height:130px"><div class="platter slowing"><div class="label" style="--g:#8e3b2b;font-size:13px">Hallo</div></div></div>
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
        <div class="turntable" style="width:150px;height:150px"><div class="platter slowing"><div class="label" style="--g:#8e3b2b;font-size:14px">Willkommen</div></div></div>
      </div>
      <div class="modal-head" style="justify-content:center;padding-top:4px"><h2>Das Plattenregal ist eingeräumt</h2></div>
      <div class="modal-body" style="text-align:center">
        <p><strong>${PR.plural(n, 'Platte', 'Platten')}</strong> aus der Excel-Liste stehen schon im Regal.</p>
        <p class="muted">Jede Änderung wird sofort dauerhaft gespeichert, Sicherungen entstehen automatisch. Wer die Sammlung in iCloud oder OneDrive ablegen möchte: Zahnrad oben rechts.</p>
      </div>
      <div class="modal-foot" style="justify-content:center">
        <button class="btn btn-ghost" id="w-help">Kurzanleitung</button>
        <button class="btn btn-lamp" data-close>Los geht’s</button>
      </div>`, { size: 'narrow', label: 'Willkommen' });
    $('#w-help').onclick = () => { PR.closeModal(); PR.openHelp(); };
  };
})();
