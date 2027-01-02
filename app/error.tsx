"use client";
import { Problem } from "./problem";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <Problem code={500} retry={reset} />;
}
