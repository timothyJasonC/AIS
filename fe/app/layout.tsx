import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BeMediOn",
  description: "BeMediOn — Beyond Accounting. Always On.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
