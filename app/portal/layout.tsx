import type { Metadata } from "next";
import "../ops.css";

export const metadata: Metadata = {
  title: "Participant Portal – Final Round Payment & Entry Pass",
  description: "Log in with your registered email to pay the HackSprint 3.0 final-round fee and download your entry pass.",
  robots: { index: false, follow: false },
  alternates: { canonical: "/portal" },
};

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
