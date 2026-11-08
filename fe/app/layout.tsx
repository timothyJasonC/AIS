import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MEDIAN ERP",
  description: "MEDIAN ERP remake — Next.js + FastAPI + stored procedures",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
