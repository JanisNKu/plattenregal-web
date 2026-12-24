/*
 * Verschlüsselung und Abgleich über GitHub – gleich für Desktop (Node/Electron) und iPhone (Browser).
 *
 *  - Schlüssel: 256 Bit Zufall (kein Passwort), als Base64url-Text.
 *  - Datei-Format: "PR1" + 12 Byte IV + AES-256-GCM( gzip( JSON ) ).
 *  - Ablage: privates Repo, eigener Zweig (Standard „daten“), Datei „sammlung.enc“.
 *    Jede Speicherung ist ein Commit ohne Vorgänger → das Repo wächst nicht.
 *  - Zusammenführen mit VinylLogic.mergeDocs (neuester Stand je Platte gewinnt, Löschungen bleiben).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createSync = factory;
})(typeof self !== 'undefined' ? self : this, function createSync(env) {
  'use strict';
  const logic = env.logic;
  const httpFetch = env.fetch;
  const subtle = (globalThis.crypto && globalThis.crypto.subtle);
  const MAGIC = [0x50, 0x52, 0x31]; // "PR1"
  const API = env.api || 'https://api.github.com';

  /* ---------------- Base64 ---------------- */
  function bytesToB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64ToBytes(b64) {
    const s = atob(b64.replace(/\s+/g, ''));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const toUrl = (b64) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromUrl = (u) => { let b = String(u || '').trim().replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '='; return b; };

  /* ---------------- Komprimieren ---------------- */
  async function streamBytes(bytes, Transform) {
    const stream = new Blob([bytes]).stream().pipeThrough(new Transform('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const gzip = (bytes) => streamBytes(bytes, CompressionStream);
  const gunzip = (bytes) => streamBytes(bytes, DecompressionStream);

  /* ---------------- Verschlüsselung ---------------- */
  function generateKey() {
    const raw = new Uint8Array(32);
    globalThis.crypto.getRandomValues(raw);
    return toUrl(bytesToB64(raw));
  }

  function importKey(keyText) {
    const raw = b64ToBytes(fromUrl(keyText));
    if (raw.length !== 32) throw new Error('Der Schlüssel ist unvollständig.');
    return subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  async function encrypt(obj, keyText) {
    const key = await importKey(keyText);
    const iv = new Uint8Array(12);
    globalThis.crypto.getRandomValues(iv);
    const plain = await gzip(new TextEncoder().encode(JSON.stringify(obj)));
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    const out = new Uint8Array(3 + 12 + ct.length);
    out.set(MAGIC, 0); out.set(iv, 3); out.set(ct, 15);
    return out;
  }

  async function decrypt(bytes, keyText) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (bytes.length < 16 || bytes[0] !== MAGIC[0] || bytes[1] !== MAGIC[1] || bytes[2] !== MAGIC[2]) throw new Error('Unbekanntes Dateiformat.');
    const key = await importKey(keyText);
    let plain;
    try {
      plain = await subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(3, 15) }, key, bytes.subarray(15));
    } catch {
      throw new Error('Der Schlüssel passt nicht zu dieser Sammlung.');
    }
    return JSON.parse(new TextDecoder().decode(await gunzip(new Uint8Array(plain))));
  }

  /** Fingerabdruck des Inhalts (um unnötiges Hochladen zu vermeiden). */
  async function fingerprint(doc) {
    const recs = (doc.records || []).slice().sort((a, b) => (a.id < b.id ? -1 : 1));
    const text = JSON.stringify([recs, doc.deleted || {}, doc.settings || {}].concat(doc.profiles ? [doc.profiles] : [], doc.trash ? [doc.trash] : []));
    const hash = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return bytesToB64(new Uint8Array(hash));
  }

  /* ---------------- GitHub ---------------- */
  function friendly(status, what) {
    if (status === 401) return 'Der GitHub-Zugangsschlüssel ist ungültig oder abgelaufen – bitte einen neuen eintragen.';
    if (status === 403) return 'Der GitHub-Zugangsschlüssel hat keine Schreibrechte für ' + what + ' (oder GitHub bremst gerade).';
    if (status === 404) return what + ' wurde auf GitHub nicht gefunden – stimmen Name und Zugriffsrechte?';
    return 'GitHub antwortet nicht wie erwartet (Fehler ' + status + ').';
  }

  function createStore(opts) {
    const o = Object.assign({ branch: 'daten', path: 'sammlung.enc' }, opts);
    const repoName = `${o.owner}/${o.repo}`;
    let lastCommit = null;   // zuletzt gesehener Stand auf GitHub
    let lastFp = null;       // Fingerabdruck dieses Stands
    let refEtag = null;      // Kennung und Stand der letzten Zweig-Abfrage (gehören zusammen)
    let refSha = null;

    async function gh(method, url, body, extraHeaders) {
      const res = await httpFetch(API + url, {
        method,
        headers: Object.assign({
          Authorization: 'Bearer ' + o.token,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28'
        }, body ? { 'Content-Type': 'application/json' } : {}, extraHeaders || {}),
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store'
      });
      return res;
    }
    async function ghJson(method, url, body, what) {
      const res = await gh(method, url, body);
      if (!res.ok) { const e = new Error(friendly(res.status, what || repoName)); e.status = res.status; throw e; }
      return res.status === 204 ? null : res.json();
    }

    async function headCommit() {
      const res = await gh('GET', `/repos/${repoName}/git/ref/heads/${o.branch}`, null, refEtag ? { 'If-None-Match': refEtag } : null);
      // „Unverändert“ heißt: wie bei der letzten Abfrage – nicht: wie beim letzten gelungenen Laden
      if (res.status === 304) return { sha: refSha, unchanged: true };
      refEtag = null; refSha = null;
      if (res.status === 404) {
        // Zweig gibt es noch nicht – oder das Repo fehlt
        const repo = await gh('GET', `/repos/${repoName}`);
        if (!repo.ok) { const e = new Error(friendly(repo.status, repoName)); e.status = repo.status; throw e; }
        return { sha: null };
      }
      if (!res.ok) { const e = new Error(friendly(res.status, repoName)); e.status = res.status; throw e; }
      const etag = res.headers.get('etag');
      const j = await res.json();
      refEtag = etag; refSha = j.object.sha;
      return { sha: refSha };
    }

    /** Stand von GitHub holen. Liefert {doc, commit} oder {unchanged:true} oder {empty:true}. */
    async function pull(force) {
      const head = await headCommit();
      if (!head.sha) return { empty: true };
      if (!force && head.sha === lastCommit) return { unchanged: true, commit: head.sha };
      const res = await gh('GET', `/repos/${repoName}/contents/${o.path}?ref=${head.sha}`, null, { Accept: 'application/vnd.github.raw' });
      if (res.status === 404) return { empty: true, commit: head.sha };
      if (!res.ok) { const e = new Error(friendly(res.status, repoName)); e.status = res.status; throw e; }
      const doc = await decrypt(new Uint8Array(await res.arrayBuffer()), o.key);
      lastCommit = head.sha;
      lastFp = await fingerprint(doc);
      return { doc, commit: head.sha };
    }

    /** Neuen Stand hochladen (Commit ohne Vorgänger, Zweig wird ersetzt). */
    async function push(doc, expectedCommit) {
      const data = await encrypt(doc, o.key);
      const blob = await ghJson('POST', `/repos/${repoName}/git/blobs`, { content: bytesToB64(data), encoding: 'base64' });
      const tree = await ghJson('POST', `/repos/${repoName}/git/trees`, { tree: [{ path: o.path, mode: '100644', type: 'blob', sha: blob.sha }] });
      const commit = await ghJson('POST', `/repos/${repoName}/git/commits`, { message: 'Plattenregal ' + new Date().toISOString(), tree: tree.sha, parents: [] });
      // Hat inzwischen jemand anderes hochgeladen? Dann nicht überschreiben.
      const head = await headCommit();
      if ((head.sha || null) !== (expectedCommit || null)) return { conflict: true };
      if (head.sha) await ghJson('PATCH', `/repos/${repoName}/git/refs/heads/${o.branch}`, { sha: commit.sha, force: true });
      else {
        try {
          await ghJson('POST', `/repos/${repoName}/git/refs`, { ref: `refs/heads/${o.branch}`, sha: commit.sha });
        } catch (e) {
          // 422 = den Zweig gibt es inzwischen doch, ein anderes Gerät war schneller
          if (e.status === 422) return { conflict: true };
          throw e;
        }
      }
      lastCommit = commit.sha;
      lastFp = await fingerprint(doc);
      refEtag = null;
      return { commit: commit.sha };
    }

    /**
     * Abgleich: GitHub-Stand holen, mit dem lokalen zusammenführen, bei Bedarf hochladen.
     * Liefert { doc (zusammengeführt), changedLocal (lokal anders als vorher), uploaded }.
     */
    async function sync(localDoc) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await pull(attempt > 0);
        let merged = localDoc;
        if (remote.doc) merged = logic.mergeDocs(localDoc, remote.doc);
        const localFp = await fingerprint(localDoc);
        const mergedFp = merged === localDoc ? localFp : await fingerprint(merged);
        const changedLocal = localFp !== mergedFp;
        if (mergedFp === lastFp) return { doc: merged, changedLocal, uploaded: false };
        const r = await push(merged, remote.commit || null);
        if (!r.conflict) return { doc: merged, changedLocal, uploaded: true };
        localDoc = merged; // jemand war schneller → noch einmal zusammenführen
      }
      throw new Error('Der Abgleich ist gerade nicht möglich – es wird gleichzeitig von mehreren Geräten gespeichert.');
    }

    async function checkAccess() {
      const repo = await ghJson('GET', `/repos/${repoName}`, null, repoName);
      if (repo.permissions && !repo.permissions.push) throw new Error(friendly(403, repoName));
      return repo;
    }

    /** GitHub-Kopie ersetzen, ohne sie zu lesen (z. B. nach einem Schlüsselwechsel). */
    async function replace(doc) {
      refEtag = null;
      const head = await headCommit();
      const r = await push(doc, head.sha);
      if (r.conflict) throw new Error('Gerade speichert ein anderes Gerät – bitte gleich noch einmal versuchen.');
      return r;
    }

    return { pull, push, sync, replace, checkAccess, get lastCommit() { return lastCommit; } };
  }

  /** Datei in einem Repo anlegen/ersetzen (für config.enc der Web-App). */
  async function putFile({ token, owner, repo, path, bytes, message, branch }) {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    const url = `${API}/repos/${owner}/${repo}/contents/${path}` + (branch ? `?ref=${branch}` : '');
    let sha;
    const cur = await httpFetch(url, { headers, cache: 'no-store' });
    if (cur.ok) sha = (await cur.json()).sha;
    else if (cur.status !== 404) throw new Error(friendly(cur.status, `${owner}/${repo}`));
    const res = await httpFetch(`${API}/repos/${owner}/${repo}/contents/${path}`, {
      method: 'PUT',
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
      body: JSON.stringify(Object.assign({ message: message || 'Plattenregal: ' + path, content: bytesToB64(bytes) }, sha ? { sha } : {}, branch ? { branch } : {}))
    });
    if (!res.ok) throw new Error(friendly(res.status, `${owner}/${repo}`));
    return res.json();
  }

  async function whoAmI(token) {
    const res = await httpFetch(API + '/user', { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!res.ok) throw new Error(friendly(res.status, 'GitHub'));
    return res.json();
  }

  return { generateKey, encrypt, decrypt, fingerprint, createStore, putFile, whoAmI, bytesToB64, b64ToBytes, toUrl, fromUrl };
});
