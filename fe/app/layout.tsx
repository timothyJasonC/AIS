import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AIS Web",
  description: "AIS Web — Accounting Information System",
  icons: { icon: "/logo.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
