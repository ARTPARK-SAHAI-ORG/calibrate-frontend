import React from "react";
import { render, screen } from "../../../test-utils";
import { SimulationRunNotice } from "../SimulationRunNotice";

const base = { error: null, ran: 0, total: 8, checkFailed: false };

describe("SimulationRunNotice", () => {
  it("shows the backend's reason on a failed run", () => {
    render(
      <SimulationRunNotice
        {...base}
        status="FAILED"
        error="Job timed out after 5 minutes of inactivity"
      />,
    );
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(
      screen.getByText("The simulation run failed before it produced any result."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Job timed out after 5 minutes of inactivity"),
    ).toBeInTheDocument();
  });

  it("says how far a run got before it failed", () => {
    render(<SimulationRunNotice {...base} status="failed" ran={3} />);
    expect(
      screen.getByText(
        "The simulation run failed after 3 of 8 simulations. Review the simulations that were run in the table below.",
      ),
    ).toBeInTheDocument();
  });

  it("uses the singular for a run of one simulation", () => {
    render(<SimulationRunNotice {...base} status="failed" ran={1} total={1} />);
    expect(
      screen.getByText(/failed after 1 of 1 simulation\./),
    ).toBeInTheDocument();
  });

  it("never shows user_aborted as a reason", () => {
    render(<SimulationRunNotice {...base} status="failed" error="user_aborted" />);
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
    expect(screen.queryByText("user_aborted")).not.toBeInTheDocument();
  });

  it("shows no details when the backend recorded none", () => {
    render(<SimulationRunNotice {...base} status="failed" />);
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
  });

  it("says the progress may be out of date when a check fails", () => {
    render(<SimulationRunNotice {...base} status="in_progress" checkFailed />);
    expect(
      screen.getByText(
        "The progress shown here may be a few seconds out of date. It will update on its own.",
      ),
    ).toBeInTheDocument();
  });

  it("shows nothing for a run that is going fine", () => {
    const { container } = render(
      <SimulationRunNotice {...base} status="in_progress" />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
