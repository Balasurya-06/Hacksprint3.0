import type { Metadata } from "next";
import FirstRoundCertificate from "@/components/portal/FirstRoundCertificate";
import "../ops.css";

export const metadata: Metadata = {
  title: "Round 1 Certificate",
  description: "Download your HackSprint 3.0 round 1 participation certificate with your registered email.",
  robots: { index: false, follow: false },
};

export default function CertificatePage() {
  return <FirstRoundCertificate />;
}
