import { useState } from "react";
import { render, screen, setupUser, waitFor } from "@/test-utils";
import { RichTextEditor, RichTextView } from "../RichText";

describe("RichTextView", () => {
  it("shows bold text and points, and drops what the editor cannot write", () => {
    const { container } = render(
      <RichTextView
        html={`<p>Hi <strong>there</strong></p><ul><li>One</li></ul><script>window.bad = 1</script><a href="https://x.test" onclick="bad()">link</a><h1>Big</h1>`}
      />,
    );
    expect(screen.getByText("there").tagName).toBe("STRONG");
    expect(screen.getByText("One").closest("li")).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("h1")).toBeNull();
    expect(screen.getByText("Big")).toBeInTheDocument();
  });
});

function Harness({ initial, onChange }: { initial: string; onChange: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <RichTextEditor
        value={value}
        onChange={(v) => {
          setValue(v);
          onChange(v);
        }}
      />
      <button type="button" onClick={() => setValue("<p>Replaced</p>")}>
        Replace
      </button>
    </>
  );
}

describe("RichTextEditor", () => {
  it("shows the text, formats it, undoes, and takes a new value from outside", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const { container } = render(
      <Harness initial="<p>Hello</p>" onChange={onChange} />,
    );
    await waitFor(() => expect(screen.getByText("Hello")).toBeInTheDocument());
    for (const name of [
      "Bold",
      "Italic",
      "Underline",
      "Strikethrough",
      "Bullet points",
      "Numbered points",
      "Undo",
      "Redo",
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();

    const box = container.querySelector("[contenteditable]") as HTMLElement;
    box.focus();
    await user.keyboard("{Control>}a{/Control}");
    await user.click(screen.getByRole("button", { name: "Bold" }));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith("<p><strong>Hello</strong></p>"),
    );
    expect(screen.getByRole("button", { name: "Bold" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const name of ["Italic", "Underline", "Strikethrough"]) {
      await user.click(screen.getByRole("button", { name }));
    }
    await user.click(screen.getByRole("button", { name: "Bullet points" }));
    expect(onChange.mock.lastCall?.[0]).toContain("<ul>");
    await user.click(screen.getByRole("button", { name: "Numbered points" }));
    expect(onChange.mock.lastCall?.[0]).toContain("<ol>");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(onChange.mock.lastCall?.[0]).not.toContain("<ol>");
    await user.click(screen.getByRole("button", { name: "Redo" }));
    expect(onChange.mock.lastCall?.[0]).toContain("<ol>");

    const calls = onChange.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Replace" }));
    await waitFor(() => expect(screen.getByText("Replaced")).toBeInTheDocument());
    expect(onChange).toHaveBeenCalledTimes(calls);
  });
});
