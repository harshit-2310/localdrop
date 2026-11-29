const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { convertImage, optimizePdf, compressPdf, createPdfFromImages } = require('./processor.cjs');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 820,
    minWidth: 760,
    minHeight: 640,
    backgroundColor: '#f5f5f2',
    title: 'LocalDrop',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const allowed = app.isPackaged
      ? targetUrl.startsWith('file://')
      : targetUrl.startsWith('http://127.0.0.1:5173');
    if (!allowed) event.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (app.isPackaged) {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  } else {
    mainWindow.loadURL('http://127.0.0.1:5173');
  }
}

ipcMain.handle('files:pick', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose files to process',
    properties: ['openFile', 'multiSelections'],
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle('files:choose-output', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose an output folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('files:inspect', async (_event, paths) => {
  const files = [];
  for (const filePath of paths) {
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      const ext = path.extname(filePath).slice(1).toLowerCase();
      const kind = ext === 'pdf' ? 'pdf' : ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'avif', 'gif'].includes(ext) ? 'image' : 'unsupported';
      files.push({ path: filePath, name: path.basename(filePath), size: stat.size, kind, extension: ext });
    } catch {
      // The file may have been moved or removed while it was being added.
    }
  }
  return files;
});

ipcMain.handle('files:process', async (event, { files, outputDir, options }) => {
  if (options.mode === 'images-to-pdf') {
    const photos = files.filter((file) => file.kind === 'image');
    if (!photos.length) return [{ error: 'Add at least one photo to create a PDF.' }];
    try {
      const result = await createPdfFromImages(photos, outputDir, options, (completed, total, filePath) => {
        event.sender.send('files:progress', { completed, total, path: filePath });
      });
      return [{ path: photos[0].path, ...result }];
    } catch (error) {
      return [{ path: photos[0].path, sourcePaths: photos.map((file) => file.path), sourceCount: photos.length, error: error.message || 'Could not create this PDF.' }];
    }
  }

  const results = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    let result;
    try {
      if (file.kind === 'image') result = await convertImage(file.path, outputDir, options);
      else if (file.kind === 'pdf') result = options.compressPdf
        ? await compressPdf(file.path, outputDir, options)
        : await optimizePdf(file.path, outputDir);
      else throw new Error('This file type is not supported yet.');
      results.push({ path: file.path, ...result });
    } catch (error) {
      results.push({ path: file.path, error: error.message || 'Could not process this file.' });
    }
    event.sender.send('files:progress', { completed: index + 1, total: files.length, path: file.path });
  }
  return results;
});

ipcMain.handle('files:reveal', async (_event, filePath) => shell.showItemInFolder(filePath));

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
