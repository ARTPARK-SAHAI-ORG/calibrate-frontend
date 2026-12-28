import { EVAL_TARGET_CHIP_CLASS } from "@/components/test-results/evalTargetChip";
import {
  buildLabellingJobTour,
  type LabellingTourQuestion,
} from "../labellingJob";

const binary: LabellingTourQuestion = {
  uuid: "b",
  outputType: "binary",
  reasoningMode: "hidden",
};
const rating: LabellingTourQuestion = {
  uuid: "r",
  outputType: "rating",
  reasoningMode: "hidden",
};
const build = (
  overrides: Partial<Parameters<typeof buildLabellingJobTour>[0]> = {},
) =>
  buildLabellingJobTour({
    jobUuid: "job-1",
    onPreviewAnswer: jest.fn(),
    kind: "llm",
    hasItemDetails: false,
    hasItemList: false,
    questions: [binary],
    commentsEnabled: false,
    canMarkUnrateable: true,
    onPhone: false,
    ...overrides,
  }).steps;
const titles = (steps: ReturnType<typeof build>) => steps.map((s) => s.title);

describe("buildLabellingJobTour", () => {
  it("has its own seen flag for each job", () => {
    const id = (jobUuid: string) =>
      buildLabellingJobTour({
        jobUuid,
        onPreviewAnswer: jest.fn(),
        kind: "llm",
        hasItemDetails: false,
        hasItemList: false,
        questions: [],
        commentsEnabled: false,
        canMarkUnrateable: true,
        onPhone: false,
      }).id;
    expect(id("a")).toBe("labelling-job:a");
    expect(id("a")).not.toBe(id("b"));
  });

  it("asks for each card to show its place and offer Back", () => {
    expect(
      buildLabellingJobTour({
        jobUuid: "a",
        onPreviewAnswer: jest.fn(),
        kind: "llm",
        hasItemDetails: false,
        hasItemList: false,
        questions: [],
        commentsEnabled: false,
        canMarkUnrateable: true,
        onPhone: false,
      }),
    ).toMatchObject({ showStepCount: true, allowBack: true });
  });

  it("hands the engine what to call when the walkthrough is skipped or finished", () => {
    const onSeen = jest.fn();
    expect(
      buildLabellingJobTour({
        jobUuid: "a",
        onPreviewAnswer: jest.fn(),
        kind: "llm",
        hasItemDetails: false,
        hasItemList: false,
        questions: [],
        commentsEnabled: false,
        canMarkUnrateable: true,
        onPhone: false,
        onSeen,
      }).onSeen,
    ).toBe(onSeen);
  });

  it("has only the steps this job needs", () => {
    expect(titles(build())).toEqual([
      "Read the conversation",
      "Binary questions",
      "Check your progress",
      "Items that cannot be rated",
      "Submit your answers",
    ]);
  });

  it("adds the list of items, Item details and comments only when they are there", () => {
    expect(titles(build())).not.toContain("See all items");
    expect(titles(build())).not.toContain("Item details");
    const steps = build({
      hasItemList: true,
      hasItemDetails: true,
      commentsEnabled: true,
    });
    expect(titles(steps).slice(0, 3)).toEqual([
      "Read the conversation",
      "See all items",
      "Item details",
    ]);
    expect(steps[1]).toMatchObject({
      anchor: '[data-tutorial="job-item-list"]',
      side: "right",
      description:
        "Click this to open the list of items. You can search it, and show only the items you have not finished.",
    });
    expect(steps[2]).toMatchObject({
      anchor: '[data-tutorial="item-details"]',
      side: "bottom",
      description: "Click to see more about the item",
    });
    expect(steps.find((s) => s.title === "Leave a comment")?.description).toBe(
      "Add any notes about the item here",
    );
    expect(titles(steps)).not.toContain("Label this item");
  });

  it("shows choices and scores separately when a job has both, on the first of each", () => {
    const steps = build({ questions: [binary, rating] });
    expect(titles(steps)).toContain("Binary questions");
    expect(titles(steps)).toContain("Rating questions");
    expect(steps.find((s) => s.title === "Binary questions")?.anchor).toBe(
      "#question-b",
    );
    expect(steps.find((s) => s.title === "Rating questions")?.anchor).toBe(
      "#question-r",
    );
  });

  it("explains ratings alone when a job has only ratings", () => {
    const steps = build({ questions: [rating] });
    expect(titles(steps)).toContain("Rating questions");
    expect(titles(steps)).not.toContain("Binary questions");
    expect(steps[1].description).toContain("rating");
  });

  it.each([
    [
      "optional",
      "Share the reasoning behind your choice to help the team understand your rationale and resolve disagreements, if they arise",
    ],
    [
      "required",
      "Share the reasoning behind your choice to help the team understand your rationale and resolve disagreements, if they arise. You must add it before you can submit.",
    ],
  ] as const)("words the reason step for %s", (reasoningMode, words) => {
    const step = build({ questions: [{ ...binary, reasoningMode }] }).find(
      (s) => s.title === "Add a reason",
    );
    expect(step?.description).toBe(words);
  });

  it("says some need a reason when a job mixes them, and points at one that has a box", () => {
    const step = build({
      questions: [
        binary,
        { ...rating, reasoningMode: "required" },
        { uuid: "o", outputType: "binary", reasoningMode: "optional" },
      ],
    }).find((s) => s.title === "Add a reason");
    expect(step?.description).toContain("Some questions need it");
    expect(step?.anchor).toBe('#question-r [data-tutorial="reason-box"]');
  });

  it("shows the question answered for the reason step only, and undoes it", async () => {
    const onPreviewAnswer = jest.fn();
    const step = build({
      onPreviewAnswer,
      questions: [{ ...binary, reasoningMode: "optional" }],
    }).find((s) => s.title === "Add a reason");
    expect(step?.anchor).toBe('#question-b [data-tutorial="reason-box"]');
    await step?.prepare?.();
    expect(onPreviewAnswer).toHaveBeenLastCalledWith("b");
    step?.leave?.();
    expect(onPreviewAnswer).toHaveBeenLastCalledWith(null);
  });

  it("shows the first question answered for the progress step, so the bar has something in it", async () => {
    const onPreviewAnswer = jest.fn();
    const step = build({ onPreviewAnswer, questions: [binary, rating] }).find(
      (s) => s.title === "Check your progress",
    );
    expect(step?.description).not.toContain("green");
    await step?.prepare?.();
    expect(onPreviewAnswer).toHaveBeenLastCalledWith("b");
    step?.leave?.();
    expect(onPreviewAnswer).toHaveBeenLastCalledWith(null);
  });

  it("points at the bar above the questions on a computer, where each question has a number", () => {
    const steps = build({ questions: [binary, rating] });
    expect(steps.find((s) => s.title === "Check your progress")).toMatchObject({
      anchor: '[data-tutorial="job-progress"]',
      side: "bottom",
      description:
        "This bar fills as you answer. Click a number to go to that question.",
    });
    expect(
      steps.find((s) => s.anchor === '[data-tutorial="job-save"]')?.side,
    ).toBe("bottom");
  });

  it("on a phone, says Tap, opens the questions first, and points at the same progress bar with no numbers to click", () => {
    const steps = build({
      onPhone: true,
      hasItemList: true,
      hasItemDetails: true,
      commentsEnabled: true,
      questions: [{ ...binary, reasoningMode: "optional" }, rating],
    });
    expect(titles(steps)).toEqual([
      "Read the conversation",
      "See all items",
      "Item details",
      "Label this item",
      "Binary questions",
      "Rating questions",
      "Add a reason",
      "Leave a comment",
      "Check your progress",
      "Items that cannot be rated",
      "Submit your answers",
    ]);
    const step = (title: string) => steps.find((s) => s.title === title)!;
    expect(step("See all items")).toMatchObject({
      side: "bottom",
      description:
        "Tap this to open the list of items. You can search it, and show only the items you have not finished.",
    });
    expect(step("Item details").description).toBe(
      "Tap to see more about the item",
    );
    expect(step("Label this item")).toMatchObject({
      anchor: '[data-tutorial="job-answer"]',
      side: "top",
      description:
        "Tap this to open the questions. The end of the conversation stays in view above them.",
    });
    expect(step("Binary questions").description).toBe(
      'Tap <span class="inline-flex items-center px-1.5 rounded border border-border bg-background text-xs font-medium text-foreground">Correct</span> or <span class="inline-flex items-center px-1.5 rounded border border-border bg-background text-xs font-medium text-foreground">Wrong</span>. Tap it again to unselect it.',
    );
    expect(step("Rating questions").description).toBe(
      "Tap the right rating. Tap it again to unselect it.",
    );
    for (const t of [
      "Binary questions",
      "Rating questions",
      "Add a reason",
      "Leave a comment",
    ])
      expect(step(t).side).toBe("top");
    expect(step("Check your progress")).toMatchObject({
      anchor: '[data-tutorial="job-progress"]',
      side: "bottom",
      description: "This bar fills as you answer",
    });
    expect(step("Submit your answers")).toMatchObject({
      side: "top",
      description: "Tap this to submit your answers and go to the next item",
    });
  });

  it("opens the questions on a phone for every step that points inside them, and never on a computer", async () => {
    const run = async (onPhone: boolean) => {
      const onShowQuestions = jest.fn();
      const steps = build({
        onPhone,
        onShowQuestions,
        hasItemList: true,
        hasItemDetails: true,
        commentsEnabled: true,
        questions: [{ ...binary, reasoningMode: "optional" }, rating],
      });
      const opened: string[] = [];
      for (const s of steps) {
        onShowQuestions.mockClear();
        await s.prepare?.();
        if (onShowQuestions.mock.calls.length) opened.push(s.title);
      }
      return opened;
    };
    expect(await run(true)).toEqual([
      "Binary questions",
      "Rating questions",
      "Add a reason",
      "Leave a comment",
      "Check your progress",
      "Items that cannot be rated",
      "Submit your answers",
    ]);
    expect(await run(false)).toEqual([]);
  });

  it("closes the questions on a phone when the Answer the questions card is shown, so its button is there", async () => {
    const onHideQuestions = jest.fn();
    const steps = build({ onPhone: true, onHideQuestions });
    const answer = steps.find((s) => s.title === "Label this item")!;
    await answer.prepare?.();
    expect(onHideQuestions).toHaveBeenCalledTimes(1);
    for (const s of steps.filter((s) => s !== answer)) await s.prepare?.();
    expect(onHideQuestions).toHaveBeenCalledTimes(1);
  });

  it("shows the button for an item that cannot be rated just before the last step, unless the item is marked", () => {
    const steps = build({ onPhone: true });
    expect(titles(steps).slice(-2)).toEqual([
      "Items that cannot be rated",
      "Submit your answers",
    ]);
    expect(steps.at(-2)!.description).toBe(
      "Tap this and add your reasoning. You can then skip the questions.",
    );
    expect(titles(build({ canMarkUnrateable: false, questions: [] }))).toEqual([
      "Read the conversation",
    ]);
  });

  it("leaves reasons out when every question hides them", () => {
    expect(titles(build())).not.toContain("Add a reason");
  });

  it.each([
    ["conversation", "Read the conversation"],
    ["llm-general", "Read the input and output"],
    ["stt", "Compare the transcripts"],
    ["tts", "Listen to the audio"],
    ["tool-call", "Compare the two answers"],
  ] as const)("opens a %s job with its own reading step", (kind, title) => {
    expect(build({ kind })[0].title).toBe(title);
  });

  it("draws what a card names the way the page draws it", () => {
    expect(build()[0].description).toContain(EVAL_TARGET_CHIP_CLASS);
    expect(build()[0].description).toContain(">Evaluation target</span>");
    expect(build({ kind: "stt" })[0].description).toContain(
      "<strong>Reference transcript</strong>",
    );
    expect(build({ kind: "tool-call" })[0].description).toContain(
      "<strong>Expected answer</strong>",
    );
    expect(build().at(-1)?.description).toBe(
      "Press this to submit your answers and go to the next item",
    );
  });

  it("names a binary question's own two answers", () => {
    const text = build({
      questions: [{ ...binary, trueLabel: "Pass", falseLabel: "Fail" }],
    })[1].description;
    expect(text).toContain(">Pass</span>");
    expect(text).toContain(">Fail</span>");
  });

  it("says which end of a rating is which, when the scale is known", () => {
    const rated = (scale: Partial<LabellingTourQuestion>) =>
      build({ questions: [{ ...rating, ...scale }] })[1].description;
    expect(rated({ scaleMin: 1, scaleMax: 5 })).toContain(
      "1 is the lowest and 5 is the highest",
    );
    expect(rated({})).not.toContain("lowest");
  });

  it("keeps which end is which unless the options are shown by name alone", () => {
    const rated = (scale: Partial<LabellingTourQuestion>) =>
      build({ questions: [{ ...rating, scaleMin: 1, scaleMax: 3, ...scale }] })[1]
        .description;
    expect(rated({ namesOnly: false })).toBe(
      "Select the right rating. 1 is the lowest and 3 is the highest. Click it again to unselect it.",
    );
    expect(rated({})).toBe(
      "Select the right rating. 1 is the lowest and 3 is the highest. Click it again to unselect it.",
    );
    expect(rated({ namesOnly: true })).toBe(
      "Select the right rating. Click it again to unselect it.",
    );
  });

  it("does not offer progress on an item with no questions, and ends on saving", () => {
    const steps = build({ questions: [] });
    expect(titles(steps)).not.toContain("Check your progress");
    expect(steps[steps.length - 1].actionLabel).toBe("Start labelling");
  });
});
