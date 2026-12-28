import { act, fireEvent, renderHook } from "@testing-library/react";
import { render, screen } from "@/test-utils";
import {
  AttachFileButton,
  AttachFileError,
  AttachedFile,
  UploadingFile,
  useAttachFile,
} from "../ItemFileControls";

const file = (name: string) => new File(["x"], name);
const IMAGE = { type: "image" as const, path: "p.jpg", url: "blob:x" };

describe("useAttachFile", () => {
  it("uploads a file it can take and hands back what the message takes", async () => {
    let finish: (v: typeof IMAGE) => void = () => {};
    const upload = jest.fn(() => new Promise<typeof IMAGE>((r) => (finish = r)));
    const onAttached = jest.fn();
    const { result } = renderHook(() => useAttachFile(upload, onAttached));
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = result.current.attach(file("rash.jpg"));
    });
    expect(result.current.uploading).toBe("rash.jpg");
    await act(async () => {
      finish(IMAGE);
      await done;
    });
    expect(onAttached).toHaveBeenCalledWith(IMAGE);
    expect(result.current.uploading).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("refuses a file it cannot take without uploading it", async () => {
    const upload = jest.fn();
    const { result } = renderHook(() => useAttachFile(upload, jest.fn()));
    await act(() => result.current.attach(file("notes.pdf")));
    expect(upload).not.toHaveBeenCalled();
    expect(result.current.error).toMatch(/^notes\.pdf cannot be added/);
  });

  it("says so when the upload fails", async () => {
    const onAttached = jest.fn();
    const { result } = renderHook(() =>
      useAttachFile(() => Promise.reject(new Error("x")), onAttached),
    );
    await act(() => result.current.attach(file("rash.jpg")));
    expect(result.current.error).toBe("rash.jpg could not be uploaded. Try again.");
    expect(onAttached).not.toHaveBeenCalled();
    expect(result.current.uploading).toBeNull();
  });
});

it("reset clears the error and drops an upload still on its way", async () => {
  let finish: (v: typeof IMAGE) => void = () => {};
  const upload = jest.fn(() => new Promise<typeof IMAGE>((r) => (finish = r)));
  const onAttached = jest.fn();
  const { result } = renderHook(() => useAttachFile(upload, onAttached));
  await act(() => result.current.attach(file("notes.pdf")));
  let done: Promise<void> = Promise.resolve();
  act(() => {
    done = result.current.attach(file("rash.jpg"));
  });
  act(() => result.current.reset());
  expect(result.current.uploading).toBeNull();
  expect(result.current.error).toBeNull();
  await act(async () => {
    finish(IMAGE);
    await done;
  });
  expect(onAttached).not.toHaveBeenCalled();
});

describe("AttachFileButton", () => {
  it.each([false, true])("hands over the picked file (labelled %s)", (labelled) => {
    const onPick = jest.fn();
    render(<AttachFileButton onPick={onPick} labelled={labelled} />);
    expect(
      labelled
        ? screen.getByRole("button", { name: "Add a file" })
        : screen.getByRole("button", { name: "Add an image, video or voice note" }),
    ).toBeInTheDocument();
    const f = file("rash.jpg");
    fireEvent.change(screen.getByTestId("attach-file-input"), {
      target: { files: [f] },
    });
    expect(onPick).toHaveBeenCalledWith(f);
  });
});

describe("the file pieces", () => {
  it("shows the upload, the file with its remove button, and the error", () => {
    const onRemove = jest.fn();
    render(
      <>
        <UploadingFile name="rash.jpg" />
        <AttachedFile file={IMAGE} onRemove={onRemove} />
        <AttachFileError message="nope" />
        <AttachFileError message={null} />
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Uploading rash.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    expect(onRemove).toHaveBeenCalled();
    expect(screen.getByText("nope")).toBeInTheDocument();
  });
});
