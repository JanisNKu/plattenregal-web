/* Hilfsmittel für die Oberfläche: Symbole, Farben, Dialoge, Meldungen. */
(function () {
  'use strict';
  const PR = (window.PR = window.PR || {});

  /** Großen Baustein erst laden, wenn er gebraucht wird. */
  const scripts = new Map();
  PR.loadScript = function (src) {
    if (!scripts.has(src)) {
      scripts.set(src, new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.onload = () => resolve();
        s.onerror = () => { scripts.delete(src); s.remove(); reject(new Error('Baustein konnte nicht geladen werden.')); };
        s.src = src;
        document.head.appendChild(s);
      }));
    }
    return scripts.get(src);
  };
  PR.loadZXing = () => PR.loadScript('vendor/zxing.min.js').then(() => window.ZXing);

  const S = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
  PR.icons = {
    search: S('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
    dice: S('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor"/>'),
    plus: S('<path d="M12 5v14M5 12h14"/>'),
    gear: S('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    heart: S('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>'),
    heartFill: S('<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" fill="currentColor"/>'),
    flag: S('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
    copy: S('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
    play: S('<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>'),
    pause: S('<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>'),
    edit: S('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    trash: S('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>'),
    external: S('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    close: S('<path d="M6 6l12 12M18 6L6 18"/>'),
    warn: S('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>'),
    info: S('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>'),
    shelf: S('<path d="M3 4v16M21 4v16M3 20h18M3 12h18"/><path d="M6 12V6M9 12V7M12 12V5M15 20v-6M18 20v-5"/>'),
    music: S('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
    folder: S('<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    cloud: S('<path d="M7 18a5 5 0 0 1-.5-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1 0 9z"/>'),
    sheet: S('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>'),
    check: S('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'stroke-width="2.6"'),
    chart: S('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    grid: S('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
    list: S('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>'),
    select: S('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
    barcode: S('<path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/>'),
    gift: S('<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8c-1.5-3-5-4-5-1.5S10 8 12 8zM12 8c1.5-3 5-4 5-1.5S14 8 12 8z"/>'),
    user: S('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    camera: S('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
    paste: S('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 10h6M9 14h6"/>'),
    dots: S('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>'),
    help: S('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17.5v.5"/>'),
    palette: S('<path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.7 0-.9.8-1.6 1.8-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="11" cy="7.3" r="1.2" fill="currentColor"/><circle cx="15.8" cy="8.5" r="1.2" fill="currentColor"/>'),
    phone: S('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.500h2"/>'),
    safe: S('<path d="M4 7l8-4 8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
    update: S('<path d="M12 4v11M7.5 10.500L12 15l4.5-4.5"/><path d="M4 19.500h16"/>'),
    restore: S('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>')
  };

  PR.fillIcons = function (root) {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => {
      if (!el.firstChild) el.innerHTML = PR.icons[el.dataset.icon] || '';
    });
  };

  /* ---------- Genre-Farben ---------- */
  const GENRE_COLORS = {
    'rock': '#8e3b2b',
    'pop': '#9c4e66',
    'jazz': '#2c5a69',
    'electronic': '#45508a',
    'elektronisch': '#45508a',
    'folk': '#58673a',
    'metal': '#3c4047',
    'funk': '#a9621f',
    'hip hop': '#86681b',
    'r and b': '#7a3872',
    'soul': '#6b2a3a',
    'country': '#86663f',
    'world': '#2b6852',
    'weltmusik': '#2b6852',
    'blues': '#30507a',
    'reggae': '#4f6b25',
    'klassik': '#6a5a3f',
    'classical': '#6a5a3f',
    'soundtrack': '#5a4a5f',
    'schlager': '#a04a3c',
    'latin': '#9a4a2a'
  };
  PR.genreColor = function (genre) {
    const k = VinylLogic.normalize(genre);
    if (!k) return '#5e4636';
    if (GENRE_COLORS[k]) return GENRE_COLORS[k];
    let h = 0;
    for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const hue = h % 360;
    return `hsl(${hue} 32% 34%)`;
  };

  /* ---------- DOM ---------- */
  PR.esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };
  PR.$ = (sel, root) => (root || document).querySelector(sel);
  PR.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  PR.formatDate = function (iso, withTime) {
    if (!iso) return '';
    const d = new Date(iso);
    const date = d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    return withTime ? date + ', ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr' : date;
  };
  PR.plural = (n, one, many) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

  /* ---------- Meldungen ---------- */
  PR.toast = function (text, opts = {}) {
    const box = PR.$('#toasts');
    if (opts.key) box.querySelectorAll('[data-key="' + opts.key + '"]').forEach((x) => x.remove());
    const t = document.createElement('div');
    if (opts.key) t.dataset.key = opts.key;
    t.className = 'toast' + (opts.error ? ' error' : '');
    t.innerHTML = `<span>${PR.esc(text)}</span>`;
    if (opts.action) {
      const b = document.createElement('button');
      b.textContent = opts.action;
      b.onclick = () => { opts.onAction(); leave(); };
      t.appendChild(b);
    }
    // Meldung gleitet heraus statt schlagartig zu verschwinden
    const leave = () => { if (t.classList.contains('out')) return; t.classList.add('out'); setTimeout(() => t.remove(), 220); };
    box.appendChild(t);
    setTimeout(leave, opts.duration || (opts.action ? 10000 : 5000));
  };

  /* ---------- Dialoge ---------- */
  let modalClose = null, modalTimer = 0;
  PR.openModal = function (html, opts = {}) {
    const back = PR.$('#modal-backdrop');
    const modal = PR.$('#modal');
    // Wird gerade ein Dialog ausgeblendet, sofort den neuen zeigen und die Einblendung neu starten
    clearTimeout(modalTimer);
    modal.removeAttribute('inert');
    if (back.classList.contains('closing')) {
      back.classList.remove('closing');
      modal.style.animation = 'none'; void modal.offsetWidth; modal.style.animation = '';
    }
    modal.className = 'modal' + (opts.size ? ' ' + opts.size : '');
    modal.innerHTML = html;
    modal.setAttribute('aria-label', opts.label || '');
    PR.fillIcons(modal);
    back.hidden = false;
    modalClose = opts.onClose || null;
    modal.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => PR.closeModal()));
    const focus = modal.querySelector('[autofocus]') || modal.querySelector('input, select, textarea, button.btn-primary, button');
    // preventScroll: Das Blatt gleitet gerade erst herein – sonst schiebt iOS die ganze Seite hoch
    if (focus) setTimeout(() => focus.focus({ preventScroll: true }), 30);
    return modal;
  };
  PR.closeModal = function (instant) {
    const back = PR.$('#modal-backdrop');
    if (back.hidden || back.classList.contains('closing')) return;
    const fn = modalClose; modalClose = null;
    const finish = () => {
      back.hidden = true;
      back.classList.remove('closing');
      PR.$('#modal').innerHTML = '';
      PR.$('#modal').removeAttribute('inert');
    };
    if (instant) finish();
    else {
      back.classList.add('closing');
      PR.$('#modal').setAttribute('inert', '');
      modalTimer = setTimeout(finish, 190);
    }
    if (fn) fn();
  };
  PR.modalOpen = () => { const b = PR.$('#modal-backdrop'); return !b.hidden && !b.classList.contains('closing'); };

  // iPhone: Blatt am oberen Rand nach unten wischen schließt es
  (function () {
    const modal = PR.$('#modal');
    let sy = 0, dy = 0, active = false;
    modal.addEventListener('touchstart', (e) => {
      if (window.innerWidth > 760 || e.touches.length !== 1) return;
      const head = e.target.closest('.modal-head, .random');
      active = !!head && modal.scrollTop <= 0;
      sy = e.touches[0].clientY; dy = 0;
    }, { passive: true });
    modal.addEventListener('touchmove', (e) => {
      if (!active) return;
      dy = Math.max(0, e.touches[0].clientY - sy);
      if (dy > 6) { e.preventDefault(); modal.style.transition = 'none'; modal.style.transform = `translateY(${dy}px)`; }
    }, { passive: false });
    const end = () => {
      if (!active) return;
      active = false;
      modal.style.transition = 'transform .2s ease-out';
      if (dy > 110) {
        const back = PR.$('#modal-backdrop');
        modal.style.transform = 'translateY(100%)';
        back.style.transition = 'opacity .2s ease-out'; back.style.opacity = '0';
        setTimeout(() => { PR.closeModal(true); modal.style.transform = ''; modal.style.transition = ''; back.style.opacity = ''; back.style.transition = ''; }, 200);
      }
      else { modal.style.transform = ''; setTimeout(() => { modal.style.transition = ''; }, 210); }
    };
    modal.addEventListener('touchend', end);
    modal.addEventListener('touchcancel', end);
  })();

  PR.$('#modal-backdrop').addEventListener('mousedown', (e) => {
    if (e.target.id === 'modal-backdrop') PR.closeModal();
  });

  /** Frage mit Ja/Nein. Gibt ein Promise<boolean> zurück. */
  PR.confirm = function ({ title, text, yes = 'Ja', no = 'Abbrechen', danger = false }) {
    return new Promise((resolve) => {
      let answered = false;
      const m = PR.openModal(`
        <div class="modal-head"><h2>${PR.esc(title)}</h2></div>
        <div class="modal-body"><p>${text}</p></div>
        <div class="modal-foot">
          <button class="btn btn-ghost" data-no>${PR.esc(no)}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes autofocus>${PR.esc(yes)}</button>
        </div>`, { size: 'narrow', onClose: () => { if (!answered) resolve(false); } });
      m.querySelector('[data-no]').onclick = () => { answered = true; PR.closeModal(); resolve(false); };
      m.querySelector('[data-yes]').onclick = () => { answered = true; PR.closeModal(); resolve(true); };
    });
  };

  /* ---------- Einfügen aus der Zwischenablage ---------- */
  PR.readClipboard = async function () {
    const api = window.plattenregal;
    if (api && api.readClipboard) return api.readClipboard();
    return navigator.clipboard.readText();
  };
  /** In die Zwischenablage legen. Am Computer über das Hauptprogramm – der Seite selbst ist es dort nicht erlaubt. */
  PR.copyText = async function (text) {
    const api = window.plattenregal;
    if (api && api.writeClipboard) return api.writeClipboard(text);
    return navigator.clipboard.writeText(text);
  };
  // Knopf mit data-paste="#feld" füllt das Feld; data-paste-then="#knopf" klickt danach weiter
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-paste]');
    if (!b) return;
    e.preventDefault();
    const input = document.querySelector(b.dataset.paste);
    if (!input) return;
    let text = '';
    try { text = String(await PR.readClipboard() || '').trim(); } catch { text = ''; }
    if (!text) { PR.toast('In der Zwischenablage ist nichts zum Einfügen – erst kopieren.', { error: true }); input.focus(); return; }
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const then = b.dataset.pasteThen && document.querySelector(b.dataset.pasteThen);
    if (then) then.click(); else { input.focus(); PR.toast('Eingefügt.'); }
  });

  PR.fillIcons();
})();
