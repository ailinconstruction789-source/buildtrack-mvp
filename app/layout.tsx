import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Sans_Thai } from "next/font/google";
import "./globals.css";
import SalesWorkspaceModeProvider from '@/components/sales/SalesWorkspaceModeProvider';
import AppDialogProvider from '@/components/ui/AppDialogProvider';

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const notoSansThai = Noto_Sans_Thai({
  variable: "--font-noto-sans-thai",
  subsets: ["thai"],
});

export const metadata: Metadata = {
  title: "BuildTrack - Construction & Sales Management",
  description: "แพลตฟอร์มบริหารจัดการงานก่อสร้างและการขายครบวงจร",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="th"
      className={`${geistSans.variable} ${geistMono.variable} ${notoSansThai.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col"><AppDialogProvider><SalesWorkspaceModeProvider mode="legacy" postBookingEnabled={false} reportsEnabled={false}>{children}</SalesWorkspaceModeProvider></AppDialogProvider></body>
    </html>
  );
}
