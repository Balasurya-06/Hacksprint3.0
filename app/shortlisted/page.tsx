import ShortlistedTeams from "@/components/portal/ShortlistedTeams";

export const metadata = {
  title: "Shortlisted teams",
  description: "The shortlisted teams for HackSprint 3.0.",
  alternates: { canonical: "/shortlisted" },
};

export default function ShortlistedPage() {
  return <ShortlistedTeams />;
}
