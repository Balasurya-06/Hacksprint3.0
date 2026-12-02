import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  path: "/prizes",
  title: "Prizes & Rewards – HackSprint 3.0",
  description:
    "Explore ₹1 lakh worth of prizes and rewards at HackSprint 3.0. Exact prizes for 1st, 2nd and 3rd place will be announced soon.",
  keywords: [
    "hackathon prizes",
    "hackathon cash prize India",
    "hackathon rewards 2027",
  ],
});

export default function PrizesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
