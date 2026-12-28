import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import '../globals.css';
import { DirectionalToaster } from '@/components/layout/DirectionalToaster';
import { KdsHtmlLang } from '@/components/kds/KdsHtmlLang';
import { GlobalUiSoundProvider } from '@/components/sound/GlobalUiSoundProvider';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Naume Server App',
  description: 'Tableside ordering for Naume POS',
  // The root manifest starts at /dashboard, which the Server App cannot back.
  manifest: '/server-manifest.json?v=2',
};

export default function ServerStandaloneLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="h-full">
      <body className={`${inter.className} h-full bg-slate-50 dark:bg-background`}>
        <GlobalUiSoundProvider />
        <KdsHtmlLang />
        <DirectionalToaster />
        {children}
      </body>
    </html>
  );
}
