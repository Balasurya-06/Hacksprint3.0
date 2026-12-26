import { STAY_NIGHT_INR } from "@/lib/stay";
type GuidelineItem = {
  text: string;
  subitems?: string[];
};

type GuidelineSection = {
  title: string;
  intro?: string;
  items: GuidelineItem[];
  closing?: string;
};

const sections: GuidelineSection[] = [
  {
    title: "Registration & Team Formation",
    items: [
      { text: "All participants must complete their registration through the official registration platform." },
      { text: "Each team must consist of a minimum of 2 and a maximum of 5 members." },
      { text: "Participants must provide accurate and valid information during registration." },
      { text: "Any changes to team members must be approved by the Organizing Committee." },
      { text: "A participant cannot be part of multiple teams." },
      { text: "Participants must carry a valid college ID card or other acceptable identification for verification." },
      { text: "The Organizing Committee reserves the right to verify participant and team details at any stage of the event." },
    ],
  },
  {
    title: "Reporting & Attendance",
    items: [
      { text: "All participants must report to the venue at the designated reporting time." },
      { text: "Participants must complete the check-in and verification process before entering the event." },
      { text: "Attendance and participation throughout the hackathon are expected." },
      { text: "Participants must follow the event schedule and instructions communicated by the organizers." },
      { text: "Leaving the venue during the event, where applicable, must be communicated to and approved by the organizing team." },
      { text: "Participants must not enter restricted areas without authorization." },
    ],
  },
  {
    title: "Hackathon Rules & Project Development",
    items: [
      { text: "Projects must be developed within the official 36-hour hackathon period." },
      { text: "Projects must address the selected problem statement or challenge track." },
      { text: "Plagiarism, copying, or submitting another team's work as one's own is strictly prohibited." },
      { text: "Participants may use open-source technologies, frameworks, APIs, and development tools." },
      { text: "AI-powered tools and platforms may be used to assist project development. However, participants must understand and be able to explain their implementation." },
      { text: "Previously developed projects must not be presented as entirely new projects. Any pre-existing components must be disclosed." },
      { text: "Teams must ensure that their projects comply with applicable laws, ethical standards, and intellectual property requirements." },
      { text: "Any violation of project originality or integrity may result in disqualification." },
    ],
  },
  {
    title: "Project Submission Guidelines",
    items: [
      { text: "All teams must submit their projects through the officially designated submission platform." },
      { text: "Submissions must be completed before the announced deadline." },
      {
        text: "Teams must provide all required project details, including:",
        subitems: [
          "Project title and description.",
          "Problem statement and proposed solution.",
          "Technology stack used.",
          "Project presentation (PPT/PDF), where required.",
          "GitHub repository or source code, where applicable.",
          "Prototype or demonstration link, where applicable.",
        ],
      },
      { text: "Teams must ensure that all submitted links and documents are accessible." },
      { text: "Late or incomplete submissions may not be considered for evaluation." },
      { text: "The submission deadline will be strictly followed." },
    ],
  },
  {
    title: "Evaluation & Judging Process",
    items: [
      { text: "All projects will be evaluated by the appointed jury members and evaluators." },
      { text: "Evaluation may be based on innovation, creativity, technical implementation, feasibility, scalability, real-world impact, and presentation." },
      { text: "Participants must present and demonstrate their projects honestly and professionally." },
      { text: "Every team must respect the jury members and their evaluation process." },
      { text: "The evaluation, scoring, ranking, and final selection will be conducted by the appointed jury members based on their professional judgment and the established evaluation criteria." },
      { text: "The final decisions of the jury regarding project evaluation, scoring, rankings, and winners shall be binding." },
      { text: "Participants are strictly prohibited from arguing with, intimidating, pressuring, influencing, or disrespecting jury members regarding evaluation results." },
      { text: "Any genuine concerns regarding the evaluation process may be submitted formally to the Organizing Committee. Such concerns will be reviewed through the appropriate channel." },
      { text: "Participants must not personally approach or confront jury members to challenge their scores or decisions." },
      { text: "The Organizing Committee will not entertain requests to change evaluation results merely because a team disagrees with its ranking or outcome." },
    ],
  },
  {
    title: "Prizes & Rewards",
    items: [
      { text: "HackSprint 3.0 features a total prize pool and rewards worth ₹1,00,000." },
      { text: "The detailed prize categories, individual prize allocations, and reward distribution will be officially announced by the Organizing Committee." },
      { text: "The prize structure is being finalized in coordination with sponsorship and reward partners." },
      { text: "Participants are requested to follow official communication channels for updates regarding prizes and rewards." },
      { text: "All prize allocations will be communicated through official announcements." },
      { text: "The Organizing Committee reserves the right to coordinate and finalize prize distribution in accordance with confirmed sponsorship commitments and available rewards." },
    ],
  },
  {
    title: "Code of Conduct & Professional Behaviour",
    items: [
      { text: "All participants must maintain respectful and professional behaviour throughout the event." },
      { text: "Participants must treat fellow participants, organizers, coordinators, volunteers, mentors, sponsors, and jury members with respect." },
      { text: "Harassment, discrimination, bullying, abusive language, threats, or inappropriate behaviour will not be tolerated." },
      { text: "Participants must not interfere with the responsibilities or duties of organizers, coordinators, volunteers, or jury members." },
      { text: "Any attempt to manipulate the evaluation process, influence judges improperly, or obtain unfair advantages is strictly prohibited." },
      { text: "Participants must cooperate with the organizing team whenever assistance or clarification is required." },
      { text: "Any misconduct may result in warnings, removal from the venue, or disqualification, depending on the severity of the incident." },
    ],
  },
  {
    title: "Complaints, Queries & Grievance Redressal",
    items: [
      { text: "Participants have the right to raise genuine concerns, queries, or complaints regarding the event." },
      { text: "All complaints must be communicated respectfully through the designated Organizing Committee representatives." },
      { text: "Complaints regarding event arrangements, facilities, technical issues, or administrative matters should be directed to the respective coordinators." },
      { text: "Concerns regarding the evaluation process must be submitted formally to the Organizing Committee with relevant details." },
      { text: "Participants must not directly confront, threaten, insult, or harass jury members, evaluators, organizers, or coordinators." },
      { text: "Personal attacks, public accusations without supporting evidence, or disruptive behaviour during grievance resolution will not be tolerated." },
      { text: "The Organizing Committee will review genuine complaints and take appropriate action wherever necessary." },
      { text: "Submitting a complaint does not guarantee a change in evaluation scores, rankings, or results." },
    ],
  },
  {
    title: "Venue, Facilities & Safety",
    items: [
      { text: "Participants must maintain cleanliness and discipline within the venue." },
      { text: "All equipment, furniture, electrical connections, and facilities must be used responsibly." },
      { text: "Participants are responsible for their personal belongings." },
      { text: "Any damage to institutional or event property caused intentionally or through negligence may result in appropriate action." },
      { text: "Participants must follow all safety and security instructions issued by the institution and organizing team." },
      { text: "The final-round fee of ₹500 per person includes food 6 times and refreshments (tea and coffee) for the whole 36 hours." },
      { text: `Accommodation is optional and costs ₹${STAY_NIGHT_INR} per person per night. It is available only on the nights of 4 February (before the event) and 6 February (after the event). Those staying on 6 February leave on the morning of 7 February.` },
      { text: "The event runs from 8 AM on 5 February to 8 PM on 6 February. Participants must stay in the event hall for the whole event. They are the organizers' responsibility, so they may not go to the accommodation or leave the college during it." },
      { text: "Smoking, alcohol consumption, illegal substances, and prohibited activities are strictly forbidden within the event premises." },
    ],
  },
  {
    title: "Intellectual Property & Project Ownership",
    items: [
      { text: "Teams retain ownership of their original project ideas and work, subject to applicable third-party licenses and intellectual property rights." },
      { text: "Participants must ensure that their projects do not infringe on the intellectual property rights of others." },
      { text: "Any third-party assets, libraries, datasets, or resources used must comply with their respective licenses." },
      { text: "Participants may be required to provide project demonstrations or supporting information for verification." },
      { text: "The Organizing Committee and sponsors may request permission before using or publicly showcasing participant projects beyond normal event coverage and reporting." },
    ],
  },
  {
    title: "Disqualification",
    intro: "A team may be disqualified for any of the following reasons:",
    items: [
      { text: "Violation of hackathon rules and regulations." },
      { text: "Plagiarism, fraudulent submissions, or misrepresentation of project work." },
      { text: "Providing false registration or participant information." },
      { text: "Misconduct, harassment, threats, or inappropriate behaviour." },
      { text: "Attempting to manipulate or improperly influence the evaluation process." },
      { text: "Deliberately disrupting the event or interfering with other participants." },
      { text: "Failure to comply with important instructions issued by the Organizing Committee." },
    ],
    closing: "The severity of the violation will be considered before appropriate action is taken.",
  },
  {
    title: "Final Authority & Organizing Committee Decisions",
    items: [
      { text: "The Organizing Committee shall have the final authority over event administration, scheduling, participant eligibility, rule enforcement, venue arrangements, and disciplinary matters." },
      { text: "Decisions made by the appointed jury members regarding project evaluation, scoring, rankings, and winner selection shall be respected and treated as final." },
      { text: "Participants are expected to accept the outcome of the evaluation process in a professional and sportsmanlike manner." },
      { text: "The Organizing Committee reserves the right to clarify, modify, or update event guidelines whenever necessary, with appropriate communication to participants." },
      { text: "Any situation not specifically covered in these guidelines will be reviewed and addressed by the Organizing Committee." },
      { text: "The Organizing Committee reserves the right to take appropriate action against violations of these guidelines to maintain the fairness, safety, and integrity of the event." },
    ],
  },
];

export default function GuidelinesPage() {
  return (
    <div className="hs-section page-top guidelines-page">
      <div className="hs-container">
        <header className="guidelines-header">
          <p className="hs-eyebrow hs-eyebrow--center">HACKSPRINT 3.0 · OFFICIAL EVENT RULES</p>
          <h1 className="hs-title hs-title--xl">
            PARTICIPANT <span className="hs-accent">GUIDELINES</span>
          </h1>
          <p className="guidelines-intro">
            Welcome to HackSprint 3.0! We are excited to have you participate in
            this 36-hour national-level hackathon. Please read and follow these
            guidelines to help ensure a fair, professional, safe, and productive
            experience for everyone.
          </p>
          <p className="guidelines-agreement-intro">
            By participating in HackSprint 3.0, every participant agrees to
            comply with the rules and regulations established by the Organizing
            Committee.
          </p>
          <div className="guidelines-authority" aria-label="Decision authority">
            <p>
              <strong>Event operations</strong>
              <span>The Organizing Committee has final authority.</span>
            </p>
            <p>
              <strong>Project evaluation</strong>
              <span>The appointed jury makes final evaluation decisions.</span>
            </p>
          </div>
        </header>

        <nav className="guidelines-index" aria-label="Guideline sections">
          {sections.map((section, index) => (
            <a key={section.title} href={`#guideline-${index + 1}`}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {section.title}
            </a>
          ))}
          <a href="#participant-agreement">
            <span>13</span>
            Participant Agreement
          </a>
        </nav>

        <div className="guidelines-sections">
          {sections.map((section, index) => (
            <section
              key={section.title}
              id={`guideline-${index + 1}`}
              className="guideline-section"
              aria-labelledby={`guideline-title-${index + 1}`}
            >
              <header className="guideline-section-header">
                <span className="guideline-section-number">{String(index + 1).padStart(2, "0")}</span>
                <h2 id={`guideline-title-${index + 1}`}>{section.title}</h2>
              </header>
              {section.intro && <p className="guideline-section-intro">{section.intro}</p>}
              <ul className="guideline-items">
                {section.items.map((item, itemIndex) => (
                  <li key={`${section.title}-${itemIndex}`}>
                    <p>{item.text}</p>
                    {item.subitems && (
                      <ul>
                        {item.subitems.map((subitem) => <li key={subitem}>{subitem}</li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
              {section.closing && <p className="guideline-section-closing">{section.closing}</p>}
            </section>
          ))}

          <section
            id="participant-agreement"
            className="guideline-section guideline-participant-agreement"
            aria-labelledby="guideline-title-13"
          >
            <header className="guideline-section-header">
              <span className="guideline-section-number">13</span>
              <h2 id="guideline-title-13">Participant Agreement</h2>
            </header>
            <p>
              By registering for and participating in HackSprint 3.0, all
              participants acknowledge that they have read, understood, and
              agreed to follow the rules and guidelines in this document.
            </p>
            <p>
              Participants are expected to uphold the spirit of innovation,
              collaboration, integrity, and professionalism throughout the
              event.
            </p>
            <p className="guideline-signoff">
              Let&apos;s build, innovate, collaborate, and make HackSprint 3.0 a
              successful experience for everyone!
            </p>
            <p className="guideline-organizer-signoff">
              Regards,<br />
              Team HackSprint 3.0<br />
              Department of Computer Science and Engineering<br />
              Metaverse Association<br />
              Karpagam Academy of Higher Education, Coimbatore.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
