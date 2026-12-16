import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, Tray, nativeImage, shell, dialog } from 'electron';

process.env.PICORE_DESKTOP = '1';
process.env.PICORE_PUBLIC_DEMO = '0';
process.env.PICORE_PREVIEW_HOST = '0';

import { createApp } from '../server/index.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
const distDir = path.join(appRoot, 'dist');
const iconPath = path.join(appRoot, 'public', 'picore-tab-icon.png');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverInstance: ReturnType<typeof createApp> | null = null;
let httpServer: any = null;
let actualPort = 0;
let quitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function getDataDirectory() {
  const dir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function startBackend() {
  const dataDir = getDataDirectory();
  serverInstance = createApp({
    port: 0,
    directory: dataDir,
    publicDemo: false,
    previewHost: false,
    distDir,
  });
  await new Promise<void>((resolve, reject) => {
    httpServer = serverInstance!.app.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address();
      actualPort = typeof addr === 'object' && addr ? addr.port : 4318;
      resolve();
    });
    httpServer.once('error', reject);
  });
  return `http://127.0.0.1:${actualPort}`;
}

function createWindow(url: string) {
  const winIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'PiCore',
    icon: winIcon,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#00000000',
      symbolColor: '#52525b',
      height: 42,
    },
    show: false,
    backgroundColor: '#f6f7f5',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith(`http://127.0.0.1:${actualPort}`)) {
      return { action: 'allow' };
    }
    if (/^https?:\/\//i.test(targetUrl)) {
      void shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!quitting && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(url);
}

function createTray() {
  if (!fs.existsSync(iconPath)) return;
  const img = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('PiCore · AI Agent 个人工作台');
  const menu = Menu.buildFromTemplate([
    {
      label: '打开 PiCore',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: '打开本地数据目录',
      click: () => {
        void shell.openPath(getDataDirectory());
      },
    },
    { type: 'separator' },
    {
      label: '退出 PiCore',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

async function shutdown() {
  try {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      httpServer = null;
    }
  } catch {}
  try {
    if (serverInstance) {
      await serverInstance.close();
      serverInstance = null;
    }
  } catch {}
}

app.whenReady().then(async () => {
  try {
    const url = await startBackend();
    createTray();
    createWindow(url);
  } catch (error: any) {
    dialog.showErrorBox('PiCore 启动失败', String(error?.message || error));
    quitting = true;
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('before-quit', async (event) => {
  if (!quitting) {
    quitting = true;
  }
  if (serverInstance || httpServer) {
    event.preventDefault();
    await shutdown();
    app.exit(0);
  }
});
