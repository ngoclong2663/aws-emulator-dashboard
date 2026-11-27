import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";

import { Providers } from "./providers";
import "./globals.css";

// Cloudscape's open-source base font (the AWS console itself uses a proprietary face).
const openSans = Open_Sans({
  variable: "--font-open-sans",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "Emulator Console", template: "%s · Emulator Console" },
  description: "Browse and manage the resources in your local AWS Emulator.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${openSans.variable} h-full antialiased`}>
      <body className="min-h-full bg-background">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
