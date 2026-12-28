import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VoidLock — B2B Housing Void & Placement Router",
  description:
    "Invite-only housing void availability and atomic placement router.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
