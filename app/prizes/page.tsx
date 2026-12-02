const topPrizes = [
  { place: "1st", number: "01" },
  { place: "2nd", number: "02" },
  { place: "3rd", number: "03" },
];

const specialAwards = [
  {
    title: "Best Innovation",
    desc: "Track-specific recognition for an exceptionally innovative solution.",
  },
  {
    title: "Best Beginner Team",
    desc: "Celebrating first-time participants who make an outstanding leap.",
  },
  {
    title: "Best Social Impact",
    desc: "Recognising a project built to make a meaningful difference.",
  },
  {
    title: "Devfolio Special Prize",
    desc: "A special recognition for creative use of Devfolio’s platform and tools.",
  },
];

export default function PrizesPage() {
  return (
    <div className="hs-section page-top prize-page">
      <div className="hs-container">
        <header className="prize-hero">
          <span className="prize-backdrop" aria-hidden="true">PRIZES</span>
          <p className="prize-kicker">HACKSPRINT 3.0 &nbsp; / &nbsp; PRIZE POOL</p>
          <h1 className="prize-title">
            PRIZES <span>&amp; REWARDS</span>
          </h1>
          <p className="prize-lead">
            Bring your boldest idea. Compete for a share of the rewards.
          </p>
          <div className="prize-pool-frame">
            <div className="prize-pool" aria-label="One lakh rupees worth of prizes and rewards">
              <span className="prize-pool-label">WE’RE GIVING AWAY</span>
              <strong>₹1,00,000</strong>
              <span className="prize-pool-caption">WORTH OF PRIZES &amp; REWARDS</span>
            </div>
          </div>
          <p className="prize-announcement">
            Exact prizes for 1st, 2nd and 3rd place will be announced soon.
          </p>
        </header>

        <section className="prize-top" aria-labelledby="prize-top-title">
          <div className="prize-section-head">
            <p className="hs-eyebrow">TOP THREE</p>
            <h2 id="prize-top-title" className="hs-title">Prize details coming soon</h2>
          </div>
          <div className="prize-podium">
            {topPrizes.map((prize) => (
              <article key={prize.place} className="prize-place">
                <span className="prize-place-number">{prize.number}</span>
                <h3>{prize.place} Place</h3>
                <p>Exact prize to be announced soon</p>
              </article>
            ))}
          </div>
        </section>

        <section className="prize-special" aria-labelledby="prize-special-title">
          <div className="prize-section-head prize-section-head--compact">
            <p className="hs-eyebrow">MORE WAYS TO WIN</p>
            <h2 id="prize-special-title" className="hs-title">
              Special <span className="hs-accent">recognition.</span>
            </h2>
          </div>
          <div className="special-grid">
            {specialAwards.map((award, index) => (
              <article key={award.title} className="special-card">
                <span className="special-index" aria-hidden="true">
                  0{index + 1}
                </span>
                <div>
                  <h3>{award.title}</h3>
                  <p>{award.desc}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
