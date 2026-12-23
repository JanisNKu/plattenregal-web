/* Papierkorb: gelöschte Platten 60 Tage lang zurückholen – auf allen Geräten. */
(function () {
  'use strict';
  const PR = window.PR;
  const { $, esc } = PR;

  function ago(iso) {
    const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
    if (d <= 0) return 'heute';
    if (d === 1) return 'gestern';
    return `vor ${d} Tagen`;
  }

  PR.openTrash = function () {
    const m = PR.openModal(`
      <div class="modal-head"><h2>Papierkorb</h2><button class="close-x" data-close aria-label="Schließen">×</button></div>
      <div class="modal-body"><p class="hint" style="margin-bottom:12px">Gelöschte Platten bleiben hier 60 Tage. Zurückgeholte stehen wieder an ihrem alten Platz im Regal.</p><ul class="trash-list" id="tr-list"></ul></div>
      <div class="modal-foot"><button class="btn btn-ghost left" id="tr-empty">Papierkorb leeren</button><button class="btn btn-primary" data-close>Fertig</button></div>`, { size: 'narrow', label: 'Papierkorb' });
    const render = () => {
      const list = PR.trashList();
      $('#tr-empty', m).hidden = !list.length;
      $('#tr-list', m).innerHTML = list.length ? list.map((e) => `
        <li style="--g:${PR.genreColor(e.rec.genre)}">
          <span class="art trash-art">${PR.artHtml(e.rec, 100)}</span>
          <span class="trash-text"><strong>${esc(e.rec.album)}</strong><small>${esc(e.rec.artist)}${e.rec.wish ? ' · Wunsch' : ''}</small><small class="muted">Gelöscht ${ago(e.at)}${e.by ? ' von ' + esc(e.by) : ''}</small></span>
          <button class="btn btn-soft btn-sm" data-restore="${esc(e.id)}"><span data-icon="restore"></span>Zurückholen</button>
        </li>`).join('') : '<li class="trash-empty"><span class="muted">Der Papierkorb ist leer.</span></li>';
      PR.fillIcons(m);
      m.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = () => {
        const e = list.find((x) => x.id === b.dataset.restore);
        PR.restoreFromTrash([b.dataset.restore]);
        PR.toast(`„${e.rec.album}“ ist wieder da.`, { action: 'Ansehen', onAction: () => { PR.closeModal(true); PR.openDetail(e.id); } });
        render();
      }));
    };
    $('#tr-empty', m).onclick = async () => {
      const n = PR.trashList().length;
      const ok = await PR.confirm({ title: 'Papierkorb leeren?', text: `${PR.plural(n, 'Platte wird', 'Platten werden')} endgültig gelöscht – auf allen Geräten. Das lässt sich nicht rückgängig machen.`, yes: 'Endgültig löschen', danger: true });
      if (ok) { PR.emptyTrash(); PR.toast('Papierkorb geleert.'); } else PR.openTrash();
    };
    render();
  };
})();
