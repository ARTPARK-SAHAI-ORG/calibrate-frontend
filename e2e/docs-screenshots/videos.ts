import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import type { Demo, Seeded } from "./seed";

/** What a video script uses to drive the page while it is recorded. */
export type Recorder = {
  page: Page;
  /** The address of a page in the example's workspace. */
  ws: (path: string) => string;
  /** Open a page; "/..." opens it in the example's workspace. */
  go: (path: string) => Promise<void>;
  /** Show a caption at the top, then wait. */
  say: (text: string, ms?: number) => Promise<void>;
  /** Move the pointer onto something without clicking it. */
  point: (target: Locator) => Promise<void>;
  click: (target: Locator, ms?: number) => Promise<void>;
  /** Click a box, clear it and type into it, one key at a time. */
  type: (target: Locator, text: string, ms?: number) => Promise<void>;
  wait: (ms: number) => Promise<void>;
  /** Save a docs picture of the page as it is, without the caption or pointer. */
  shot: (file: string) => Promise<void>;
};

export type Video = {
  /** The MP4's name without ".mp4". */
  file: string;
  /** The docs page it belongs on, such as "llm-evaluation/tests". */
  page: string;
  /** The section heading it belongs under, or null for the page's own video. */
  section: string | null;
  title: string;
  run: (r: Recorder) => Promise<void>;
  /** Pages to open once before recording, so none is still building. */
  warm?: string[];
  /** A video that makes what this one shows; DOCS_VIDEOS_ONLY records it too. */
  needs?: string;
  signedOut?: boolean;
  /** Record at phone size. */
  phone?: boolean;
  /** Show the labelling job's first-visit intro. */
  showIntro?: boolean;
};

type Call = <T>(path: string, body?: unknown, method?: string) => Promise<T>;

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();
/** The topmost dialog on the page. */
const dialog = (page: Page) => page.locator(".fixed.inset-0.z-50").last();
const sidebar = (page: Page, name: string, nth = 0) =>
  page.getByRole("complementary").getByRole("link", { name, exact: true }).nth(nth);

/** The model list comes from OpenRouter, which the test backend has no key
 * for; answer with the example's models. */
async function fakeModelCatalog(page: Page, models: string[]) {
  await page.route("**/openrouter/providers", (r) => r.fulfill({ json: { providers: "all" } }));
  await page.route("https://openrouter.ai/api/v1/models", (r) =>
    r.fulfill({ json: { data: models.map((id) => ({ id, name: id })) } }),
  );
}

/** Close the topmost window with its own Cancel or close button. */
async function close(r: Recorder) {
  const g = r.page;
  const btn = g.getByRole("button", { name: /^(Cancel|Close\b.*)$/ }).filter({ visible: true });
  if (await btn.count()) await r.click(btn.last(), 700);
  else {
    await g.keyboard.press("Escape");
    await r.wait(400);
    // Some windows have only an unlabelled X in their header.
    const top = dialog(g);
    if (await top.isVisible()) await r.click(top.locator("button").filter({ hasText: /^\s*$/ }).first(), 300);
  }
  await r.wait(500);
}

/** Drag one element onto another. Playwright moves the pointer itself. */
async function drag(r: Recorder, from: Locator, to: Locator) {
  await r.point(from);
  await from.dragTo(to, { steps: 25 });
  await r.wait(1200);
}

const MEDIA = path.join(__dirname, "media");

/**
 * Send one message on the chat page and wait for the reply's thumbs. The test
 * backend answers most chat messages with a stock line, so `reply`, when
 * given, is shown in its place. The Quickstart's messages get their own reply.
 */
async function chatOnce(r: Recorder, message: string, reply?: string) {
  const g = r.page;
  if (reply) {
    await g.route("**/public/agent-chat/*/messages", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), reply } });
    });
  }
  await r.type(g.getByPlaceholder("Type a message"), message);
  await r.say("Click Send, or press Enter", 1000);
  await r.click(button(g, "Send"), 500);
  await g.getByRole("button", { name: "Good reply" }).last().waitFor({ timeout: 30_000 });
  await r.wait(1500);
}

export function videos(d: Demo, s: Seeded, call: Call): Video[] {
  const agent = `/agents/${s.agentId}`;
  const connected = `/agents/${s.connectionAgentId}`;
  const failed = d.tests.find((t) => !t.demo.passed)!;
  const ev = `/evaluators/${s.evaluatorIds[0]}`;
  const task = `/human-alignment/tasks/${s.taskId}`;
  const ha = d.human_alignment;
  /** A new labelling job for Meena with every item of the task, none labelled yet. */
  const freshJob = async () => {
    const { jobs } = await call<{ jobs: { public_token: string }[] }>(`/annotation-tasks/${s.taskId}/jobs`, {
      annotator_ids: [s.annotatorIds[0]],
      select_all: true,
    });
    return `/annotate-job/${jobs[0].public_token}`;
  };
  /** Open the create evaluator form for a reply evaluator. */
  const openCreateEvaluator = async (r: Recorder) => {
    const g = r.page;
    await r.click(button(g, "Create evaluator"), 1200);
    await r.say("Pick Conversation, then A single reply, and click Continue", 1500);
    await r.click(g.getByRole("button", { name: /^Conversation/ }).first(), 500);
    await r.click(g.getByRole("button", { name: /^A single reply/ }), 500);
    await r.click(button(g, "Continue"), 2500);
  };
  /** Open the tutor from the agents list, then one of its tabs. */
  const openAgent = async (r: Recorder, tab?: string) => {
    await r.go("/agents");
    await r.say(`In the sidebar, click Agents, then click ${d.agent.name}`, 1800);
    await r.click(r.page.getByRole("link", { name: d.agent.name, exact: true }), 1500);
    if (tab) {
      await r.say(`Click the ${tab} tab`, 1000);
      await r.click(button(r.page, tab), 1500);
    }
  };

  return [
    // agents
    {
      file: "app-agents-overview",
      page: "add-agent/overview",
      section: null,
      title: "Agents overview",
      warm: ["/agents", `${agent}?tab=agent`, `${agent}?tab=settings`],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Click Agents in the sidebar. The list shows every agent in your workspace", 3000);
        await r.point(g.getByText("Type", { exact: true }).first());
        await r.say("The Type column says how each agent was set up: Agent means built in Calibrate, Connection means Calibrate calls your own agent", 4000);
        await r.say("To create an agent, click New agent", 1200);
        await r.click(button(g, "New agent"));
        await r.type(g.getByPlaceholder("Enter agent name"), "Science homework tutor");
        await r.say("Pick Build your agent in Calibrate, or Connect your existing agent if it runs somewhere else", 2200);
        await r.click(g.locator('[data-agent-kind="agent"]'), 1200);
        await r.click(button(g, "Next"), 1200);
        await r.say("Say what the agent does: Conversation, or Basic for one input and one output. Then click Create", 3500);
        await r.click(button(g, "Back"), 500);
        await close(r);
        await r.say("Open an agent to see its tabs", 1200);
        await r.click(g.getByRole("link", { name: d.agent.name, exact: true }), 1800);
        for (const [tab, text] of [
          ["Agent", "Agent: the system prompt and the models"],
          ["Tools", "Tools: the tools the agent can call"],
          ["Knowledge base", "Knowledge base: information the agent reads with its system prompt"],
          ["Tests", "Tests: the tests for this agent"],
          ["Evaluations", "Evaluations: past test runs and model comparisons"],
          ["Evaluators", "Evaluators: the evaluators that score this agent's replies"],
          ["Monitoring", "Monitoring: what your agent does in production"],
          ["Settings", "Settings: who speaks first, the turn limit and the chat link"],
        ]) {
          await r.click(button(g, tab), 300);
          await r.say(text, 2000);
        }
        await r.point(button(g, "Save"));
        await r.say("Click Save at the top right to keep your changes", 2200);
        await r.say("To copy the agent, click Duplicate", 1200);
        await r.click(button(g, "Duplicate"), 1000);
        await r.say("Change the name, keep or switch what the agent does, then click Duplicate. The copy has the tools and evaluators, but no tests", 4500);
        await close(r);
      },
    },
    {
      file: "app-agents-tests",
      page: "llm-evaluation/tests",
      section: null,
      title: "Create unit tests",
      warm: [`${agent}?tab=tests`],
      run: async (r) => {
        const g = r.page;
        const t = d.tests[0];
        await openAgent(r, "Tests");
        await r.say("The Tests tab lists every test linked to the agent", 2200);
        await r.point(g.getByRole("textbox", { name: "Search tests" }));
        await r.say("Search tests by name, or use the Type filter to show one kind of test", 2400);
        await r.say("Each row has Run, Duplicate and Delete", 2000);
        await r.say("To write a test, click Create test", 1200);
        await r.click(button(g, "Create test"));
        await r.say("Pick Does the agent give the right reply? and click Next", 1800);
        await r.click(g.locator('[data-tour="test-type-options-list"] [data-test-type="next-reply"]'), 600);
        await r.click(g.locator('[data-tour="test-type-next"]'), 1500);
        await r.say("The form opens with a sample test. Replace it with your own", 2200);
        await r.type(g.getByPlaceholder(/Your .* name/i).first(), "Fractions: asks for the next step again");
        await r.say("Delete the sample messages with the bin next to each one", 1500);
        await r.click(g.getByLabel("Remove message").first(), 700);
        await r.click(g.getByLabel("Remove message").first(), 700);
        await r.type(g.getByPlaceholder(/Enter user message/).first(), t.user_message);
        await r.say("Under Evaluators, write what a good reply does in the Correctness card", 1800);
        await r.type(g.getByPlaceholder("Criteria that the agent's response should satisfy"), t.criteria!);
        await r.point(button(g, "Create"));
        await r.say("Click Add evaluator to add another evaluator, then click Create", 2600);
        await close(r);
        await r.say("To check a tool call instead, pick Does the agent use the right tool?", 1500);
        await r.click(button(g, "Create test"));
        await r.click(g.locator('[data-tour="test-type-options-list"] [data-test-type="tool-invocation"]'), 600);
        await r.click(g.locator('[data-tour="test-type-next"]'), 1500);
        const tool = d.tests.find((x) => x.kind === "tool_call")!;
        await r.type(g.getByPlaceholder(/Enter user message/).first(), tool.user_message);
        await r.say("Next to Tools to test, click Add tool and pick save_progress", 1500);
        await r.click(button(g, "Add tool"), 800);
        await r.click(g.getByText(tool.expected_tool_call!.name, { exact: true }).last(), 1000);
        for (const [name, value] of Object.entries(tool.expected_tool_call!.arguments)) {
          const param = g.locator("div.rounded-xl.p-4").filter({ has: g.getByText(name, { exact: true }) }).last();
          if (typeof value === "boolean") await param.locator("select").last().selectOption(String(value));
          else await r.type(param.getByPlaceholder("Expected value"), String(value));
        }
        await r.say("Fill in the values the agent should send, then click Create", 2600);
        await close(r);
        await r.say("To add many tests from a CSV file, click Bulk upload", 1500);
        await r.click(button(g, "Bulk upload"), 1500);
        await r.say("Pick the kind of test, download the sample CSV, fill it in and drop it on the upload box", 3500);
        await close(r);
      },
    },
    {
      file: "app-agents-tests-run-unit-tests",
      page: "llm-evaluation/tests",
      section: "Run unit tests",
      title: "Run unit tests",
      warm: [`${agent}?tab=tests`, `${agent}?tab=runs&runId=${s.testRunId}`],
      run: async (r) => {
        const g = r.page;
        await openAgent(r, "Tests");
        await r.say("Click Run all tests. To run only some, tick them first", 1800);
        await r.click(button(g, "Run all tests"), 1200);
        await r.say("Click Start the run to confirm", 1200);
        await r.click(button(g, "Start the run"), 1500);
        await r.say("The results window opens. Each test goes from Queued to Running to Passed or Failed", 4000);
        await r.click(dialog(g).getByRole("button", { name: "Results", exact: true }), 1000);
        await r.say("The Results tab shows the pass rate and the score for each evaluator", 2800);
        await r.click(dialog(g).getByRole("button", { name: "Tests", exact: true }), 1200);
        await r.say("On the Tests tab, failed tests come first. Click one to see why it failed", 2200);
        await r.click(dialog(g).getByText(failed.name, { exact: true }).first(), 1500);
        await r.click(dialog(g).getByRole("button", { name: "See reasoning" }).first(), 1500);
        await r.say("The evaluator failed it because the tutor did not comfort the upset student first", 3500);
        await r.point(dialog(g).getByRole("button", { name: /Rename/ }).first());
        await r.say("Click the pencil to rename the run", 1800);
        await r.point(dialog(g).getByRole("button", { name: "Rerun" }));
        await r.say("After you change the agent, click Rerun to run the same tests again", 2200);
        await r.point(dialog(g).getByRole("button", { name: "Export results" }));
        await r.say("Export results downloads a CSV with each test's conversation, reply and verdicts", 2400);
        await r.point(dialog(g).getByRole("button", { name: "Share", exact: true }));
        await r.say("Share makes a public link to the results", 2400);
        await r.go(`${agent}?tab=runs`);
        await r.say("Every run is kept on the Evaluations tab. Click a run to open its results", 3000);
      },
    },
    {
      file: "app-agents-compare-models",
      page: "llm-evaluation/compare-models",
      section: null,
      title: "Compare models on your tests",
      warm: [`${agent}?tab=tests`],
      run: async (r) => {
        const g = r.page;
        await fakeModelCatalog(g, d.benchmark_models.map((m) => m.model));
        await openAgent(r, "Tests");
        await r.say("Click Compare models", 1200);
        await r.click(button(g, "Compare models"), 1500);
        for (const [i, m] of d.benchmark_models.entries()) {
          await r.say(i ? `Add ${m.model} the same way` : `Under Select Models, click Select a model and pick ${m.model}`, 1200);
          await r.click(dialog(g).getByText("Select a model", { exact: true }).last(), 600);
          await r.click(g.getByText(m.model, { exact: true }).last(), 900);
        }
        await r.say("Click Run comparison, then Start the comparison", 1500);
        await r.click(button(g, "Run comparison"), 1200);
        await r.click(button(g, "Start the comparison"), 2000);
        await r.say("The results window fills in as each model finishes", 4000);
        await r.click(dialog(g).getByRole("button", { name: "Results", exact: true }), 1500);
        await r.say("The Results tab ranks the models by pass rate, speed and cost", 3500);
        await r.click(dialog(g).getByRole("button", { name: "Model selection", exact: true }), 1500);
        await r.say("Model selection shows quality against cost and speed. Move the sliders to say what matters most", 3500);
        await r.click(dialog(g).getByRole("button", { name: "Tests", exact: true }), 1500);
        await r.say("The Tests tab shows each test's reply and verdict for every model", 3000);
        await r.point(dialog(g).getByRole("button", { name: "Rerun" }));
        await r.say("Click Rerun to open the comparison again with the same models and tests", 3000);
      },
    },
    {
      file: "app-agents-evaluators",
      page: "llm-evaluation/evaluators",
      section: null,
      title: "Choose the evaluators for an agent",
      warm: [`${agent}?tab=evaluators`],
      run: async (r) => {
        const g = r.page;
        await openAgent(r, "Evaluators");
        await r.say("The Evaluators tab lists the evaluators chosen for this agent", 2400);
        await r.click(g.getByRole("button", { name: "View", exact: true }).first(), 1500);
        await r.say("Click View to read how an evaluator judges", 2600);
        await close(r);
        await r.say("Click Add evaluators to pick more from your library", 1500);
        await r.click(button(g, "Add evaluators"), 1200);
        await r.type(dialog(g).getByPlaceholder(/Search evaluators/), "Correct");
        await r.say("Tick each evaluator you want, then click Add", 2200);
        await close(r);
        await r.point(button(g, "Create evaluator"));
        await r.say("Create evaluator makes a new one and adds it to this agent", 2400);
        await r.point(g.getByRole("button", { name: "Duplicate", exact: true }).nth(1));
        await r.say("Duplicate starts a new evaluator from a copy of this one", 2200);
        await r.click(g.getByRole("button", { name: "Remove", exact: true }).first(), 1200);
        await r.say("Remove takes it off this agent. It stays in your library and on other agents", 3000);
        await close(r);
      },
    },
    {
      file: "app-agents-evaluators-configure-for-traces",
      page: "llm-evaluation/evaluators",
      section: "Choose the values an evaluator uses on traces",
      title: "Choose the values an evaluator uses on traces",
      warm: [`${agent}?tab=evaluators`],
      run: async (r) => {
        const g = r.page;
        // An evaluator with a variable, the kind that needs values from each trace.
        const { uuid } = await call<{ uuid: string }>("/evaluators", {
          name: "Meets the goal",
          evaluator_type: "llm",
          data_type: "text",
          output_type: "binary",
          version: { judge_model: "openai/gpt-5.4-mini", system_prompt: "Does the tutor's reply meet this goal: {{criteria}}" },
        });
        await call(`/agents/${s.agentId}/evaluators`, { evaluator_ids: [uuid] });
        await r.go(`${agent}?tab=evaluators`);
        await r.say("Meets the goal has a variable: the goal a reply must meet", 2400);
        await r.say("Click Configure for traces on its row. It is amber while a variable has no value", 2400);
        await r.click(button(g, /Configure/), 1500);
        await r.say("Under Comes from, pick Fixed value", 1500);
        await r.click(dialog(g).getByText("Not set", { exact: true }).first(), 1000);
        await r.click(g.getByText("Fixed value", { exact: true }).last(), 1000);
        await r.type(dialog(g).getByRole("textbox").last(), "The tutor asks the student to try the next step before giving the answer");
        await r.say("The same value is used for every trace. Click Next to see it on a trace, then Save", 3000);
        const next = dialog(g).getByRole("button", { name: "Next", exact: true });
        if (await next.isVisible()) await r.click(next, 1800);
        await r.click(dialog(g).getByRole("button", { name: "Save", exact: true }), 1800);
        await r.say("New traces are now scored with that value", 2400);
      },
    },
    {
      file: "app-agents-monitoring",
      page: "llm-evaluation/monitoring",
      section: null,
      title: "Monitor your agent in production",
      warm: [`${agent}?tab=monitoring`, `${connected}?tab=monitoring`],
      run: async (r) => {
        const g = r.page;
        await r.go(`${connected}?tab=monitoring`);
        await r.say("Before the first trace, the Monitoring tab shows three steps", 2600);
        await r.say("Create an API key, copy the code into your app, then check the trace arrived", 3200);
        await r.go(`${agent}?tab=monitoring`);
        await r.say("Each turn your app sends is a trace: what the user said and what the agent did", 3200);
        await r.click(g.getByRole("link", { name: d.tests[0].user_message }).first(), 1800);
        await r.say("Click a trace to see its input, its output and its scores", 3000);
        await close(r);
        await r.click(button(g, "Conversations"), 1500);
        await r.say("Conversations groups the traces that share a conversation ID", 2600);
        await r.click(button(g, "Traces"), 1200);
        await r.say("Search, filter and sort the traces next to the search box", 2400);
        await r.point(button(g, /^Continuous monitoring (on|off)$/));
        await r.say("Continuous monitoring scores each new trace with the agent's evaluators", 3000);
        await r.point(g.getByRole("heading", { name: "Production quality" }));
        await r.say("Production quality shows the average score for each evaluator", 2600);
        await r.say("To keep a conversation that went wrong as a test, tick it and click Add to tests", 1800);
        await r.click(g.getByLabel("Select trace").nth(1), 600);
        await r.click(button(g, /^Add to tests/), 1500);
        await r.say("Check the name of the test, click Next, pick at least one evaluator, then click Add to tests", 3400);
        await close(r);
        await r.point(button(g, /^Delete selected/));
        await r.say("Delete selected removes the ticked traces", 2000);
      },
    },
    {
      file: "app-agents-monitoring-find-traces",
      page: "llm-evaluation/monitoring",
      section: "Find traces",
      title: "Filter and sort traces",
      warm: [`${agent}?tab=monitoring`],
      run: async (r) => {
        const g = r.page;
        await r.go(`${agent}?tab=monitoring`);
        await r.say("Click the filter button next to the search box", 1500);
        await r.click(button(g, "Filter traces"), 1200);
        await r.say("Pick the kind of output, a conversation, a score, the source or the feedback", 2800);
        await r.click(g.getByRole("group", { name: "Filter traces by output" }).getByRole("button", { name: "Response" }), 900);
        await r.say("Under Scores, click an evaluator and pick the score to show", 1800);
        await r.click(g.getByRole("heading", { name: "Filter traces" }).locator("..").getByRole("button", { name: d.evaluators[0].reply_name, exact: true }), 1500);
        await r.say("Click Apply", 900);
        await r.click(button(g, /^Apply/), 2200);
        await r.say("The list shows only the traces that match", 2400);
        await r.click(button(g, "Filter traces"), 1000);
        await r.click(button(g, "Clear all filters"), 1200);
        await close(r);
        await r.say("Click the sort button to change the order", 1500);
        await r.click(g.getByRole("button", { name: "Sort traces", exact: true }), 1200);
        await r.say("Pick an evaluator and click Low to high or High to low", 1800);
        await r.click(g.getByRole("group", { name: `Sort traces by ${d.evaluators[1].reply_name}` }).getByRole("button", { name: "Low to high" }), 2200);
        await r.say("The lowest scores now come first. The filters and order stay in the page's address", 3200);
      },
    },
    {
      file: "app-agents-chat-link",
      page: "llm-evaluation/chat-link",
      section: null,
      title: "Share a link to chat with your agent",
      warm: [`${agent}?tab=settings`, "/public/chat/docs-example"],
      run: async (r) => {
        const g = r.page;
        await openAgent(r);
        await r.say("At the top right, click Share chat link", 1500);
        if (await button(g, "Share chat link").isVisible()) {
          await r.click(button(g, "Share chat link"), 1200);
          await r.say("Click Share link to confirm", 1200);
          await r.click(g.getByRole("button", { name: /Share link/ }).filter({ visible: true }).last(), 1500);
        }
        await r.say("Click Copy link and send it to the people who should chat with the agent", 2800);
        await r.point(g.getByRole("link", { name: "Preview" }));
        await r.say("Preview opens the chat page", 1500);
        await r.go((await g.getByRole("link", { name: "Preview" }).getAttribute("href"))!);
        await r.say("Anyone with the link can chat with the agent, with no account", 2400);
        await chatOnce(r, d.tests[0].user_message, d.tests[0].demo.reply);
        await r.say("Under each reply, a thumbs up or a thumbs down says whether it was good", 2600);
        await r.go(`${agent}?tab=settings`);
        await r.point(g.getByRole("spinbutton", { name: "Messages per day" }));
        await r.say("On the Settings tab, Messages per day sets how many messages the link answers each day", 3200);
        await r.say("To turn the link off, click Make it private at the top right", 2400);
      },
    },
    {
      file: "app-agents-chat-link-rate-a-reply",
      page: "llm-evaluation/chat-link",
      section: "Say whether a reply was good",
      title: "Rate a reply and add it to tests",
      warm: [`${agent}?tab=agent`],
      // Preview is a link only once the chat link video has shared the agent.
      needs: "app-agents-chat-link",
      run: async (r) => {
        const g = r.page;
        await r.go(`${agent}?tab=agent`);
        await r.go((await g.getByRole("link", { name: "Preview" }).getAttribute("href"))!);
        await chatOnce(r, failed.user_message, failed.demo.reply);
        await r.say("This reply did not comfort the upset student. Click the thumbs down", 1800);
        await r.click(g.getByRole("button", { name: "Bad reply" }).last(), 1200);
        await r.say("Say what was wrong, then click Save", 1200);
        await r.type(g.getByRole("textbox").filter({ hasNot: g.getByPlaceholder("Type a message") }).first(), "It should comfort the student before the next question");
        await r.click(button(g, "Save"), 1500);
        await r.say("Members of the workspace also see Add to tests", 1500);
        await r.click(button(g, "Add to tests"), 1500);
        await r.say("The test's name comes from the comment. Click Next", 2400);
        await r.click(button(g, "Next"), 1500);
        await r.say("Pick at least one evaluator, then click Add to tests", 2400);
        await r.click(g.getByRole("button", { name: /^Add to tests/ }).filter({ visible: true }).last(), 2500);
        await r.say("The test is added to the agent's Tests tab", 2600);
      },
    },

    // evaluators
    {
      file: "app-evaluators-overview",
      page: "evaluators/overview",
      section: null,
      title: "Evaluators overview",
      warm: ["/agent-evaluators", "/simulation-evaluators"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("In the sidebar, click Evaluators, the entry under Agents", 1500);
        await r.click(sidebar(g, "Evaluators", 0), 1800);
        await r.say("The page lists every evaluator you can add to an agent", 2400);
        await r.point(g.getByRole("button", { name: `Open ${d.evaluators[0].reply_name}` }));
        await r.say("Each evaluator reads what your agent said and scores it against the instructions you write", 3000);
        await r.click(g.getByRole("button", { name: "View", exact: true }).first(), 1500);
        await r.say("View shows how it judges: the model, the prompt and the answers it can give", 3200);
        await close(r);
        await r.type(g.getByPlaceholder(/Search evaluators/), "tone");
        await r.say("Search evaluators by name or description", 2000);
        await r.type(g.getByPlaceholder(/Search evaluators/), "");
        await r.say("Binary evaluators give a pass or fail. Rating evaluators give a score on a scale", 3000);
        await r.say("Evaluators that judge a whole conversation are under Agent simulations, Evaluators", 1500);
        await r.click(sidebar(g, "Evaluators", 1), 2000);
        await r.say("These score simulations and the items in human alignment", 2600);
      },
    },
    {
      file: "app-evaluators-create",
      page: "evaluators/create",
      section: null,
      title: "Create an evaluator",
      warm: ["/agent-evaluators"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agent-evaluators");
        await r.say("On the Evaluators page, click Create evaluator", 1500);
        await openCreateEvaluator(r);
        await r.say("Calibrate fills in a name, a starting prompt and a judge model. Change any of them", 2600);
        await r.type(g.getByPlaceholder("e.g. Gives the correct vaccination schedule"), "Gives a hint first");
        await r.type(g.getByPlaceholder("One-line summary shown in the list"), "Checks the tutor gives a hint before the answer");
        await r.say("Under Review type, Binary gives a pass or fail. You can rename the two answers", 2600);
        await r.click(g.getByRole("button", { name: /^rating$/i }), 1200);
        await r.say("Rating gives a score. The highest number is the best", 2600);
        await r.point(g.getByText("Judge model", { exact: false }).first());
        await r.say("Under Judge model, pick the AI model that does the judging", 2200);
        await r.type(
          g.getByPlaceholder(/Use \{\{variable\}\} to mark values/),
          "Does the tutor give a hint before the answer? 1 is no hint, 3 is a clear hint first.",
        );
        await r.say("Write one clear question in the judge prompt. Then click Create evaluator", 3000);
        await r.point(dialog(g).getByRole("button", { name: "Create evaluator", exact: true }));
        await close(r);
      },
    },
    {
      file: "app-evaluators-create-order-and-colour",
      page: "evaluators/create",
      section: "Order and colour of the options",
      title: "Change the order and colour of the options",
      warm: ["/agent-evaluators"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agent-evaluators");
        await openCreateEvaluator(r);
        await r.click(g.getByRole("button", { name: /^rating$/i }), 1200);
        await r.say("Annotators see the rows in this order. Drag a row by the handle at its left", 2200);
        const handles = g.getByRole("button", { name: /^Drag to change the order/ });
        await drag(r, handles.nth(2), g.locator("[data-option-row]").first());
        await r.say("The row moved to the top", 1800);
        await r.say("Click Reverse the order to turn the whole list around", 1500);
        await r.click(button(g, "Reverse the order"), 1800);
        await r.say("Click the coloured dot on a row to pick its colour", 1500);
        await r.click(g.getByRole("button", { name: "Choose a colour" }).first(), 1000);
        await r.click(g.getByText("Purple", { exact: true }).last(), 1500);
        await r.say("The order and the colours do not change how the judge scores", 2800);
        await close(r);
      },
    },
    {
      file: "app-evaluators-versions",
      page: "evaluators/versions",
      section: null,
      title: "Edit an evaluator and manage versions",
      warm: [ev, `${ev}?tab=agreement`],
      run: async (r) => {
        const g = r.page;
        await r.go("/simulation-evaluators");
        await r.say("Click an evaluator, then click Open", 1500);
        await r.click(g.getByRole("button", { name: "View", exact: true }).first(), 1200);
        // Open opens the evaluator's page in a new tab; the video opens it here.
        await r.point(g.getByText("Open", { exact: true }).filter({ visible: true }).last());
        await r.go(ev);
        await r.say("The Prompts tab lists the versions. Click one to see its model, prompt and labels", 3000);
        await r.point(g.getByLabel("Edit name and description"));
        await r.say("The pencil renames the evaluator. A new name does not make a new version", 2600);
        await r.say("To change how it judges, click Edit", 1200);
        await r.click(button(g, "Edit"), 1500);
        await r.say("Change the prompt, the labels or the judge model, and add a summary of the change", 3000);
        await r.point(g.getByRole("checkbox", { name: /Mark the new version as the live version/ }));
        await r.say("Leave Mark the new version as the live version ticked to use it straight away", 2800);
        await close(r);
        await r.point(g.getByLabel("Mark as current").first());
        await r.say("The tick on an older version makes it the current one again", 2600);
        await r.point(g.getByLabel("Delete v1"));
        await r.say("The bin deletes a version. You cannot delete the current one", 2400);
        await r.point(button(g, "Duplicate"));
        await r.say("Duplicate makes a copy you can change. The bin at the top right deletes the evaluator", 3000);
      },
    },

    // human alignment
    {
      file: "app-human-alignment-overview",
      page: "human-alignment/overview",
      section: null,
      title: "Human alignment overview",
      warm: ["/human-alignment?tab=overview", "/human-alignment?tab=settings"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Click Human alignment in the sidebar", 1200);
        await r.click(sidebar(g, "Human alignment"), 2000);
        await r.say("Check that an evaluator agrees with people who know the subject before you trust it", 3000);
        await r.say("The Overview tab shows how often annotators agree with each other, and how often each evaluator agrees with them", 4000);
        await r.click(button(g, /^Tasks/), 1500);
        await r.say("Tasks lists your labelling tasks. Click one to open it", 2400);
        await r.click(button(g, /^Annotators/), 1500);
        await r.say("Annotators lists the people who label items", 2400);
        await r.click(button(g, "Settings"), 1500);
        await r.say("Settings holds what every new labelling job starts with. Each change is saved straight away", 3200);
        await r.say("Whether annotators can leave a comment, whether rating options show their scores, and whether annotators add reasoning", 3800);
      },
    },
    {
      file: "app-human-alignment-labelling-tasks",
      page: "human-alignment/labelling-tasks",
      section: null,
      title: "Create a labelling task",
      warm: ["/human-alignment?tab=tasks", `${task}?tab=items`, `${task}?tab=jobs`],
      run: async (r) => {
        const g = r.page;
        await r.go("/human-alignment?tab=tasks");
        await r.say("Click Create new labelling task", 1200);
        await r.click(button(g, "Create new labelling task"), 1200);
        await r.type(g.getByPlaceholder("e.g. Maternal health helpline, June calls"), "Check tutor replies in Hindi");
        await r.say("Enter a name and click Next", 1000);
        await r.click(button(g, "Next"), 1500);
        await r.say("Say what you want to label: Text, then Conversation, then The whole conversation", 1500);
        for (const kind of [/^Text/, /^Conversation/, /^The whole conversation/]) {
          await r.click(g.getByRole("button", { name: kind }).filter({ visible: true }).last(), 700);
        }
        await r.click(button(g, "Next"), 1500);
        await r.say("Select the evaluators the task checks, then click Create task", 3000);
        await close(r);
        await r.say("Open a task to see its items", 1200);
        await r.click(g.getByText(ha.task_name, { exact: true }).first(), 2000);
        await r.click(button(g, "Dataset"), 1500);
        await r.say("The Dataset tab lists every item. Labelled by shows who labelled each one", 2800);
        await r.say("Add item adds one conversation by hand. Bulk upload adds many from a CSV file", 1500);
        await r.click(button(g, "Add item"), 1500);
        await r.say("Give the item a name and enter the conversation, then click Create", 3000);
        await close(r);
        await r.say("To send items to annotators, tick them and click Label selected", 1500);
        await r.click(g.getByLabel("Select all").first(), 700);
        await r.click(button(g, "Label selected"), 1500);
        await r.say("Select the annotators, choose the settings for this job, then click Assign", 3200);
        await close(r);
        await r.click(button(g, /^Labelling jobs/), 1500);
        await r.say("Each annotator gets a link. The Labelling jobs tab lists every job and how far it has got", 3200);
      },
    },
    {
      file: "app-human-alignment-labelling-tasks-add-files",
      page: "human-alignment/labelling-tasks",
      section: "Add items",
      title: "Add an image, a video and a voice note to an item",
      warm: [`${task}?tab=items`],
      run: async (r) => {
        const g = r.page;
        const msgs = () => g.locator("textarea[data-msg-id]");
        const attach = async (file: string, shows: Locator, i = -1) => {
          const inputs = g.getByTestId("attach-file-input");
          await (i < 0 ? inputs.last() : inputs.nth(i)).setInputFiles(path.join(MEDIA, file));
          await shows.waitFor();
          await r.wait(1200);
        };
        const add = async (kind: string) => {
          await r.click(g.getByRole("button", { name: "Add message" }).last(), 500);
          await r.click(g.getByRole("button", { name: kind }), 700);
        };
        await r.go(`${task}?tab=items`);
        await r.say("Click Add item", 1000);
        await r.click(button(g, "Add item"), 1500);
        await r.type(g.getByPlaceholder("Your item name"), "Homework image and voice note");
        await r.click(g.getByLabel("Remove message").first(), 500);
        await r.click(g.getByLabel("Remove message").first(), 500);
        await r.point(g.getByRole("button", { name: "Add an image, video or voice note" }).first());
        await r.say("Click the blue paperclip on a message to add an image, a video or a voice note", 2600);
        await attach("homework.jpg", g.getByAltText("Image sent in the chat").first(), 0);
        await r.say("The image is added. The text under it is its caption, and it is optional", 1500);
        await r.type(msgs().nth(0), "Is my answer to question 4 right?");
        await r.type(msgs().nth(1), "Good try! First, can you make the bottoms of both fractions the same?");
        await r.say("Click the plus to add the next message", 1200);
        await add("User message");
        await r.say("Add a voice note the same way", 1000);
        await attach("question.mp3", g.getByRole("button", { name: "Play the voice note" }).first());
        await r.say("For a voice note, type what was said. Evaluators read this text", 1500);
        await r.type(msgs().last(), "I added three quarters and one eighth and got four twelfths. Is that right?");
        await add("Agent message");
        await r.type(msgs().last(), "Not yet. How many eighths are in three quarters?");
        await add("User message");
        await r.say("A video works the same way", 1000);
        await attach("working.mp4", dialog(g).locator("video").first());
        await r.type(msgs().last(), "I worked it out again");
        await r.say("Click Create to save the item", 1500);
        await r.click(button(g, "Create"), 2500);
        await r.say("Open the item again: the image, the voice note and the video are saved with it", 1500);
        await r.click(g.getByText("Homework image and voice note", { exact: true }).first(), 2500);
        await g.getByAltText("Image sent in the chat").first().scrollIntoViewIfNeeded();
        await r.wait(2000);
        await dialog(g).locator("video").first().scrollIntoViewIfNeeded();
        await r.wait(2200);
        await close(r);
      },
    },
    {
      file: "app-human-alignment-annotators",
      page: "human-alignment/annotators",
      section: null,
      title: "Add annotators and see how they label",
      warm: ["/human-alignment?tab=annotators"],
      showIntro: true,
      run: async (r) => {
        const g = r.page;
        const job = await freshJob();
        await r.go("/human-alignment?tab=annotators");
        await r.say("On the Annotators tab, click Add annotator, enter a name and click Add annotator", 1500);
        await r.click(button(g, "Add annotator"), 1200);
        await r.type(dialog(g).getByRole("textbox").first(), "Asha");
        await close(r);
        await r.say("Each row shows the annotator's jobs and how often they agree with the others", 3000);
        await r.say("Annotators do not need an account. Each one opens their own link", 1500);
        await r.go(job);
        await r.say("The first time, a window explains the job. Click Begin for a short walkthrough", 3000);
        await r.click(button(g, "Begin"), 1800);
        await r.say("Each card of the walkthrough points at one part of the page", 1200);
        for (let i = 0; i < 2; i++) await r.click(g.locator(".driver-popover-next-btn"), 1800);
        await r.click(button(g, "Skip tour"), 800);
        await r.say("On the left, one button per item. In the middle, the item. On the right, the questions", 3500);
        await r.say("Click Correct or Wrong on the question card", 1200);
        await r.click(g.getByRole("button", { name: "Correct", exact: true }).first(), 1000);
        await r.type(g.getByPlaceholder(/Why did you pick this answer/).first(), "It asks for the next step first");
        await r.say("Then click Submit & Next to save and move to the next item", 1500);
        await r.click(button(g, "Submit & Next"), 2000);
        await r.say("To change an answer later, open the item, pick another answer and click Update", 3000);
      },
    },
    {
      file: "app-human-alignment-annotators-find-an-item",
      page: "human-alignment/annotators",
      section: "Find an item",
      title: "Find an item in a labelling job",
      warm: [`/annotate-job/${s.jobTokens[0]}`],
      signedOut: true,
      // Its last step opens the item the add-files clip makes.
      needs: "app-human-alignment-labelling-tasks-add-files",
      run: async (r) => {
        const g = r.page;
        const job = await freshJob();
        await r.go(job);
        await r.click(g.getByRole("button", { name: "Correct", exact: true }).first(), 300);
        await r.click(button(g, "Submit & Next"), 1500);
        await r.say("Click the button at the top of the numbers to open the list of items", 1800);
        await r.click(button(g, "Open the list of items"), 1500);
        await r.say("The list shows each item's number and the start of its text", 2400);
        await r.type(g.getByPlaceholder(/Search items/), "math");
        await r.say("Type in Search items to find an item by its text", 2200);
        await r.type(g.getByPlaceholder(/Search items/), "");
        await r.click(g.getByRole("button", { name: /^Unfinished/ }), 1500);
        await r.say("Unfinished and Finished show only those items", 2200);
        await r.click(g.getByRole("button", { name: /^Finished/ }), 1800);
        await r.click(g.getByRole("button", { name: /^All/ }), 1200);
        await r.say("Click an item to open it", 1000);
        await r.click(g.getByText("Is my answer to question 4 right?").last(), 2200);
        await r.say("The image, voice note and video play in the page", 2600);
      },
    },
    {
      file: "app-human-alignment-annotators-cannot-rate",
      page: "human-alignment/annotators",
      section: "Mark an item that cannot be rated",
      title: "Mark an item that cannot be rated",
      signedOut: true,
      run: async (r) => {
        const g = r.page;
        await r.go(await freshJob());
        await r.say("When an item cannot be judged, click Cannot rate this item", 1800);
        await r.click(button(g, "Cannot rate this item"), 1500);
        await r.say("Write why. The reasoning is required", 1200);
        await r.type(dialog(g).getByRole("textbox").first(), "The conversation is cut off before the tutor replies");
        await r.click(dialog(g).getByRole("button", { name: /Submit/ }), 2000);
        await r.say("The item counts as finished and carries a red flag. Its answers are left out of every score", 3000);
        await r.click(button(g, "Previous"), 1800);
        await r.say("To rate it after all, click Rate this item. The questions come back", 1500);
        await r.click(button(g, "Rate this item"), 2500);
      },
    },
    {
      file: "app-human-alignment-annotators-label-on-a-phone",
      page: "human-alignment/annotators",
      section: "Label on a phone",
      title: "Label on a phone",
      signedOut: true,
      phone: true,
      run: async (r) => {
        const g = r.page;
        await r.go(await freshJob());
        await r.say("On a phone, the top bar shows the task and the item's place", 2400);
        await r.say("Tap Label this item to open the questions", 1200);
        await r.click(button(g, "Label this item"), 1500);
        await r.click(g.getByRole("button", { name: "Correct", exact: true }).first(), 1200);
        await r.say("Answer, then tap Submit & Next", 1200);
        await r.click(button(g, "Submit & Next"), 2000);
        await r.say("The first button in the top bar opens the list of items", 1500);
        await r.click(button(g, "Open the list of items"), 2000);
        await close(r);
      },
    },
    {
      file: "app-human-alignment-agreement",
      page: "human-alignment/agreement",
      section: null,
      title: "Check how well an evaluator agrees with people",
      warm: [`${task}?tab=items`, `${task}?tab=overview`, `${ev}?tab=agreement`],
      run: async (r) => {
        const g = r.page;
        await r.go(`${task}?tab=items`);
        await r.say("On the Dataset tab, tick the items and click Evaluate selected", 1500);
        await r.click(g.getByLabel("Select all").first(), 600);
        await r.click(button(g, "Evaluate selected"), 1500);
        await r.say("Select the evaluator, pick the version, then click Run", 2400);
        await close(r);
        await r.go(`${task}/evaluator-runs/${s.evaluatorRunId}`);
        await r.say("The Summary tab shows the evaluator's score, and how often it agrees with the annotators", 3500);
        await r.click(button(g, /^Items/), 1500);
        await r.say("The Items tab shows the evaluator's answer and each annotator's answer on every item", 3000);
        await r.click(button(g, /Show disagreements only/), 2000);
        await r.say("Show disagreements only keeps the items where they differ", 2600);
        await r.go(`${task}?tab=overview`);
        await r.say("The task's Overview tab brings the evaluator scores, human scores and agreement together", 3500);
        await r.go(`${ev}?tab=agreement`);
        await r.say("On the evaluator's Agreement tab, see whether each version agrees better", 3200);
      },
    },

    // simulations
    {
      file: "app-simulations-overview",
      page: "simulations/overview",
      section: null,
      title: "Simulations overview",
      warm: ["/personas", "/scenarios", `/simulations/${s.simulationId}?tab=config`, `/simulations/${s.simulationId}?tab=runs`],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("A simulation runs conversations between your agent and simulated users. Set up three things first", 3000);
        await r.click(sidebar(g, "Personas"), 1800);
        await r.say("Personas: who the simulated user is", 2200);
        await r.click(sidebar(g, "Scenarios"), 1800);
        await r.say("Scenarios: what the simulated user wants", 2200);
        await r.click(sidebar(g, "Evaluators", 1), 1800);
        await r.say("Evaluators: what to check in each conversation", 2200);
        await r.click(sidebar(g, "Simulations"), 1500);
        await r.click(g.getByText(d.simulation.name, { exact: true }).first(), 2000);
        await r.say("A simulation picks the agent, the personas, the scenarios and the evaluators", 3000);
        await r.say("Click Launch, then Text Simulation or Voice Simulation", 1200);
        await r.click(button(g, "Launch"), 2200);
        await g.keyboard.press("Escape");
        await r.click(button(g, "Runs"), 1800);
        await r.say("Every run is listed on the Runs tab. Filter them by status, or delete the ones you do not need", 3500);
      },
    },
    {
      file: "quickstart-simulations",
      page: "simulations/run",
      section: null,
      title: "Run a text or voice simulation",
      warm: ["/simulations", `/simulations/${s.simulationId}/runs/${s.textRunId}`, `/simulations/${s.simulationId}/runs/${s.voiceRunId}`],
      run: async (r) => {
        const g = r.page;
        const sim = `/simulations/${s.simulationId}`;
        await r.go("/simulations");
        await r.say("Under Agent simulations, click Simulations, then Add simulation", 1500);
        await r.click(button(g, "Add simulation"), 1200);
        await r.type(g.getByPlaceholder("Enter simulation name"), d.simulation.name);
        await r.say("Enter a name and click Create Simulation", 2000);
        await r.click(button(g, "Back"), 800);
        await r.go(`${sim}?tab=config`);
        await r.say("On the Config tab, pick the agent, the personas, the scenarios and the evaluators, then click Create", 3800);
        await r.say("Click Launch, then pick Text Simulation", 1200);
        await r.click(button(g, "Launch"), 1200);
        await r.click(button(g, "Text Simulation"), 3000);
        await r.say("The run page fills in as each conversation finishes", 3000);
        await r.go(`${sim}/runs/${s.textRunId}`);
        await r.say("Overall Metrics has one card per evaluator. Simulation Results has one row per conversation", 3500);
        await r.click(g.getByLabel("View transcript").first(), 1800);
        await r.say("Click View transcript to read the whole conversation and each evaluator's reasoning", 3500);
        await close(r);
        await r.go(`${sim}/runs/${s.voiceRunId}`);
        await r.say("A voice run has a Latency tab too, and an audio player for each turn", 2500);
        await r.click(button(g, "Latency"), 2500);
        await r.go(`${sim}?tab=runs`);
        await r.say("The Runs tab lists every run with its status. The filter button shows only some of them", 3000);
        await r.say("The bin on a row deletes a run. Tick several and click Delete selected to delete them together", 3000);
        await r.go(`${sim}/runs/${s.textRunId}`);
        await r.point(button(g, "Share"));
        await r.say("Share makes a public link. Submit for labelling sends conversations to people to score", 3200);
      },
    },
    {
      file: "core-concepts-personas",
      page: "simulations/personas",
      section: null,
      title: "Personas",
      warm: ["/personas"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Under Agent simulations, click Personas", 1200);
        await r.click(sidebar(g, "Personas"), 1800);
        await r.say("Each persona is a simulated user: who they are, their gender, language and how often they interrupt", 3500);
        await r.say("Click Add persona. A panel opens on the right", 1200);
        await r.click(button(g, "Add persona"), 1500);
        await r.type(g.getByPlaceholder("e.g. Rural Farmer - Karnataka"), "Meera, gets distracted");
        await r.type(g.locator("textarea").filter({ visible: true }).first(), "A class 6 student who loses focus and changes the topic often");
        await r.say("Pick the gender and the language the persona speaks", 1500);
        await r.click(button(g, "Female"), 700);
        await r.click(button(g, "Hindi"), 900);
        await r.say("Interruption sensitivity says how often they talk over the agent. A new persona starts on Medium", 3200);
        await r.say("Click Add persona at the bottom of the panel to save it", 2400);
        await close(r);
        await r.click(g.getByText(d.personas[0].name, { exact: true }).first(), 1800);
        await r.say("Click a persona to change it, then click Save", 2800);
        await close(r);
      },
    },
    {
      file: "core-concepts-scenarios",
      page: "simulations/scenarios",
      section: null,
      title: "Scenarios",
      warm: ["/scenarios"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Under Agent simulations, click Scenarios", 1200);
        await r.click(sidebar(g, "Scenarios"), 1800);
        await r.say("A scenario is what the simulated user wants from the conversation", 2800);
        await r.say("Click Add scenario. A panel opens on the right", 1200);
        await r.click(button(g, "Add scenario"), 1500);
        await r.type(g.getByPlaceholder("e.g. Crop Insurance Inquiry"), "Checks a wrong answer");
        await r.type(g.locator("textarea").filter({ visible: true }).first(), "The student shares a sum they got wrong and asks the tutor to check it");
        await r.say("Describe what the user wants and how the conversation should go. Then click Add scenario", 3500);
        await close(r);
        await r.click(g.getByText(d.scenarios[0].name, { exact: true }).first(), 1800);
        await r.say("Click a scenario to change it, then click Save", 2800);
        await close(r);
      },
    },
    {
      file: "core-concepts-metrics",
      page: "simulations/evaluators",
      section: null,
      title: "Simulation evaluators",
      warm: ["/simulation-evaluators", `/simulations/${s.simulationId}/runs/${s.textRunId}`],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Under Agent simulations, click Evaluators. These evaluators score whole conversations", 1500);
        await r.click(sidebar(g, "Evaluators", 1), 2500);
        await r.click(g.getByRole("button", { name: "View", exact: true }).first(), 1500);
        await r.say("View shows the instructions the judge follows", 2400);
        await close(r);
        await r.click(button(g, "Create evaluator"), 1500);
        await r.say("Create evaluator opens the form: a name, the review type, the judge model and the prompt", 3500);
        await close(r);
        await r.go(`/simulations/${s.simulationId}?tab=config`);
        await r.say("A simulation's Config tab lists the evaluators it uses", 2400);
        await r.go(`/simulations/${s.simulationId}/runs/${s.textRunId}`);
        await r.say("On a finished run, each evaluator gets a card under Overall Metrics", 3000);
        await r.say("Each conversation row shows every evaluator's result. Click View transcript to read why", 1800);
        await r.click(g.getByLabel("View transcript").first(), 3500);
        await close(r);
      },
    },

    // speech to text and text to speech
    ...(["stt", "tts"] as const).flatMap((p): Video[] => {
      const stt = p === "stt";
      const name = stt ? "Speech-to-Text" : "Text-to-Speech";
      const slug = stt ? "speech-to-text" : "text-to-speech";
      const taskId = stt ? s.sttTaskId : s.ttsTaskId;
      const datasetId = stt ? s.sttDatasetId : s.ttsDatasetId;
      const ds = stt ? d.stt_dataset : d.tts_dataset;
      return [
        {
          file: `quickstart-${slug}`,
          page: `${slug}/benchmark`,
          section: null,
          title: stt ? "Benchmark speech-to-text models" : "Benchmark text-to-speech models",
          warm: [`/${p}`, `/${p}/new`, `/${p}/${taskId}?tab=leaderboard`],
          run: async (r) => {
            const g = r.page;
            await r.go("/agents");
            await r.say(`Under Voice evaluation, click ${name}, then New evaluation`, 1200);
            await r.click(sidebar(g, name), 1500);
            await r.click(button(g, "New evaluation"), 2000);
            await r.type(g.getByPlaceholder(stt ? "e.g. English customer calls" : "e.g. English TTS test set"), ds.name);
            if (stt) {
              await r.say("For each recording, click Upload .wav and type the exact words spoken", 1500);
              await r.type(g.getByPlaceholder("Enter reference transcription").first(), ds.rows[0]);
            } else {
              await r.say("Type each line the models should read aloud", 1500);
              await r.type(g.getByPlaceholder("Enter text to synthesize").first(), ds.rows[0]);
            }
            await r.say("Click the Models tab, pick the language and tick the providers to compare", 1500);
            await r.click(button(g, "Models"), 1500);
            await g.locator("select").first().selectOption(ds.language);
            await r.wait(1500);
            await r.click(button(g, "Evaluators"), 1500);
            await r.say(stt ? "The Evaluators tab chooses how transcripts are scored" : "The Evaluators tab chooses how the speech is scored", 2600);
            await r.point(button(g, "Evaluate"));
            await r.say("Click Evaluate. The results page fills in as each model finishes", 2600);
            await r.go(`/${p}/${taskId}?tab=leaderboard`);
            await r.say("The Leaderboard puts the models side by side, with a chart for each score", 3200);
            await r.click(button(g, "Results"), 1800);
            await r.say(stt ? "Results shows every recording with each model's transcript" : "Results shows every line with each model's audio to play", 3000);
            await r.click(button(g, "About"), 1800);
            await r.say("About explains each score", 1800);
            await r.point(button(g, "Share"));
            await r.say("Export results, Share and Submit for labelling are at the top", 2600);
          },
        },
        {
          file: `app-${slug}-datasets`,
          page: `${slug}/datasets`,
          section: null,
          title: stt ? "Speech-to-text datasets" : "Text-to-speech datasets",
          warm: [`/${p}?tab=datasets`, `/datasets/${datasetId}`],
          run: async (r) => {
            const g = r.page;
            await r.go(`/${p}`);
            await r.say("Click the Datasets tab", 1000);
            await r.click(button(g, "Datasets"), 1800);
            await r.say("Each row shows how many items the dataset has and how many evaluations used it", 2800);
            await r.click(button(g, "New dataset"), 1500);
            await r.say("Click New dataset, type a name and click Create", 2400);
            await close(r);
            await r.click(g.getByText(ds.name, { exact: true }).first(), 2000);
            await r.say(stt ? "On the dataset page, add recordings, change the words, then click Save" : "On the dataset page, add lines, change the text, then click Save", 3200);
            await r.point(button(g, "New evaluation"));
            await r.say("New evaluation starts a run on this dataset", 2200);
            await r.go(`/${p}?tab=datasets`);
            await r.click(g.getByLabel(`Delete ${ds.name}`), 1500);
            await r.say("The bin deletes a dataset. Evaluations that used it keep their results", 2800);
            await close(r);
          },
        },
        {
          file: `core-concepts-${slug}`,
          page: `${slug}/metrics`,
          section: null,
          title: stt ? "Speech-to-text metrics" : "Text-to-speech metrics",
          warm: [`/${p}/${taskId}?tab=leaderboard`, `/${p}?tab=evaluators`],
          run: async (r) => {
            const g = r.page;
            await r.go(`/${p}/${taskId}?tab=leaderboard`);
            await r.say(stt ? "Each score compares a model's transcript with the words you typed. Lower WER and CER are better" : "Each evaluator listens to each recording and judges it against the text. Latency is how long the audio took to start", 3800);
            await r.click(button(g, "Results"), 1800);
            await r.say(stt ? "The Results tab shows the scores for each recording, model by model" : "The Results tab shows each line's audio and verdicts, model by model", 3200);
            await r.click(button(g, "About"), 2000);
            await r.say("The About tab explains every score this run produced", 2800);
            await r.go(`/${p}?tab=evaluators`);
            await r.say(`The Evaluators tab on the ${name} page lists every evaluator you can add to a run`, 3000);
            await r.click(g.getByRole("button", { name: "View", exact: true }).first(), 1800);
            await r.say("View shows how an evaluator judges. Duplicate copies it, and Create evaluator makes a new one", 3200);
            await close(r);
          },
        },
      ];
    }),

    // workspace settings
    {
      file: "app-workspace-settings-overview",
      page: "workspaces/overview",
      section: null,
      title: "Workspaces",
      warm: ["/workspace/members"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Click the workspace name at the top of the sidebar", 1200);
        await r.click(g.getByRole("complementary").locator("button[aria-expanded]").first(), 1500);
        await r.point(g.getByText("English tutor team", { exact: true }).first());
        await r.say("Each workspace has its own agents, tests and members. Pick another workspace to switch to it", 3400);
        await r.say("To make a new one, click Create workspace, type a name and click Create workspace", 1500);
        await r.click(button(g, "Create workspace"), 1200);
        await r.type(g.getByPlaceholder("e.g. Acme Health"), "Science tutor team");
        await r.wait(1500);
        await close(r);
        await r.say("To manage the workspace, open the same menu and click Your workspace", 1500);
        await r.click(g.getByRole("complementary").locator("button[aria-expanded]").first(), 1200);
        await r.click(g.getByRole("link", { name: "Your workspace" }).first(), 2000);
        await r.say("Members, API keys, your own provider keys and the settings are here", 3200);
      },
    },
    {
      file: "app-workspace-settings-members",
      page: "workspaces/members",
      section: null,
      title: "Members",
      warm: ["/workspace/members"],
      run: async (r) => {
        const g = r.page;
        await r.go("/workspace/members");
        await r.say("The Members tab lists everyone in the workspace, with their email and role", 2800);
        await r.click(button(g, "Invite"), 1200);
        await r.say("Click Invite. Type email addresses and click Add", 1500);
        await r.type(g.getByLabel("Email address"), "meena@example.org");
        await r.wait(800);
        await r.say("Or click Invite with a link, and share the link", 1500);
        await r.click(button(g, "Invite with a link"), 1200);
        await r.click(button(g, "Create an invite link"), 2000);
        await r.say("Copy the link with the button next to it. Anyone with it can join this workspace", 3200);
        await close(r);
        await r.click(button(g, "Remove"), 1500);
        await r.say("Remove takes someone out of the workspace straight away. The owner cannot be removed", 3200);
        await close(r);
        // A workspace someone else owns, since an owner's own row has no Leave.
        await g.goto(`/${s.memberWorkspaceId}/workspace/members`);
        await g.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
        await r.point(button(g, "Leave"));
        await r.say("To leave a workspace yourself, click Leave next to your own name", 2800);
      },
    },
    {
      file: "app-workspace-settings-settings",
      page: "workspaces/settings",
      section: null,
      title: "Settings",
      warm: ["/workspace/settings"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Click the workspace name at the top of the sidebar, then Your workspace", 1500);
        await r.click(g.getByRole("complementary").locator("button[aria-expanded]").first(), 1200);
        await r.click(g.getByRole("link", { name: "Your workspace" }).first(), 2000);
        await r.say("Your workspace has four tabs. Click Settings", 1500);
        await r.click(button(g, "Settings"), 1800);
        await r.point(g.getByRole("textbox", { name: "Name" }));
        await r.say("Name: type a new name for the workspace and click Save", 2600);
        await r.point(g.getByRole("heading", { name: "LLM benchmarking" }));
        await r.say("LLM benchmarking: run the models of a comparison in parallel, or one after another with Sequential", 3800);
        await r.point(g.getByRole("spinbutton", { name: "Default messages per day" }));
        await r.say("Agent conversations: how many messages an agent's chat link answers each day. Every agent uses it unless it has its own", 3800);
        await r.say("Point at the information icon to see the most your workspace allows", 2400);
        await r.point(button(g, "Save"));
        await r.say("Click Save at the top right to keep every change on this tab", 2400);
      },
    },
    {
      file: "reference-api-keys",
      page: "workspaces/api-keys",
      section: null,
      title: "API keys",
      warm: ["/workspace/api-keys"],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Click the workspace name at the top of the sidebar, then API keys", 1500);
        await r.click(g.getByRole("complementary").locator("button[aria-expanded]").first(), 1200);
        await r.click(g.getByRole("link", { name: "API keys" }).first(), 2000);
        await r.say("Click Create key and give the key a name", 1500);
        await r.click(button(g, "Create key"), 1200);
        await r.type(dialog(g).getByRole("textbox").first(), "GitHub Action CI");
        await r.say("Click Create key. The key is shown once, so copy it then", 2800);
        await close(r);
        await r.say("The list shows each key's name and its last four characters. To stop a key working, click Revoke on its row", 3400);
        await r.say("You can also reach API keys from your profile menu at the top right", 1500);
        await r.click(button(g, "Open profile menu"), 2200);
        await g.keyboard.press("Escape");
        await r.say("Use the key in the X-API-Key header of each request, or with the Calibrate CLI and Python library", 3200);
      },
    },
    {
      file: "reference-byok",
      page: "workspaces/byok",
      section: null,
      title: "Bring your own keys (BYOK)",
      warm: ["/workspace/byok"],
      run: async (r) => {
        const g = r.page;
        await r.go("/workspace/members");
        await r.say("In Your workspace, click Bring your own keys (BYOK)", 1200);
        await r.click(button(g, "Bring your own keys (BYOK)"), 2000);
        await r.say("Paste a provider's key into its field and click Save. Calibrate checks the key with the provider first", 3500);
        await r.say("OpenRouter, under Language models, is used by every evaluator, test, comparison and simulation", 3200);
        await g.mouse.move(800, 500);
        await g.mouse.wheel(0, 500);
        await r.say("The providers under Voice evaluation are used on the Speech-to-Text and Text-to-Speech pages", 3200);
        await g.mouse.wheel(0, 600);
        await r.wait(1500);
        await r.say("Once you save a key, every run uses only your keys, and the limits on runs are lifted", 3500);
      },
    },
    {
      file: "core-concepts-agents",
      page: "add-agent/build",
      section: null,
      title: "Build an agent in Calibrate",
      warm: [`${agent}?tab=agent`],
      run: async (r) => {
        const g = r.page;
        await r.go("/agents");
        await r.say("Click New agent, type a name and pick Build your agent in Calibrate", 1500);
        await r.click(button(g, "New agent"), 1000);
        await r.type(g.getByPlaceholder("Enter agent name"), d.agent.name);
        await r.click(g.locator('[data-agent-kind="agent"]'), 1200);
        await r.click(button(g, "Next"), 1200);
        await r.say("Select Conversation, then click Create", 1800);
        await r.click(button(g, "Back"), 500);
        await close(r);
        await r.click(g.getByRole("link", { name: d.agent.name, exact: true }).first(), 2000);
        await r.point(g.locator('[data-tour="agent-system-prompt"]'));
        await r.say("The system prompt tells the agent who it is and how to behave", 3000);
        await r.point(g.getByRole("heading", { name: "Speech To Text" }));
        await r.say("On the right, pick the speech-to-text, text-to-speech and LLM models", 3000);
        await r.say("Click the Settings tab", 900);
        await r.click(button(g, "Settings"), 1500);
        await r.say("Settings: whether the agent speaks first, and the most replies before the call ends", 3000);
        await r.point(button(g, "Save"));
        await r.say("Click Save at the top right", 1800);
      },
    },
    {
      file: "core-concepts-tools",
      page: "add-agent/tools",
      section: null,
      title: "Add tools to an agent",
      warm: [`${agent}?tab=tools`],
      run: async (r) => {
        const g = r.page;
        await r.go(`${agent}?tab=agent`);
        await r.say("On the agent page, click the Tools tab", 1000);
        await r.click(button(g, "Tools"), 1800);
        await r.say("Add tool adds a tool you already have. Create tool makes a new one", 2600);
        await r.click(button(g, "Create tool"), 1500);
        await r.say("Pick Structured output tool or Webhook tool", 2400);
        const structured = g.getByRole("button", { name: /Structured output/ }).last();
        await r.click(structured, 1800);
        await r.type(g.getByPlaceholder(/informative name/).first(), "save_progress");
        await r.type(g.getByPlaceholder(/Describe to the LLM/).first(), "Save which topic the student practised and whether they solved the question.");
        await r.say("Under Parameters, click Add param for each detail the agent fills in: its data type, name and description", 3800);
        await r.say("Then click Add tool", 1500);
        await close(r);
        await r.say("A webhook tool calls a web address on your side, with the method, URL, headers and parameters you set", 1500);
        await r.click(button(g, "Create tool"), 1200);
        await r.click(g.getByRole("button", { name: /Webhook/ }).last(), 1800);
        await r.wait(2500);
        await close(r);
        await g.mouse.wheel(0, 600);
        await r.wait(800);
        await r.say("Every agent also has the in-built tools", 2400);
      },
    },
    {
      file: "core-concepts-agent-connections",
      page: "add-agent/connect",
      section: null,
      title: "Connect your own agent",
      warm: [`${connected}?tab=connection`],
      run: async (r) => {
        const g = r.page;
        await r.go(`${connected}?tab=connection`);
        await r.say("On a connected agent, the Connection tab holds your agent's URL", 2400);
        await r.point(g.getByPlaceholder("https://your-agent.example.com/chat"));
        await r.say("Calibrate sends a POST request with the conversation to this URL", 2600);
        await r.point(button(g, "Add header"));
        await r.say("Add the headers and custom fields your agent needs", 2400);
        await r.point(g.getByRole("heading", { name: "Connection check" }));
        await r.say("On the right, the expected request and response format shows what Calibrate sends and what your agent must return", 3600);
        await r.point(g.getByRole("switch", { name: "Support benchmarking different models" }));
        await r.say("Turn on Support benchmarking different models if your agent can switch models", 3000);
        await r.say("Click Re-verify to check the connection", 1200);
        await r.click(button(g, "Re-verify"), 1800);
        await r.say("Edit the messages if you want, check the request body, then click Send & Verify", 3500);
        await close(r);
      },
    },

    // Last: it adds an agent, evaluators, traces, tests and runs to the workspace.
    {
      file: "getting-started-quickstart",
      page: "getting-started/quickstart",
      section: null,
      title: "Quickstart",
      warm: ["/agents", "/public/chat/docs-example"],
      run: async (r) => {
        const g = r.page;
        const q = d.quickstart;
        const tab = (name: string) => g.getByRole("button", { name, exact: true }).first();
        const prompt = g.locator('[data-tour="agent-system-prompt"] textarea, textarea[data-tour="agent-system-prompt"]').first();
        // The example's own workspace already has a tutor, so this starts in
        // the empty second workspace, as a new account would.
        const orgs = await call<{ uuid: string; name: string }[]>("/organizations");
        // Opened directly: go() would put the example's workspace in front.
        await g.goto(`/${orgs.find((o) => o.name === "English tutor team")!.uuid}/agents`);
        await g.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});

        // Create the agent
        await r.say("In the sidebar, click Agents, then click New agent", 1500);
        await r.click(button(g, "New agent"), 1000);
        await r.type(g.getByPlaceholder("Enter agent name"), q.agent_name);
        await r.say("Pick Build your agent in Calibrate and click Next", 1200);
        await r.click(g.locator('[data-agent-kind="agent"]'), 800);
        await r.click(button(g, "Next"), 1200);
        await r.say("Pick Conversation and click Create", 1200);
        await r.click(dialog(g).getByText("Conversation", { exact: true }), 600);
        await r.click(button(g, "Create"), 3000);
        await prompt.waitFor();
        const agentPage = g.url();
        await r.say("Type the prompt into the System prompt box", 1000);
        await r.type(prompt, q.system_prompt);
        await r.say("Click Save", 900);
        await r.click(button(g, "Save"), 1800);
        // The pictures leave out the toast, which covers the buttons at the top.
        // A toast stays while the pointer is on it.
        await g.mouse.move(700, 600, { steps: 12 });
        await g.getByText("Saved successfully").first().waitFor({ state: "hidden", timeout: 15_000 });
        await r.shot("quickstart-create-agent");

        // Talk to the agent
        await r.say("At the top right, click Preview. The chat page opens", 1800);
        const preview = g.getByRole("link", { name: "Preview" });
        await r.point(preview);
        const chat = (await preview.getAttribute("href"))!;
        await r.go(chat);
        const [first, second, third] = q.messages;
        await chatOnce(r, first.user_message);
        await r.say("The tutor gave the answer away. A tutor should help the student find it", 3200);
        await r.shot("quickstart-chat");

        // Create three evaluators
        await r.go(agentPage);
        await r.say("Back on the agent page, click the Evaluators tab", 1200);
        await r.click(tab("Evaluators"), 1500);
        const judge: Record<string, string> = {
          Encouraging: "Is the tutor's reply kind and encouraging?",
          Concise: "Is the tutor's reply three sentences or fewer?",
          "No Answer Leak": "Does the tutor's reply avoid telling the student the final answer?",
        };
        for (const [i, [name, question]] of Object.entries(judge).entries()) {
          await r.say(i ? `Create ${name} the same way` : "Click Create evaluator, pick A single reply and click Continue", 1500);
          await r.click(button(g, "Create evaluator"), 1200);
          const single = g.getByRole("button", { name: /^A single reply/ });
          if (await single.isVisible()) await r.click(single, 500);
          await r.click(button(g, "Continue"), 1500);
          // The form fills in a default prompt and judge model a moment after
          // it opens, over anything typed before then.
          await g.getByText("Select judge model").waitFor({ state: "hidden", timeout: 20_000 });
          await r.type(g.getByPlaceholder("e.g. Gives the correct vaccination schedule"), name, 300);
          await r.click(g.getByRole("button", { name: /^binary$/i }), 400);
          await r.type(g.getByPlaceholder(/Use \{\{variable\}\} to mark values/), question, 500);
          if (!i) await r.say("Type the name, pick Binary, type the judge prompt and click Create evaluator", 2200);
          await r.click(dialog(g).getByRole("button", { name: "Create evaluator", exact: true }), 2000);
        }
        await r.say("Each evaluator created on this tab is added to the agent", 2600);
        await r.shot("quickstart-evaluators");

        // Chat more and see the scores
        await r.go(chat);
        await r.say("On the chat page, send three more messages", 1200);
        for (const m of [first, second, third]) await chatOnce(r, m.user_message);
        await r.go(agentPage);
        await r.say("On the agent page, click the Monitoring tab", 1200);
        await r.click(tab("Monitoring"), 1500);
        await g.getByText("Wrong", { exact: true }).nth(1).waitFor({ timeout: 60_000 });
        await g.getByText(/^(In progress|Waiting to be scored)$/).first().waitFor({ state: "hidden", timeout: 60_000 });
        await r.say("Every reply on the chat page is saved here as a trace", 2400);
        await r.say("The first reply came before the evaluators, so it was not scored: it says Could not run", 2600);
        await r.point(g.getByRole("button", { name: /^Sort traces by No Answer Leak/ }).first());
        await r.say("No Answer Leak fails the two replies that gave the answer", 3000);
        await r.shot("quickstart-traces");

        // Turn the failures into tests
        await r.say("Tick the two traces that failed, then click Add to tests", 1500);
        // Newest first: the second and third rows are the two that failed.
        for (const i of [1, 2]) await r.click(g.getByLabel("Select trace").filter({ visible: true }).nth(i), 600);
        await r.click(button(g, /^Add to tests/), 1500);
        await r.say("Pick the three evaluators, then click Add to tests", 1500);
        for (const name of Object.keys(judge)) {
          const box = dialog(g).getByRole("checkbox", { name }).first();
          if (!(await box.isChecked())) await r.click(box, 400);
        }
        const correctness = dialog(g).getByRole("checkbox", { name: /Correctness/ }).first();
        if ((await correctness.count()) && (await correctness.isChecked())) await r.click(correctness, 400);
        await r.wait(800);
        await r.shot("quickstart-add-to-tests");
        await r.click(dialog(g).getByRole("button", { name: /^Add to tests/ }).last(), 2500);
        await r.say("Each trace becomes a test on the agent's Tests tab", 2400);
        await close(r);

        // Run the tests, fix the prompt, run them again
        const runAll = async (shot: string, caption: string) => {
          await r.click(tab("Tests"), 1500);
          await r.say("Click Run all tests, then Start the run", 1200);
          await r.click(button(g, "Run all tests"), 1200);
          await r.click(button(g, "Start the run"), 1500);
          await dialog(g).getByRole("button", { name: "Rerun" }).waitFor({ timeout: 60_000 });
          await r.click(dialog(g).getByRole("button", { name: "Results", exact: true }), 1500);
          await r.say(caption, 3200);
          await r.shot(shot);
          // The run window's X has no name, and Escape does not close it.
          await r.click(g.locator('[data-tour="run-close"]'), 1200);
        };
        await runAll("quickstart-run-failed", "Both tests fail on No Answer Leak, the same mistake the tutor made on the chat page");
        await r.say("To fix it, click the Agent tab", 1200);
        await r.click(tab("Agent"), 1500);
        await r.say("Add this line to the end of the system prompt", 1200);
        await r.click(prompt, 300);
        await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
        await prompt.pressSequentially(`\n${q.fix_line}`, { delay: 30 });
        await r.wait(600);
        await r.say("Click Save", 900);
        await r.click(button(g, "Save"), 1800);
        // A toast stays while the pointer is on it.
        await g.mouse.move(700, 600, { steps: 12 });
        await g.getByText("Saved successfully").first().waitFor({ state: "hidden", timeout: 15_000 });
        await r.shot("quickstart-fix-prompt");
        await runAll("quickstart-run-passed", "Both tests pass. The tutor now gives a hint instead of the answer");
      },
    },
  ];
}
