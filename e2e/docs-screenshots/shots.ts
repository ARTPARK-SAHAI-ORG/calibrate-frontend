import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect } from "../fixtures";
import { chooseTestType } from "../helpers";
import type { Demo, Seeded } from "./seed";

/**
 * One docs picture: open `path`, optionally do `action`, wait until `waitFor`
 * is visible, then save `<file>.png`. A path starting with "/" is opened
 * signed in, under the workspace; `signedOut` opens it in a fresh browser.
 */
export type Shot = {
  file: string;
  path: string;
  waitFor: (page: Page) => Locator;
  /** Leave the pointer where the action put it, so a hover box stays open. */
  keepPointer?: boolean;
  /** Only this part of the page, in pixels, for a small marked picture. */
  clip?: { x: number; y: number; width: number; height: number };
  action?: (page: Page) => Promise<void>;
  signedOut?: boolean;
};

/** A backend call as the signed-in user, for shots that need fresh data. */
type Call = <T>(path: string, body?: unknown, method?: string) => Promise<T>;

const text = (s: string) => (page: Page) =>
  page.getByText(s, { exact: true }).first();
const heading = (s: string) => (page: Page) =>
  page.getByRole("heading", { name: s, exact: true }).first();
const button = (name: string | RegExp) => (page: Page) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();
const click = (name: string | RegExp) => async (page: Page) => {
  await button(name)(page).click();
};
const openSwitcher = (page: Page) =>
  page
    .getByRole("complementary")
    .locator("button[aria-expanded]")
    .first()
    .click();
/** Answer every visibility change as made public, so sharing changes nothing. */
const fakeShare = (page: Page) =>
  page.route("**/visibility", (r) =>
    r.request().method() === "PATCH"
      ? r.fulfill({ json: { is_public: true, share_token: "docs-example" } })
      : r.fallback(),
  );
/** The topmost dialog on the page. */
const dialog = (page: Page) => page.locator(".fixed.inset-0.z-50").last();

async function openNewAgent(page: Page, kind: "agent" | "connection") {
  await page.getByRole("button", { name: "New agent" }).first().click();
  await page.locator(`[data-agent-kind="${kind}"]`).click();
}

async function openNewTest(page: Page, type: "next-reply" | "tool-invocation") {
  await page
    .getByRole("button", { name: "Create test", exact: true })
    .first()
    .click();
  await chooseTestType(page, type);
}

/** Add a message after the last one in the item editor. */
async function addMessage(page: Page, kind: "User message" | "Agent message") {
  await page.getByLabel("Add message").last().click();
  await page.getByRole("button", { name: kind }).last().click();
}

async function openAddEvaluator(page: Page) {
  await click("Create evaluator")(page);
  await page.getByRole("button", { name: /^Conversation/ }).first().click();
  await page.getByRole("button", { name: /^A single reply/ }).click();
  await click("Continue")(page);
  // The form fills in a default prompt and judge model a moment after it
  // opens, over anything typed before then.
  await expect(page.getByText("Select judge model")).toHaveCount(0, {
    timeout: 20_000,
  });
}

/** The model list comes from OpenRouter, which the test backend has no key
 * for; answer with the example's benchmark models. Reloads to use it. */
async function fakeModelCatalog(page: Page, models: string[]) {
  await page.route("**/openrouter/providers", (r) =>
    r.fulfill({ json: { providers: "all" } }),
  );
  await page.route("https://openrouter.ai/api/v1/models", (r) =>
    r.fulfill({ json: { data: models.map((id) => ({ id, name: id })) } }),
  );
  await page.reload();
}

/**
 * Draws a pink box round one thing and an arrow to it, the marking the docs'
 * small pictures use. In the sidebar the page beside it is hidden, so only the
 * marked entry and its neighbours show.
 */
async function markOnly(page: Page, target: Locator, inSidebar: boolean) {
  await target.waitFor();
  if (inSidebar) {
    await page.evaluate(() => {
      const main = document.querySelector("main");
      if (main) (main as HTMLElement).style.visibility = "hidden";
    });
  }
  await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pink = "#ec4899";
    const box = document.createElement("div");
    Object.assign(box.style, {
      position: "fixed",
      left: `${r.left - 5}px`,
      top: `${r.top - 4}px`,
      width: `${r.width + 10}px`,
      height: `${r.height + 8}px`,
      border: `3px solid ${pink}`,
      borderRadius: "10px",
      zIndex: "2147483647",
      pointerEvents: "none",
    });
    const arrow = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    // A button or link where the arrow would go means it would cover it.
    const taken = (x: number, y: number) =>
      x >= window.innerWidth ||
      !!document.elementFromPoint(x, y)?.closest("button, a, input, select, [role=button]");
    const y = r.top + r.height / 2;
    const freeRight = ![20, 45, 75].some((dx) => taken(r.right + dx, y));
    const freeLeft = ![20, 45, 75].some((dx) => r.left - dx < 0 || taken(r.left - dx, y));
    const side = freeRight ? "right" : freeLeft ? "left" : "below";
    if (side === "below") {
      arrow.setAttribute("width", "24");
      arrow.setAttribute("height", "60");
      arrow.innerHTML = `<line x1="12" y1="58" x2="12" y2="14" stroke="${pink}" stroke-width="4" stroke-linecap="round"/><polygon points="12,2 3,18 21,18" fill="${pink}"/>`;
    } else {
      arrow.setAttribute("width", "70");
      arrow.setAttribute("height", "24");
      arrow.innerHTML =
        side === "left"
          ? `<line x1="2" y1="12" x2="56" y2="12" stroke="${pink}" stroke-width="4" stroke-linecap="round"/><polygon points="68,12 52,3 52,21" fill="${pink}"/>`
          : `<line x1="68" y1="12" x2="14" y2="12" stroke="${pink}" stroke-width="4" stroke-linecap="round"/><polygon points="2,12 18,3 18,21" fill="${pink}"/>`;
    }
    Object.assign(arrow.style, {
      position: "fixed",
      left: `${side === "below" ? r.left + r.width / 2 - 12 : side === "left" ? r.left - 82 : r.right + 12}px`,
      top: `${side === "below" ? r.bottom + 8 : y - 12}px`,
      zIndex: "2147483647",
      pointerEvents: "none",
    });
    document.body.append(box, arrow);
  });
}

/** Open the add tool form for the example tool's kind and fill it in. */
async function fillTool(page: Page, t: Demo["tools"][number]) {
  const webhook = t.kind === "webhook";
  await click(webhook ? "Add webhook tool" : "Add structured output tool")(page);
  const form = dialog(page);
  await form.getByPlaceholder("An informative name for the tool").fill(t.name);
  await form.getByPlaceholder(/^Describe to the LLM how and when/).fill(t.description);
  if (webhook) {
    await form.locator("select").first().selectOption(t.method!);
    await form.getByPlaceholder("https://example.com/{hi}/webhook").fill(t.url!);
  }
  // A structured output tool opens with one empty parameter; add the rest.
  const cards = form.locator("div.rounded-xl.p-5.bg-background");
  for (const [i, p] of t.parameters.entries()) {
    if ((await cards.count()) <= i) {
      await form.getByRole("button", { name: "Add param" }).last().click();
    }
    const card = cards.nth(i);
    await card.locator("select").first().selectOption(p.type);
    await card.locator("input[type=text]").first().fill(p.name);
    await card.locator("textarea").first().fill(p.description);
  }
}

export function shots(d: Demo, s: Seeded, call: Call): Shot[] {
  const ws = (path: string) => `/${s.workspaceId}${path}`;
  const ev = `/evaluators/${s.replyEvaluatorIds[0]}`;
  const agent = `/agents/${s.agentId}`;
  const task = `/human-alignment/tasks/${s.taskId}`;
  const failed = d.tests.find((t) => !t.demo.passed)!;
  return [
    // get-started
    {
      file: "get-started-sign-up",
      path: "/signup",
      signedOut: true,
      waitFor: heading("Create your account"),
    },
    {
      file: "get-started-check-email",
      path: "/signup",
      signedOut: true,
      action: async (page) => {
        await page.route("**/auth/signup", (route) =>
          route.fulfill({
            status: 202,
            json: {
              status: "verification_sent",
              email: "asha@example.com",
              already_pending: false,
            },
          }),
        );
        await page.getByPlaceholder("John", { exact: true }).fill("Asha");
        await page.getByPlaceholder("Doe", { exact: true }).fill("Rao");
        await page
          .getByPlaceholder("john@example.com")
          .fill("asha@example.com");
        await page
          .getByPlaceholder("Create a strong password")
          .fill("Tutor-2026!");
        await page
          .getByPlaceholder("Confirm your password")
          .fill("Tutor-2026!");
        await page.getByRole("button", { name: "Create account" }).click();
      },
      waitFor: heading("Check your email"),
    },
    {
      file: "get-started-product-tour",
      path: "/agents",
      action: async (page) => {
        await page.locator('[data-tour="new-agent"]').first().waitFor();
        await page.evaluate(() =>
          window.dispatchEvent(
            new CustomEvent("calibrate:start-tour", { detail: "first-eval" }),
          ),
        );
      },
      waitFor: (page) => page.locator(".driver-popover-title"),
    },
    {
      file: "get-started-tutorials",
      path: "/learn",
      signedOut: true,
      waitFor: heading("Learning resources"),
    },

    // agents
    {
      file: "agents-list",
      path: "/agents",
      waitFor: text(d.agent.name),
    },
    {
      file: "agents-new-agent-build",
      path: "/agents",
      action: (page) => openNewAgent(page, "agent"),
      waitFor: heading("New agent"),
    },
    {
      file: "agents-new-agent-connect",
      path: "/agents",
      action: (page) => openNewAgent(page, "connection"),
      waitFor: heading("New agent"),
    },
    {
      file: "agents-agent-tab",
      path: `${agent}?tab=agent`,
      waitFor: (page) => page.locator('[data-tour="agent-system-prompt"]'),
    },
    {
      file: "agents-tools-tab",
      path: `${agent}?tab=tools`,
      waitFor: text(d.tools[1].name),
    },
    {
      // Filled in, not saved: the example already has a tool by this name.
      file: "agents-add-tool-structured-output",
      path: "/tools",
      action: (page) => fillTool(page, d.tools.find((t) => t.kind === "structured_output")!),
      waitFor: heading("Add structured output tool"),
    },
    {
      file: "agents-add-tool-webhook",
      path: "/tools",
      action: (page) => fillTool(page, d.tools.find((t) => t.kind === "webhook")!),
      waitFor: heading("Add webhook tool"),
    },
    {
      file: "agents-new-agent-kind",
      path: "/agents",
      action: async (page) => {
        await openNewAgent(page, "agent");
        await page.getByPlaceholder("Enter agent name").fill(d.agent.name);
        await click("Next")(page);
      },
      waitFor: button("Create"),
    },
    {
      file: "agents-connection-verified",
      path: `/agents/${s.connectionAgentId}?tab=connection`,
      waitFor: (page) =>
        page.getByPlaceholder("https://your-agent.example.com/chat"),
    },
    {
      file: "agents-tests-tab",
      path: `${agent}?tab=tests`,
      waitFor: text(d.tests[0].name),
    },
    {
      file: "agents-new-test-response",
      path: `${agent}?tab=tests`,
      action: async (page) => {
        const t = d.tests.find((x) => x.kind === "response")!;
        await openNewTest(page, "next-reply");
        await page
          .getByPlaceholder(/Your .* name/i)
          .first()
          .fill(t.name);
        await page
          .getByPlaceholder("Criteria that the agent's response should satisfy")
          .fill(t.criteria!);
        // The editor opens on a three-turn sample; keep only the last user turn.
        await page.getByLabel("Remove message").first().click();
        await page.getByLabel("Remove message").first().click();
        await page
          .getByPlaceholder(/Enter user message/)
          .first()
          .fill(t.user_message);
      },
      waitFor: (page) => page.getByPlaceholder(/Your .* name/i).first(),
    },
    {
      file: "agents-new-test-tool-call",
      path: `${agent}?tab=tests`,
      action: async (page) => {
        const t = d.tests.find((x) => x.kind === "tool_call")!;
        await openNewTest(page, "tool-invocation");
        await page
          .getByPlaceholder(/Your .* name/i)
          .first()
          .fill(t.name);
        await page
          .getByPlaceholder(/Enter user message/)
          .first()
          .fill(t.user_message);
        await click("Add tool")(page);
        await page
          .getByText(t.expected_tool_call!.name, { exact: true })
          .last()
          .click();
        for (const [name, value] of Object.entries(
          t.expected_tool_call!.arguments,
        )) {
          const param = page
            .locator("div.rounded-xl.p-4")
            .filter({ has: page.getByText(name, { exact: true }) })
            .last();
          if (typeof value === "boolean")
            await param.locator("select").last().selectOption(String(value));
          else
            await param.getByPlaceholder("Expected value").fill(String(value));
        }
      },
      waitFor: (page) => page.getByPlaceholder(/Your .* name/i).first(),
    },
    {
      file: "agents-bulk-upload",
      path: `${agent}?tab=tests`,
      action: click("Bulk upload"),
      waitFor: heading("Bulk upload tests"),
    },
    {
      file: "agents-test-run-results",
      path: `${agent}?tab=runs&runId=${s.testRunId}`,
      action: async (page) => {
        await dialog(page)
          .getByRole("button", { name: "Tests", exact: true })
          .click();
        await dialog(page)
          .getByText(failed.name, { exact: true })
          .first()
          .click();
        await dialog(page)
          .getByRole("button", { name: "See reasoning" })
          .first()
          .click();
      },
      waitFor: (page) => dialog(page).getByText(failed.demo.reasoning).first(),
    },
    {
      file: "agents-compare-models",
      path: `${agent}?tab=runs&runId=${s.benchmarkId}`,
      action: async (page) => {
        await dialog(page)
          .getByRole("button", { name: "Results", exact: true })
          .click();
      },
      waitFor: (page) => dialog(page).locator("table").first(),
    },
    {
      file: "agents-monitoring",
      path: `${agent}?tab=monitoring`,
      action: click("Conversations"),
      waitFor: text(d.tests[0].user_message),
    },
    {
      file: "agents-knowledge-base",
      path: `${agent}?tab=knowledge-base`,
      // Typed, not saved, so the seeded agent stays as the other shots expect.
      action: async (page) => {
        await page
          .getByPlaceholder(/Paste text here/)
          .fill(
            "Chapter 1, Knowing our numbers: large numbers, estimation and Roman numerals.\n" +
              "Chapter 2, Whole numbers: the number line, properties of addition and multiplication.\n" +
              "Chapter 7, Fractions: proper and improper fractions, equivalent fractions, adding and subtracting fractions.\n" +
              "Chapter 8, Decimals: tenths and hundredths, comparing and adding decimals.",
          );
      },
      waitFor: text("Knowledge base"),
    },
    {
      file: "agents-settings",
      path: `${agent}?tab=settings`,
      waitFor: text("Agent speaks first"),
    },

    // evaluators
    // Where each kind of evaluator lives, one marked picture each.
    {
      file: "evaluators-find-agents",
      path: "/agents",
      action: async (page) =>
        markOnly(
          page,
          page.getByRole("complementary").getByRole("link", { name: "Evaluators", exact: true }).first(),
          true,
        ),
      waitFor: text("Human alignment"),
      clip: { x: 0, y: 130, width: 340, height: 120 },
    },
    {
      file: "evaluators-find-stt",
      path: "/stt",
      action: async (page) =>
        markOnly(page, page.getByRole("button", { name: "Evaluators", exact: true }).first(), false),
      waitFor: button("Evaluators"),
      clip: { x: 260, y: 60, width: 760, height: 160 },
    },
    {
      file: "evaluators-find-tts",
      path: "/tts",
      action: async (page) =>
        markOnly(page, page.getByRole("button", { name: "Evaluators", exact: true }).first(), false),
      waitFor: button("Evaluators"),
      clip: { x: 260, y: 60, width: 760, height: 160 },
    },
    {
      file: "evaluators-find-agent-tab",
      path: `${agent}?tab=evaluators`,
      action: async (page) =>
        markOnly(page, page.getByRole("button", { name: "Evaluators", exact: true }).first(), false),
      waitFor: button("Add evaluators"),
      clip: { x: 260, y: 0, width: 900, height: 200 },
    },
    {
      file: "evaluators-find-simulations",
      path: "/agents",
      action: async (page) =>
        markOnly(
          page,
          page.getByRole("complementary").getByRole("link", { name: "Evaluators", exact: true }).nth(1),
          true,
        ),
      waitFor: text("Human alignment"),
      clip: { x: 0, y: 380, width: 340, height: 180 },
    },
    {
      file: "evaluators-list",
      path: "/agent-evaluators",
      waitFor: text(d.evaluators[0].reply_name),
    },
    {
      file: "evaluators-create",
      path: "/agent-evaluators",
      action: click("Create evaluator"),
      waitFor: (page) =>
        page
          .getByRole("heading", {
            name: /^(What is this evaluator for\?|Add evaluator)$/,
          })
          .first(),
    },
    {
      file: "evaluators-detail-versions",
      path: ev,
      waitFor: heading(d.evaluators[0].reply_name),
    },

    // human-alignment
    {
      file: "human-alignment-overview",
      path: "/human-alignment?tab=overview",
      waitFor: text(d.human_alignment.evaluator),
    },
    {
      file: "human-alignment-tasks",
      path: "/human-alignment?tab=tasks",
      waitFor: text(d.human_alignment.task_name),
    },
    {
      file: "human-alignment-task-overview",
      path: `${task}?tab=overview`,
      waitFor: text(d.human_alignment.evaluator),
    },
    {
      file: "human-alignment-dataset",
      path: `${task}?tab=items`,
      waitFor: text(d.tests[0].name),
    },
    {
      file: "human-alignment-labelling-jobs",
      path: `${task}?tab=jobs`,
      waitFor: text(d.human_alignment.annotators[0]),
    },
    {
      file: "human-alignment-annotator-view",
      // Annotators open their link without signing in.
      path: `/annotate-job/${s.jobTokens[0]}`,
      signedOut: true,
      waitFor: text(d.human_alignment.task_name),
    },
    {
      file: "human-alignment-evaluation-run",
      path: `${task}/evaluator-runs/${s.evaluatorRunId}`,
      waitFor: text(d.human_alignment.task_name),
    },
    {
      file: "human-alignment-annotators",
      path: "/human-alignment?tab=annotators",
      waitFor: text(d.human_alignment.annotators[1]),
    },

    // simulations
    {
      file: "simulations-personas",
      path: "/personas",
      waitFor: text(d.personas[0].name),
    },
    {
      file: "simulations-persona-edit",
      path: "/personas",
      action: async (page) => {
        await page
          .getByText(d.personas[0].name, { exact: true })
          .first()
          .click();
      },
      waitFor: heading("Edit persona"),
    },
    {
      file: "simulations-scenarios",
      path: "/scenarios",
      waitFor: text(d.scenarios[0].name),
    },
    {
      file: "simulations-scenario-edit",
      path: "/scenarios",
      action: async (page) => {
        await page
          .getByText(d.scenarios[0].name, { exact: true })
          .first()
          .click();
      },
      waitFor: heading("Edit scenario"),
    },
    {
      file: "simulations-evaluators",
      path: "/simulation-evaluators",
      waitFor: text(d.evaluators[0].name),
    },
    {
      file: "simulations-config",
      path: `/simulations/${s.simulationId}?tab=config`,
      waitFor: text(d.personas[1].name),
    },
    {
      file: "simulations-text-run",
      path: `/simulations/${s.simulationId}/runs/${s.textRunId}`,
      // The judge's reasoning shows on hover, so the picture shows one open.
      action: async (page) => {
        await page.getByText(d.personas[0].name).first().waitFor();
        // The conversation that failed, and its circle in the last column.
        const failed = page.locator("tr", { hasText: "Fail" }).first();
        await failed.locator("svg").last().hover();
        await page.waitForTimeout(900);
      },
      keepPointer: true,
      waitFor: text(d.personas[0].name),
    },
    {
      file: "simulations-transcript",
      path: `/simulations/${s.simulationId}/runs/${s.textRunId}`,
      action: async (page) => {
        await page.getByLabel("View transcript").first().click();
      },
      waitFor: (page) => dialog(page).getByText("Agent").first(),
    },
    {
      file: "simulations-voice-run",
      path: `/simulations/${s.simulationId}/runs/${s.voiceRunId}`,
      waitFor: text(d.personas[0].name),
    },
    {
      file: "simulations-voice-transcript",
      path: `/simulations/${s.simulationId}/runs/${s.voiceRunId}`,
      action: async (page) => {
        await page.getByLabel("View transcript").first().click();
      },
      waitFor: (page) => dialog(page).getByText("Hear the full conversation").first(),
    },
    {
      file: "simulations-voice-latency",
      path: `/simulations/${s.simulationId}/runs/${s.voiceRunId}`,
      action: click("Latency"),
      waitFor: text("stt/ttft"),
    },

    // stt
    {
      file: "stt-datasets",
      path: "/stt?tab=datasets",
      waitFor: text(d.stt_dataset.name),
    },
    {
      file: "stt-new-evaluation",
      path: "/stt/new",
      waitFor: (page) => page.getByRole("button", { name: "Evaluate" }).first(),
    },
    {
      file: "stt-results",
      path: `/stt/${s.sttTaskId}?tab=leaderboard`,
      waitFor: text("Sarvam"),
    },

    // tts
    {
      file: "tts-datasets",
      path: "/tts?tab=datasets",
      waitFor: text(d.tts_dataset.name),
    },
    {
      file: "tts-new-evaluation",
      path: "/tts/new",
      waitFor: (page) => page.getByRole("button", { name: "Evaluate" }).first(),
    },
    {
      file: "tts-results",
      path: `/tts/${s.ttsTaskId}?tab=leaderboard`,
      waitFor: text("Sarvam"),
    },

    // workspace-settings
    {
      file: "workspace-settings-members",
      path: "/workspace/members",
      waitFor: button("Remove"),
    },
    {
      // A workspace Arjun owns, so Priya's own row shows Leave.
      file: "workspace-settings-members-leave",
      path: "/workspace/members",
      action: async (page) => {
        await page.goto(`/${s.memberWorkspaceId}/workspace/members`);
      },
      waitFor: button("Leave"),
    },
    {
      file: "workspace-settings-invite-email",
      path: "/workspace/members",
      action: async (page) => {
        await click("Invite")(page);
        await page.getByLabel("Email address").fill("meena@example.org");
      },
      waitFor: heading("Add team members"),
    },
    {
      file: "workspace-settings-invite-link",
      path: "/workspace/members",
      action: async (page) => {
        await click("Invite")(page);
        await click("Invite with a link")(page);
        await click("Create an invite link")(page);
      },
      waitFor: (page) => page.getByText("/invite/").first(),
    },
    {
      file: "workspace-settings-remove",
      path: "/workspace/members",
      action: click("Remove"),
      waitFor: heading("Remove member"),
    },
    {
      file: "workspace-settings-create-workspace",
      path: "/workspace/members",
      action: async (page) => {
        await openSwitcher(page);
        await click("Create workspace")(page);
        await page
          .getByPlaceholder("e.g. Acme Health")
          .fill("Science tutor team");
      },
      waitFor: (page) => page.getByPlaceholder("e.g. Acme Health"),
    },
    {
      file: "workspace-settings-switcher",
      path: "/workspace/members",
      action: openSwitcher,
      waitFor: text("English tutor team"),
    },
    {
      file: "workspace-settings-general",
      path: "/workspace/settings",
      waitFor: (page) => page.locator("#workspace-name"),
    },
    {
      file: "workspace-settings-api-keys",
      path: "/workspace/api-keys",
      waitFor: text("Create key"),
    },
    {
      file: "workspace-settings-byok",
      path: "/workspace/byok",
      waitFor: text("Bring your own keys (BYOK)"),
    },
    {
      file: "workspace-settings-menu",
      path: "/workspace/members",
      action: openSwitcher,
      waitFor: (page) => page.getByRole("link", { name: "API keys" }).first(),
    },
    {
      file: "profile-menu-api-keys",
      path: "/agents",
      action: click("Open profile menu"),
      waitFor: (page) => page.getByRole("link", { name: "API keys" }).first(),
    },

    // Shots below change data or fake answers, so they come after the ones
    // above that show the same pages untouched.

    // get-started
    {
      file: "get-started-sign-in",
      path: "/login",
      signedOut: true,
      waitFor: heading("Welcome back"),
    },
    {
      file: "get-started-forgot-password",
      path: "/forgot-password",
      signedOut: true,
      action: (page) =>
        page.getByPlaceholder("Enter your email").fill("priya@example.org"),
      waitFor: heading("Forgot password"),
    },
    {
      file: "get-started-reset-password",
      path: "/learn",
      signedOut: true,
      action: async (page) => {
        // The page checks the emailed link first; answer that the link is good.
        await page.route("**/auth/check-reset-link", (r) =>
          r.fulfill({ json: {} }),
        );
        await page.goto("/reset-password?token=docs-example");
      },
      waitFor: (page) => page.getByPlaceholder("Create a strong password"),
    },
    {
      file: "get-started-invite",
      path: "/agents",
      action: async (page) => {
        const { token } = await call<{ token: string }>(
          `/organizations/${s.workspaceId}/invite-link`,
          {},
        );
        await page.goto(`/invite/${token}`);
      },
      waitFor: button("Join"),
    },

    // agents
    {
      file: "agents-verify-connection",
      path: `/agents/${s.connectionAgentId}?tab=connection`,
      action: click("Re-verify"),
      waitFor: text("Request body preview"),
    },
    {
      file: "agents-run-tests-confirm",
      path: `${agent}?tab=tests`,
      action: async (page) => {
        const boxes = page
          .getByRole("button", { name: "Select test" })
          .filter({ visible: true });
        await boxes.nth(0).click();
        await boxes.nth(1).click();
        await click(/^Run \d+ tests?$/)(page);
      },
      waitFor: text("Run the selected tests"),
    },
    {
      file: "agents-evaluations-tab",
      path: `${agent}?tab=runs`,
      waitFor: text("Model comparison 1"),
    },
    {
      file: "agents-run-export",
      path: `${agent}?tab=runs&runId=${s.testRunId}`,
      waitFor: (page) =>
        dialog(page).getByRole("button", { name: "Export results" }),
    },
    {
      file: "agents-run-share",
      path: `${agent}?tab=runs&runId=${s.testRunId}`,
      action: async (page) => {
        await fakeShare(page);
        await dialog(page)
          .getByRole("button", { name: "Share", exact: true })
          .click();
      },
      waitFor: button("Copy link"),
    },
    {
      file: "agents-submit-for-labelling",
      path: `${agent}?tab=runs&runId=${s.testRunId}`,
      action: async (page) => {
        await dialog(page)
          .getByRole("button", { name: "Tests", exact: true })
          .click();
        await dialog(page)
          .getByRole("button", { name: "Select all" })
          .first()
          .click();
        await dialog(page)
          .getByRole("button", { name: "Submit for labelling" })
          .click();
      },
      waitFor: (page) =>
        page.getByRole("heading", {
          name: /^Submit \d+ test results? for labelling$/,
        }),
    },
    {
      file: "agents-compare-dialog",
      path: `${agent}?tab=runs`,
      action: async (page) => {
        await fakeModelCatalog(
          page,
          d.benchmark_models.map((m) => m.model),
        );
        await page.goto(ws(`${agent}?tab=runs&runId=${s.benchmarkId}`));
        // Rerun opens the compare window with the same three models picked.
        await dialog(page).getByRole("button", { name: "Rerun" }).click();
      },
      waitFor: (page) =>
        page.getByRole("button", { name: "Remove model" }).nth(2),
    },
    {
      file: "agents-compare-connected",
      path: `/agents/${s.connectionAgentId}?tab=tests`,
      action: click(/Compare models/),
      waitFor: text("Which provider does your agent use for models?"),
    },
    {
      file: "agents-monitoring-setup",
      path: `/agents/${s.connectionAgentId}?tab=monitoring`,
      action: click(/Send your first trace/),
      waitFor: button("Python"),
    },
    {
      file: "agents-monitoring-scoring",
      path: `${agent}?tab=monitoring`,
      action: async (page) => {
        const chip = button(/^Continuous monitoring (on|off)$/)(page);
        await expect(chip).toBeEnabled();
        await chip.click();
      },
      waitFor: (page) =>
        page.getByText(/^Turn (on|off) continuous monitoring$/).first(),
    },
    {
      file: "agents-traces-to-tests",
      path: `${agent}?tab=monitoring`,
      action: async (page) => {
        await page.getByLabel("Select trace").nth(0).click();
        await page.getByLabel("Select trace").nth(1).click();
      },
      waitFor: button(/^Add to tests \(\d+\)$/),
    },
    {
      // Ticked, not added.
      file: "agents-evaluators-add",
      path: `${agent}?tab=evaluators`,
      action: async (page) => {
        await click("Add evaluators")(page);
        await dialog(page).getByLabel(/^Select /).first().click();
      },
      waitFor: (page) => dialog(page).getByText(/^1 evaluator selected$|Add \(1\)|Add 1/).first(),
    },
    {
      // Ticked, not removed.
      file: "agents-evaluators-remove",
      path: `${agent}?tab=evaluators`,
      action: async (page) => {
        await page.getByLabel(`Select ${d.evaluators[1].reply_name}`).first().click();
        await markOnly(page, button(/^Remove selected/)(page), false);
      },
      waitFor: button(/^Remove selected/),
    },
    {
      file: "agents-chat-messages-per-day",
      path: `${agent}?tab=settings`,
      action: async (page) => {
        const box = page.getByTestId("messages-per-day-box");
        await box.scrollIntoViewIfNeeded();
        await markOnly(page, box, false);
      },
      waitFor: (page) => page.getByTestId("messages-per-day-box"),
    },
    {
      // Shared once and made private again, so the header offers Share chat
      // link and Preview opens the chat page.
      file: "agents-chat-link-share",
      path: `${agent}?tab=agent`,
      action: async (page) => {
        const visibility = `/agents/${s.agentId}/chat-link/visibility`;
        await call(visibility, { is_public: true }, "PATCH");
        await call(visibility, { is_public: false }, "PATCH");
        await page.reload();
        const preview = page.getByRole("link", { name: "Preview" });
        await markOnly(page, preview.locator(".."), false);
      },
      waitFor: button("Share chat link"),
    },
    {
      // Shared again, so the chat page opens without signing in.
      file: "agents-chat-page",
      path: "/learn",
      signedOut: true,
      action: async (page) => {
        const { share_token } = await call<{ share_token: string }>(
          `/agents/${s.agentId}/chat-link/visibility`,
          { is_public: true },
          "PATCH",
        );
        const t = d.tests[0];
        // The test backend answers with a stock line; show the example's reply.
        await page.route("**/public/agent-chat/*/messages", async (r) => {
          const res = await r.fetch();
          await r.fulfill({ response: res, json: { ...(await res.json()), reply: t.demo.reply } });
        });
        await page.goto(`/public/chat/${share_token}`);
        await page.getByPlaceholder("Type a message").fill(t.user_message);
        await page.getByRole("button", { name: "Send" }).click();
      },
      waitFor: (page) => page.getByRole("button", { name: "Good reply" }).last(),
    },

    // evaluators
    {
      file: "evaluators-review-type-binary",
      path: "/agent-evaluators",
      action: async (page) => {
        await openAddEvaluator(page);
        await page
          .getByPlaceholder("e.g. Gives the correct vaccination schedule")
          .fill(d.evaluators[0].reply_name);
      },
      waitFor: (page) => page.getByText(/^Set the labels shown for Yes\/No across the task/).first(),
    },
    {
      file: "evaluators-review-type-rating",
      path: "/agent-evaluators",
      action: async (page) => {
        await openAddEvaluator(page);
        await page
          .getByPlaceholder("e.g. Gives the correct vaccination schedule")
          .fill(d.evaluators[1].reply_name);
        await page.getByRole("button", { name: /^rating$/i }).click();
      },
      waitFor: button("Add row"),
    },
    {
      file: "evaluators-judge-model",
      path: "/agent-evaluators",
      action: async (page) => {
        await fakeModelCatalog(
          page,
          d.benchmark_models.map((m) => m.model),
        );
        await openAddEvaluator(page);
        await page.locator("label:has-text('Judge model') + button").click();
      },
      waitFor: (page) => page.getByPlaceholder("Search LLM"),
    },
    {
      file: "evaluators-judge-prompt",
      path: "/agent-evaluators",
      action: async (page) => {
        await openAddEvaluator(page);
        await page
          .getByPlaceholder(/Use \{\{variable\}\} to mark values/)
          .fill(
            `${d.evaluators[0].reply_prompt} Judge it against this goal: {{criteria}}`,
          );
        await page
          .getByPlaceholder(
            "Short description explaining the purpose of the variable",
          )
          .scrollIntoViewIfNeeded();
      },
      waitFor: (page) =>
        page.getByPlaceholder(
          "Short description explaining the purpose of the variable",
        ),
    },
    {
      file: "evaluators-required-field",
      path: "/agent-evaluators",
      action: async (page) => {
        await openAddEvaluator(page);
        // The form fills in a name, so clear it to show the message.
        await page
          .getByPlaceholder("e.g. Gives the correct vaccination schedule")
          .fill("");
        await page
          .getByPlaceholder(/Use \{\{variable\}\} to mark values/)
          .fill("");
        await dialog(page)
          .getByRole("button", { name: "Create evaluator", exact: true })
          .click();
      },
      waitFor: text("Name is required"),
    },
    {
      file: "evaluators-edit",
      path: ev,
      action: async (page) => {
        await page.getByLabel("Edit name and description").click();
      },
      waitFor: heading("Edit evaluator"),
    },
    {
      file: "evaluators-new-version",
      path: ev,
      action: click("Edit"),
      waitFor: (page) =>
        page.getByRole("checkbox", {
          name: /Mark the new version as the live version/,
        }),
    },
    {
      file: "evaluators-mark-current",
      path: ev,
      action: (page) => page.getByLabel("Mark as current").first().hover(),
      waitFor: text("Mark as current"),
    },
    {
      file: "evaluators-delete-version",
      path: ev,
      action: (page) => page.getByLabel("Delete v1").click(),
      waitFor: heading("Delete version"),
    },
    {
      file: "evaluators-duplicate",
      path: ev,
      action: click("Duplicate"),
      waitFor: heading("Add evaluator"),
    },
    {
      file: "evaluators-delete",
      path: ev,
      action: (page) => page.getByLabel("Delete evaluator").click(),
      waitFor: heading("Delete evaluator"),
    },

    // human-alignment
    {
      file: "human-alignment-create-task",
      path: "/human-alignment?tab=tasks",
      action: async (page) => {
        await click("Create new labelling task")(page);
        await page
          .getByPlaceholder("e.g. Maternal health helpline, June calls")
          .fill(d.human_alignment.task_name);
      },
      waitFor: heading("Create labelling task"),
    },
    {
      file: "human-alignment-add-item",
      path: `${task}?tab=items`,
      action: async (page) => {
        const t = d.tests[1];
        await click("Add item")(page);
        await page.getByPlaceholder("Your item name").fill(t.name);
        await page
          .getByPlaceholder("Mother asks when her baby's next vaccine is due")
          .fill(t.criteria!);
        // A reply item opens on one empty exchange, ending on the reply.
        await page
          .getByPlaceholder(/Enter user message/)
          .first()
          .fill(t.user_message);
        await page
          .getByPlaceholder(/Enter agent message/)
          .first()
          .fill(t.demo.reply);
      },
      waitFor: (page) => page.getByPlaceholder("Your item name"),
    },
    {
      file: "human-alignment-add-item-files",
      path: `${task}?tab=items`,
      action: async (page) => {
        const msgs = page.locator("textarea[data-msg-id]");
        // A message that has a file loses its paperclip, so count from the
        // messages that still have one.
        const attach = async (file: string, newest: boolean, shows: Locator) => {
          const inputs = page.getByTestId("attach-file-input");
          await (newest ? inputs.last() : inputs.first())
            .setInputFiles(path.join(__dirname, "media", file));
          await shows.waitFor();
        };
        await click("Add item")(page);
        await page.getByPlaceholder("Your item name").fill("Fractions: homework image");
        await page
          .getByPlaceholder("Mother asks when her baby's next vaccine is due")
          .fill("The student sends a photo of their homework and a voice note");
        // A reply item opens on one empty exchange: user, then agent.
        await attach("homework.jpg", false, page.getByAltText("Image sent in the chat").first());
        await msgs.nth(0).fill("I got this one wrong. Can you check?");
        await msgs.nth(1).fill("Both fractions need the same bottom number first. What number can 4 and 8 both go into?");
        await addMessage(page, "User message");
        await attach("question.mp3", true, page.getByRole("button", { name: "Play the voice note" }).first());
        await msgs.nth(2).fill("Is it 8?");
        await addMessage(page, "Agent message");
        await msgs.nth(3).fill("Yes! So 3/4 becomes 6/8. Now add 1/8.");
        await page.getByAltText("Image sent in the chat").first().scrollIntoViewIfNeeded();
      },
      waitFor: (page) => page.getByAltText("Image sent in the chat").first(),
    },
    {
      file: "human-alignment-bulk-upload",
      path: `${task}?tab=items`,
      action: click("Bulk upload"),
      waitFor: heading("Bulk upload items"),
    },
    {
      // Not uploaded: one of the two files is still missing.
      file: "human-alignment-bulk-upload-files",
      path: `${task}?tab=items`,
      action: async (page) => {
        await click("Bulk upload")(page);
        await dialog(page)
          .locator('input[type="file"][accept=".csv,text/csv"]')
          .setInputFiles(path.join(__dirname, "media", "tutor-items.csv"));
        await page
          .getByTestId("item-files-input")
          .setInputFiles(path.join(__dirname, "media", "homework.jpg"));
      },
      waitFor: (page) => page.getByText("Still missing: question.mp3"),
    },
    {
      file: "human-alignment-disagreements",
      path: `${task}/evaluator-runs/${s.evaluatorRunId}`,
      action: async (page) => {
        await click(/^Items/)(page);
        await click(/Show disagreements only/)(page);
        // Hidden so the arrow has room beside the filter it marks.
        await page.getByRole("button", { name: /Add filter/ }).first().evaluate((el) => {
          (el as HTMLElement).style.visibility = "hidden";
        });
        // The button changes its words once on; mark whatever it now says.
        await markOnly(page, page.getByRole("button", { name: /disagreements/i }).first(), false);
      },
      waitFor: (page) => page.getByRole("button", { name: /disagreements/i }).first(),
    },
    {
      file: "human-alignment-assign-annotators",
      path: `${task}?tab=items`,
      action: async (page) => {
        await page.getByLabel("Select all").first().check();
        await click("Label selected")(page);
      },
      waitFor: heading("Assign annotators"),
    },
    {
      file: "human-alignment-run-evaluators",
      path: `${task}?tab=items`,
      action: async (page) => {
        await page.getByLabel("Select all").first().check();
        await click("Evaluate selected")(page);
      },
      waitFor: heading("Run evaluators"),
    },
    {
      file: "human-alignment-agreement-trend",
      path: `${ev}?tab=agreement`,
      waitFor: (page) => page.getByTestId("trend-dot").nth(1),
    },
    {
      file: "human-alignment-update-answer",
      path: `/annotate-job/${s.jobTokens[0]}`,
      signedOut: true,
      waitFor: button("Update"),
    },
    {
      // Last in this group: it adds a new labelling job.
      file: "human-alignment-label-item",
      path: `/annotate-job/${s.jobTokens[0]}`,
      signedOut: true,
      action: async (page) => {
        const { jobs } = await call<{ jobs: { public_token: string }[] }>(
          `/annotation-tasks/${s.taskId}/jobs`,
          { annotator_ids: [s.annotatorIds[0]], select_all: true },
        );
        await page.goto(`/annotate-job/${jobs[0].public_token}`);
      },
      waitFor: button("Submit & Next"),
    },

    // simulations
    {
      file: "simulations-create-evaluator",
      path: "/simulation-evaluators",
      action: click("Create evaluator"),
      waitFor: heading("Add evaluator"),
    },
    {
      file: "simulations-add-simulation",
      path: "/simulations",
      action: async (page) => {
        await click("Add simulation")(page);
        await page
          .getByPlaceholder("Enter simulation name")
          .fill(d.simulation.name);
      },
      waitFor: heading("Create your simulation"),
    },
    {
      file: "simulations-launch-menu",
      path: `/simulations/${s.simulationId}?tab=config`,
      action: click("Launch"),
      waitFor: button("Voice Simulation"),
    },
    {
      file: "simulations-runs-tab",
      path: `/simulations/${s.simulationId}?tab=runs`,
      waitFor: text("2 runs"),
    },
    {
      file: "simulations-run-share",
      path: `/simulations/${s.simulationId}/runs/${s.textRunId}`,
      action: async (page) => {
        await fakeShare(page);
        await click("Share")(page);
      },
      waitFor: button("Copy link"),
    },
    {
      // Last in this group: it adds a simulation. This one has only a name,
      // so the window lists every evaluator in the library.
      file: "simulations-add-evaluators",
      path: "/simulations",
      action: async (page) => {
        const { uuid } = await call<{ uuid: string }>("/simulations", {
          name: `${d.simulation.name} (draft)`,
        });
        await page.goto(ws(`/simulations/${uuid}?tab=config`));
        await click("Add evaluators")(page);
      },
      waitFor: heading("Add evaluators"),
    },
    {
      // The Config tab of a new simulation, with a pink box and arrow on
      // Add evaluators, drawn the way the docs' other marked pictures are.
      file: "simulations-select-evaluators",
      path: "/simulations",
      action: async (page) => {
        const { uuid } = await call<{ uuid: string }>("/simulations", {
          name: `${d.simulation.name} (new)`,
        });
        await page.goto(ws(`/simulations/${uuid}?tab=config`));
        const target = page.getByRole("button", { name: "Add evaluators" }).first();
        await target.waitFor();
        await target.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const pink = "#ec4899";
          const box = document.createElement("div");
          Object.assign(box.style, {
            position: "fixed",
            left: `${r.left - 6}px`,
            top: `${r.top - 6}px`,
            width: `${r.width + 12}px`,
            height: `${r.height + 12}px`,
            border: `3px solid ${pink}`,
            borderRadius: "10px",
            zIndex: "2147483647",
            pointerEvents: "none",
          });
          const arrow = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          arrow.setAttribute("width", "90");
          arrow.setAttribute("height", "24");
          arrow.innerHTML = `<line x1="2" y1="12" x2="76" y2="12" stroke="${pink}" stroke-width="4" stroke-linecap="round"/><polygon points="88,12 72,3 72,21" fill="${pink}"/>`;
          Object.assign(arrow.style, {
            position: "fixed",
            left: `${r.left - 112}px`,
            top: `${r.top + r.height / 2 - 12}px`,
            zIndex: "2147483647",
            pointerEvents: "none",
          });
          document.body.append(box, arrow);
        });
      },
      waitFor: button("Add evaluators"),
      clip: { x: 285, y: 355, width: 1130, height: 310 },
    },

    // stt and tts
    ...(["stt", "tts"] as const).flatMap((p): Shot[] => {
      const taskId = p === "stt" ? s.sttTaskId : s.ttsTaskId;
      const datasetId = p === "stt" ? s.sttDatasetId : s.ttsDatasetId;
      const {
        name: datasetName,
        rows,
        language: lang,
      } = p === "stt" ? d.stt_dataset : d.tts_dataset;
      return [
        {
          file: `${p}-start`,
          path: `/${p}`,
          waitFor: button("New evaluation"),
        },
        {
          file: `${p}-models`,
          path: `/${p}/new?dataset=${datasetId}`,
          action: async (page) => {
            // Show the workspace as using its own keys with only Sarvam's saved,
            // so the other providers say a key is needed.
            await page.route("**/org-limits/me", (r) =>
              r.fulfill({ json: { uses_own_provider_keys: true } }),
            );
            await page.route(/\/providers(\?.*)?$/, (r) =>
              r.fulfill({ json: { providers: ["sarvam"] } }),
            );
            await page.reload();
            await page.locator("select").first().selectOption(lang);
          },
          waitFor: (page) => page.getByText("API key needed").first(),
        },
        {
          file: `${p}-evaluators-tab`,
          path: `/${p}/new`,
          action: click("Evaluators"),
          waitFor: button("Add evaluators"),
        },
        {
          file: `${p}-running`,
          path: `/${p}/${taskId}`,
          action: async (page) => {
            // The test backend finishes at once; show the run as still going.
            await page.route(
              new RegExp(`/${p}/evaluate/${taskId}(\\?.*)?$`),
              async (r) => {
                const res = await r.fetch();
                await r.fulfill({
                  response: res,
                  json: {
                    ...(await res.json()),
                    status: "in_progress",
                    leaderboard_summary: null,
                  },
                });
              },
            );
            await page.reload();
          },
          waitFor: text("Running"),
        },
        {
          file: `${p}-share`,
          path: `/${p}/${taskId}?tab=leaderboard`,
          action: async (page) => {
            await fakeShare(page);
            await click("Share")(page);
          },
          waitFor: button("Copy link"),
        },
        {
          file: `${p}-dataset-create`,
          path: `/${p}/new`,
          action: async (page) => {
            await page
              .getByPlaceholder(
                p === "stt"
                  ? "e.g. English customer calls"
                  : "e.g. English TTS test set",
              )
              .fill(datasetName);
            await page
              .getByPlaceholder(
                p === "stt"
                  ? "Enter reference transcription"
                  : "Enter text to synthesize",
              )
              .first()
              .fill(rows[0]);
          },
          waitFor: text(p === "stt" ? "Upload ZIP" : "Upload CSV"),
        },
        {
          file: `${p}-dataset-edit`,
          path: `/datasets/${datasetId}`,
          waitFor: heading(datasetName),
        },
        {
          file: `${p}-dataset-delete`,
          path: `/${p}?tab=datasets`,
          action: (page) => page.getByLabel(`Delete ${datasetName}`).click(),
          waitFor: heading("Delete dataset"),
        },
      ];
    }),
  ];
}
