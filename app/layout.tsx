import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Codebase Atlas — Find your way through any codebase",
  description: "Explore a public GitHub repository with a clear project overview and contextual codebase chat.",
  icons: { icon: "/git-branch.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
