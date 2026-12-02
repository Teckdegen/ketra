import type { Metadata } from "next";
import { GetStarted } from "./start";

export const metadata: Metadata = {
  title: "Get started · Drade",
  description: "Open the Drade web wallet.",
};

export default function GetStartedPage() {
  return <GetStarted />;
}
