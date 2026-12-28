import { act, fireEvent, render, screen, setupUser, waitFor } from "@/test-utils";
import { AddTestDialog, TestConfig } from "../AddTestDialog";
import type { TurnFile } from "@/lib/messageVersions";

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  (
    global as unknown as { ResizeObserver: typeof MockResizeObserver }
  ).ResizeObserver = MockResizeObserver;
  Element.prototype.scrollIntoView = jest.fn();
});

jest.mock("../ToolPicker", () => ({
  __esModule: true,
  getToolParams: jest.requireActual("../ToolPicker").getToolParams,
  ToolPicker: () => <div data-testid="tool-picker" />,
}));

jest.mock("../../lib/reportError", () => ({
  __esModule: true,
  reportError: jest.fn(),
}));

const CORRECTNESS_EVALUATOR = {
  uuid: "eval-correctness",
  name: "Correctness",
  description: "Checks correctness",
  slug: "default-llm-next-reply",
  is_default: true,
  evaluator_type: "llm",
  live_version: { variables: [] },
};

const originalBackendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;

beforeEach(() => {
  process.env.NEXT_PUBLIC_BACKEND_URL = "http://127.0.0.1:8000";
  localStorage.setItem("access_token", "test-token");
  global.fetch = jest.fn((url: string) => {
    if (url.includes("/evaluators")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ items: [CORRECTNESS_EVALUATOR], total: 1 }),
      });
    }
    if (url.includes("/tools")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => [] });
    }
    return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  }) as unknown as typeof fetch;
});

afterEach(() => {
  process.env.NEXT_PUBLIC_BACKEND_URL = originalBackendUrl;
  localStorage.clear();
  jest.restoreAllMocks();
});

// Two text messages around a tool call and its response, ending on the
// agent's reply.
const HISTORY: TestConfig = {
  history: [
    { role: "user", content: "Namaste" },
    {
      role: "assistant",
      tool_calls: [
        {
          id: "call-1",
          type: "function",
          function: { name: "lookup", arguments: "{}" },
        },
      ],
    },
    { role: "tool", tool_call_id: "call-1", content: "{}" },
    { role: "assistant", content: "Accha" },
  ],
  evaluation: { type: "response" },
};

const STORED: TurnFile = {
  type: "image",
  path: "tasks/t1/rash.jpg",
  url: "blob:rash",
};

function renderDialog(
  overrides: Partial<Parameters<typeof AddTestDialog>[0]> = {},
) {
  const onSubmit = jest.fn();
  const view = render(dialog(onSubmit, overrides));
  renderDialog.rerender = (more: Partial<Parameters<typeof AddTestDialog>[0]>) =>
    view.rerender(dialog(onSubmit, { ...overrides, ...more }));
  return onSubmit;
}
renderDialog.rerender = (_: Partial<Parameters<typeof AddTestDialog>[0]>) => {};

function dialog(
  onSubmit: jest.Mock,
  overrides: Partial<Parameters<typeof AddTestDialog>[0]>,
) {
  return (
    <AddTestDialog
      isOpen
      onClose={jest.fn()}
      isEditing
      isLoading={false}
      isCreating={false}
      createError={null}
      testName="Item"
      setTestName={jest.fn()}
      validationAttempted={false}
      onSubmit={onSubmit}
      mode="labelItem"
      requireAssistantLastMessage
      itemDescription=""
      setItemDescription={jest.fn()}
      initialConfig={HISTORY}
      initialEvaluators={[
        {
          evaluator_uuid: CORRECTNESS_EVALUATOR.uuid,
          name: CORRECTNESS_EVALUATOR.name,
          slug: CORRECTNESS_EVALUATOR.slug,
          variables: [],
        },
      ]}
      {...overrides}
    />
  );
}

const paperclips = () =>
  screen.queryAllByRole("button", {
    name: "Add an image, video or voice note",
  });

// The first paperclip belongs to the first message, "Namaste".
const pickFile = (file: File) =>
  fireEvent.change(screen.getAllByTestId("attach-file-input")[0], {
    target: { files: [file] },
  });

const image = (name = "rash.jpg", size = 10) =>
  new File([new Uint8Array(size)], name, { type: "image/jpeg" });

async function waitForHistory() {
  await waitFor(() =>
    expect(screen.getByDisplayValue("Accha")).toBeInTheDocument(),
  );
}

describe("AddTestDialog adding a file to a message", () => {
  it("shows no paperclip when the page cannot store files", async () => {
    renderDialog();
    await waitForHistory();
    expect(paperclips()).toHaveLength(0);
  });

  it("puts a paperclip on each user and agent message only", async () => {
    renderDialog({ uploadFile: jest.fn() });
    await waitForHistory();
    expect(screen.getByText("lookup")).toBeInTheDocument();
    // "Namaste" and "Accha"; the tool call and its response get none.
    expect(paperclips()).toHaveLength(2);
  });

  it("drops an upload still on its way when the window closes", async () => {
    let finish: (f: TurnFile) => void = () => {};
    const uploadFile = jest.fn(
      () => new Promise<TurnFile>((r) => (finish = r)),
    );
    renderDialog({ uploadFile });
    await waitForHistory();
    pickFile(image());
    expect(await screen.findByText("Uploading rash.jpg")).toBeInTheDocument();
    renderDialog.rerender({ isOpen: false });
    renderDialog.rerender({ isOpen: true });
    await act(async () => finish(STORED));
    expect(screen.queryByText("Uploading rash.jpg")).not.toBeInTheDocument();
    expect(screen.queryByAltText("Image sent in the chat")).not.toBeInTheDocument();
  });

  it("shows no paperclip on a message that already has a file", async () => {
    renderDialog({
      uploadFile: jest.fn(),
      initialConfig: {
        ...HISTORY,
        history: [
          { role: "user", content: "", file: STORED },
          ...HISTORY.history!.slice(1),
        ],
      },
    });
    await waitForHistory();
    expect(paperclips()).toHaveLength(1);
  });

  it("uploads the file, holds the save until it is done, then shows it", async () => {
    let finish: (file: TurnFile) => void = () => {};
    const uploadFile = jest.fn(
      () => new Promise<TurnFile>((resolve) => (finish = resolve)),
    );
    const onSubmit = renderDialog({ uploadFile });
    await waitForHistory();
    const picked = image();
    pickFile(picked);

    expect(uploadFile).toHaveBeenCalledWith(picked);
    expect(await screen.findByText("Uploading rash.jpg")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    finish(STORED);
    expect(
      await screen.findByAltText("Image sent in the chat"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Uploading rash.jpg")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("Namaste")).toHaveAttribute(
      "placeholder",
      "Add a caption (optional)",
    );
    expect(paperclips()).toHaveLength(1);

    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeEnabled();
    await setupUser().click(save);
    expect(onSubmit.mock.calls[0][0].history[0]).toEqual({
      role: "user",
      content: "Namaste",
      file: STORED,
    });
  });

  it("refuses a file of the wrong kind without uploading it", async () => {
    const uploadFile = jest.fn();
    renderDialog({ uploadFile });
    await waitForHistory();
    pickFile(image("notes.pdf"));
    expect(
      screen.getByText(
        "notes.pdf cannot be added. Choose an image, a video or a voice note.",
      ),
    ).toBeInTheDocument();
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("refuses a file over 25 MB without uploading it", async () => {
    const uploadFile = jest.fn();
    renderDialog({ uploadFile });
    await waitForHistory();
    pickFile(image("big.jpg", 25 * 1024 * 1024 + 1));
    expect(
      screen.getByText("big.jpg is larger than 25 MB. Choose a smaller file."),
    ).toBeInTheDocument();
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("says so when the upload fails", async () => {
    renderDialog({ uploadFile: jest.fn().mockRejectedValue(new Error("no")) });
    await waitForHistory();
    pickFile(image());
    expect(
      await screen.findByText("rash.jpg could not be uploaded. Try again."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Uploading rash.jpg")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("takes a file off a message with its X and saves it without one", async () => {
    const user = setupUser();
    const onSubmit = renderDialog({
      uploadFile: jest.fn(),
      initialConfig: {
        ...HISTORY,
        history: [
          { role: "user", content: "Namaste", file: STORED },
          ...HISTORY.history!.slice(1),
        ],
      },
    });
    await waitForHistory();
    await user.click(screen.getByRole("button", { name: "Remove image" }));
    expect(
      screen.queryByAltText("Image sent in the chat"),
    ).not.toBeInTheDocument();
    expect(paperclips()).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit.mock.calls[0][0].history[0]).toEqual({
      role: "user",
      content: "Namaste",
    });
  });

  it("shows a file with no X when the page cannot store files", async () => {
    renderDialog({
      initialConfig: {
        ...HISTORY,
        history: [
          { role: "user", content: "", file: STORED },
          ...HISTORY.history!.slice(1),
        ],
      },
    });
    expect(
      await screen.findByAltText("Image sent in the chat"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove image" }),
    ).not.toBeInTheDocument();
  });
});
