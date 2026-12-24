import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { saveScaleDisplay } from "@/lib/evaluatorApi";
import { useScaleDisplaySave } from "../useScaleDisplaySave";

jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));
jest.mock("../../../lib/reportError", () => ({ reportError: jest.fn() }));
jest.mock("../../../lib/evaluatorApi", () => ({ saveScaleDisplay: jest.fn() }));
const saveMock = saveScaleDisplay as jest.Mock;

const v1 = {
  uuid: "v1",
  judge_model: "m",
  system_prompt: "Judge it",
  variables: [{ name: "topic", description: "What it is about" }],
  output_config: {
    scale: [
      { value: 1, name: "Bad" },
      { value: 2, name: "Good" },
    ],
  },
};
const v2 = { ...v1, uuid: "v2" };
const bad = { value: 1, name: "Bad", description: "" };
const good = { value: 2, name: "Good", description: "" };
const reordered = {
  judgeModelId: "m",
  systemPrompt: "Judge it ",
  variableDescriptions: { topic: "What it is about" },
  rows: [good, bad],
};

function setup(
  form: Partial<typeof reordered> = {},
  over: { base?: typeof v1 | null; accessToken?: string | null } = {},
) {
  const setSaving = jest.fn();
  const onSaved = jest.fn();
  const { result } = renderHook(() =>
    useScaleDisplaySave({
      evaluator: {
        uuid: "e",
        output_type: "rating",
        live_version_index: 0,
        versions: [v1, v2],
      },
      base: v1,
      accessToken: "token",
      ...over,
      form: { ...reordered, ...form },
      setSaving,
      onSaved,
    }),
  );
  return { result, setSaving, onSaved };
}

beforeEach(() => jest.clearAllMocks());

describe("onlyDisplayChanged", () => {
  it("is true when only the order moved on the current version", () => {
    expect(setup().result.current.onlyDisplayChanged).toBe(true);
  });

  it.each([
    ["nothing changed", { rows: [bad, good] }],
    ["the model changed", { judgeModelId: "other" }],
    ["the prompt changed", { systemPrompt: "Judge it well" }],
    ["a variable changed", { variableDescriptions: { topic: "Else" } }],
    ["a name changed", { rows: [good, { ...bad, name: "Poor" }] }],
  ])("is false when %s", (_, form) => {
    expect(setup(form).result.current.onlyDisplayChanged).toBe(false);
  });

  it("is false from an older version, or with no version", () => {
    expect(setup({}, { base: v2 }).result.current.onlyDisplayChanged).toBe(
      false,
    );
    expect(setup({}, { base: null }).result.current.onlyDisplayChanged).toBe(
      false,
    );
  });
});

describe("save", () => {
  it("saves on that version and hands back the versions as they are now", async () => {
    const output_config = { scale: [...v1.output_config.scale].reverse() };
    saveMock.mockResolvedValue({ output_config });
    const { result, setSaving, onSaved } = setup();
    await act(() => result.current.save());
    expect(saveMock).toHaveBeenCalledWith("e", "v1", [good, bad], "token");
    expect(onSaved).toHaveBeenCalledWith([{ ...v1, output_config }, v2]);
    expect(setSaving.mock.calls).toEqual([[true], [false]]);
  });

  it("says what went wrong and does not report a save", async () => {
    saveMock.mockRejectedValue(new Error("offline"));
    const { result, setSaving, onSaved } = setup();
    await act(() => result.current.save());
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(setSaving).toHaveBeenLastCalledWith(false);
  });

  it("does nothing when signed out", async () => {
    const { result } = setup({}, { accessToken: null });
    await act(() => result.current.save());
    expect(saveMock).not.toHaveBeenCalled();
  });
});
