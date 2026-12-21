import type { Metadata } from "next";
import { GuardDashboard } from "@/app/components/guard/GuardDashboard";
import { simulatorAllowed } from "@/app/lib/guard/simulator";

export const metadata: Metadata = { title: "Behaviour Guard | FxInsites" };

export default function GuardPage() {
  return <GuardDashboard showSimulator={simulatorAllowed()} />;
}
