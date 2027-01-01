import * as path from 'path';
import type { BrowserWindow, IpcMain, Tray } from 'electron';
import { nativeImage } from 'electron';

export function registerSetAppIconHandler(options: {
  ipcMain: IpcMain;
  getMainWindow: () => BrowserWindow | null;
  getTray: () => Tray | null;
  isDev: boolean;
}): void {
  const { ipcMain, getMainWindow, getTray, isDev } = options;
  ipcMain.handle('set-app-icon', (event, dataUrl: unknown) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed() || event.sender !== win.webContents) {
      return { success: false, error: 'Unauthorized sender' };
    }
    try {
      const tray = getTray();
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        if (dataUrl.length > 2_500_000) {
          return { success: false, error: 'Icon image too large' };
        }
        const img = nativeImage.createFromDataURL(dataUrl);
        if (!img.isEmpty()) {
          win.setIcon(img);
          if (tray && !tray.isDestroyed()) tray.setImage(img.resize({ width: 16, height: 16 }));
          return { success: true };
        }
      }
      const fallbackPath = isDev
        ? path.join(__dirname, '../../assets/icon.png')
        : path.join(process.resourcesPath, 'assets/icon.png');
      const fallback = nativeImage.createFromPath(fallbackPath);
      if (!fallback.isEmpty()) {
        win.setIcon(fallback);
        if (tray && !tray.isDestroyed()) tray.setImage(fallback.resize({ width: 16, height: 16 }));
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Icon update failed' };
    }
  });
}
