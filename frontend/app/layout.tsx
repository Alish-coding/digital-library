import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthProvider } from "./auth-provider";
import SiteNavigation from "./site-navigation";
import "./globals.css";

export const metadata: Metadata = {
  title: "کتابخانه دیجیتال",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body>
        <AuthProvider>
          <header>
            <SiteNavigation />
          </header>
          <main>{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
