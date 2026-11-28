// Desktop wrapper. Run with: npm run build && npx electron desktop/main.cjs
// Electron is not a project dependency; install it when you want a packaged
// PC build (npm i -D electron electron-builder).
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0b0d10',
    autoHideMenuBar: true,
    title: 'Starfall: Dominion',
    icon: path.join(__dirname, '..', 'public', 'icon-512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
