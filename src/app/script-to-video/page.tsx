import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Studio } from "@/components/ScriptToVideo/Studio";

export const metadata: Metadata = {
  title: "Script to Video — Smey-Motion",
};

export default function ScriptToVideoPage() {
  return (
    <div className="flex min-h-full flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border bg-[#111114] px-4">
        <Link href="/" className="flex items-center gap-2 text-sm text-foreground/80 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to editor
        </Link>
      </header>
      <Studio />
    </div>
  );
}
