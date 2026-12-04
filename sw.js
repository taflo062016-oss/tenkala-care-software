// TENKALA CARE SOFTWARE — fonctionnement hors ligne de la version mobile.
// Démarrage rapide : la page enregistrée sur le téléphone s'ouvre tout de suite ;
// la dernière version est téléchargée en arrière-plan et servira au lancement suivant.
// Sans copie enregistrée (première ouverture), la page est demandée au réseau.
const C = 'tenkala-v2', F = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const DELAI = 8000; // au-delà, on se rabat sur la copie enregistrée si elle existe

self.addEventListener('install', e => {
  // les icônes et le manifeste d'abord (légers) ; la page complète est mise en cache à la première ouverture
  e.waitUntil(caches.open(C).then(c => c.addAll(F.slice(2)).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x.startsWith('tenkala')).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});

function depuisReseau(r) {
  return fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); } return res; });
}
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const enCache = await caches.match(r, { ignoreSearch: true }) || (r.mode === 'navigate' ? await caches.match('./index.html') : null);
    const reseau = depuisReseau(r);
    if (enCache) { e.waitUntil(reseau.catch(() => {})); return enCache; }   // ouverture immédiate, mise à jour en arrière-plan
    try {
      return await Promise.race([reseau, new Promise((_, ko) => setTimeout(() => ko(new Error('délai')), DELAI * 6))]);
    } catch (err) {
      return (await caches.match('./index.html')) || new Response('<meta charset="utf-8"><p style="font:16px sans-serif;padding:20px">TENKALA CARE : connexion trop lente pour le premier chargement (environ 14 Mo). Réessayez avec une meilleure connexion ou le Wi-Fi.</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
  })());
});
