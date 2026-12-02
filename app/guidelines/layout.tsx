import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  path: "/guidelines",
  title: "Participant Guidelines & Rules – HackSprint 3.0",
  description:
    "Official HackSprint 3.0 participant rules covering team formation, project development, submission, judging, prizes, conduct, safety, and organizer authority.",
  keywords: [
    "HackSprint participant guidelines",
    "HackSprint rules",
    "hackathon rules and judging",
    "HackSprint team size",
  ],
});

export default function GuidelinesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
