import React from "react";
import { RunFailureBox } from "@/components/RunFailureBox";

/** What the backend records on a run someone stopped; not a failure reason. */
const USER_ABORTED = "user_aborted";

/**
 * The red box above a failed simulation run's results, with the backend's
 * reason and how far the run got.
 */
export function SimulationRunNotice({
  status,
  error,
  ran,
  total,
}: {
  status: string;
  error: string | null;
  /** Simulations that produced a result. */
  ran: number;
  total: number;
}) {
  if (status.toLowerCase() === "failed") {
    const details = error && error !== USER_ABORTED ? error : null;
    const sentence =
      ran > 0
        ? `The simulation run failed after ${ran} of ${total} ${total === 1 ? "simulation" : "simulations"}. Review the simulations that were run in the table below.`
        : "The simulation run failed before it produced any result.";
    return (
      <RunFailureBox details={details} sentence={sentence} className="w-full" />
    );
  }
  return null;
}
