import type { Metadata } from "next";
import { Suspense } from "react";
import VerifyCertificate from "@/components/portal/VerifyCertificate";
import "../ops.css";

export const metadata: Metadata = {
  title: "Check a Certificate",
  description: "Check that a HackSprint 3.0 participation certificate is genuine.",
  robots: { index: false, follow: false },
};

export default function VerifyPage() {
  return (
    <Suspense fallback={<div className="ops-shell" style={{ minHeight: "70vh" }} />}>
      <VerifyCertificate />
    </Suspense>
  );
}
