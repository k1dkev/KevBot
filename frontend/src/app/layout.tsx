import { ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import localFont from "next/font/local";
import { AuthProvider } from "@/lib/contexts/auth-context";
import "./globals.css";

const dmSans = localFont({
  src: "../fonts/dm-sans/DMSans.ttf",
  weight: "300 600",
  style: "normal",
  variable: "--font-dm-sans",
});
const dmMono = localFont({
  src: [
    { path: "../fonts/dm-mono/DMMono-Regular.ttf", weight: "400", style: "normal" },
    { path: "../fonts/dm-mono/DMMono-Medium.ttf", weight: "500", style: "normal" },
  ],
  variable: "--font-dm-mono",
});

interface LayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: LayoutProps) {
  return (
    <html lang="en" suppressHydrationWarning className={`${dmSans.variable} ${dmMono.variable}`}>
      <body className={dmSans.className}>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
