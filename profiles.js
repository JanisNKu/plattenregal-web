/* Personen wie bei Netflix: „Wer hört gerade?“ – eigene Favoriten und Wunschliste je Person, die Sammlung bleibt gemeinsam. */
(function () {
  'use strict';
  const PR = window.PR;
  const api = window.plattenregal;
  const { $, esc } = PR;

  const COLORS = ['#e0614a', '#e6a54a', '#c9c65a', '#7fb069', '#3fb5a8', '#4f9dd9', '#9b6fd6', '#d65f9c'];
  const ASK_LS = 'plattenregal.profileAsk';
  let overlay = null;

  const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();
  const disc = (p, cls) => `<span class="pf-disc ${cls || ''}" style="--c:${esc(p.color || COLORS[0])}" aria-hidden="true"><b>${esc(initial(p.name))}</b></span>`;

  /** Beim Start fragen, wer hört? Am Computer (oft gemeinsam genutzt) ja, auf dem eigenen iPhone nein. */
  PR.profileAsk = {
    get() { try { const v = localStorage.getItem(ASK_LS); if (v === '1' || v === '0') return v === '1'; } catch {} return api.platform !== 'web'; },
    set(on) { try { localStorage.setItem(ASK_LS, on ? '1' : '0'); } catch {} }
  };

  /** Kleiner Knopf oben mit der aktiven Person. */
  PR.renderProfileChip = function () {
    const b = $('#btn-profile');
    const p = PR.profile();
    b.hidden = !p;
    if (!p) return;
    b.innerHTML = `${disc(p, 'pf-disc-sm')}<span class="pf-chip-name">${esc(p.name)}</span>`;
    b.title = `${p.name} – Person wechseln`;
    b.setAttribute('aria-label', `Angemeldet als ${p.name}. Person wechseln`);
  };
  $('#btn-profile').addEventListener('click', () => PR.openProfiles());

  /** Beim Start (und wenn die eigene Person anderswo gelöscht wurde): Auswahl zeigen, falls nötig. */
  PR.profileGate = function (onlyIfMissing) {
    if (overlay) return;
    const list = PR.profiles();
    if (!list.length) { if (!onlyIfMissing) PR.openProfiles({ create: true, first: true }); return; }
    if (!PR.profile()) { PR.openProfiles({ required: true }); return; }
    if (!onlyIfMissing && list.length > 1 && PR.profileAsk.get()) PR.openProfiles({ required: true });
  };

  function close() {
    if (!overlay) return;
    const o = overlay;
    overlay = null;
    o.classList.add('closing');
    setTimeout(() => o.remove(), 220);
    document.removeEventListener('keydown', onKey, true);
  }
  function onKey(e) {
    if (e.key === 'Escape' && overlay && PR.profile()) { e.stopPropagation(); e.preventDefault(); close(); }
  }

  /** Auswahl öffnen. opts: create (neue Person), first (allererstes Profil), required (ohne Wahl kein Schließen). */
  PR.openProfiles = function (opts = {}) {
    if (PR.closeDetail && PR.drawerOpen && PR.drawerOpen()) PR.closeDetail();
    if (PR.modalOpen && PR.modalOpen()) PR.closeModal(true);
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'profiles';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-labelledby', 'pf-title');
      document.body.appendChild(overlay);
      document.addEventListener('keydown', onKey, true);
    }
    if (opts.create || opts.edit) renderEdit(opts); else renderPick(opts);
  };

  function renderPick(opts) {
    const list = PR.profiles();
    const cur = PR.profile();
    const managing = !!opts.manage;
    overlay.innerHTML = `
      <div class="pf-inner${managing ? ' managing' : ''}">
        <h1 id="pf-title">${managing ? 'Profile bearbeiten' : 'Wer hört gerade?'}</h1>
        <p class="pf-sub">${managing ? 'Person antippen zum Ändern.' : 'Jede Person hat eigene Favoriten und eine eigene Wunschliste. Die Sammlung ist für alle gleich.'}</p>
        <div class="pf-grid">
          ${list.map((p) => `<button class="pf-item${cur && cur.id === p.id && !managing ? ' current' : ''}" data-pf="${esc(p.id)}">${disc(p)}<span class="pf-name">${esc(p.name)}</span>${managing ? '<span class="pf-edit" aria-hidden="true">✎</span>' : ''}</button>`).join('')}
          ${managing || list.length >= 8 ? '' : `<button class="pf-item pf-add" data-pf-add><span class="pf-disc pf-disc-add" aria-hidden="true"><b>+</b></span><span class="pf-name">Person hinzufügen</span></button>`}
        </div>
        <div class="pf-actions">
          <button class="btn btn-soft" data-pf-manage>${managing ? 'Fertig' : '✎ Profile bearbeiten'}</button>
          ${cur && !opts.required && !managing ? '<button class="btn btn-ghost" data-pf-close>Zurück</button>' : ''}
        </div>
        ${list.length > 1 && !managing ? `<label class="pf-ask"><input type="checkbox" data-pf-ask ${PR.profileAsk.get() ? 'checked' : ''}> Auf diesem Gerät beim Start fragen</label>` : ''}
      </div>`;
    overlay.querySelectorAll('[data-pf]').forEach((b) => (b.onclick = () => {
      if (managing) return renderEdit({ edit: b.dataset.pf });
      const p = list.find((x) => x.id === b.dataset.pf);
      const changed = !cur || cur.id !== p.id;
      PR.useProfile(p.id);
      close();
      if (changed) PR.toast(`Hallo, ${p.name}!`, { duration: 2500, key: 'profile' });
    }));
    const add = overlay.querySelector('[data-pf-add]');
    if (add) add.onclick = () => renderEdit({ create: true, back: opts });
    overlay.querySelector('[data-pf-manage]').onclick = () => renderPick(Object.assign({}, opts, { manage: !managing }));
    const cl = overlay.querySelector('[data-pf-close]');
    if (cl) cl.onclick = close;
    const ask = overlay.querySelector('[data-pf-ask]');
    if (ask) ask.onchange = () => PR.profileAsk.set(ask.checked);
    const focus = overlay.querySelector('.pf-item.current') || overlay.querySelector('.pf-item');
    if (focus) focus.focus({ preventScroll: true });
  }

  function renderEdit(opts) {
    const editing = opts.edit ? PR.profiles().find((p) => p.id === opts.edit) : null;
    const used = new Set(PR.profiles().map((p) => p.color));
    let color = editing ? editing.color : (COLORS.find((c) => !used.has(c)) || COLORS[0]);
    const canDelete = editing && PR.profiles().length > 1;
    // Nur wer die App schon benutzt hat, hat „bisherige“ Favoriten und Wünsche
    const legacy = opts.first && PR.state.doc.records.some((r) => r.favorite || r.wish);
    overlay.innerHTML = `
      <form class="pf-inner pf-form" autocomplete="off">
        <h1 id="pf-title">${opts.first ? 'Wer bist du?' : editing ? 'Profil bearbeiten' : 'Neue Person'}</h1>
        ${opts.first ? `<p class="pf-sub">Jede Person bekommt eigene Favoriten und eine eigene Wunschliste – wie bei Netflix. Die Sammlung bleibt für alle gleich.${legacy ? '<br><strong>Die bisherigen Favoriten und Wünsche bekommt dieses erste Profil.</strong>' : ''}</p>` : ''}
        <div class="pf-preview">${disc({ name: editing ? editing.name : '', color }, 'pf-disc-big')}</div>
        <label class="field pf-field"><span>Name</span><input id="pf-name" maxlength="20" value="${esc(editing ? editing.name : '')}" placeholder="${opts.first ? 'z. B. dein Vorname' : 'z. B. Papa'}" autocapitalize="words" spellcheck="false" required></label>
        <div class="pf-colors" role="radiogroup" aria-label="Farbe">${COLORS.map((c) => `<button type="button" role="radio" class="pf-color" data-color="${c}" style="--c:${c}" aria-checked="${c === color}" aria-label="Farbe ${c}"></button>`).join('')}</div>
        <p class="pf-error" id="pf-error" role="alert" hidden></p>
        <div class="pf-actions">
          <button class="btn btn-lamp" type="submit">${opts.first ? 'Los geht’s' : 'Speichern'}</button>
          ${opts.first ? '' : '<button class="btn btn-ghost" type="button" data-pf-back>Abbrechen</button>'}
        </div>
        ${canDelete ? '<button class="link-btn pf-delete" type="button" data-pf-del>Profil löschen</button>' : ''}
      </form>`;
    const name = $('#pf-name', overlay);
    const preview = () => { overlay.querySelector('.pf-preview').innerHTML = disc({ name: name.value, color }, 'pf-disc-big'); };
    name.addEventListener('input', preview);
    overlay.querySelectorAll('[data-color]').forEach((b) => (b.onclick = () => {
      color = b.dataset.color;
      overlay.querySelectorAll('[data-color]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      preview();
    }));
    const back = () => renderPick(editing ? { manage: true } : (opts.back || {}));
    const bk = overlay.querySelector('[data-pf-back]');
    if (bk) bk.onclick = back;
    overlay.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const n = name.value.trim().replace(/\s+/g, ' ');
      const err = $('#pf-error', overlay);
      const taken = PR.profiles().some((p) => p.name.toLowerCase() === n.toLowerCase() && (!editing || p.id !== editing.id));
      if (!n || taken) { err.hidden = false; err.textContent = n ? 'Diesen Namen gibt es schon.' : 'Bitte einen Namen eintragen.'; name.focus(); return; }
      if (editing) { PR.updateProfile(editing.id, { name: n, color }); return back(); }
      const p = PR.addProfile({ name: n, color });
      PR.useProfile(p.id);
      close();
      PR.toast(opts.first ? `Hallo, ${p.name}! Weitere Personen kommen oben über deinen Namen dazu.` : `Profil „${p.name}“ angelegt.`, { duration: 6000, key: 'profile' });
    };
    const del = overlay.querySelector('[data-pf-del]');
    if (del) del.onclick = () => {
      const wishes = PR.allWishes().filter((r) => PR.wishOwner(r) === editing.id).length;
      overlay.querySelector('.pf-actions').outerHTML = `<div class="pf-confirm"><p><strong>„${esc(editing.name)}“ löschen?</strong> Die Favoriten${wishes ? ` und ${wishes === 1 ? 'der eine Wunsch' : `die ${wishes} Wünsche`}` : ''} dieser Person verschwinden auf allen Geräten. Die Sammlung bleibt.</p><div class="pf-actions"><button class="btn btn-danger" type="button" data-pf-yes>Löschen</button><button class="btn btn-ghost" type="button" data-pf-no>Abbrechen</button></div></div>`;
      del.remove();
      overlay.querySelector('[data-pf-no]').onclick = () => renderEdit(opts);
      overlay.querySelector('[data-pf-yes]').onclick = () => {
        PR.removeProfile(editing.id);
        if (!PR.profile()) renderPick({ required: true }); else renderPick({ manage: true });
      };
    };
    setTimeout(() => name.focus(), 50);
  }
})();
