import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ProjectWorkspace } from "@/components/ProjectWorkspace";
import "./globals.css";

export const metadata: Metadata = {
  title: "Z · Study intelligence",
  description: "Syllabus-grounded learning with observable progress.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-full bg-[#0E0E10] antialiased text-[#F4F4F5]">
        <ProjectWorkspace initialView="tutor" />
        {children}
      </body>
    </html>
  );
}
