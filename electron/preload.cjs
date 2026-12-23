const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('sonix', {
  // Music library
  getLibrary: () => ipcRenderer.invoke('lib:get'),
  pickLibraryFolder: () => ipcRenderer.invoke('lib:pick'),
  scanLibrary: () => ipcRenderer.invoke('lib:scan'),
  removeLibraryFolder: (p) => ipcRenderer.invoke('lib:removeRoot', p),
  onLibraryProgress: (cb) => {
    const handler = (_e, d) => cb(d)
    ipcRenderer.on('lib:progress', handler)
    return () => ipcRenderer.removeListener('lib:progress', handler)
  },

  // Tray, notifications, lyric cards, Discord
  saveLyricCard: (bytes, name) => ipcRenderer.invoke('card:save', bytes, name),
  setExtrasOptions: (o) => ipcRenderer.send('extras:options', o),
  getTrayControlCenter: () => ipcRenderer.invoke('tray:control-center:get'),
  onTrayControlCenter: (cb) => {
    const handler = (_e, open) => cb(open)
    ipcRenderer.on('tray:control-center', handler)
    return () => ipcRenderer.removeListener('tray:control-center', handler)
  },
  closeTrayControlCenter: () => ipcRenderer.send('tray:control-center:close'),
  showMainWindow: () => ipcRenderer.send('tray:show-main'),
  trackChanged: (info) => ipcRenderer.send('extras:track', info),
  discordConnect: (clientId) => ipcRenderer.send('discord:connect', clientId),
  discordActivity: (a) => ipcRenderer.send('discord:activity', a),
  onMediaCommand: (cb) => {
    const handler = (_e, c) => cb(c)
    ipcRenderer.on('media:cmd', handler)
    return () => ipcRenderer.removeListener('media:cmd', handler)
  },

  // System: start with Windows, global hotkeys, backup/restore, OBS overlay
  getLoginItem: () => ipcRenderer.invoke('system:login:get'),
  setLoginItem: (enabled) => ipcRenderer.invoke('system:login:set', enabled),
  setHotkeys: (enabled) => ipcRenderer.invoke('hotkeys:set', enabled),
  exportBackup: (content, name) => ipcRenderer.invoke('backup:export', content, name),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  configureOverlay: (enabled, state) => ipcRenderer.invoke('overlay:configure', enabled, state),
  updateOverlay: (state) => ipcRenderer.send('overlay:state', state),

  // Last.fm account linking and scrobbling
  getLastFmStatus: () => ipcRenderer.invoke('lastfm:status'),
  saveLastFmCredentials: (apiKey, apiSecret) =>
    ipcRenderer.invoke('lastfm:credentials', { apiKey, apiSecret }),
  beginLastFmAuth: () => ipcRenderer.invoke('lastfm:begin-auth'),
  completeLastFmAuth: () => ipcRenderer.invoke('lastfm:complete-auth'),
  disconnectLastFm: () => ipcRenderer.invoke('lastfm:disconnect'),
  scrobbleLastFm: (track) => ipcRenderer.invoke('lastfm:scrobble', track),
})
