import { useState } from "react";
import { render, screen, setupUser } from "@/test-utils";
import { AutoGrowTextarea } from "../AutoGrowTextarea";

// jsdom lays nothing out, so the height of the text is faked: 20px a line plus
// 16px of padding, one line per line of text.
const LINE = 20;
const PAD = 16;
beforeAll(() => {
  Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", {
    configurable: true,
    get(this: HTMLTextAreaElement) {
      // A box that is not drawn has no height to measure.
      if (this.hidden) return 0;
      const lines = Math.max(this.rows, this.value.split("\n").length);
      return lines * LINE + PAD;
    },
  });
});
afterAll(() => {
  delete (HTMLTextAreaElement.prototype as { scrollHeight?: number })
    .scrollHeight;
});

const style = {
  lineHeight: `${LINE}px`,
  paddingTop: "8px",
  paddingBottom: "8px",
  borderTopWidth: "1px",
  borderBottomWidth: "1px",
};

function Box({ maxRows }: { maxRows?: number }) {
  const [value, setValue] = useState("");
  return (
    <AutoGrowTextarea
      aria-label="Reason"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      maxRows={maxRows}
      style={style}
    />
  );
}

describe("AutoGrowTextarea", () => {
  it("starts two lines high and grows with each line typed", async () => {
    const user = setupUser();
    render(<Box />);
    const box = screen.getByLabelText("Reason") as HTMLTextAreaElement;
    expect(box.rows).toBe(2);
    expect(box.style.height).toBe(`${2 * LINE + PAD + 2}px`);
    expect(box.style.overflowY).toBe("hidden");
    await user.type(box, "a{Enter}b{Enter}c");
    expect(box.style.height).toBe(`${3 * LINE + PAD + 2}px`);
  });

  it("stops at the most lines and scrolls inside after that", async () => {
    const user = setupUser();
    render(<Box maxRows={3} />);
    const box = screen.getByLabelText("Reason") as HTMLTextAreaElement;
    await user.type(box, "1{Enter}2{Enter}3{Enter}4{Enter}5");
    expect(box.style.height).toBe(`${3 * LINE + PAD + 2}px`);
    expect(box.style.overflowY).toBe("auto");
  });

  it("leaves a box that is not drawn at its normal height", () => {
    render(<AutoGrowTextarea aria-label="Reason" hidden style={style} />);
    const box = screen.getByLabelText("Reason") as HTMLTextAreaElement;
    expect(box.style.height).toBe("auto");
  });

  it("stops at six lines when no limit is given", async () => {
    const user = setupUser();
    render(<Box />);
    const box = screen.getByLabelText("Reason") as HTMLTextAreaElement;
    await user.type(box, "1{Enter}2{Enter}3{Enter}4{Enter}5{Enter}6{Enter}7");
    expect(box.style.height).toBe(`${6 * LINE + PAD + 2}px`);
  });
});
