import {
  ITEM_FILE_ACCEPT,
  itemFileKind,
  itemFileProblem,
  uploadItemFile,
} from "@/lib/itemFiles";

const named = (name: string, size = 10) => {
  const f = new File(["x"], name);
  Object.defineProperty(f, "size", { value: size });
  return f;
};

describe("itemFileKind", () => {
  it.each([
    ["Rash.JPG", "image"],
    ["clip.mov", "video"],
    ["note.opus", "audio"],
    ["notes.pdf", null],
    ["noending", null],
  ])("%s is %s", (name, kind) => expect(itemFileKind(name)).toBe(kind));

  it("offers the picker every ending it takes", () => {
    expect(ITEM_FILE_ACCEPT.split(",")).toEqual(
      expect.arrayContaining([".jpg", ".mp4", ".mp3", ".opus"]),
    );
  });
});

describe("itemFileProblem", () => {
  it("names a file of the wrong type", () => {
    expect(itemFileProblem(named("notes.pdf"))).toBe(
      "notes.pdf cannot be added. Choose an image, a video or a voice note.",
    );
  });
  it("names a file over 25 MB", () => {
    expect(itemFileProblem(named("visit.mov", 25 * 1024 * 1024 + 1))).toBe(
      "visit.mov is larger than 25 MB. Choose a smaller file.",
    );
  });
  it("takes a file of 25 MB", () => {
    expect(itemFileProblem(named("visit.mov", 25 * 1024 * 1024))).toBeNull();
  });
});

describe("uploadItemFile", () => {
  const realFetch = global.fetch;
  beforeEach(() => {
    process.env.NEXT_PUBLIC_BACKEND_URL = "http://be";
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("sends the file and returns what a message takes, with its address", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        type: "image",
        path: "annotation-files/o/a.jpg",
        url: "https://signed/a.jpg",
      }),
    }) as jest.Mock;
    const file = named("rash.jpg");
    await expect(uploadItemFile("t1", file, "tok")).resolves.toEqual({
      type: "image",
      path: "annotation-files/o/a.jpg",
      url: "https://signed/a.jpg",
    });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe("http://be/annotation-tasks/t1/files");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect((init.body as FormData).get("file")).toBe(file);
  });

  it("says the file could not be uploaded when the backend refuses it", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as jest.Mock;
    await expect(uploadItemFile("t1", named("rash.jpg"), "tok")).rejects.toThrow(
      "rash.jpg could not be uploaded. Try again.",
    );
  });
});
