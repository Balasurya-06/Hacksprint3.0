"use client";

import Link from "next/link";
import { useState } from "react";
import { formatIST, useResults } from "@/lib/useResults";

export default function ShortlistedTeams() {
  const { data, error } = useResults();
  const [query, setQuery] = useState("");
  const teams = data?.shortlisted.filter((team) => team.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];

  return (
    <main className="ops-shell">
      <header className="ops-head">
        <div>
          <p className="ops-eyebrow">HackSprint 3.0</p>
          <h1 className="ops-h1">Shortlisted <span className="hs-accent">teams</span></h1>
        </div>
        <Link href="/portal" className="ops-btn ops-btn--primary">Participant portal →</Link>
      </header>
      {error && <div role="alert" className="ops-alert ops-alert--error">{error}</div>}
      {!data && !error && <div className="ops-spinner" aria-label="Loading shortlisted teams" />}
      {data && !data.published && (
        <div className="ops-card">
          <h2 className="ops-h2">Shortlist coming soon</h2>
          <p className="ops-muted">Results are planned for {formatIST(data.config.results_reveal_at)}. The list will appear here when published.</p>
        </div>
      )}
      {data?.published && <>
        <div className="ops-toolbar">
          <input className="ops-input" aria-label="Search team names" placeholder="Search team names…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <ul className="ops-results" style={{ listStyle: "none", padding: 0 }}>
          {teams.map((team) => <li className="ops-card" key={team.code}><b>{team.name}</b></li>)}
        </ul>
        {teams.length === 0 && <div className="ops-empty">{query.trim() ? "No matching teams." : "No shortlisted teams have been announced yet."}</div>}
      </>}
    </main>
  );
}
