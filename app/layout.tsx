import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cronograma del Proyecto",
  description: "Diagrama de Gantt dinámico",
};

// Applies the saved theme (or the OS preference) before the first paint so
// the page never flashes the wrong colors. The page's toggle updates both.
const themeScript = `(function(){try{var t=localStorage.getItem('theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.dataset.theme=t}catch(e){}})()`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
