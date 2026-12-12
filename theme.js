/* Darstellung je Gerät: Farbthema, Schriftgröße, kräftige Farben. Lädt im <head>, damit nie kurz das falsche Theme aufblitzt. */
(function () {
  'use strict';
  const PR = (window.PR = window.PR || {});
  const api = window.plattenregal; // am Computer schon da (preload), im Web noch nicht

  // Farben: [Hintergrund, Fläche, Schrift, Akzent] – nur für die Vorschau; die echten Werte stehen in styles.css
  PR.themes = [
    { id: 'nussbaum', name: 'Nussbaum', hint: 'Warmes Holz, wie bisher', colors: ['#231912', '#3c2b1f', '#f6ead6', '#e6a54a'] },
    { id: 'vinyl', name: 'Vinyl', hint: 'Schwarz mit rotem Etikett', colors: ['#161619', '#2c2c32', '#f1f0ee', '#ff8a62'] },
    { id: 'jazzkeller', name: 'Jazzkeller', hint: 'Nachtblau und Messing', colors: ['#111a2d', '#243452', '#eaeff8', '#efc873'] },
    { id: 'samt', name: 'Samt', hint: 'Weinrot und Roségold', colors: ['#290f17', '#4b202d', '#fae9e5', '#f3a78f'] },
    { id: 'wald', name: 'Waldgrün', hint: 'Tannengrün mit Limette', colors: ['#112019', '#253e32', '#eef3e6', '#dcd871'] },
    { id: 'papier', name: 'Papier', hint: 'Hell wie eine Innenhülle', colors: ['#f6efe1', '#e6d9c0', '#2b1d13', '#dd9338'], light: true }
  ];
  PR.FONT_SIZES = ['Normal', 'Groß', 'Sehr groß'];

  const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* kein Speicher */ } };

  PR.display = {
    get() {
      const id = read('pr-theme');
      return {
        fs: Math.min(3, Math.max(1, parseInt(read('pr-fs'), 10) || 1)),
        contrast: read('pr-contrast') === '1',
        theme: PR.themes.some((t) => t.id === id) ? id : 'nussbaum'
      };
    },
    apply() {
      const d = PR.display.get(), h = document.documentElement;
      const t = PR.themes.find((x) => x.id === d.theme);
      h.classList.remove('fs-1', 'fs-2', 'fs-3');
      h.classList.add('fs-' + d.fs);
      h.classList.toggle('contrast', d.contrast);
      h.dataset.theme = d.theme;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = t.colors[0];
      // Fensterknöpfe und Fensterhintergrund passend einfärben
      if (api && api.setWindowTheme) api.setWindowTheme({ bg: t.colors[0], symbol: t.colors[2] });
    },
    set(patch) {
      if (patch.fs !== undefined) write('pr-fs', String(patch.fs));
      if (patch.contrast !== undefined) write('pr-contrast', patch.contrast ? '1' : '0');
      if (patch.theme !== undefined) write('pr-theme', patch.theme);
      PR.display.apply();
    }
  };
  if (api && api.platform === 'desktop') document.documentElement.dataset.desk = api.os || 'win32';
  PR.display.apply();
})();
