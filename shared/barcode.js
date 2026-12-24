/*
 * Strichcode (EAN-13 / UPC-A) aus einem Kamerabild lesen – auch bei Rauschen, wenig Licht und leichter Unschärfe.
 * Statt schwarz/weiß zu trennen (das scheitert, sobald schmale Striche verschwimmen), wird jede Ziffer mit dem
 * verglichen, wie ihr Strichmuster unscharf aussähe. Funktioniert in Node (Tests) und im Browser (window.Barcode).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic')); else root.Barcode = factory(root.VinylLogic);
})(typeof self !== 'undefined' ? self : this, function (logic) {
  'use strict';
  const checkOk = logic.barcodeOk;
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const R = L.map((s) => s.replace(/./g, (c) => 1 - c)), G = R.map((s) => s.split('').reverse().join(''));
  const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

  /* Muster je Ziffer für mehrere Unschärfen: 7 Module mit je 2 Messpunkten, Nachbarmodule geschätzt durch halbes Grau. */
  const SUB = 2, SIGMAS = [0.35, 0.65, 0.95];
  function templates(bits, sigma) {
    const pat = [0.5, 0.5].concat(bits.split('').map(Number), [0.5, 0.5]), out = [];
    // Ziffern der linken Hälfte beginnen hell und enden dunkel, rechts umgekehrt: der Nachbar ist immer das Gegenteil
    pat[1] = 1 - pat[2]; pat[9] = 1 - pat[8];
    for (let i = 0; i < 7 * SUB; i++) {
      const x = 2 + (i + 0.5) / SUB;
      let v = 0, n = 0;
      for (let q = 0; q < pat.length * 8; q++) { const p = (q + 0.5) / 8, w = Math.exp(-((p - x) * (p - x)) / (2 * sigma * sigma)); v += w * pat[Math.floor(p)]; n += w; }
      out.push(v / n);
    }
    return norm(out);
  }
  function norm(a) {
    let m = 0, s = 0;
    for (const v of a) m += v;
    m /= a.length;
    for (const v of a) s += (v - m) * (v - m);
    s = Math.sqrt(s) || 1;
    return a.map((v) => (v - m) / s);
  }
  const T = SIGMAS.map((s) => ({ L: L.map((b) => templates(b, s)), G: G.map((b) => templates(b, s)), R: R.map((b) => templates(b, s)) }));
  // Randzeichen 101 mit heller Umgebung, Mitte 01010
  const guard = (bits, s) => { const pat = bits.split('').map(Number), out = []; for (let i = 0; i < pat.length * SUB; i++) { const x = (i + 0.5) / SUB; let v = 0, n = 0; for (let q = 0; q < pat.length * 8; q++) { const p = (q + 0.5) / 8, w = Math.exp(-((p - x) * (p - x)) / (2 * s * s)); v += w * pat[Math.floor(p)]; n += w; } out.push(v / n); } return norm(out); };
  const GUARDS = SIGMAS.map((s) => ({ start: guard('000101', s), mid: guard('01010', s), end: guard('101000', s) }));

  /** Eine Zeile Dunkelwerte lesen: x0 = Anfang des ersten Strichs, m = Modulbreite. */
  function sample(row, x, step, n) {
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = x + (i + 0.5) * step, k = Math.floor(p - 0.5), f = p - 0.5 - k;
      const a = row[Math.max(0, Math.min(row.length - 1, k))], b = row[Math.max(0, Math.min(row.length - 1, k + 1))];
      out[i] = a + (b - a) * f;
    }
    return norm(out);
  }
  const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

  function readAt(row, x0, m) {
    let best = null;
    const st = m / SUB;
    for (let k = 0; k < SIGMAS.length; k++) {
      const g = GUARDS[k];
      const frame = (dot(sample(row, x0 - 3 * m, st, 6 * SUB), g.start) + dot(sample(row, x0 + 45 * m, st, 5 * SUB), g.mid) + dot(sample(row, x0 + 92 * m, st, 6 * SUB), g.end)) / 3;
      if (frame < 0.6) continue;
      let sum = 0, low = 1, margin = 1, parity = '', digits = '';
      for (let i = 0; i < 12; i++) {
        const s = sample(row, x0 + (i < 6 ? 3 + 7 * i : 50 + 7 * (i - 6)) * m, st, 7 * SUB);
        let a = -2, b = -2, d = 0, side = 'R';
        for (const set of i < 6 ? ['L', 'G'] : ['R']) for (let q = 0; q < 10; q++) {
          const c = dot(s, T[k][set][q]);
          if (c > a) { b = a; a = c; d = q; side = set; } else if (c > b) b = c;
        }
        sum += a; low = Math.min(low, a); margin = Math.min(margin, a - b);
        digits += d; if (i < 6) parity += side;
      }
      const first = PARITY.indexOf(parity);
      if (first < 0) continue;
      const code = first + digits, score = (sum / 12) * 0.8 + frame * 0.2;
      if (checkOk(code) && low > 0.75 && (!best || score > best.score)) best = { code, score, low, margin };
    }
    return best;
  }

  /** Wo könnte ein Strichcode liegen? Bereiche mit vielen kräftigen Hell-Dunkel-Wechseln: [von, bis]. */
  function spans(row) {
    const n = row.length, e = new Float32Array(n + 1);
    for (let i = 1; i < n; i++) e[i + 1] = e[i] + Math.abs(row[i] - row[i - 1]);
    const win = Math.max(6, Math.round(n / 60)), act = new Float32Array(n);
    let top = 0;
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - win), b = Math.min(n, i + win); act[i] = (e[b] - e[a]) / (b - a); if (act[i] > top) top = act[i]; }
    const out = [];
    for (const cut of [0.3, 0.45]) {
      let from = -1, gap = 0;
      for (let i = 0; i <= n; i++) {
        if (i < n && act[i] > top * cut) { if (from < 0) from = i; gap = 0; } else if (from >= 0 && (++gap > win || i === n)) { if (i - gap - from > 80) out.push([from, i - gap]); from = -1; gap = 0; }
      }
    }
    return { out, win };
  }

  function readRow(row) {
    let best = null;
    const { out, win } = spans(row);
    for (const [a, b] of out) {
      // Der Bereich ragt auf beiden Seiten um bis zu einem Fenster über den Strichcode hinaus
      for (let x0 = a - 2; x0 <= a + win * 2; x0 += 1) for (let x1 = b + 2; x1 >= b - win * 2; x1 -= 1) {
        const m = (x1 - x0) / 95;
        if (m < 0.9) continue;
        const st = m / SUB, g = GUARDS[1];
        // Schnelle Vorprüfung an Rand- und Mittelzeichen
        if (dot(sample(row, x0 + 45 * m, st, 5 * SUB), g.mid) < 0.6 || dot(sample(row, x0 - 3 * m, st, 6 * SUB), g.start) < 0.6 || dot(sample(row, x1 - 3 * m, st, 6 * SUB), g.end) < 0.6) continue;
        const r = readAt(row, x0, m);
        if (r && (!best || r.score > best.score)) best = r;
      }
    }
    return best;
  }

  /** Bild (Helligkeit 0–255, w × h) lesen: mehrere waagerechte Streifen, jeweils über einige Zeilen gemittelt. */
  function read(lum, w, h) {
    const votes = new Map(), band = Math.max(3, Math.round(h / 36));
    for (let y = Math.round(h * 0.08); y + band < h * 0.94; y += Math.max(band, Math.round(h / 16))) {
      const row = new Float32Array(w);
      for (let k = 0; k < band; k++) for (let x = 0, o = (y + k) * w; x < w; x++) row[x] += 255 - lum[o + x];
      const r = readRow(row) || readRow(row.reverse()); // auch auf dem Kopf
      if (!r) continue;
      const v = votes.get(r.code) || votes.set(r.code, { code: r.code, n: 0, score: 0 }).get(r.code);
      v.n++; v.score = Math.max(v.score, r.score);
    }
    const list = Array.from(votes.values()).sort((a, b) => b.n - a.n || b.score - a.score), top = list[0];
    if (!top || (list[1] && list[1].n * 2 > top.n)) return null;
    // sure: mehrere Streifen sind sich einig – sonst muss ein weiteres Kamerabild dasselbe ergeben
    return { code: top.code, sure: (top.n >= 3 && top.score > 0.9) || (top.n >= 6 && top.score > 0.86), n: top.n, score: top.score };
  }

  return { read };
});
