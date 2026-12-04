const { app, BrowserWindow, Menu, dialog, shell, ipcMain, safeStorage, net } = require('electron');
const path = require('path');
const { autoUpdater } = require('electron-updater');
let win;
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
function creer() {
  win = new BrowserWindow({
    width: 1366, height: 850, show: false, title: 'TENKALA CARE SOFTWARE',
    icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, plugins: true, spellcheck: false, preload: path.join(__dirname, 'preload.js') }
  });
  win.loadFile('index.html');
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // liens externes : ouverts dans le navigateur
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });
  // liens mailto:, tel:, WhatsApp… : ouverts par l'application de l'ordinateur, sans quitter le logiciel
  win.webContents.on('will-navigate', (e, url) => {
    if (/^(mailto|tel|whatsapp|https?):/i.test(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  // caméra et micro (i.care) : autorisés pour le logiciel lui-même
  win.webContents.session.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'mediaKeySystem', 'clipboard-sanitized-write', 'notifications', 'fullscreen'].includes(perm)));
  // téléchargements (sauvegardes .json, PDF, CSV) : demander où enregistrer
  win.webContents.session.on('will-download', (e, item) => {
    const p = dialog.showSaveDialogSync(win, { defaultPath: path.join(app.getPath('documents'), item.getFilename()) });
    if (p) item.setSavePath(p); else item.cancel();
  });
}

/* ===== Mise à jour automatique (GitHub Releases) ===== */
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.on('error', () => {}); // sans internet : aucune gêne pour l'utilisateur
autoUpdater.on('update-downloaded', (info) => {
  dialog.showMessageBox(win, {
    type: 'info', buttons: ['Redémarrer maintenant', 'Plus tard'], defaultId: 0, cancelId: 1,
    title: 'Mise à jour de TENKALA CARE SOFTWARE',
    message: `La version ${info.version} de TENKALA CARE SOFTWARE est prête.`,
    detail: 'Vos données sont conservées. Pensez à faire une sauvegarde (.json) avant si vous ne l’avez pas faite récemment.\n\nRedémarrer maintenant pour installer la mise à jour ? Sinon, elle sera installée à la prochaine fermeture du logiciel.'
  }).then(r => { if (r.response === 0) setImmediate(() => autoUpdater.quitAndInstall()); });
});
function verifier() { if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); }
ipcMain.handle('tk-version', () => app.getVersion());
/* ===== Assistant IA : lecture de documents par Claude (API Anthropic) =====
   La clé API reste sur cet ordinateur, chiffrée par Windows (safeStorage) ; elle n'est jamais transmise à la page. */
const fichierCle = () => path.join(app.getPath('userData'), 'ia-cle.bin');
function lireCle() {
  try {
    const b = require('fs').readFileSync(fichierCle());
    if (b.length && b[0] === 0x7b) { const o = JSON.parse(b.toString('utf8')); return o.clair || ''; } // repli si le chiffrement est indisponible
    return safeStorage.decryptString(b);
  } catch (e) { return ''; }
}
function ecrireCle(k) {
  const fsx = require('fs');
  fsx.mkdirSync(app.getPath('userData'), { recursive: true });
  if (safeStorage.isEncryptionAvailable()) fsx.writeFileSync(fichierCle(), safeStorage.encryptString(k));
  else fsx.writeFileSync(fichierCle(), JSON.stringify({ clair: k }), { mode: 0o600 });
}
function messageErreurIA(st, corps) {
  let m = ''; try { const j = JSON.parse(corps); m = (j.error && j.error.message) || ''; } catch (e) { m = String(corps || '').slice(0, 200); }
  if (st === 401) return 'Clé API refusée : vérifiez-la dans Système › Assistant IA (elle commence par « sk-ant- »).';
  if (st === 403) return 'Accès refusé par Anthropic : ' + m;
  if (st === 400 && /credit|billing|balance/i.test(m)) return 'Crédit insuffisant sur le compte Anthropic : ajoutez du crédit dans la Console (Billing).';
  if (st === 400) return 'Demande refusée : ' + m;
  if (st === 413) return 'Documents trop lourds : envoyez moins de pages ou des photos plus légères.';
  if (st === 429) return 'Trop de demandes ou plafond de dépense atteint : patientez une minute, ou vérifiez la limite dans la Console Anthropic.';
  if (st === 529 || st >= 500) return 'Le service Claude est momentanément surchargé : réessayez dans quelques minutes.';
  return 'Erreur ' + st + (m ? ' : ' + m : '');
}
async function appelClaude(corps, delai) {
  const cle = lireCle(); if (!cle) return { ok: false, erreur: 'Aucune clé API enregistrée sur cet ordinateur.' };
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), delai || 180000);
  try {
    const r = await net.fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': cle, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(corps)
    });
    const txt = await r.text();
    if (!r.ok) return { ok: false, erreur: messageErreurIA(r.status, txt) };
    const j = JSON.parse(txt);
    return { ok: true, texte: (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n'), usage: j.usage || {} };
  } catch (e) {
    const m = String((e && e.message) || e);
    if (/abort/i.test(m)) return { ok: false, erreur: 'La lecture a pris trop de temps : réessayez avec moins de documents.' };
    return { ok: false, erreur: 'Connexion à Claude impossible : vérifiez internet. (' + m.slice(0, 120) + ')' };
  } finally { clearTimeout(t); }
}
ipcMain.handle('tk-ia-etat', () => { const k = lireCle(); return { present: !!k, apercu: k ? k.slice(0, 10) + '…' + k.slice(-4) : '', chiffre: safeStorage.isEncryptionAvailable() }; });
ipcMain.handle('tk-ia-definir', (e, k) => {
  k = String(k || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(k)) return { ok: false, erreur: 'Clé non valable : elle doit commencer par « sk-ant- » (copiez-la depuis la Console Anthropic).' };
  try { ecrireCle(k); return { ok: true }; } catch (err) { return { ok: false, erreur: 'Enregistrement impossible : ' + err.message }; }
});
ipcMain.handle('tk-ia-effacer', () => { try { require('fs').unlinkSync(fichierCle()); } catch (e) {} return { ok: true }; });
ipcMain.handle('tk-ia-tester', () => appelClaude({ model: 'claude-haiku-5-5', max_tokens: 5, messages: [{ role: 'user', content: 'Réponds seulement : OK' }] }, 30000));
ipcMain.handle('tk-ia-lire', (e, o) => {
  const MOD = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'];
  const fichiers = Array.isArray(o && o.fichiers) ? o.fichiers.slice(0, 12) : [];
  if (!fichiers.length) return { ok: false, erreur: 'Aucun document à lire.' };
  const contenu = fichiers.map(f => f.type === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
    : { type: 'image', source: { type: 'base64', media_type: /^image\/(jpeg|png|webp|gif)$/.test(f.type) ? f.type : 'image/jpeg', data: f.data } });
  contenu.push({ type: 'text', text: String(o.consigne || '') });
  return appelClaude({ model: MOD.includes(o.modele) ? o.modele : MOD[0], max_tokens: 4096, system: String(o.systeme || ''), messages: [{ role: 'user', content: contenu }] });
});

/* ===== Archive PDF des documents (bulletins de paie…) dans Documents\TENKALA ===== */
const fs = require('fs');
const propre = t => String(t || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'document';
const racineArchive = () => path.join(app.getPath('documents'), 'TENKALA');
ipcMain.handle('tk-archiver-pdf', async (e, o) => {
  let w = null, tmp = null;
  try {
    const sous = (Array.isArray(o.dossier) ? o.dossier : [o.dossier]).filter(Boolean).map(propre);
    const dir = path.join(racineArchive(), ...sous);
    fs.mkdirSync(dir, { recursive: true });
    tmp = path.join(app.getPath('temp'), 'tenkala-pdf-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.html');
    fs.writeFileSync(tmp, String(o.html || ''), 'utf8');
    w = new BrowserWindow({ show: false, webPreferences: { offscreen: true, javascript: false } });
    await w.loadFile(tmp);
    const pdf = await w.webContents.printToPDF({ landscape: !!o.paysage, pageSize: 'A4', printBackground: true, margins: { marginType: 'none' } });
    let base = propre(o.nom), f = path.join(dir, base + '.pdf');
    if (!o.remplacer) for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, base + ' (' + i + ').pdf');
    fs.writeFileSync(f, pdf);
    return { ok: true, chemin: f };
  } catch (err) {
    return { ok: false, erreur: String((err && err.message) || err) };
  } finally {
    if (w) w.destroy();
    if (tmp) fs.promises.unlink(tmp).catch(() => {});
  }
});
ipcMain.handle('tk-ouvrir-archive', async (e, sous) => {
  const dir = path.join(racineArchive(), ...(Array.isArray(sous) ? sous : [sous]).filter(Boolean).map(propre));
  fs.mkdirSync(dir, { recursive: true });
  const r = await shell.openPath(dir); return r ? { ok: false, erreur: r } : { ok: true, chemin: dir };
});
ipcMain.handle('tk-maj', async () => {
  if (!app.isPackaged) return 'Mise à jour indisponible en mode développement.';
  try {
    const r = await autoUpdater.checkForUpdates();
    const v = r && r.updateInfo && r.updateInfo.version;
    if (v && v !== app.getVersion()) return `La version ${v} est disponible : téléchargement en cours. Vous serez prévenu quand elle sera prête.`;
    return `Vous utilisez la dernière version (${app.getVersion()}).`;
  } catch (e) {
    const m = String((e && e.message) || e || '');
    if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::ERR_(INTERNET|NAME|NETWORK|CONNECTION)/i.test(m)) return 'Impossible de vérifier : connexion internet indisponible.';
    if (/CERT|certificate|ERR_CERT|date/i.test(m)) return 'Impossible de vérifier : vérifiez la date et l’heure de l’ordinateur (connexion sécurisée refusée).';
    if (/404|latest\.yml|Cannot find|No published versions/i.test(m)) return 'Aucune version publiée trouvée sur GitHub (dépôt privé, version en brouillon ou fabrication non terminée).';
    return 'Impossible de vérifier : ' + m.split('\n')[0].slice(0, 160);
  }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null); creer();
  setTimeout(verifier, 10000);               // 10 s après le démarrage
  setInterval(verifier, 6 * 60 * 60 * 1000); // puis toutes les 6 heures
});
app.on('window-all-closed', () => app.quit());
