import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ScentSwap — OpenPOM IFRA-Compliant Odor Substitute Finder",
  description:
    "Discover compliant fragrance molecule substitutes across 5,308 real GoodScents & Leffingwell aroma compounds using OpenPOM Graph Neural Network embeddings and IFRA/EU standards.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
