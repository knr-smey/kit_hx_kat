import type { Metadata } from "next";
import { Studio } from "@/components/ScriptToVideo/Studio";

export const metadata: Metadata = {
  title: "Script to Video — Smey-Motion",
};

// The studio normally lives inside the editor (sidebar → "Script Video");
// this route keeps a direct full-screen link working.
export default function ScriptToVideoPage() {
  return (
    <div className="flex h-screen overflow-hidden">
      <Studio />
    </div>
  );
}
