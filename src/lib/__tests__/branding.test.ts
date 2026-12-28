import {
  DEFAULT_WELCOME_HEADING,
  brandStyle,
  lineAsHtml,
  textOnColour,
  welcomeForm,
  welcomeToSave,
} from "../branding";
import {
  workspaceLabellingDefaults,
  workspacePrimaryColour,
  workspaceWelcome,
} from "../orgs";
import type { Organization } from "../orgs";

const base = {
  heading: DEFAULT_WELCOME_HEADING,
  description: "<p>Read each conversation</p>",
  showExampleImage: true,
};

describe("textOnColour", () => {
  it("puts white on a dark colour and dark text on a light one", () => {
    expect(textOnColour("#1d4ed8")).toBe("#ffffff");
    expect(textOnColour("#000000")).toBe("#ffffff");
    expect(textOnColour("#37b7e6")).toBe("#1a1a1a");
    expect(textOnColour("#ffffff")).toBe("#1a1a1a");
  });
});

describe("brandStyle", () => {
  it("sets the colour and its text, and nothing without a colour", () => {
    expect(brandStyle("#000000")).toEqual({
      "--brand": "#000000",
      "--brand-fg": "#ffffff",
    });
    expect(brandStyle(null)).toBeUndefined();
    expect(brandStyle("")).toBeUndefined();
  });
});

describe("lineAsHtml", () => {
  it("wraps a line as a paragraph, keeping its symbols as text", () => {
    expect(lineAsHtml("A < B & the agent's > C")).toBe(
      "<p>A &lt; B &amp; the agent's &gt; C</p>",
    );
  });
});

describe("welcomeForm", () => {
  it("fills what is empty from the base and keeps the rest", () => {
    expect(welcomeForm({}, base)).toEqual(base);
    expect(
      welcomeForm(
        {
          welcome_heading: "Hi",
          welcome_description: null,
          show_example_image: false,
        },
        base,
      ),
    ).toEqual({ ...base, heading: "Hi", showExampleImage: false });
  });
});

describe("welcomeToSave", () => {
  it("stores nothing for a field nobody changed or left empty", () => {
    expect(welcomeToSave(base, base)).toEqual({
      welcome_heading: null,
      welcome_description: null,
      show_example_image: null,
    });
    expect(
      welcomeToSave(
        { heading: "  ", description: "<p></p>", showExampleImage: true },
        base,
      ),
    ).toEqual({
      welcome_heading: null,
      welcome_description: null,
      show_example_image: null,
    });
  });

  it("stores each field that differs from the base", () => {
    expect(
      welcomeToSave(
        {
          heading: " The March review ",
          description: "<p>New</p>",
          showExampleImage: false,
        },
        base,
      ),
    ).toEqual({
      welcome_heading: "The March review",
      welcome_description: "<p>New</p>",
      show_example_image: false,
    });
  });
});

describe("workspace readers", () => {
  const org = (settings: Organization["settings"]) =>
    ({ uuid: "o", settings }) as Organization;

  it("read the welcome window and the colour, with their defaults", () => {
    expect(workspaceWelcome(undefined)).toEqual({
      welcome_heading: null,
      welcome_description: null,
      show_example_image: true,
    });
    expect(
      workspaceWelcome(
        org({
          labelling_jobs: {
            welcome_heading: "Hi",
            welcome_description: "<p>x</p>",
            show_example_image: false,
          },
        }),
      ),
    ).toEqual({
      welcome_heading: "Hi",
      welcome_description: "<p>x</p>",
      show_example_image: false,
    });
    expect(workspacePrimaryColour(undefined)).toBeNull();
    expect(
      workspacePrimaryColour(org({ branding: { primary_colour: "#123456" } })),
    ).toBe("#123456");
  });
});

describe("workspaceLabellingDefaults", () => {
  it("keeps only the three job settings, with their defaults", () => {
    expect(workspaceLabellingDefaults(undefined)).toEqual({
      comments_enabled: true,
      show_rating_scores: true,
      reasoning_mode: "optional",
    });
    expect(
      workspaceLabellingDefaults({
        settings: {
          labelling_jobs: {
            comments_enabled: false,
            reasoning_mode: "required",
            welcome_heading: "Hi",
          },
        },
      } as Organization),
    ).toEqual({
      comments_enabled: false,
      show_rating_scores: true,
      reasoning_mode: "required",
    });
  });
});
