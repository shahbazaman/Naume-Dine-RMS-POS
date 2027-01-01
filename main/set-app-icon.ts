import * as path from 'path';
import type { BrowserWindow, IpcMain, Tray } from 'electron';
import { nativeImage } from 'electron';

export function buildAboutDetail(opts: {
  version: string;
  electron: string;
  node: string;
  ip: string;
  serverPort: number;
  kdsPort: number;
  serverAppPort: number;
}): string {
  return [
    `Version: ${opts.version} | Electron: ${opts.electron} | Node: ${opts.node}`,
    'Developed by Shahbaz',
    'Instagram: https://www.instagram.com/shahbaz.____?fqnt=aDRtMGQwb2Nqczhy&utm_source=qr',
    'LinkedIn: https://linkedin.com/in/shahbazaman',
    'Website: https://portfolio-shahbazaman.vercel.app/',
    'WhatsApp: https://wa.me/919567194946 (9567194946)',
    '',
    'A self-hosted, offline-first Point of Sale system. Your data stays yours.',
    `POS: http://flo.local:${opts.serverPort} | KDS: http://flo.local:${opts.kdsPort} | Server App: http://flo.local:${opts.serverAppPort}`,
    `IP fallback — KDS: http://${opts.ip}:${opts.kdsPort} | Server App: http://${opts.ip}:${opts.serverAppPort}`,
  ].join('\n');
}

export function registerSetAppIconHandler(
  ipcMain: IpcMain,
  getMainWindow: () => BrowserWindow | null,
  getTray: () => Tray | null,
  isDev: boolean,
): void {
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
