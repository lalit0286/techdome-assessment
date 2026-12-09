import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Techdome Eye EMR", description: "Outpatient day: six role consoles" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
