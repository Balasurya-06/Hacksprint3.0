import "../ops.css";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  path: "/results",
  title: "Final Round Results – Shortlisted Teams",
  description:
    "HackSprint 3.0 final-round results: see the shortlisted teams and the waitlist, then log in to the participant portal to pay your entry fee and get your entry pass.",
  keywords: ["HackSprint results", "HackSprint shortlisted teams", "HackSprint final round"],
});

export default function ResultsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
