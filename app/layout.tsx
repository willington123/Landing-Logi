import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

// The fonts are files of the project (app/fonts): asking Google for them on every build made some builds fail.
const inter = localFont({ src: './fonts/inter.woff2', weight: '100 900', style: 'normal', display: 'swap', variable: '--font-inter' });

// Favicon and Apple icon come from app/favicon.ico, app/icon.png and app/apple-icon.png.
export const metadata: Metadata = {
  title: 'Konnexa — Landings de alta conversión con IA',
  description:
    'Crea landing pages a partir de una foto, confirma pedidos contraentrega con llamadas de voz con IA y gestiona tus clientes en un CRM omnicanal.',
  // Installed on an iPhone home screen it opens full screen, with its own name.
  appleWebApp: { capable: true, title: 'Konnexa', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#ffffff',
  viewportFit: 'cover', // lets the tab bar sit above the iPhone home indicator (safe-area insets)
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={inter.variable}>
      <body className="antialiased min-h-screen bg-slate-50 text-slate-900 selection:bg-brand-blue selection:text-white">
        {children}
      </body>
    </html>
  );
}
