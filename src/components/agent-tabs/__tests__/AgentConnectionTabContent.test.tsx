import React from "react";
import { render, screen, setupUser, fireEvent, waitFor } from "@/test-utils";
import {
  AgentConnectionTabContent,
  type ConnectionConfig,
} from "../AgentConnectionTabContent";
import {
  AGENT_CONNECTIONS_DOCS_URL,
  AGENT_CONNECTION_EXAMPLE_DOCS_URL,
} from "@/constants/links";

const verifyAdHoc = jest.fn();
const dismiss = jest.fn();
let hookState: {
  isVerifying: boolean;
  verifyError: string | null;
  verifySampleResponse: Record<string, unknown> | null;
} = {
  isVerifying: false,
  verifyError: null,
  verifySampleResponse: null,
};

jest.mock("../../../hooks", () => ({
  useVerifyConnection: () => ({
    isVerifying: hookState.isVerifying,
    verifyError: hookState.verifyError,
    verifySampleResponse: hookState.verifySampleResponse,
    verifyAdHoc,
    verifySavedAgent: jest.fn(),
    dismiss,
  }),
}));

jest.mock("../../VerifyRequestPreviewDialog", () => ({
  VerifyRequestPreviewDialog: ({
    open,
    onClose,
    onConfirm,
    isVerifying,
  }: any) =>
    open ? (
      <div data-testid="verify-dialog">
        <span>{isVerifying ? "verifying" : "idle"}</span>
        <button onClick={() => onConfirm([{ role: "user", content: "Hi" }])}>
          Confirm verify
        </button>
        <button onClick={onClose}>Close dialog</button>
      </div>
    ) : null,
}));

function makeConfig(
  overrides: Partial<ConnectionConfig> = {},
): ConnectionConfig {
  return {
    agent_url: "",
    agent_headers: {},
    connection_verified: false,
    connection_verified_at: null,
    connection_verified_error: null,
    supports_benchmark: false,
    benchmark_provider: "openrouter",
    ...overrides,
  };
}

function renderComponent(
  overrides: Partial<
    React.ComponentProps<typeof AgentConnectionTabContent>
  > = {},
) {
  const onAgentUrlChange = jest.fn();
  const onAgentHeadersChange = jest.fn();
  const onConnectionConfigChange = jest.fn();
  const onSave = jest.fn();
  const onVerificationSuccess = jest.fn();

  const props: React.ComponentProps<typeof AgentConnectionTabContent> = {
    agentUuid: "agent-1",
    agentUrl: "",
    onAgentUrlChange,
    agentHeaders: [],
    onAgentHeadersChange,
    connectionConfig: makeConfig(),
    onConnectionConfigChange,
    onSave,
    isSaving: false,
    onVerificationSuccess,
    ...overrides,
  };

  const utils = render(<AgentConnectionTabContent {...props} />);
  return {
    ...utils,
    onAgentUrlChange,
    onAgentHeadersChange,
    onConnectionConfigChange,
    onSave,
    onVerificationSuccess,
    props,
  };
}

describe("AgentConnectionTabContent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    hookState = {
      isVerifying: false,
      verifyError: null,
      verifySampleResponse: null,
    };
  });

  it("says the model name is sent only when models are compared", () => {
    renderComponent();
    expect(
      screen.getByText(
        /When you compare models, Calibrate sends a model name with each request/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/with every request/)).not.toBeInTheDocument();
  });

  it("renders the unverified state with the verify button disabled for an empty URL", () => {
    renderComponent();
    expect(screen.getByText("Not verified")).toBeInTheDocument();
    const verifyButton = screen.getByText("Verify").closest("button");
    expect(verifyButton).toBeDisabled();
  });

  it("links the agent URL help text to the agent connections docs", () => {
    renderComponent();
    const link = screen.getByRole("link", {
      name: "Read how to connect your agent",
    });
    expect(link).toHaveAttribute("href", AGENT_CONNECTIONS_DOCS_URL);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("puts the worked example beside the expected format heading", () => {
    renderComponent();
    const link = screen.getByRole("link", { name: "See an example" });
    expect(link).toHaveAttribute("href", AGENT_CONNECTION_EXAMPLE_DOCS_URL);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    // Same row as the heading, pushed to its right.
    const row = link.parentElement!;
    expect(row).toHaveTextContent("Expected request & response format");
    expect(row.className).toContain("justify-between");
  });

  it("draws both documentation links in blue, with no underline", () => {
    renderComponent();
    for (const name of ["Read how to connect your agent", "See an example"]) {
      const link = screen.getByRole("link", { name });
      expect(link.className).not.toMatch(/underline/);
      // Split on whitespace so a `hover:text-blue-…` class cannot satisfy this.
      const restingColours = link.className
        .split(/\s+/)
        .filter((cls) => /^text-blue-\d00$/.test(cls));
      expect(restingColours.length).toBeGreaterThan(0);
      expect(link.querySelector("svg")).toBeInTheDocument();
    }
  });

  it("draws See an example as a button, not as a line of text", () => {
    renderComponent();
    const link = screen.getByRole("link", { name: "See an example" });
    expect(link.className).toContain("bg-blue-500/15");
    expect(link.className).toContain("border-blue-500/40");
    expect(link.className).toMatch(/\brounded-md\b/);
  });

  it("enables the verify button once a URL is entered", () => {
    renderComponent({ agentUrl: "https://example.com" });
    const verifyButton = screen.getByText("Verify").closest("button");
    expect(verifyButton).not.toBeDisabled();
  });

  it("disables the verify button while saving", () => {
    renderComponent({ agentUrl: "https://example.com", isSaving: true });
    const verifyButton = screen.getByText("Verify").closest("button");
    expect(verifyButton).toBeDisabled();
  });

  it("shows verified status with formatted timestamp when initially verified", () => {
    renderComponent({
      agentUrl: "https://example.com",
      connectionConfig: makeConfig({
        connection_verified: true,
        connection_verified_at: "2024-01-15T10:30:00Z",
        agent_url: "https://example.com",
      }),
    });
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText("Re-verify")).toBeInTheDocument();
  });

  it("shows failed status with the verify error", () => {
    renderComponent({
      connectionConfig: makeConfig({
        connection_verified: false,
        connection_verified_error: "Bad response",
      }),
    });
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Bad response")).toBeInTheDocument();
  });

  it("shows the sample response JSON when verification failed", () => {
    hookState.verifySampleResponse = { foo: "bar" };
    renderComponent({
      connectionConfig: makeConfig({
        connection_verified: false,
        connection_verified_error: "Bad response",
      }),
    });
    expect(screen.getByText(/"foo": "bar"/)).toBeInTheDocument();
  });

  it("opens and closes the verify dialog", async () => {
    const user = setupUser();
    renderComponent({ agentUrl: "https://example.com" });

    await user.click(screen.getByText("Verify"));
    expect(screen.getByTestId("verify-dialog")).toBeInTheDocument();

    await user.click(screen.getByText("Close dialog"));
    expect(screen.queryByTestId("verify-dialog")).not.toBeInTheDocument();
  });

  it("runs a successful verification and reports success", async () => {
    const user = setupUser();
    verifyAdHoc.mockResolvedValue(true);
    const { onConnectionConfigChange, onVerificationSuccess } = renderComponent(
      {
        agentUrl: "https://example.com",
        agentHeaders: [{ key: "Authorization", value: "Bearer x" }],
      },
    );

    await user.click(screen.getByText("Verify"));
    await user.click(screen.getByText("Confirm verify"));

    await waitFor(() =>
      expect(verifyAdHoc).toHaveBeenCalledWith(
        "https://example.com",
        { Authorization: "Bearer x" },
        [{ role: "user", content: "Hi" }],
        undefined,
        "conversation",
      ),
    );

    await waitFor(() =>
      expect(onConnectionConfigChange).toHaveBeenCalledWith(
        expect.objectContaining({ connection_verified: true }),
      ),
    );
    expect(onVerificationSuccess).toHaveBeenCalled();
    expect(screen.queryByTestId("verify-dialog")).not.toBeInTheDocument();
    expect(await screen.findByText("Verified")).toBeInTheDocument();
  });

  it("runs a failed verification and keeps the dialog open", async () => {
    const user = setupUser();
    verifyAdHoc.mockResolvedValue(false);
    hookState.verifyError = "Connection refused";
    const { onConnectionConfigChange, onVerificationSuccess } = renderComponent(
      {
        agentUrl: "https://example.com",
      },
    );

    await user.click(screen.getByText("Verify"));
    await user.click(screen.getByText("Confirm verify"));

    await waitFor(() =>
      expect(onConnectionConfigChange).toHaveBeenCalledWith(
        expect.objectContaining({
          connection_verified: false,
          connection_verified_error: "Connection refused",
        }),
      ),
    );
    expect(onVerificationSuccess).not.toHaveBeenCalled();
    expect(screen.getByTestId("verify-dialog")).toBeInTheDocument();
  });

  it("ignores headers without a key when building the verify payload", async () => {
    const user = setupUser();
    verifyAdHoc.mockResolvedValue(true);
    renderComponent({
      agentUrl: "https://example.com",
      agentHeaders: [
        { key: "", value: "ignored" },
        { key: "X-Test", value: "keep" },
      ],
    });

    await user.click(screen.getByText("Verify"));
    await user.click(screen.getByText("Confirm verify"));

    await waitFor(() =>
      expect(verifyAdHoc).toHaveBeenCalledWith(
        "https://example.com",
        { "X-Test": "keep" },
        expect.anything(),
        undefined,
        "conversation",
      ),
    );
  });

  it("resets verified status and dismisses when the URL is edited after verification", () => {
    const { rerender, onConnectionConfigChange } = renderComponent({
      agentUrl: "https://example.com",
      connectionConfig: makeConfig({
        connection_verified: true,
        agent_url: "https://example.com",
      }),
    });
    expect(screen.getByText("Verified")).toBeInTheDocument();

    rerender(
      <AgentConnectionTabContent
        agentUuid="agent-1"
        agentUrl="https://example.com/changed"
        onAgentUrlChange={jest.fn()}
        agentHeaders={[]}
        onAgentHeadersChange={jest.fn()}
        connectionConfig={makeConfig({
          connection_verified: true,
          agent_url: "https://example.com",
        })}
        onConnectionConfigChange={onConnectionConfigChange}
        onSave={jest.fn()}
        isSaving={false}
      />,
    );

    expect(dismiss).toHaveBeenCalled();
    expect(onConnectionConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ connection_verified: false }),
    );
    expect(screen.getByText("Not verified")).toBeInTheDocument();
  });

  it("restores verified status when the draft matches the verified snapshot again", () => {
    const { rerender, onConnectionConfigChange } = renderComponent({
      agentUrl: "https://example.com",
      connectionConfig: makeConfig({
        connection_verified: true,
        agent_url: "https://example.com",
        connection_verified_at: "2024-01-01T00:00:00Z",
      }),
    });

    // Edit away from the verified snapshot.
    rerender(
      <AgentConnectionTabContent
        agentUuid="agent-1"
        agentUrl="https://example.com/x"
        onAgentUrlChange={jest.fn()}
        agentHeaders={[]}
        onAgentHeadersChange={jest.fn()}
        connectionConfig={makeConfig({
          connection_verified: true,
          agent_url: "https://example.com",
          connection_verified_at: "2024-01-01T00:00:00Z",
        })}
        onConnectionConfigChange={onConnectionConfigChange}
        onSave={jest.fn()}
        isSaving={false}
      />,
    );
    expect(screen.getByText("Not verified")).toBeInTheDocument();

    // Revert back to the originally verified URL.
    rerender(
      <AgentConnectionTabContent
        agentUuid="agent-1"
        agentUrl="https://example.com"
        onAgentUrlChange={jest.fn()}
        agentHeaders={[]}
        onAgentHeadersChange={jest.fn()}
        connectionConfig={makeConfig({
          connection_verified: true,
          agent_url: "https://example.com",
          connection_verified_at: "2024-01-01T00:00:00Z",
        })}
        onConnectionConfigChange={onConnectionConfigChange}
        onSave={jest.fn()}
        isSaving={false}
      />,
    );
    expect(screen.getByText("Verified")).toBeInTheDocument();
  });

  it("keeps verified status on rerender when headers still match the verified snapshot", () => {
    const { rerender, onConnectionConfigChange } = renderComponent({
      agentUrl: "https://example.com",
      agentHeaders: [{ key: "X-Test", value: "v1" }],
      connectionConfig: makeConfig({
        connection_verified: true,
        agent_url: "https://example.com",
        agent_headers: { "X-Test": "v1" },
      }),
    });
    expect(screen.getByText("Verified")).toBeInTheDocument();

    // Rerender with the same headers/url (including a blank-key header that
    // should be filtered out) — status should remain verified.
    rerender(
      <AgentConnectionTabContent
        agentUuid="agent-1"
        agentUrl="https://example.com"
        onAgentUrlChange={jest.fn()}
        agentHeaders={[
          { key: "X-Test", value: "v1" },
          { key: "  ", value: "ignored" },
        ]}
        onAgentHeadersChange={jest.fn()}
        connectionConfig={makeConfig({
          connection_verified: true,
          agent_url: "https://example.com",
          agent_headers: { "X-Test": "v1" },
        })}
        onConnectionConfigChange={onConnectionConfigChange}
        onSave={jest.fn()}
        isSaving={false}
      />,
    );

    expect(screen.getByText("Verified")).toBeInTheDocument();
  });

  it("adds, edits, and removes headers", async () => {
    const user = setupUser();
    const { onAgentHeadersChange, rerender } = renderComponent();

    await user.click(screen.getByText("Add header"));
    expect(onAgentHeadersChange).toHaveBeenCalledWith([{ key: "", value: "" }]);

    rerender(
      <AgentConnectionTabContent
        agentUuid="agent-1"
        agentUrl=""
        onAgentUrlChange={jest.fn()}
        agentHeaders={[{ key: "K", value: "V" }]}
        onAgentHeadersChange={onAgentHeadersChange}
        connectionConfig={makeConfig()}
        onConnectionConfigChange={jest.fn()}
        onSave={jest.fn()}
        isSaving={false}
      />,
    );

    // Both the mobile card layout and the desktop inline row render their own
    // inputs bound to the same handler; exercise both to cover each block.
    const keyInputs = screen.getAllByPlaceholderText("Header name");
    fireEvent.change(keyInputs[0], { target: { value: "New-Key" } });
    expect(onAgentHeadersChange).toHaveBeenCalledWith([
      { key: "New-Key", value: "V" },
    ]);
    fireEvent.change(keyInputs[1], { target: { value: "Desktop-Key" } });
    expect(onAgentHeadersChange).toHaveBeenCalledWith([
      { key: "Desktop-Key", value: "V" },
    ]);

    const valueInputs = screen.getAllByPlaceholderText("Value");
    fireEvent.change(valueInputs[0], { target: { value: "New-Value" } });
    expect(onAgentHeadersChange).toHaveBeenCalledWith([
      { key: "K", value: "New-Value" },
    ]);
    fireEvent.change(valueInputs[1], { target: { value: "Desktop-Value" } });
    expect(onAgentHeadersChange).toHaveBeenCalledWith([
      { key: "K", value: "Desktop-Value" },
    ]);

    const removeButtons = screen
      .getAllByRole("button")
      .filter(
        (b) =>
          b.querySelector("path")?.getAttribute("d") === "M6 18L18 6M6 6l12 12",
      );
    await user.click(removeButtons[0]);
    expect(onAgentHeadersChange).toHaveBeenCalledWith([]);
  });

  it("toggles the URL change handler", async () => {
    const user = setupUser();
    const { onAgentUrlChange } = renderComponent();
    const urlInput = screen.getByPlaceholderText(
      "https://your-agent.example.com/chat",
    );
    await user.type(urlInput, "h");
    expect(onAgentUrlChange).toHaveBeenCalledWith("h");
  });

  it("toggles benchmark support and shows the provider picker", async () => {
    const user = setupUser();
    const { onConnectionConfigChange } = renderComponent();

    expect(screen.queryByText("Model provider")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("switch", {
        name: "Support benchmarking different models",
      }),
    );
    expect(onConnectionConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({
        supports_benchmark: true,
        benchmark_provider: "openrouter",
      }),
    );
  });

  it("shows the provider picker and model example when benchmarking is enabled", () => {
    renderComponent({
      connectionConfig: makeConfig({
        supports_benchmark: true,
        benchmark_provider: "openai",
      }),
    });
    expect(screen.getByText("Model provider")).toBeInTheDocument();
    expect(screen.getByText(/"model": "gpt-4.1"/)).toBeInTheDocument();
  });

  function benchmarkBox() {
    return screen.getByRole("switch", {
      name: "Support benchmarking different models",
    }).parentElement!.parentElement!;
  }

  it("names both switches in the tab, so each can be found on its own", () => {
    renderComponent();
    expect(screen.getAllByRole("switch")).toHaveLength(2);
    expect(
      screen.getByRole("switch", {
        name: "Does your agent return tool calls?",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("switch", {
        name: "Support benchmarking different models",
      }),
    ).toBeInTheDocument();
  });

  it("keeps the model provider picker inside the benchmarking box", () => {
    const { unmount } = renderComponent();
    expect(benchmarkBox().className).not.toContain("border-foreground/40");
    unmount();

    renderComponent({
      connectionConfig: makeConfig({ supports_benchmark: true }),
    });
    expect(benchmarkBox().className).toContain("border-foreground/40");
    expect(benchmarkBox()).toContainElement(screen.getByText("Model provider"));
  });

  it("falls back to a generic model name for an unknown provider", () => {
    renderComponent({
      connectionConfig: makeConfig({
        supports_benchmark: true,
        benchmark_provider: "some-unknown-provider",
      }),
    });
    expect(screen.getByText(/"model": "model-name"/)).toBeInTheDocument();
  });

  it("changes the benchmark provider via the select", () => {
    const { onConnectionConfigChange } = renderComponent({
      connectionConfig: makeConfig({ supports_benchmark: true }),
    });
    const select = screen.getByDisplayValue("OpenRouter");
    fireEvent.change(select, { target: { value: "anthropic" } });
    expect(onConnectionConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ benchmark_provider: "anthropic" }),
    );
  });

  it("turns off benchmarking, preserving the last provider", async () => {
    const user = setupUser();
    const { onConnectionConfigChange } = renderComponent({
      connectionConfig: makeConfig({
        supports_benchmark: true,
        benchmark_provider: "google",
      }),
    });

    await user.click(
      screen.getByRole("switch", {
        name: "Support benchmarking different models",
      }),
    );
    expect(onConnectionConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({
        supports_benchmark: false,
        benchmark_provider: "google",
      }),
    );
  });

  it("toggles the tool-calls example format", async () => {
    const user = setupUser();
    renderComponent();

    expect(screen.getByText(/"response": "Aapki beti/)).toBeInTheDocument();
    expect(screen.queryByText(/tool_calls/)).not.toBeInTheDocument();

    await user.click(screen.getByText("Does your agent return tool calls?"));
    expect(screen.getByText(/tool_calls/)).toBeInTheDocument();
    expect(
      screen.getByText(/is optional\. Include the tool/),
    ).toBeInTheDocument();
  });

  it("documents the optional metrics object for latency, cost, and tokens", () => {
    renderComponent();
    expect(
      screen.getByText(/You can also include an optional/),
    ).toBeInTheDocument();
    expect(screen.getByText(/"cost": 0.0021/)).toBeInTheDocument();
    expect(
      screen.getByText(
        /compare models on\s+the tradeoff between quality, cost, and speed/,
      ),
    ).toBeInTheDocument();
  });

  it("disables the verify button while a verification is in flight", () => {
    hookState.isVerifying = true;
    renderComponent({ agentUrl: "https://example.com" });
    const verifyButton = screen.getByText("Verify").closest("button");
    expect(verifyButton).toBeDisabled();
  });

  it("shows the verifying label once a verification has been kicked off", async () => {
    const user = setupUser();
    verifyAdHoc.mockImplementation(() => new Promise(() => {}));
    renderComponent({ agentUrl: "https://example.com" });

    await user.click(screen.getByText("Verify"));
    await user.click(screen.getByText("Confirm verify"));

    expect(await screen.findByText("Verifying...")).toBeInTheDocument();
  });

  // --- Custom fields (default_inputs) ---

  const lastDefaultInputs = (mock: jest.Mock) => {
    const calls = mock.mock.calls;
    return calls[calls.length - 1][0].default_inputs;
  };

  it("writes a typed text custom field into the config", () => {
    const { onConnectionConfigChange } = renderComponent();

    fireEvent.click(screen.getByText("Add field"));
    fireEvent.change(screen.getByPlaceholderText("Field name"), {
      target: { value: "cond" },
    });
    fireEvent.change(screen.getByLabelText("Field value"), {
      target: { value: "x" },
    });

    expect(lastDefaultInputs(onConnectionConfigChange)).toEqual({ cond: "x" });
  });

  it("keeps a number custom field as a number", () => {
    const { onConnectionConfigChange } = renderComponent();
    fireEvent.click(screen.getByText("Add field"));
    fireEvent.change(screen.getByPlaceholderText("Field name"), {
      target: { value: "n" },
    });
    fireEvent.change(screen.getByLabelText("Field type"), {
      target: { value: "number" },
    });
    fireEvent.change(screen.getByLabelText("Field value"), {
      target: { value: "42" },
    });
    expect(lastDefaultInputs(onConnectionConfigChange)).toEqual({ n: 42 });
  });

  it("flags a reserved custom field name and excludes it", () => {
    const { onConnectionConfigChange } = renderComponent();

    fireEvent.click(screen.getByText("Add field"));
    fireEvent.change(screen.getByPlaceholderText("Field name"), {
      target: { value: "messages" },
    });

    expect(screen.getByText("Reserved name")).toBeInTheDocument();
    expect(lastDefaultInputs(onConnectionConfigChange)).toEqual({});
  });

  it("removes a custom field", () => {
    const { onConnectionConfigChange } = renderComponent();

    fireEvent.click(screen.getByText("Add field"));
    fireEvent.change(screen.getByPlaceholderText("Field name"), {
      target: { value: "cond" },
    });
    fireEvent.click(screen.getByLabelText("Remove field"));

    expect(screen.queryByPlaceholderText("Field name")).not.toBeInTheDocument();
    expect(lastDefaultInputs(onConnectionConfigChange)).toEqual({});
  });

  it("keeps verification status when a custom field value is edited", () => {
    renderComponent({
      agentUrl: "https://example.com",
      connectionConfig: makeConfig({
        connection_verified: true,
        agent_url: "https://example.com",
        default_inputs: { cond: "x" },
      }),
    });
    expect(screen.getByText("Verified")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Field value"), {
      target: { value: "y" },
    });

    // Changing a custom field's default does not affect the connection
    // verification, which only depends on the URL and headers.
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.queryByText("Not verified")).not.toBeInTheDocument();
  });
});

describe("AgentConnectionTabContent request example", () => {
  it("shows a conversation history for a conversation agent", () => {
    renderComponent();
    expect(
      screen.getByText(/"messages": \[/, { exact: false }),
    ).toBeInTheDocument();
    // One line, so no full stop.
    expect(
      screen.getByText(/Calibrate will create a POST request to this URL/),
    ).toHaveTextContent(/with the conversation messages$/);
  });

  it("shows one piece of text for a general agent", () => {
    renderComponent({ agentNature: "general" });
    expect(
      screen.getByText(
        /"input": "Meri beti ka vaccination schedule kya hai\?"/,
        { exact: false },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/"messages":/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Calibrate will create a POST request to this URL/),
    ).toHaveTextContent("with the input");
  });
});

describe("AgentConnectionTabContent code examples", () => {
  it("puts a copy button on every code example", () => {
    renderComponent({
      connectionConfig: makeConfig({ supports_benchmark: true }),
    });

    // Request body, the same body with the model field, the response format,
    // and the metrics example.
    expect(
      screen.getAllByRole("button", { name: /^Copy/ }).length,
    ).toBeGreaterThanOrEqual(4);
    expect(
      screen.getByRole("button", { name: "Copy the request body" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy the response format" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy the metrics example" }),
    ).toBeInTheDocument();
  });
});
