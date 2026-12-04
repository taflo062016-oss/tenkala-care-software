const { contextBridge, ipcRenderer } = require('electron');
// Pont limité entre le logiciel et Windows : version, mise à jour, archive PDF et assistant IA
contextBridge.exposeInMainWorld('tenkalaDesktop', {
  version: () => ipcRenderer.invoke('tk-version'),
  verifierMaj: () => ipcRenderer.invoke('tk-maj'),
  archiverPDF: o => ipcRenderer.invoke('tk-archiver-pdf', o),
  ouvrirArchive: sous => ipcRenderer.invoke('tk-ouvrir-archive', sous),
  // Assistant IA : la clé reste dans la partie Windows, la page n'y a jamais accès
  ia: {
    etat: () => ipcRenderer.invoke('tk-ia-etat'),
    definir: cle => ipcRenderer.invoke('tk-ia-definir', cle),
    effacer: () => ipcRenderer.invoke('tk-ia-effacer'),
    tester: () => ipcRenderer.invoke('tk-ia-tester'),
    lire: o => ipcRenderer.invoke('tk-ia-lire', o)
  }
});
