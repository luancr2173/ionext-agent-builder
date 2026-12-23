import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo";
import "@fontsource/instrument-serif/400-italic.css";
import "./cliente.css";

export const metadata: Metadata = {
  title: "IONEXT: sua IA no WhatsApp",
  description: "Crie a IA que atende o WhatsApp da sua empresa, do seu jeito.",
  manifest: "/app.webmanifest",
  icons: { icon: "/app/icone-192.png", apple: "/app/icone-180.png" },
  appleWebApp: { capable: true, title: "IONEXT", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0a0a0c", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function ClienteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="cliente">
      <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col pt-[env(safe-area-inset-top)]">{children}</div>
    </div>
  );
}
