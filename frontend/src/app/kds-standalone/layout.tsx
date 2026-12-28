import type { Metadata } from 'next';
import '../globals.css';
import { KdsHtmlLang } from '@/components/kds/KdsHtmlLang';

export const metadata: Metadata = {
  title: 'Naume KDS - Kitchen Display',
  description: 'Kitchen Display System for Naume POS',
  // The root manifest starts at /dashboard, which the KDS server cannot back.
  manifest: '/kds-manifest.json?v=2',
};

export default function KdsStandaloneLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh h-full flex flex-col p-2 sm:p-4 bg-muted">
      <KdsHtmlLang />
      {children}
    </div>
  );
}
