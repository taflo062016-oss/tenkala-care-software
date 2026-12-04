// TENKALA CARE SOFTWARE — fonctionnement hors ligne de la version mobile, économe en données.
// - La page enregistrée sur le téléphone s'ouvre tout de suite (aucune attente sur le logo).
// - À chaque ouverture avec internet, seul le petit fichier version.json (moins de 1 Ko) est consulté.
// - La page complète (environ 14 Mo) n'est retéléchargée que si une nouvelle version a été publiée ;
//   elle sert alors au lancement suivant.
const C = 'tenkala-v3', PAGE = './index.html', CLE_V = './__version_installee__';
const PETITS = ['./manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  // la page vient d'être chargée par le navigateur : on la reprend de son cache (pas de second téléchargement)
  e.waitUntil((async () => {
    const c = await caches.open(C);
    await c.addAll(PETITS).catch(() => {});
    if (!(await c.match(PAGE))) try {
      const v = await versionEnLigne().catch(() => '');
      const r = await fetch(PAGE, { cache: 'force-cache' });
      if (r.ok) { await c.put(PAGE, r); if (v) await c.put(CLE_V, new Response(v)); }
    } catch (er) {}
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  // reprise de la page déjà enregistrée par l'ancienne version du programme (évite un nouveau téléchargement)
  e.waitUntil((async () => {
    const c = await caches.open(C);
    if (!(await c.match(PAGE))) for (const k of await caches.keys()) {
      if (k === C || !k.startsWith('tenkala')) continue;
      const ancien = await caches.open(k), p = (await ancien.match(PAGE)) || (await ancien.match('./'));
      if (p) { await c.put(PAGE, p); break; }
    }
    for (const k of await caches.keys()) if (k !== C && k.startsWith('tenkala')) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function versionEnLigne() {
  const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('version');
  return String((await r.json()).version || '');
}
async function versionInstallee(c) { const r = await c.match(CLE_V); return r ? r.text() : ''; }
async function telechargerPage(c, v) {
  const r = await fetch(PAGE, { cache: 'no-store' });
  if (!r.ok) throw new Error('page');
  await c.put(PAGE, r.clone());
  if (v) await c.put(CLE_V, new Response(v));
  return r;
}
// vérification légère : 1 Ko consulté ; 14 Mo seulement s'il y a une nouvelle version
async function verifierMiseAJour() {
  try {
    const c = await caches.open(C), v = await versionEnLigne();
    if (v && v !== await versionInstallee(c)) await telechargerPage(c, v);
  } catch (e) { /* pas d'internet : rien à faire */ }
}

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('/version.json')) return;
  const estPage = r.mode === 'navigate' || /\/(index\.html)?$/.test(u.pathname);
  e.respondWith((async () => {
    const c = await caches.open(C);
    if (estPage) {
      const p = await c.match(PAGE);
      if (p) { e.waitUntil(verifierMiseAJour()); return p; }          // ouverture immédiate
      try {                                                            // tout premier lancement
        let v = ''; try { v = await versionEnLigne(); } catch (er) {}
        return await telechargerPage(c, v);
      } catch (er) {
        return new Response('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font:16px sans-serif;padding:20px">TENKALA CARE : pas de connexion pour le premier chargement (environ 14 Mo). Réessayez avec internet, de préférence en Wi-Fi.</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    }
    const m = await c.match(r, { ignoreSearch: true });                // icônes, manifeste… : copie du téléphone d'abord
    if (m) return m;
    try { const res = await fetch(r); if (res.ok) c.put(r, res.clone()); return res; }
    catch (er) { return new Response('', { status: 504 }); }
  })());
});
