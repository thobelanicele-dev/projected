import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GuardSimulator } from "@/app/components/guard/GuardSimulator";
import { simulatorAllowed } from "@/app/lib/guard/simulator";

export const metadata: Metadata = { title: "Guard simulator | FxInsites" };

export default function GuardSimulatorPage() {
  if (!simulatorAllowed()) notFound();
  return <GuardSimulator />;
}
