const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('sonix', {
  // Music library
  getLibrary: () => ipcRenderer.invoke('lib:get'),
  pickLibraryFolder: () => ipcRenderer.invoke('lib:pick'),
  scanLibrary: () => ipcRenderer.invoke('lib:scan'),
  removeLibraryFolder: (p) => ipcRenderer.invoke('lib:removeRoot', p),
  findMissingLibraryTracks: () => ipcRenderer.invoke('lib:findMissing'),
  removeLibraryTracks: (ids) => ipcRenderer.invoke('lib:removeTracks', ids),
  savePlaylistFile: (content, name) => ipcRenderer.invoke('playlist:saveFile', content, name),
  openPlaylistFile: () => ipcRenderer.invoke('playlist:openFile'),
  onLibraryProgress: (cb) => {
    const handler = (_e, d) => cb(d)
    ipcRenderer.on('lib:progress', handler)
    return () => ipcRenderer.removeListener('lib:progress', handler)
  },

  // Tray, notifications, lyric cards, Discord
  saveLyricCard: (bytes, name) => ipcRenderer.invoke('card:save', bytes, name),
  setExtrasOptions: (o) => ipcRenderer.send('extras:options', o),
  setPlayingState: (playing) => ipcRenderer.send('extras:playing', playing),
  publishTrayState: (state) => ipcRenderer.send('tray:publish-state', state),
  onTrayCommand: (cb) => {
    const handler = (_e, command) => cb(command)
    ipcRenderer.on('tray:command', handler)
    return () => ipcRenderer.removeListener('tray:command', handler)
  },
  trackChanged: (info) => ipcRenderer.send('extras:track', info),
  discordConnect: (clientId) => ipcRenderer.send('discord:connect', clientId),
  discordActivity: (a) => ipcRenderer.send('discord:activity', a),
  onMediaCommand: (cb) => {
    const handler = (_e, c) => cb(c)
    ipcRenderer.on('media:cmd', handler)
    return () => ipcRenderer.removeListener('media:cmd', handler)
  },

  // Cache manager
  getCacheInfo: () => ipcRenderer.invoke('cache:info'),
  clearCache: (mode) => ipcRenderer.invoke('cache:clear', mode),
  enforceCacheCap: (capMb) => ipcRenderer.invoke('cache:enforceCap', capMb),

  // Download manager & in-app updater
  startDownload: (job) => ipcRenderer.invoke('dl:start', job),
  cancelDownload: (id) => ipcRenderer.invoke('dl:cancel', id),
  onDownloadProgress: (cb) => {
    const handler = (_e, d) => cb(d)
    ipcRenderer.on('dl:progress', handler)
    return () => ipcRenderer.removeListener('dl:progress', handler)
  },
  downloadUpdate: (url, name) => ipcRenderer.invoke('updater:download', url, name),
  cancelUpdate: () => ipcRenderer.invoke('updater:cancel'),
  installUpdate: (filePath) => ipcRenderer.invoke('updater:install', filePath),
  onUpdateProgress: (cb) => {
    const handler = (_e, d) => cb(d)
    ipcRenderer.on('updater:progress', handler)
    return () => ipcRenderer.removeListener('updater:progress', handler)
  },

  // Listen Together (Party Room)
  hostParty: (code) => ipcRenderer.invoke('party:host', code),
  stopParty: () => ipcRenderer.invoke('party:stop'),
  getPartyStatus: () => ipcRenderer.invoke('party:status'),
  broadcastParty: (state) => ipcRenderer.send('party:broadcast', state),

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

contextBridge.exposeInMainWorld('sonixTray', {
  getState: () => ipcRenderer.invoke('tray:get-state'),
  onState: (cb) => {
    const handler = (_e, state) => cb(state)
    ipcRenderer.on('tray:state', handler)
    return () => ipcRenderer.removeListener('tray:state', handler)
  },
  command: (command) => ipcRenderer.send('tray:command', command),
  openMain: () => ipcRenderer.send('tray:show-main'),
  close: () => ipcRenderer.send('tray:close'),
})
