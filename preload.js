const { contextBridge, ipcRenderer } = require('electron');
// Pont limité entre le logiciel et Windows : version, mise à jour et archive PDF des documents
contextBridge.exposeInMainWorld('tenkalaDesktop', {
  version: () => ipcRenderer.invoke('tk-version'),
  verifierMaj: () => ipcRenderer.invoke('tk-maj'),
  archiverPDF: o => ipcRenderer.invoke('tk-archiver-pdf', o),
  ouvrirArchive: sous => ipcRenderer.invoke('tk-ouvrir-archive', sous)
});
