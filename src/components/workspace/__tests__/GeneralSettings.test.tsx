import {
  act,
  fireEvent,
  render,
  screen,
  setupUser,
  waitFor,
} from "@/test-utils";
import { toast } from "sonner";
import type { Organization } from "@/lib/orgs";
import type { WelcomeForm } from "@/lib/branding";
import { GeneralSettings } from "../GeneralSettings";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

const updateOrganization = jest.fn();
const uploadLogo = jest.fn();
const removeLogo = jest.fn();
let maximum: number | null = 300;

jest.mock("../../../hooks", () => ({
  useAccessToken: () => "tok",
  useOrganizations: () => ({ updateOrganization, uploadLogo, removeLogo }),
  useOrgLimits: () => ({ max_chat_replies_per_day: maximum }),
}));

// The welcome fields have their own tests; this stand-in shows what they are
// given and changes the heading.
jest.mock("../../human-labelling/WelcomeSettingsFields", () => ({
  WelcomeSettingsFields: ({
    value,
    onChange,
    logoUrl,
    colour,
  }: {
    value: WelcomeForm;
    onChange: (v: WelcomeForm) => void;
    logoUrl: string | null;
    colour: string | null;
  }) => (
    <div>
      <p>heading: {value.heading}</p>
      <p>preview logo: {logoUrl ?? "none"}</p>
      <p>preview colour: {colour ?? "none"}</p>
      <button
        type="button"
        onClick={() => onChange({ ...value, heading: "Hello labellers" })}
      >
        Change heading
      </button>
    </div>
  ),
}));

// The browser reads an image's size when it loads; jsdom never loads one.
let imageSize: { w: number; h: number } | null = { w: 200, h: 200 };
class FakeImage {
  onload: () => void = () => {};
  onerror: () => void = () => {};
  naturalWidth = 0;
  naturalHeight = 0;
  set src(_url: string) {
    setTimeout(() => {
      if (!imageSize) return this.onerror();
      this.naturalWidth = imageSize.w;
      this.naturalHeight = imageSize.h;
      this.onload();
    });
  }
}

function makeOrg(overrides: Partial<Organization> = {}): Organization {
  return {
    uuid: "org-1",
    name: "Acme",
    is_personal: false,
    created_by_user_id: "u",
    member_role: "owner",
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

let slot: HTMLElement;
function renderSettings(org = makeOrg()) {
  slot = document.createElement("div");
  document.body.appendChild(slot);
  return render(<GeneralSettings org={org} saveButtonTarget={slot} />);
}
const saveButton = () => screen.getByRole("button", { name: /^Sav/ });
const fileInput = () => screen.getByTestId("logo-file") as HTMLInputElement;
const pick = (file: File) =>
  act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
    await new Promise((r) => setTimeout(r, 0));
  });
const png = (name = "logo.png", type = "image/png") =>
  new File(["x"], name, { type });

beforeEach(() => {
  jest.clearAllMocks();
  maximum = 300;
  imageSize = { w: 200, h: 200 };
  global.Image = FakeImage as unknown as typeof Image;
  URL.createObjectURL = jest.fn(() => "blob:new-logo");
  URL.revokeObjectURL = jest.fn();
  updateOrganization.mockImplementation(async (_uuid, changes) =>
    makeOrg({ name: changes.name, settings: changes.settings }),
  );
});

afterEach(() => slot.remove());

it("draws Save in the header, greyed out until something changes", async () => {
  const user = setupUser();
  renderSettings();
  expect(slot).toContainElement(saveButton());
  expect(saveButton()).toBeDisabled();
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Acme");
  expect(screen.getByRole("radio", { name: "Parallel" })).toBeChecked();
  expect(screen.getByLabelText("Default messages per day")).toHaveValue(200);
  expect(
    screen.getByText("heading: Welcome to your labelling task"),
  ).toBeInTheDocument();

  await user.type(screen.getByRole("textbox", { name: "Name" }), "!");
  expect(saveButton()).toBeEnabled();
  await user.type(screen.getByRole("textbox", { name: "Name" }), "{Backspace}");
  expect(saveButton()).toBeDisabled();
});

it("sends only the settings that changed", async () => {
  const user = setupUser();
  renderSettings();
  const name = screen.getByRole("textbox", { name: "Name" });
  await user.clear(name);
  await user.type(name, "Acme Clinics");
  await user.click(saveButton());

  await waitFor(() =>
    expect(updateOrganization).toHaveBeenCalledWith("org-1", {
      name: "Acme Clinics",
      settings: {},
    }),
  );
});

it("saves everything on the tab in one request", async () => {
  const user = setupUser();
  renderSettings();
  const name = screen.getByRole("textbox", { name: "Name" });
  await user.clear(name);
  await user.type(name, "Acme Clinics");
  fireEvent.change(screen.getByLabelText("Pick a primary colour"), {
    target: { value: "#ff0000" },
  });
  await user.click(screen.getByRole("button", { name: "Change heading" }));
  await user.click(screen.getByRole("radio", { name: "Sequential" }));
  const perDay = screen.getByLabelText("Default messages per day");
  await user.clear(perDay);
  await user.type(perDay, "80");
  await user.click(saveButton());

  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Workspace settings saved"),
  );
  expect(updateOrganization).toHaveBeenCalledWith("org-1", {
    name: "Acme Clinics",
    settings: {
      branding: { primary_colour: "#ff0000" },
      labelling_jobs: {
        welcome_heading: "Hello labellers",
        welcome_description: null,
        show_example_image: true,
      },
      model_benchmarking: { run_models_in_parallel: false },
      talk_to_agent: { default_messages_per_day: 80 },
    },
  });
  expect(uploadLogo).not.toHaveBeenCalled();
  expect(removeLogo).not.toHaveBeenCalled();
  // What was saved is now the saved state.
  expect(saveButton()).toBeDisabled();
  expect(saveButton()).toHaveTextContent("Save");
});

it("reads Saving... and stays greyed out until the save answers", async () => {
  const user = setupUser();
  let finish: (org: Organization) => void = () => {};
  updateOrganization.mockReturnValue(
    new Promise<Organization>((resolve) => {
      finish = resolve;
    }),
  );
  renderSettings();
  await user.type(screen.getByRole("textbox", { name: "Name" }), "!");
  await user.click(saveButton());
  expect(saveButton()).toHaveTextContent("Saving...");
  expect(saveButton()).toBeDisabled();
  await act(async () => finish(makeOrg({ name: "Acme!" })));
  expect(saveButton()).toHaveTextContent("Save");
});

it("cannot save a blank name or a messages number that is not allowed", async () => {
  const user = setupUser();
  renderSettings();
  const name = screen.getByRole("textbox", { name: "Name" });
  await user.clear(name);
  expect(saveButton()).toBeDisabled();
  await user.type(name, "Acme 2");
  expect(saveButton()).toBeEnabled();

  const perDay = screen.getByLabelText("Default messages per day");
  await user.clear(perDay);
  await user.type(perDay, "0");
  expect(saveButton()).toBeDisabled();
  await user.clear(perDay);
  await user.type(perDay, "301");
  expect(saveButton()).toBeDisabled();
  expect(
    screen.getByText(/This is more than your workspace allows/),
  ).toBeInTheDocument();
  await user.clear(perDay);
  await user.type(perDay, "300");
  expect(saveButton()).toBeEnabled();
});

it("shows the backend's reason and keeps what was typed when the save fails", async () => {
  const user = setupUser();
  updateOrganization.mockRejectedValue(new Error("Workspace is read only"));
  renderSettings();
  await user.type(screen.getByRole("textbox", { name: "Name" }), " Clinics");
  await user.click(saveButton());
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("Workspace is read only"),
  );
  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue(
    "Acme Clinics",
  );
  expect(saveButton()).toBeEnabled();
});

it("picks and removes a primary colour", async () => {
  const user = setupUser();
  renderSettings(
    makeOrg({ settings: { branding: { primary_colour: "#00ff00" } } }),
  );
  expect(screen.getByText("preview colour: #00ff00")).toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Remove primary colour" }),
  );
  expect(screen.getByText("preview colour: none")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Remove primary colour" }),
  ).toBeNull();
  await user.click(saveButton());
  await waitFor(() => expect(updateOrganization).toHaveBeenCalled());
  expect(updateOrganization.mock.calls[0][1].settings.branding).toEqual({
    primary_colour: null,
  });
});

it("refuses a logo that is not a PNG or JPG, or is over 5 MB", async () => {
  renderSettings();
  await pick(png("logo.gif", "image/gif"));
  expect(
    screen.getByText("Choose a PNG or JPG that is 5 MB or smaller"),
  ).toBeInTheDocument();

  const big = png();
  Object.defineProperty(big, "size", { value: 6 * 1024 * 1024 });
  await pick(big);
  expect(
    screen.getByText("Choose a PNG or JPG that is 5 MB or smaller"),
  ).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();
});

it("refuses a logo smaller than 100 × 100 px, or one that cannot be read", async () => {
  renderSettings();
  imageSize = { w: 300, h: 99 };
  await pick(png());
  expect(
    screen.getByText("Choose a PNG or JPG that is at least 100 × 100 px"),
  ).toBeInTheDocument();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:new-logo");

  imageSize = null;
  await pick(png());
  expect(
    screen.getByText("Choose a PNG or JPG that is at least 100 × 100 px"),
  ).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();
});

it("shows a chosen logo at once and uploads it on Save", async () => {
  const user = setupUser();
  uploadLogo.mockResolvedValue(makeOrg({ logo_url: "https://x/logo.png" }));
  renderSettings();
  expect(screen.getByText("Upload logo")).toBeInTheDocument();
  await pick(png());

  expect(screen.getByRole("img", { name: "Workspace logo" })).toHaveAttribute(
    "src",
    "blob:new-logo",
  );
  expect(screen.getByText("preview logo: blob:new-logo")).toBeInTheDocument();
  expect(screen.getByText("Replace logo")).toBeInTheDocument();

  await user.click(saveButton());
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Workspace settings saved"),
  );
  expect(uploadLogo).toHaveBeenCalledWith("org-1", expect.any(File));
  expect(uploadLogo.mock.invocationCallOrder[0]).toBeLessThan(
    updateOrganization.mock.invocationCallOrder[0],
  );
  expect(
    screen.getByText("preview logo: https://x/logo.png"),
  ).toBeInTheDocument();
});

it("keeps an uploaded logo as saved when the rest of the save fails", async () => {
  const user = setupUser();
  uploadLogo.mockResolvedValue(makeOrg({ logo_url: "https://x/logo.png" }));
  updateOrganization.mockRejectedValue(new Error("Try again"));
  renderSettings();
  await pick(png());
  await user.click(saveButton());
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Try again"));
  // Only the logo had changed, and it is stored now.
  expect(saveButton()).toBeDisabled();
});

it("opens the file picker from the box and the text", async () => {
  const user = setupUser();
  renderSettings(makeOrg({ logo_url: "https://x/old.png" }));
  const click = jest.spyOn(fileInput(), "click");
  const [box, text] = screen.getAllByRole("button", { name: "Replace logo" });
  await user.click(box);
  await user.click(text);
  expect(click).toHaveBeenCalledTimes(2);
});

it("opens the file picker from the empty box", async () => {
  const user = setupUser();
  renderSettings();
  const click = jest.spyOn(fileInput(), "click");
  await user.click(screen.getAllByRole("button", { name: "Upload logo" })[0]);
  expect(click).toHaveBeenCalled();
});

it("removes a saved logo on Save", async () => {
  const user = setupUser();
  removeLogo.mockResolvedValue(makeOrg({ logo_url: null }));
  renderSettings(makeOrg({ logo_url: "https://x/old.png" }));
  await user.click(screen.getByRole("button", { name: "Remove logo" }));
  expect(screen.getByText("preview logo: none")).toBeInTheDocument();
  expect(screen.getByText("Upload logo")).toBeInTheDocument();
  await user.click(saveButton());
  await waitFor(() => expect(removeLogo).toHaveBeenCalledWith("org-1"));
  expect(uploadLogo).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Workspace settings saved"),
  );
});
