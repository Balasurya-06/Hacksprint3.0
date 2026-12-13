import type { Metadata } from "next";
import "../ops.css";
import "../results-reveal.css";

export const metadata: Metadata = {
  title: "Organiser Console",
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
