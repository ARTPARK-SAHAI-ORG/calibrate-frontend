import React from "react";
import { RunFailureBox } from "@/components/RunFailureBox";
import { ErrorNote } from "@/components/ui";

/** What the backend records on a run someone stopped; not a failure reason. */
const USER_ABORTED = "user_aborted";

/**
 * The note above a simulation run's results: the red box with the backend's
 * reason when the run failed, or a line when the page could not check on it.
 */
export function SimulationRunNotice({
  status,
  error,
  ran,
  total,
  checkFailed,
}: {
  status: string;
  error: string | null;
  /** Simulations that produced a result. */
  ran: number;
  total: number;
  /** The last check on the run did not reach the server. */
  checkFailed: boolean;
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
  if (checkFailed) {
    return (
      <ErrorNote>Could not check on this run. The page will keep trying.</ErrorNote>
    );
  }
  return null;
}
