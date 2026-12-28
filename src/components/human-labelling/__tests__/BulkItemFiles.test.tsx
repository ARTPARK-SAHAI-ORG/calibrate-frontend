import * as React from "react";
import { fireEvent } from "@testing-library/react";
import { render, screen, setupUser, waitFor, act } from "@/test-utils";
import { BulkUploadConversationItemsDialog } from "../BulkUploadConversationItemsDialog";
import { BulkUploadLlmGeneralItemsDialog } from "../BulkUploadLlmGeneralItemsDialog";
import { BulkUploadLlmItemsDialog } from "../BulkUploadLlmItemsDialog";
import { namedFiles, withUploadedFiles } from "../BulkItemFiles";
import { apiClient as apiClientImport } from "../../../lib/api";
import {
  itemFileKind,
  uploadItemFile as uploadItemFileImport,
} from "../../../lib/itemFiles";

jest.mock("jspdf", () => ({ jsPDF: class {} }));
jest.mock("../../../lib/api", () => ({ apiClient: jest.fn() }));
jest.mock("../../../lib/itemFiles", () => ({
  ...jest.requireActual("../../../lib/itemFiles"),
  uploadItemFile: jest.fn(),
}));
const apiClient = apiClientImport as jest.Mock;
const uploadItemFile = uploadItemFileImport as jest.Mock;

async function chooseFiles(input: Element, files: File[]) {
  await act(async () => {
    Object.defineProperty(input, "files", { value: files, configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const chooseCsv = (csv: string) =>
  chooseFiles(document.querySelector('input[type="file"]')!, [
    new File([csv], "items.csv", { type: "text/csv" }),
  ]);

const addFiles = (...names: string[]) =>
  chooseFiles(
    screen.getByTestId("item-files-input"),
    names.map((n) => new File(["x"], n)),
  );

const uploadButton = () => screen.getByRole("button", { name: /^Upload/ });

const itemsPost = () =>
  apiClient.mock.calls.find(([url]) => String(url).endsWith("/items"));

const props = {
  isOpen: true,
  accessToken: "tok",
  taskUuid: "task-1",
  onClose: jest.fn(),
  onSuccess: jest.fn(),
};

beforeEach(() => {
  props.onSuccess.mockReset();
  apiClient.mockReset();
  apiClient.mockResolvedValue({});
  uploadItemFile.mockReset();
  uploadItemFile.mockImplementation(async (_task: string, file: File) => ({
    type: itemFileKind(file.name),
    path: `stored/${file.name}`,
    url: "blob:preview",
  }));
});

// Two items; rash.jpg is named twice, sleep.mp4 once.
const CONVERSATION_CSV = `name,transcript
"Rash","[{""role"":""user"",""content"":"""",""file"":""rash.jpg""},{""role"":""assistant"",""content"":""Is it itchy?""}]"
"Sleep","[{""role"":""user"",""content"":""Here"",""file"":""sleep.mp4""},{""role"":""user"",""content"":""again"",""file"":""rash.jpg""}]"`;

describe("bulk upload of items that name files: conversation", () => {
  it("asks for each named file and keeps Upload off until all are added", async () => {
    render(<BulkUploadConversationItemsDialog {...props} />);
    await chooseCsv(CONVERSATION_CSV);
    await screen.findByText("Add the 2 files named in the CSV");
    expect(
      screen.getByText("Drop the files here or click to browse"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Images, videos and voice notes, up to 25 MB each"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("rash.jpg is not added yet")).toHaveLength(2);
    expect(screen.getByText("sleep.mp4 is not added yet")).toBeInTheDocument();
    expect(uploadButton()).toBeDisabled();

    await addFiles("rash.jpg");
    expect(screen.getByText(/1 of 2 files added/)).toBeInTheDocument();
    expect(screen.getByText("Still missing: sleep.mp4")).toBeInTheDocument();
    expect(
      screen.queryByText("rash.jpg is not added yet"),
    ).not.toBeInTheDocument();
    expect(uploadButton()).toBeDisabled();

    await addFiles("sleep.mp4");
    expect(screen.getByText(/2 of 2 files added/)).toBeInTheDocument();
    expect(screen.queryByText(/Still missing/)).not.toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();

    const user = setupUser();
    await user.click(screen.getByRole("button", { name: "Remove rash.jpg" }));
    expect(screen.getByText("Still missing: rash.jpg")).toBeInTheDocument();
    expect(uploadButton()).toBeDisabled();
  });

  it("ignores a file the CSV does not name and refuses a file that is too big", async () => {
    render(<BulkUploadConversationItemsDialog {...props} />);
    await chooseCsv(CONVERSATION_CSV);
    await screen.findByText("Add the 2 files named in the CSV");
    const big = new File(["x"], "sleep.mp4");
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 });
    await chooseFiles(screen.getByTestId("item-files-input"), [
      new File(["x"], "notes.png"),
      big,
    ]);
    expect(
      screen.getByText(
        "notes.png is not named in the CSV, so it was not added",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "sleep.mp4 is larger than 25 MB. Choose a smaller file.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/files added/)).not.toBeInTheDocument();
  });

  it("takes files dropped on the box and opens the picker from Add more", async () => {
    render(<BulkUploadConversationItemsDialog {...props} />);
    await chooseCsv(CONVERSATION_CSV);
    const box = await screen.findByTestId("item-files-dropzone");
    fireEvent.drop(box, {
      dataTransfer: { files: [new File(["x"], "rash.jpg")] },
    });
    expect(screen.getByText(/1 of 2 files added/)).toBeInTheDocument();
    const input = screen.getByTestId("item-files-input") as HTMLInputElement;
    const click = jest.spyOn(input, "click");
    const user = setupUser();
    await user.click(screen.getByRole("button", { name: "Add more" }));
    expect(click).toHaveBeenCalled();
  });

  it("refuses a named file of a kind a message cannot take", async () => {
    render(<BulkUploadConversationItemsDialog {...props} />);
    await chooseCsv(`name,transcript
"Scan","[{""role"":""user"",""content"":""see"",""file"":""scan.pdf""}]"`);
    await screen.findByText("Add the file named in the CSV");
    // Said as soon as the CSV is read, before any file is added.
    expect(
      screen.getByText(/^The CSV names scan\.pdf, which cannot be added/),
    ).toBeInTheDocument();
    await addFiles("scan.pdf");
    expect(
      screen.getByText(
        "scan.pdf cannot be added. Choose an image, a video or a voice note.",
      ),
    ).toBeInTheDocument();
    expect(uploadButton()).toBeDisabled();
  });

  it("uploads each file once and sends the stored file in place of its name", async () => {
    let finish: () => void = () => {};
    uploadItemFile.mockImplementationOnce(
      (_t: string, file: File) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              type: "image",
              path: `stored/${file.name}`,
              url: "blob:x",
            });
        }),
    );
    render(<BulkUploadConversationItemsDialog {...props} />);
    await chooseCsv(CONVERSATION_CSV);
    await screen.findByText("Add the 2 files named in the CSV");
    await addFiles("rash.jpg", "sleep.mp4");
    const user = setupUser();
    await user.click(uploadButton());
    expect(
      screen.getByRole("button", { name: "Uploading file 1 of 2" }),
    ).toBeInTheDocument();
    await act(async () => finish());
    await waitFor(() => expect(props.onSuccess).toHaveBeenCalledWith(2, false));

    expect(uploadItemFile).toHaveBeenCalledTimes(2);
    expect(
      uploadItemFile.mock.calls.map(([t, f, a]) => [t, f.name, a]),
    ).toEqual([
      ["task-1", "rash.jpg", "tok"],
      ["task-1", "sleep.mp4", "tok"],
    ]);
    const items = itemsPost()![2].body.items;
    expect(items[0].payload.transcript).toEqual([
      {
        role: "user",
        content: "",
        file: { type: "image", path: "stored/rash.jpg" },
      },
      { role: "assistant", content: "Is it itchy?" },
    ]);
    expect(items[1].payload.transcript).toEqual([
      {
        role: "user",
        content: "Here",
        file: { type: "video", path: "stored/sleep.mp4" },
      },
      {
        role: "user",
        content: "again",
        file: { type: "image", path: "stored/rash.jpg" },
      },
    ]);
  });

  it("stops on a failed upload, says which file, and sends no items", async () => {
    uploadItemFile.mockImplementation(async (_t: string, file: File) => {
      if (file.name === "sleep.mp4") throw new TypeError("network");
      return { type: "image", path: "stored/rash.jpg" };
    });
    render(<BulkUploadConversationItemsDialog {...props} />);
    await chooseCsv(CONVERSATION_CSV);
    await screen.findByText("Add the 2 files named in the CSV");
    await addFiles("rash.jpg", "sleep.mp4");
    const user = setupUser();
    await user.click(uploadButton());
    await screen.findByText("sleep.mp4 could not be uploaded. Try again.");
    expect(itemsPost()).toBeUndefined();
    expect(props.onSuccess).not.toHaveBeenCalled();
    expect(uploadButton()).toBeEnabled();
  });

  it("works as before when the CSV names no files", async () => {
    render(<BulkUploadConversationItemsDialog {...props} />);
    await chooseCsv(`name,transcript
"A","[{""role"":""user"",""content"":""hi""}]"`);
    await screen.findByText("1 item ready to upload");
    expect(screen.queryByText(/named in the CSV/)).not.toBeInTheDocument();
    const user = setupUser();
    await user.click(uploadButton());
    await waitFor(() => expect(itemsPost()).toBeDefined());
    expect(uploadItemFile).not.toHaveBeenCalled();
    expect(itemsPost()![2].body.items[0].payload.transcript).toEqual([
      { role: "user", content: "hi" },
    ]);
  });
});

describe("bulk upload of items that name files: basic agent", () => {
  it("reads input_file and output_file and sends each beside its text", async () => {
    render(<BulkUploadLlmGeneralItemsDialog {...props} />);
    await chooseCsv(`name,input,output,input_file,output_file
"Photo","","A rash","rash.jpg",""
"Voice","What did I say?","","","note.ogg"
"Plain","hi","hello","",""`);
    await screen.findByText("Add the 2 files named in the CSV");
    expect(screen.getByText("rash.jpg is not added yet")).toBeInTheDocument();
    expect(uploadButton()).toBeDisabled();
    await addFiles("rash.jpg", "note.ogg");
    const user = setupUser();
    await user.click(uploadButton());
    await waitFor(() => expect(itemsPost()).toBeDefined());
    const payloads = itemsPost()![2].body.items.map(
      (i: { payload: unknown }) => i.payload,
    );
    expect(payloads[0]).toMatchObject({
      input: { content: "", file: { type: "image", path: "stored/rash.jpg" } },
      output: "A rash",
    });
    expect(payloads[1]).toMatchObject({
      input: "What did I say?",
      output: { content: "", file: { type: "audio", path: "stored/note.ogg" } },
    });
    expect(payloads[2]).toMatchObject({ input: "hi", output: "hello" });
    for (const p of payloads) {
      expect(p).not.toHaveProperty("input_file");
      expect(p).not.toHaveProperty("output_file");
    }
  });

  it("still asks for the input when no file is named", async () => {
    render(<BulkUploadLlmGeneralItemsDialog {...props} />);
    await chooseCsv(`name,input,output,input_file
"Empty","","out",""`);
    await screen.findByText('Row 1: "input" is required.');
  });

  it("refuses a file for the output of a tool call row", async () => {
    render(<BulkUploadLlmGeneralItemsDialog {...props} />);
    await chooseCsv(`name,input,output,actual_tool_calls,output_file
"Save","save it","","[{""tool"":""save""}]","x.jpg"`);
    await screen.findByText(
      'Row 1: "output_file" cannot be used on a row with tool calls.',
    );
  });
});

describe("bulk upload of items that name files: next reply", () => {
  it("uploads a file named in the chat history", async () => {
    render(<BulkUploadLlmItemsDialog {...props} linkedEvaluators={[]} />);
    await chooseCsv(`name,conversation_history,agent_response
"Rash","[{""role"":""user"",""content"":""look"",""file"":""rash.jpg""}]","See a doctor"`);
    await screen.findByText("Add the file named in the CSV");
    await addFiles("rash.jpg");
    const user = setupUser();
    await user.click(uploadButton());
    await waitFor(() => expect(itemsPost()).toBeDefined());
    expect(itemsPost()![2].body.items[0].payload).toMatchObject({
      chat_history: [
        {
          role: "user",
          content: "look",
          file: { type: "image", path: "stored/rash.jpg" },
        },
      ],
      agent_response: "See a doctor",
    });
  });
});

describe("namedFiles", () => {
  it("reads only messages, never a tool message or a stored file", () => {
    expect(
      namedFiles([
        [
          { role: "user", file: "a.jpg" },
          { role: "tool", content: "x", file: "b.jpg" },
          { role: "user", file: { type: "image", path: "p" } },
        ],
        { content: "", file: "c.mp3" },
        [{ tool: "save", file: "d.jpg" }],
        "plain text",
      ]),
    ).toEqual(["a.jpg", "c.mp3"]);
  });

  it("leaves a message alone when its file was not uploaded", () => {
    const m = { role: "user", content: "hi", file: "a.jpg" };
    expect(withUploadedFiles([m], new Map())).toEqual([m]);
  });
});
