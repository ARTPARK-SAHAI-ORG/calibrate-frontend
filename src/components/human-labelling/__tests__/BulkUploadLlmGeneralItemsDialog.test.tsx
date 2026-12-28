import { render } from "@testing-library/react";
import * as React from "react";
import {
  BulkUploadLlmGeneralItemsDialog,
  type LlmGeneralLinkedEvaluator,
} from "../BulkUploadLlmGeneralItemsDialog";

// The generic BulkUploadItemsDialog is a large, separately-tested component.
// Stub it here and capture the props the wrapper passes through, so we can
// exercise the llm-general-specific contentColumns/sampleRows data that this
// file defines.
// jspdf is ESM-only and jest's transform cannot parse it.
jest.mock("jspdf", () => ({ jsPDF: class {} }));

let capturedProps: any = null;
jest.mock("../BulkUploadItemsDialog", () => ({
  BulkUploadItemsDialog: (props: any) => {
    capturedProps = props;
    return <div data-testid="bulk-upload-items-dialog" />;
  },
}));

const linkedEvaluators: LlmGeneralLinkedEvaluator[] = [
  {
    uuid: "ev-1",
    name: "Accuracy",
    slug: "accuracy",
    variables: [{ name: "criteria" }],
    output_type: "binary",
    scale_min: null,
    scale_max: null,
  },
];

describe("BulkUploadLlmGeneralItemsDialog", () => {
  beforeEach(() => {
    capturedProps = null;
  });

  it("passes core props through to BulkUploadItemsDialog", () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();
    render(
      <BulkUploadLlmGeneralItemsDialog
        isOpen
        accessToken="tok"
        taskUuid="task-1"
        linkedEvaluators={linkedEvaluators}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    expect(capturedProps).not.toBeNull();
    expect(capturedProps.isOpen).toBe(true);
    expect(capturedProps.accessToken).toBe("tok");
    expect(capturedProps.taskUuid).toBe("task-1");
    expect(capturedProps.linkedEvaluators).toBe(linkedEvaluators);
    expect(capturedProps.onClose).toBe(onClose);
    expect(capturedProps.onSuccess).toBe(onSuccess);
    expect(capturedProps.guidelinesTitle).toBe(
      "Bulk upload: labelling items for a basic agent"
    );
    expect(capturedProps.guidelinesIntro).toMatch(/non-conversational/);
    expect(capturedProps.sampleFilenameBase).toBe("llm_response_items");
    expect(capturedProps.sampleRows).toHaveLength(3);
    const toolCallRow = capturedProps.sampleRows.find(
      (r: { name: string }) => r.name === "Save plan",
    );
    expect(toolCallRow.variableValue).toBe("");
    expect(capturedProps.contentColumns).toHaveLength(6);
  });

  it("adds optional input_file and output_file columns that name a file", () => {
    render(
      <BulkUploadLlmGeneralItemsDialog
        isOpen
        accessToken="tok"
        taskUuid="task-1"
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );
    for (const key of ["input", "output"]) {
      const col = capturedProps.contentColumns.find(
        (c: { payloadKey: string }) => c.payloadKey === `${key}_file`,
      );
      expect(col).toMatchObject({ optional: true, fileFor: key });
      expect(col.parse("rash.jpg")).toEqual({ value: "rash.jpg" });
      expect(col.renderPreview("rash.jpg")).toBeNull();
      expect(col.guidelineDescription).toContain("You add the files in the next step");
    }
  });

  it("previews the text of an input that also has a file", () => {
    render(
      <BulkUploadLlmGeneralItemsDialog
        isOpen
        accessToken="tok"
        taskUuid="task-1"
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );
    const input = capturedProps.contentColumns.find(
      (c: { payloadKey: string }) => c.payloadKey === "input",
    );
    const { container } = render(
      input.renderPreview({ content: "Look", file: "rash.jpg" }),
    );
    expect(container.textContent).toBe("Look");
  });

  it("defaults linkedEvaluators to an empty array when omitted", () => {
    render(
      <BulkUploadLlmGeneralItemsDialog
        isOpen={false}
        accessToken="tok"
        taskUuid="task-1"
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );
    expect(capturedProps.isOpen).toBe(false);
    expect(capturedProps.linkedEvaluators).toEqual([]);
  });

  describe("input content column", () => {
    function getColumn() {
      render(
        <BulkUploadLlmGeneralItemsDialog
          isOpen
          accessToken="tok"
          taskUuid="task-1"
          linkedEvaluators={linkedEvaluators}
          onClose={jest.fn()}
          onSuccess={jest.fn()}
        />
      );
      return capturedProps.contentColumns.find(
        (c: any) => c.payloadKey === "input"
      );
    }

    it("parses the raw string through unchanged", () => {
      const column = getColumn();
      const result = column.parse("Summarise this text");
      expect(result).toEqual({ value: "Summarise this text" });
    });

    it("renders the text in the preview", () => {
      const column = getColumn();
      const { container } = render(column.renderPreview("Some input"));
      expect(container.textContent).toBe("Some input");
    });

    it("renders an empty string when value is nullish", () => {
      const column = getColumn();
      const { container } = render(column.renderPreview(undefined));
      expect(container.textContent).toBe("");
    });
  });

  describe("output content column", () => {
    function getColumn() {
      render(
        <BulkUploadLlmGeneralItemsDialog
          isOpen
          accessToken="tok"
          taskUuid="task-1"
          linkedEvaluators={linkedEvaluators}
          onClose={jest.fn()}
          onSuccess={jest.fn()}
        />
      );
      return capturedProps.contentColumns.find(
        (c: any) => c.payloadKey === "output"
      );
    }

    it("parses the raw string through unchanged", () => {
      const column = getColumn();
      const result = column.parse("A short summary");
      expect(result).toEqual({ value: "A short summary" });
    });

    it("renders the text in the preview", () => {
      const column = getColumn();
      const { container } = render(column.renderPreview("Some output"));
      expect(container.textContent).toBe("Some output");
    });
  });

  it("adds the two optional tool-call columns and lets the reply be empty with them", () => {
    render(
      <BulkUploadLlmGeneralItemsDialog
        isOpen
        accessToken="tok"
        taskUuid="task-1"
        linkedEvaluators={linkedEvaluators}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );
    const cols = capturedProps.contentColumns;
    const keys = cols.map((c: any) => c.payloadKey);
    expect(keys).toContain("actual_tool_calls");
    expect(keys).toContain("expected_tool_calls");
    for (const c of cols) {
      if (c.payloadKey.endsWith("_tool_calls")) expect(c.optional).toBe(true);
    }
    const reply = cols.find((c: any) => c.payloadKey === "output");
    expect(reply.emptyWithToolCalls).toBe(true);
    expect(
      cols.find((c: any) => c.payloadKey === "actual_tool_calls")
        .guidelineDescription,
    ).toContain('"output" can be left empty');
    for (const c of cols.filter((c: any) => c.payloadKey.endsWith("_tool_calls"))) {
      expect(c.guidelineDescription).toContain(
        "Only tool call evaluators score a tool call row",
      );
      expect(c.headerCandidates).toEqual([c.payloadKey]);
    }
  });
});
