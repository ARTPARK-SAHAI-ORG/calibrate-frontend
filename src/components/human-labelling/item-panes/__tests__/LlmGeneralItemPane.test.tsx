import React from "react";
import { render, screen } from "@/test-utils";
import { LlmGeneralItemPane } from "../LlmGeneralItemPane";

describe("LlmGeneralItemPane", () => {
  it("renders input and output when both present", () => {
    render(
      <LlmGeneralItemPane
        payload={{ input: "Summarise this", output: "A short summary" }}
      />,
    );
    expect(screen.getByText("Input")).toBeInTheDocument();
    expect(screen.getByText("Summarise this")).toBeInTheDocument();
    expect(screen.getByText("Output")).toBeInTheDocument();
    expect(screen.getByText("A short summary")).toBeInTheDocument();
  });

  it("renders only output with em-dash for missing input", () => {
    render(<LlmGeneralItemPane payload={{ output: "Just output" }} />);
    expect(screen.getByText("Just output")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("renders only input with em-dash for missing output", () => {
    render(<LlmGeneralItemPane payload={{ input: "Just input" }} />);
    expect(screen.getByText("Just input")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("falls back to a raw JSON dump when neither input nor output is present", () => {
    render(<LlmGeneralItemPane payload={{ foo: "bar", n: 1 }} />);
    expect(screen.getByText("Item payload")).toBeInTheDocument();
    expect(screen.getByText(/"foo": "bar"/)).toBeInTheDocument();
  });

  it("falls back to raw JSON dump when input/output are non-string types", () => {
    render(<LlmGeneralItemPane payload={{ input: 5, output: null }} />);
    expect(screen.getByText("Item payload")).toBeInTheDocument();
  });

  it("treats empty-string input/output as falsy and falls back to JSON dump", () => {
    render(<LlmGeneralItemPane payload={{ input: "", output: "" }} />);
    expect(screen.getByText("Item payload")).toBeInTheDocument();
  });

  it("shows the tool calls the agent made when the output is empty", () => {
    render(
      <LlmGeneralItemPane
        payload={{
          input: "Book me a flight to Delhi",
          output: "",
          actual_tool_calls: [
            { tool: "book_flight", arguments: { destination: "Delhi" } },
          ],
          expected_tool_calls: [{ tool: "book_train", arguments: {} }],
        }}
      />,
    );
    expect(screen.getByText("Book me a flight to Delhi")).toBeInTheDocument();
    expect(screen.getByText("book_flight")).toBeInTheDocument();
    expect(screen.getByText("destination")).toBeInTheDocument();
    expect(screen.getByText("Delhi")).toBeInTheDocument();
    expect(screen.queryByText("Item payload")).not.toBeInTheDocument();
    expect(screen.getByText("Expected answer")).toBeInTheDocument();
    expect(screen.getByText("book_train")).toBeInTheDocument();
  });

  it("shows the text reply above the tool calls when there is both", () => {
    render(
      <LlmGeneralItemPane
        payload={{
          input: "Book a flight",
          output: "Let me look that up",
          actual_tool_calls: [{ tool: "book_flight", arguments: {} }],
        }}
      />,
    );
    expect(screen.getByText("Let me look that up")).toBeInTheDocument();
    expect(screen.getByText("book_flight")).toBeInTheDocument();
    expect(screen.queryByText("—")).not.toBeInTheDocument();
    expect(
      screen.getByText("The reply and the tool calls are judged together"),
    ).toBeInTheDocument();
  });

  it("shows no judged-together note when the output is only text", () => {
    render(<LlmGeneralItemPane payload={{ input: "Hi", output: "Hello" }} />);
    expect(
      screen.queryByText("The reply and the tool calls are judged together"),
    ).not.toBeInTheDocument();
  });

  it("says the agent made no tool call on a tool-call item with no output", () => {
    render(
      <LlmGeneralItemPane
        payload={{ input: "Book a flight", output: "", actual_tool_calls: [] }}
      />,
    );
    expect(screen.getByText("The agent made no tool call")).toBeInTheDocument();
    expect(screen.queryByText("—")).not.toBeInTheDocument();
  });

  it("ignores an empty actual_tool_calls list", () => {
    render(
      <LlmGeneralItemPane
        payload={{ input: "", output: "", actual_tool_calls: [] }}
      />,
    );
    expect(screen.getByText("Item payload")).toBeInTheDocument();
  });

  it("shows tool_calls when the item has no actual_tool_calls", () => {
    render(
      <LlmGeneralItemPane
        payload={{
          input: "Book it",
          output: "",
          tool_calls: [{ tool: "book_train", arguments: {} }],
        }}
      />,
    );
    expect(screen.getByText("book_train")).toBeInTheDocument();
  });

  const versioned = {
    input: {
      content: "Summarise this",
      label: "English prompt",
      versions: { Hindi: "इसका सार दो" },
    },
    output: {
      content: "A short summary",
      label: "English reply",
      versions: { Hindi: "एक छोटा सार" },
    },
  };

  it("renders object input and output with their labels under the titles and their versions", () => {
    render(<LlmGeneralItemPane payload={versioned} />);
    expect(screen.getByText("English prompt")).toBeInTheDocument();
    expect(screen.getByText("Summarise this")).toBeInTheDocument();
    expect(screen.getByText("इसका सार दो")).toBeInTheDocument();
    expect(screen.getByText("English reply")).toBeInTheDocument();
    expect(screen.getByText("A short summary")).toBeInTheDocument();
    expect(screen.getByText("एक छोटा सार")).toBeInTheDocument();
    expect(screen.getAllByText("Hindi")).toHaveLength(2);
    expect(screen.getByText("Input")).toBeInTheDocument();
    expect(screen.getByText("Output")).toBeInTheDocument();
  });

  it("falls back to Input and Output titles for object fields without a label", () => {
    render(
      <LlmGeneralItemPane
        payload={{ input: { content: "Q" }, output: { content: "A" } }}
      />,
    );
    expect(screen.getByText("Input")).toBeInTheDocument();
    expect(screen.getByText("Output")).toBeInTheDocument();
    expect(screen.getByText("Q")).toBeInTheDocument();
    expect(screen.getByText("A")).toBeInTheDocument();
  });

  it("treats an object without content as missing", () => {
    render(
      <LlmGeneralItemPane payload={{ input: { label: "x" }, output: {} }} />,
    );
    expect(screen.getByText("Item payload")).toBeInTheDocument();
  });
});

describe("LlmGeneralItemPane version tags", () => {
  it("gives a version one colour in the input and the output, and headings none", () => {
    render(
      <LlmGeneralItemPane
        payload={{
          input: { content: "hi", label: "Caller", versions: { Hindi: "नमस्ते" } },
          output: {
            content: "ok",
            label: "AI draft",
            versions: { Nurse: "fine", Hindi: "ठीक" },
          },
        }}
      />,
    );
    for (const tag of screen.getAllByText("Hindi")) {
      expect(tag.className).toContain("bg-teal-500/15");
    }
    expect(screen.getByText("Nurse").className).toContain("bg-purple-500/15");
    for (const heading of ["Caller", "AI draft"]) {
      expect(screen.getByText(heading).className).not.toContain("bg-");
    }
    expect(screen.queryByText("Read by the evaluator")).not.toBeInTheDocument();
  });

  it("marks the main text as read by the evaluator only where there are versions", () => {
    render(
      <LlmGeneralItemPane
        markEvaluatorText
        payload={{
          input: "hi",
          output: { content: "ok", versions: { Nurse: "fine" } },
        }}
      />,
    );
    expect(screen.getAllByText("Read by the evaluator")).toHaveLength(1);
  });

  it("draws the tool calls under the versions", () => {
    render(
      <LlmGeneralItemPane
        payload={{
          input: "hi",
          output: { content: "ok", versions: { Nurse: "fine" } },
          actual_tool_calls: [{ tool: "book_bed", arguments: {} }],
        }}
      />,
    );
    const text = document.body.textContent ?? "";
    expect(text.indexOf("fine")).toBeLessThan(text.indexOf("book_bed"));
  });

  it("still draws the expected answer when input and output are empty", () => {
    render(
      <LlmGeneralItemPane
        payload={{ expected_tool_calls: [{ tool: "book_train", arguments: {} }] }}
      />,
    );
    expect(screen.getByText("Expected answer")).toBeInTheDocument();
  });
});

it("shows an input and an output that are only a file", () => {
  const file = { type: "image", path: "p", url: "https://x/1" };
  render(
    <LlmGeneralItemPane
      payload={{ input: { content: "", file }, output: { content: "", file } }}
    />,
  );
  expect(screen.getAllByAltText("Image sent in the chat")).toHaveLength(2);
  expect(screen.queryByText("—")).not.toBeInTheDocument();
});
