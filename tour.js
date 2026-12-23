/* Kurzer Rundgang für jede neue Person: zeigt Schritt für Schritt die wichtigsten Stellen. Einmal je Person, jederzeit wiederholbar. */
(function () {
  'use strict';
  const PR = window.PR;
  const { esc } = PR;

  const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
  const mod = () => (PR.state.platform === 'darwin' ? '⌘' : 'Strg');

  function steps(name) {
    const hello = { t: `Hallo ${name}!`, p: 'In ein paar kurzen Schritten zeige ich dir das Wichtigste. Mit „Überspringen“ geht es jederzeit direkt los.' };
    if (isPhone()) {
      return [hello,
        { sel: '#search', t: 'Suchen', p: 'Hier einfach lostippen: Interpret, Album oder ein Lied. Tippfehler sind egal.' },
        { sel: '#tabbar', t: 'Unten die Leiste', p: 'Das ganze Regal, deine Wünsche, deine Favoriten, eine neue Platte hinzufügen – und „Mehr“ mit Zufall, Einstellungen und Hilfe.' },
        { sel: '#grid .card', t: 'Eine Platte ansehen', p: 'Auf eine Platte tippen: Dort kannst du reinhören, sie zum Favoriten machen und sehen, wo sie im Regal steht.' },
        { sel: '#btn-profile', t: 'Wer ist dran?', p: 'Hier steht, wer gerade dran ist. Antippen, um die Person zu wechseln.' }];
    }
    return [hello,
      { sel: '#search', t: 'Suchen', p: 'Hier einfach lostippen: Interpret, Album oder ein Lied. Tippfehler sind egal.' },
      { sel: '.modes', t: 'Sammlung, Wunschliste, Lieblinge', p: 'Hier wechselst du zwischen allen Platten, deiner Wunschliste und deinen Lieblingen. Wunschliste und Lieblinge gehören nur dir.' },
      { sel: '#grid .card', t: 'Eine Platte ansehen', p: 'Auf eine Platte klicken: Dort kannst du reinhören, sie zum Liebling machen und sehen, wo sie im Regal steht.' },
      { sel: '.top-actions', t: 'Oben rechts', p: `„Was hören wir heute?“ sucht eine Platte aus. Mit „Platte hinzufügen“ kommt eine neue dazu. Schrift zu klein? Einstellungen → Darstellung, oder einfach ${mod()} und Plus drücken.` },
      { sel: '#btn-profile', t: 'Wer ist dran?', p: 'Hier oben steht, wer gerade dran ist. Ein Klick, und jemand anderes kann übernehmen.' }];
  }

  let tour = null;

  const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

  /** Rundgang starten (auch über Hilfe). */
  PR.startTour = function () {
    if (tour) return;
    const p = PR.profile();
    const list = steps(p ? p.name : 'und willkommen').filter((s) => !s.sel || visible(document.querySelector(s.sel)));
    if (PR.closeDetail && PR.drawerOpen && PR.drawerOpen()) PR.closeDetail();
    if (PR.modalOpen && PR.modalOpen()) PR.closeModal(true);
    const el = document.createElement('div');
    el.className = 'tour';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'tour-title');
    el.innerHTML = '<div class="tour-hole"></div><div class="tour-bubble" aria-live="polite"></div>';
    document.body.appendChild(el);
    tour = { el, list, i: 0 };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    show(0);
  };

  function finish() {
    if (!tour) return;
    const { el } = tour;
    tour = null;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    el.classList.add('closing');
    setTimeout(() => el.remove(), 250);
    const p = PR.profile();
    if (p && !p.tourDone) PR.updateProfile(p.id, { tourDone: true });
  }

  function onKey(e) {
    if (!tour) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); next(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); next(-1); }
  }

  function next(d) {
    const i = tour.i + d;
    if (i < 0) return;
    if (i >= tour.list.length) return finish();
    show(i);
  }

  function show(i) {
    tour.i = i;
    const s = tour.list[i], last = i === tour.list.length - 1;
    const bubble = tour.el.querySelector('.tour-bubble');
    bubble.innerHTML = `
      <p class="tour-step">Schritt ${i + 1} von ${tour.list.length}</p>
      <h3 id="tour-title">${esc(s.t)}</h3>
      <p>${esc(s.p)}</p>
      <div class="tour-foot">
        <button class="link-btn" data-t="skip">${last ? '' : 'Überspringen'}</button>
        <span class="tour-btns">${i ? '<button class="btn btn-ghost btn-sm" data-t="back">Zurück</button>' : ''}<button class="btn btn-lamp btn-sm" data-t="next">${last ? 'Fertig – los geht’s' : 'Weiter'}</button></span>
      </div>`;
    bubble.querySelector('[data-t="next"]').onclick = () => next(1);
    const b = bubble.querySelector('[data-t="back"]');
    if (b) b.onclick = () => next(-1);
    const sk = bubble.querySelector('[data-t="skip"]');
    if (last) sk.remove(); else sk.onclick = finish;
    bubble.classList.remove('bump');
    void bubble.offsetWidth;
    bubble.classList.add('bump');
    place();
    bubble.querySelector('[data-t="next"]').focus({ preventScroll: true });
  }

  /** Loch um die gezeigte Stelle und Sprechblase daneben. */
  function place() {
    if (!tour) return;
    const s = tour.list[tour.i];
    const hole = tour.el.querySelector('.tour-hole'), bubble = tour.el.querySelector('.tour-bubble');
    const W = window.innerWidth, H = window.innerHeight, pad = 8;
    const target = s.sel && document.querySelector(s.sel);
    if (!target) {
      Object.assign(hole.style, { left: W / 2 + 'px', top: H / 2 + 'px', width: '0px', height: '0px' });
      hole.classList.add('none');
      const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
      Object.assign(bubble.style, { left: Math.round((W - bw) / 2) + 'px', top: Math.round((H - bh) / 2) + 'px' });
      return;
    }
    hole.classList.remove('none');
    const r = target.getBoundingClientRect();
    const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
    const w = Math.min(W - 8, r.width + pad * 2), h = Math.min(H - 8, r.height + pad * 2);
    Object.assign(hole.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight, gap = 16;
    let y = top + h + gap;
    if (y + bh > H - 10) y = top - bh - gap;
    if (y < 10) y = Math.min(H - bh - 10, Math.max(10, top + h / 2 - bh / 2));
    let x = left + w / 2 - bw / 2;
    if (y > top - bh && y < top + h && r.right + gap + bw < W) { x = r.right + gap; } // neben statt über/unter
    x = Math.max(12, Math.min(W - bw - 12, x));
    Object.assign(bubble.style, { left: Math.round(x) + 'px', top: Math.round(y) + 'px' });
  }

  /** Für eine neue Person einmal automatisch – aber erst, wenn nichts anderes offen ist. */
  PR.maybeTour = function (tries = 0) {
    const p = PR.profile();
    if (!p || p.tourDone || tour) return;
    const busy = document.querySelector('.profiles') || (PR.modalOpen && PR.modalOpen()) || !document.querySelector('#grid .card');
    if (busy) { if (tries < 120) setTimeout(() => PR.maybeTour(tries + 1), 1000); return; }
    PR.startTour();
  };
})();
