import { act, fireEvent, render, screen, setupUser } from "@/test-utils";
import { MessageContent, MessageFile } from "../MessageFile";

// jsdom plays nothing, so the player gets a stand-in whose events the test
// fires itself.
class FakeAudio {
  static made: FakeAudio[] = [];
  preload = "";
  paused = true;
  currentTime = 0;
  duration = 0;
  private listeners: Record<string, () => void> = {};
  constructor(public src: string) {
    FakeAudio.made.push(this);
  }
  addEventListener(event: string, cb: () => void) {
    this.listeners[event] = cb;
  }
  fire(event: string) {
    this.listeners[event]?.();
  }
  play() {
    this.paused = false;
    this.fire("play");
    return Promise.reject(new Error("NotSupportedError"));
  }
  pause() {
    this.paused = true;
  }
  load() {}
}

const originalAudio = global.Audio;
beforeEach(() => {
  FakeAudio.made = [];
  global.Audio = FakeAudio as unknown as typeof Audio;
});
afterEach(() => {
  global.Audio = originalAudio;
});

const image = { type: "image", path: "p/1.png", url: "https://x/1?a" } as const;
const voice = { type: "audio", path: "p/1.ogg", url: "https://x/v?a" } as const;
const video = { type: "video", path: "p/1.mp4", url: "https://x/m?a" } as const;
const thumbnail = () => screen.getByAltText("Image sent in the chat");

describe("MessageFile image", () => {
  it("opens large, keeps keys from the page behind, and closes on Escape", async () => {
    const user = setupUser();
    const behind = jest.fn();
    window.addEventListener("keydown", behind);
    render(<MessageFile file={image} />);
    await user.click(screen.getByRole("button", { name: "Open the image" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(behind).not.toHaveBeenCalled();

    await user.keyboard("{ArrowRight}");
    expect(behind).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", behind);
  });

  it("closes from the button and the dark area, not from the image itself", async () => {
    const user = setupUser();
    const onRowClick = jest.fn();
    render(
      <div onClick={onRowClick}>
        <MessageFile file={image} />
      </div>,
    );
    const open = screen.getByRole("button", { name: "Open the image" });
    await user.click(open);
    await user.click(screen.getAllByAltText("Image sent in the chat")[1]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    onRowClick.mockClear();
    await user.click(screen.getByRole("dialog"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onRowClick).not.toHaveBeenCalled();
    await user.click(open);
    await user.click(screen.getByRole("button", { name: "Close the image" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps its first address until Try again, which takes the newest", async () => {
    const user = setupUser();
    const { rerender } = render(<MessageFile file={image} />);
    rerender(<MessageFile file={{ ...image, url: "https://x/1?b" }} />);
    expect(thumbnail()).toHaveAttribute("src", "https://x/1?a");

    fireEvent.error(thumbnail());
    expect(
      screen.getByText("This image could not be loaded"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(thumbnail()).toHaveAttribute("src", "https://x/1?b");
  });

  it("starts over when the file itself changes", () => {
    const { rerender } = render(<MessageFile file={image} />);
    rerender(
      <MessageFile file={{ ...image, path: "p/2.png", url: "https://x/2" }} />,
    );
    expect(thumbnail()).toHaveAttribute("src", "https://x/2");
  });

  it("says so when there is no address, and stays that way on Try again", async () => {
    const user = setupUser();
    render(<MessageFile file={{ type: "image", path: "p" }} />);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      screen.getByText("This image could not be loaded"),
    ).toBeInTheDocument();
  });
});

describe("MessageFile video and voice note", () => {
  it("plays a video in the page and names it when it cannot load", () => {
    render(<MessageFile file={video} />);
    const el = screen.getByLabelText("Video sent in the chat");
    expect(el).toHaveAttribute("controls");
    expect(el).toHaveAttribute("playsinline");
    expect(el).toHaveAttribute("preload", "metadata");
    fireEvent.error(el);
    expect(
      screen.getByText("This video could not be loaded"),
    ).toBeInTheDocument();
  });

  it("does not restart a voice note when a new address arrives", async () => {
    const user = setupUser();
    const { rerender } = render(<MessageFile file={voice} />);
    expect(FakeAudio.made[0].preload).toBe("metadata");
    await user.click(
      screen.getByRole("button", { name: "Play the voice note" }),
    );
    rerender(<MessageFile file={{ ...voice, url: "https://x/v?b" }} />);
    expect(
      screen.getByRole("button", { name: "Pause the voice note" }),
    ).toBeInTheDocument();
    expect(FakeAudio.made).toHaveLength(1);
  });

  it("names a voice note that cannot load, and ignores a player already gone", () => {
    const { unmount } = render(<MessageFile file={voice} />);
    act(() => FakeAudio.made[0].fire("error"));
    expect(
      screen.getByText("This voice note could not be loaded"),
    ).toBeInTheDocument();
    unmount();
    expect(() => FakeAudio.made[0].fire("error")).not.toThrow();
  });
});

describe("MessageContent", () => {
  it("shows a voice note's text as its transcript", () => {
    render(<MessageContent file={voice} text="Baby has fever" />);
    expect(screen.getByText("Transcript")).toBeInTheDocument();
    expect(screen.getByText("Baby has fever")).toBeInTheDocument();
  });

  it("says when a voice note has no transcript", () => {
    render(<MessageContent file={voice} text=" " />);
    expect(
      screen.getByText("This voice note has no transcript"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Transcript")).not.toBeInTheDocument();
  });

  it("shows an image's caption when it has one, and plain text with no file", () => {
    const { rerender } = render(<MessageContent file={image} text="A rash" />);
    expect(screen.getByText("A rash")).toBeInTheDocument();
    rerender(<MessageContent file={image} text="" />);
    expect(thumbnail()).toBeInTheDocument();
    expect(screen.queryByText("A rash")).not.toBeInTheDocument();
    rerender(<MessageContent text="Hello" />);
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  it("marks the text, not the file, as what the evaluator read", () => {
    render(<MessageContent file={image} text="A rash" readByEvaluator />);
    const mark = screen.getByText("Read by the evaluator");
    expect(mark.nextElementSibling).toHaveTextContent("A rash");
    expect(
      thumbnail().compareDocumentPosition(mark) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
