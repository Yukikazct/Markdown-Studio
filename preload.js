const {contextBridge, ipcRenderer, webUtils} = require('electron');

contextBridge.exposeInMainWorld('markdownStudio',{
  request: (key, value) => ipcRenderer.invoke('studio', key, value),
  onCommand: callback => ipcRenderer.on('command', (_event, action, value) => callback(action, value)),
  dirty: (id,status) => ipcRenderer.send('dirty', id, status),
  draft: (id,text) => ipcRenderer.send('draft', id, text),
  dropPaths: files => Array.from(files, file => webUtils.getPathForFile(file)).filter(Boolean)
});
