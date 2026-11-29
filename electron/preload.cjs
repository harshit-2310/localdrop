const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('localDrop', {
  pickFiles: () => ipcRenderer.invoke('files:pick'),
  chooseOutput: () => ipcRenderer.invoke('files:choose-output'),
  inspect: (paths) => ipcRenderer.invoke('files:inspect', paths),
  process: (payload) => ipcRenderer.invoke('files:process', payload),
  reveal: (filePath) => ipcRenderer.invoke('files:reveal', filePath),
  getDroppedPaths: (files) => files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
  onProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('files:progress', listener);
    return () => ipcRenderer.removeListener('files:progress', listener);
  },
});
