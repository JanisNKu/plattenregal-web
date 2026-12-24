/* Einstellungen „iPhone & Abgleich“ (Computer) bzw. „Verbindung“ (iPhone-Web-App). */
(function () {
  'use strict';
  const PR = window.PR;
  const api = window.plattenregal;
  const { $, esc } = PR;
  // GitHub-Seite vorausgefüllt: Name, kein Ablaufdatum, nur Lese-/Schreibrecht auf Dateien
  const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?name=Plattenregal&description=Abgleich%20f%C3%BCr%20Plattenregal%20(iPhone%20und%20Computer)&expires_in=none&contents=write';

  function ago(iso) {
    if (!iso) return 'noch nie';
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'gerade eben';
    if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
    if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
    return PR.formatDate(iso, true);
  }

  function qrSvg(text) {
    if (!window.qrcode) return '';
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
  }

  /** Abschnitt in den Einstellungen füllen. */
  PR.renderSyncSection = async function (box) {
    if (!box) return;
    if (api.platform === 'web') return renderWeb(box);
    let st;
    try { st = await api.syncStatus(); } catch (e) { box.innerHTML = `<h3>iPhone &amp; Abgleich</h3><p>${esc(e.message)}</p>`; return; }
    PR.state.sync = st;
    if (!st.enabled) return renderSetup(box);
    renderConnected(box, st);
  };

  const CODE_WHERE = 'Am anderen Computer: Einstellungen → „iPhone &amp; Abgleich“ → „Weitere Möglichkeiten“ → <b>„Verbindungscode für weiteren Computer kopieren“</b>.';
  const codeRow = '<div class="manual-code"><input id="sy-code" type="password" placeholder="PRV1.…" autocomplete="off" spellcheck="false"><button type="button" class="btn btn-soft btn-sm" data-paste="#sy-code" data-paste-then="#sy-code-go"><span data-icon="paste"></span>Einfügen</button><button class="btn btn-soft btn-sm" id="sy-code-go">Verbinden</button></div>';

  function renderSetup(box) {
    box.innerHTML = `
      <h3>iPhone &amp; Abgleich</h3>
      <p>Damit die Sammlung auch auf dem iPhone läuft, wird sie <strong>verschlüsselt</strong> bei GitHub abgelegt. Ohne den Schlüssel sieht dort niemand etwas. Das iPhone bekommt den Schlüssel einmalig per QR-Code – danach nie wieder ein Passwort.</p>
      <ol class="steps">
        <li><button class="btn btn-soft btn-sm" id="sy-token-link"><span data-icon="external"></span>GitHub-Seite öffnen</button><br>
          <span class="small">Die Seite ist schon ausgefüllt (Name, Berechtigung, kein Ablaufdatum). Falls GitHub nach der Anmeldung fragt: anmelden.</span></li>
        <li>Etwas nach unten scrollen zu <b>„Repository access“</b> → <b>„Only select repositories“</b> → im Auswahlfeld <b>plattenregal</b> und <b>plattenregal-web</b> anhaken.</li>
        <li>Ganz unten auf den grünen Knopf <b>„Generate token“</b> → im Fenster noch einmal <b>„Generate token“</b>.</li>
        <li>Der Schlüssel erscheint einmalig (beginnt mit <code>github_pat_</code>): auf das <b>Kopier-Symbol</b> daneben klicken.</li>
        <li>Hier einfügen und <b>Verbinden</b> klicken:</li>
      </ol>
      <div class="manual-code"><input id="sy-token" type="password" placeholder="github_pat_…" autocomplete="off" spellcheck="false"><button type="button" class="btn btn-soft btn-sm" data-paste="#sy-token" data-paste-then="#sy-connect"><span data-icon="paste"></span>Einfügen</button><button class="btn btn-primary btn-sm" id="sy-connect">Verbinden</button></div>
      <p class="hint" style="margin-top:6px">Tipp: Schlüssel bei GitHub kopieren, dann einfach auf <b>Einfügen</b> klicken – die Verbindung startet von selbst.</p>
      <p class="listen-status" id="sy-state" hidden></p>
      <details class="sy-more" id="sy-code-box"><summary>Weiterer Computer mit Verbindungscode</summary>
        <p class="muted small">${CODE_WHERE} Dann hier einfügen.</p>
        ${codeRow}
      </details>`;
    PR.fillIcons(box);
    $('#sy-token-link', box).onclick = () => api.openExternal(TOKEN_URL);
    const stateEl = $('#sy-state', box);
    const run = async (fn) => {
      stateEl.hidden = false;
      stateEl.innerHTML = '<span class="spinner"></span>Verbindung wird eingerichtet und die Sammlung verschlüsselt hochgeladen …';
      PR.fillIcons(box);
      try {
        await fn();
        PR.toast('Abgleich eingerichtet.');
        PR.renderSyncSection(box);
      } catch (e) {
        if (/anderen Schlüssel/.test(e.message)) {
          // Der Normalfall: Ein anderer Computer ist schon verbunden – dann gehört dieser dazu, statt alles zu ersetzen
          stateEl.innerHTML = `<span>Auf GitHub liegt schon eine Sammlung von einem anderen Computer. Damit dieser hier dieselbe Sammlung zeigt, braucht er den <b>Verbindungscode</b> – bitte unten einfügen. <button class="link-btn" id="sy-force">Anderer Computer nicht mehr da?</button></span>`;
          $('#sy-code-box', box).open = true;
          const token = $('#sy-token', box).value;
          $('#sy-force', box).onclick = async () => {
            const ok = await PR.confirm({ title: 'Sammlung auf GitHub ersetzen?', text: `Auf GitHub steht danach nur noch die Sammlung von diesem Computer (${PR.state.doc.records.filter((r) => !r.wish).length} Platten). Was nur dort gespeichert ist, geht verloren. Andere Computer und iPhones müssen neu verbunden werden.`, yes: 'Ersetzen', danger: true });
            if (ok) { try { await api.syncSetup(token, true); PR.toast('Abgleich eingerichtet.'); } catch (err) { PR.toast(err.message, { error: true }); } }
            PR.openSettings('sync');
          };
        } else stateEl.textContent = e.message;
        stateEl.scrollIntoView({ block: 'start' }); // steht sonst unter dem sichtbaren Rand
      }
    };
    $('#sy-connect', box).onclick = () => run(() => api.syncSetup($('#sy-token', box).value, false));
    $('#sy-token', box).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#sy-connect', box).click(); });
    $('#sy-code-go', box).onclick = () => run(() => api.syncApplyCode($('#sy-code', box).value));
  }

  /** Dieser Computer hat einen anderen Schlüssel als die Sammlung auf GitHub – der QR-Code von hier würde nicht funktionieren. */
  function renderMismatch(box) {
    box.innerHTML = `
      <h3>iPhone &amp; Abgleich</h3>
      <p class="sync-state bad">⚠ Dieser Computer ist nicht mit der Sammlung auf GitHub verbunden.</p>
      <p>Die Sammlung dort gehört zu einem anderen Computer oder hat einen neuen Schlüssel bekommen. Mit dem <strong>Verbindungscode</strong> geht es wieder. Die Platten hier werden vorher gesichert.</p>
      <p class="muted small">${CODE_WHERE}</p>
      ${codeRow}
      <p class="listen-status" id="sy-state" hidden></p>
      <div class="btn-row" style="margin-top:14px"><button class="btn btn-ghost btn-sm" id="sy-now"><span data-icon="restore"></span>Noch einmal versuchen</button><button class="btn btn-ghost btn-sm" id="sy-off">Abgleich beenden</button></div>`;
    PR.fillIcons(box);
    const stateEl = $('#sy-state', box);
    $('#sy-code-go', box).onclick = async () => {
      stateEl.hidden = false;
      stateEl.innerHTML = '<span class="spinner"></span>Verbindung wird eingerichtet …';
      try { await api.syncApplyCode($('#sy-code', box).value); PR.toast('Verbunden.'); PR.renderSyncSection(box); } catch (e) { stateEl.textContent = e.message; }
    };
    $('#sy-now', box).onclick = async () => { try { await api.syncNow(); } catch {} PR.renderSyncSection(box); };
    $('#sy-off', box).onclick = async () => { await api.syncDisable(); PR.renderSyncSection(box); };
  }

  function renderConnected(box, st) {
    if (/Schlüssel passt nicht/.test(st.lastError || '')) return renderMismatch(box);
    const expired = /ungültig oder abgelaufen/.test(st.lastError || '');
    box.innerHTML = `
      <h3>iPhone &amp; Abgleich</h3>
      <div class="sync-grid">
        <div class="qr-box">${qrSvg(st.link)}</div>
        <div>
          <p><strong>Auf dem iPhone:</strong> Kamera-App öffnen und diesen QR-Code scannen → in Safari öffnen → unten auf <em>Teilen</em> → <em>Zum Home-Bildschirm</em>. Fertig – kein Passwort nötig.</p>
          <p class="muted small">Wer den QR-Code oder den Link hat, kann die Sammlung öffnen. Also nicht weitergeben. Bei Verlust eines iPhones: „Neuen Schlüssel erzeugen“.</p>
          <p class="sync-state ${st.lastError ? 'bad' : 'good'}" id="sy-status">${st.lastError ? '⚠ ' + esc(st.lastError) : '✓ Abgeglichen ' + ago(st.lastSync)}</p>
          <div class="btn-row">
            <button class="btn btn-soft btn-sm" id="sy-now"><span data-icon="restore"></span>Jetzt abgleichen</button>
            <button class="btn btn-ghost btn-sm" id="sy-copy">Link kopieren</button>
          </div>
        </div>
      </div>
      <details class="sy-more"${expired ? ' open' : ''}><summary>Weitere Möglichkeiten</summary>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn btn-ghost btn-sm" id="sy-code">Verbindungscode für weiteren Computer kopieren</button>
          <button class="btn btn-ghost btn-sm" id="sy-rotate">Neuen Schlüssel erzeugen</button>
          <button class="btn btn-ghost btn-sm" id="sy-newtoken">GitHub-Zugangsschlüssel erneuern</button>
          <button class="btn btn-ghost btn-sm" id="sy-off">Abgleich beenden</button>
        </div>
        <div class="manual-code" id="sy-token-row"${expired ? '' : ' hidden'} style="margin-top:10px"><input id="sy-token2" type="password" placeholder="neuer github_pat_…" autocomplete="off"><button type="button" class="btn btn-soft btn-sm" data-paste="#sy-token2" data-paste-then="#sy-token-save"><span data-icon="paste"></span>Einfügen</button><button class="btn btn-soft btn-sm" id="sy-token-save">Speichern</button></div>
        <p class="muted small">Gespeichert wird verschlüsselt im privaten Repo ${esc(st.owner)}/${esc(st.repo)} (Zweig „daten“). Die iPhone-Seite: ${esc(st.owner.toLowerCase())}.github.io/${esc(st.webRepo)}</p>
      </details>`;
    PR.fillIcons(box);
    const status = $('#sy-status', box);
    $('#sy-now', box).onclick = async () => {
      status.className = 'sync-state';
      status.innerHTML = '<span class="spinner"></span> Abgleich läuft …';
      await PR.flushSave();
      try { const s = await api.syncNow(); status.className = 'sync-state ' + (s.lastError ? 'bad' : 'good'); status.textContent = s.lastError ? '⚠ ' + s.lastError : '✓ Abgeglichen ' + ago(s.lastSync); } catch (e) { status.textContent = '⚠ ' + e.message; }
    };
    $('#sy-copy', box).onclick = async () => { try { await navigator.clipboard.writeText(st.link); PR.toast('Link kopiert – nur an eigene Geräte schicken.'); } catch { PR.toast('Kopieren ging nicht.', { error: true }); } };
    $('#sy-code', box).onclick = async () => {
      const code = await api.syncCode();
      try { await navigator.clipboard.writeText(code); PR.toast('Verbindungscode kopiert. Er enthält den Schlüssel – nur auf eigenen Computern einfügen.', { duration: 7000 }); } catch {}
    };
    $('#sy-rotate', box).onclick = async () => {
      const ok = await PR.confirm({ title: 'Neuen Schlüssel erzeugen?', text: 'Alle iPhones und Links, die bisher verbunden waren, sehen die Sammlung danach nicht mehr und müssen den neuen QR-Code scannen.', yes: 'Neuen Schlüssel erzeugen', danger: true });
      if (!ok) return PR.openSettings('sync');
      try { await api.syncRotate(); PR.toast('Neuer Schlüssel ist aktiv.'); } catch (e) { PR.toast(e.message, { error: true }); }
      PR.openSettings('sync');
    };
    $('#sy-newtoken', box).onclick = () => { $('#sy-token-row', box).hidden = false; $('#sy-token2', box).focus(); };
    $('#sy-token-save', box).onclick = async () => {
      try { await api.syncToken($('#sy-token2', box).value); PR.toast('Zugangsschlüssel erneuert.'); PR.renderSyncSection(box); } catch (e) { PR.toast(e.message, { error: true }); }
    };
    $('#sy-off', box).onclick = async () => {
      const ok = await PR.confirm({ title: 'Abgleich beenden?', text: 'Dieser Computer gleicht dann nicht mehr mit GitHub ab. Die Sammlung hier bleibt vollständig erhalten.', yes: 'Beenden' });
      if (ok) await api.syncDisable();
      PR.openSettings('sync');
    };
  }

  /* ---------- iPhone-Web-App ---------- */
  function renderWeb(box) {
    const st = api.webStatus ? api.webStatus() : {};
    box.innerHTML = `
      <h3>Verbindung</h3>
      <p class="sync-state ${st.lastError ? 'bad' : 'good'}">${st.lastError ? '⚠ ' + esc(st.lastError) : '✓ Mit dem Plattenregal verbunden – abgeglichen ' + ago(st.lastSync)}</p>
      <p class="muted small">Änderungen hier landen automatisch auf dem Computer und umgekehrt. Ohne Internet wird gesammelt und später abgeglichen.</p>
      <div class="btn-row">
        <button class="btn btn-soft btn-sm" id="sy-now"><span data-icon="restore"></span>Jetzt abgleichen</button>
        <button class="btn btn-ghost btn-sm" id="sy-forget">Dieses Gerät abmelden</button>
      </div>`;
    PR.fillIcons(box);
    $('#sy-now', box).onclick = async () => {
      await PR.flushSave();
      try { await api.syncNow(); PR.toast('Abgeglichen.'); } catch (e) { PR.toast(e.message, { error: true }); }
      PR.renderSyncSection(box);
    };
    $('#sy-forget', box).onclick = async () => {
      const ok = await PR.confirm({ title: 'Gerät abmelden?', text: 'Der Schlüssel wird von diesem Gerät gelöscht. Zum erneuten Öffnen den QR-Code vom Computer scannen.', yes: 'Abmelden', danger: true });
      if (ok) api.forgetDevice();
    };
  }
})();
