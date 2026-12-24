import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "react-hot-toast"; 
import { NavigationLoadingProvider } from "@/components/NavigationLoadingProvider";
import AppDialogHost from "@/components/AppDialogHost";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Teens Software Solutions - Admin Portal",
  description: "HR Management System",
  icons: {
    icon: "/teens-hrm-logo.png",
    shortcut: "/teens-hrm-logo.png",
    apple: "/teens-hrm-logo.png",
  },
};

export default async function RootLayout(props: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen bg-slate-50`}
      >
        <Toaster position="top-center" />
        <AppDialogHost />

        <NavigationLoadingProvider>{props.children}</NavigationLoadingProvider>
      </body>
    </html>
  );
}
