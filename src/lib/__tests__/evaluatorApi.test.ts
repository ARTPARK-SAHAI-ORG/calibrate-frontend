import { signOut } from "next-auth/react";
import {
  isDefaultEvaluator,
  isOwnedEvaluator,
  canDeleteEvaluator,
  getEvaluatorErrorMessage,
  isEvaluatorNameConflict,
  fetchAllEvaluators,
  fetchAgentEvaluators,
  addEvaluatorsToAgent,
  detachEvaluatorFromAgent,
  saveEvaluatorTraceVariables,
  deleteEvaluator,
  deleteEvaluatorVersion,
  supportsEvaluatorVariables,
  type EvaluatorData,
  deleteEvaluatorWarning,
} from "../evaluatorApi";
import { clearAllRequestCaches } from "../requestCache";

jest.mock("next-auth/react", () => ({
  signOut: jest.fn(),
}));

function mockResponse(
  init: {
    ok?: boolean;
    status?: number;
    headers?: Record<string, string>;
    jsonBody?: unknown;
    textBody?: string;
  } = {},
): Response {
  const { ok = true, status = 200, headers = {}, jsonBody, textBody } = init;
  return {
    ok,
    status,
    headers: { get: (key: string) => headers[key.toLowerCase()] ?? null },
    json: async () => jsonBody,
    text: async () =>
      textBody ?? (jsonBody != null ? JSON.stringify(jsonBody) : ""),
  } as Response;
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_BACKEND_URL = "http://test-backend";
  (signOut as jest.Mock).mockClear();
  global.fetch = jest.fn();
  // fetchAllEvaluators dedupes in-flight calls via a module-level cache; reset
  // it so each test starts clean.
  clearAllRequestCaches();
});

describe("isDefaultEvaluator", () => {
  it("is true only when is_default is true, regardless of owner_user_id", () => {
    expect(
      isDefaultEvaluator({ is_default: true, owner_user_id: "org-1" }),
    ).toBe(true);
    expect(
      isDefaultEvaluator({ is_default: false, owner_user_id: "org-1" }),
    ).toBe(false);
    expect(isDefaultEvaluator({})).toBe(false);
  });

  it("is the exact inverse of isOwnedEvaluator", () => {
    for (const e of [{ is_default: true }, { is_default: false }, {}]) {
      expect(isDefaultEvaluator(e)).toBe(!isOwnedEvaluator(e));
    }
  });
});

describe("isOwnedEvaluator", () => {
  it("returns false for built-in defaults via is_default", () => {
    expect(isOwnedEvaluator({ is_default: true } as EvaluatorData)).toBe(false);
  });

  it("returns true for non-default evaluators via is_default", () => {
    expect(isOwnedEvaluator({ is_default: false } as EvaluatorData)).toBe(true);
  });

  it("ignores owner_user_id — a fork with an owner is still a default", () => {
    // Every evaluator now carries an owner_user_id, so only is_default counts.
    expect(
      isOwnedEvaluator({
        is_default: true,
        owner_user_id: "org-1",
      } as EvaluatorData),
    ).toBe(false);
    expect(
      isOwnedEvaluator({
        is_default: false,
        owner_user_id: "org-1",
      } as EvaluatorData),
    ).toBe(true);
  });
});

describe("canDeleteEvaluator", () => {
  it("refuses only an evaluator that says it cannot be deleted", () => {
    expect(canDeleteEvaluator({ is_protected: true })).toBe(false);
  });

  it("allows one that says it can", () => {
    expect(canDeleteEvaluator({ is_protected: false })).toBe(true);
  });

  it("allows one that says nothing, so an older response cannot lock it", () => {
    expect(canDeleteEvaluator({})).toBe(true);
    expect(canDeleteEvaluator({ is_protected: null })).toBe(true);
  });

  it("is unrelated to whether it is an org default", () => {
    expect(canDeleteEvaluator({ is_protected: true })).toBe(false);
    expect(isDefaultEvaluator({ is_default: true })).toBe(true);
  });
});

describe("getEvaluatorErrorMessage", () => {
  it("reads detail from a JSON error body", async () => {
    const message = await getEvaluatorErrorMessage(
      mockResponse({
        ok: false,
        status: 400,
        headers: { "content-type": "application/json" },
        jsonBody: { detail: "Bad request" },
      }),
      "fallback",
    );
    expect(message).toBe("Bad request");
  });

  it("falls back to response text when JSON has no detail", async () => {
    const message = await getEvaluatorErrorMessage(
      mockResponse({
        ok: false,
        status: 500,
        headers: { "content-type": "application/json" },
        jsonBody: { error: "nope" },
        textBody: "Server exploded",
      }),
      "fallback",
    );
    expect(message).toBe("Server exploded");
  });

  it("uses the fallback when the body is empty", async () => {
    const message = await getEvaluatorErrorMessage(
      mockResponse({ ok: false, status: 500, textBody: "" }),
      "fallback",
    );
    expect(message).toBe("fallback");
  });
});

describe("isEvaluatorNameConflict", () => {
  it("detects a 409 duplicate-name conflict", () => {
    expect(
      isEvaluatorNameConflict(
        mockResponse({ status: 409 }),
        "Evaluator name already exists",
      ),
    ).toBe(true);
  });

  it("returns false for other statuses or messages", () => {
    expect(
      isEvaluatorNameConflict(mockResponse({ status: 409 }), "Something else"),
    ).toBe(false);
    expect(
      isEvaluatorNameConflict(
        mockResponse({ status: 400 }),
        "Evaluator name already exists",
      ),
    ).toBe(false);
  });
});

describe("fetch helpers", () => {
  it("fetchAllEvaluators returns items from the paginated envelope", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({
        jsonBody: {
          items: [{ uuid: "ev-1", name: "Tone" }],
          total: 1,
          limit: 100,
          offset: 0,
        },
      }),
    );

    const items = await fetchAllEvaluators("token");
    expect(items).toEqual([{ uuid: "ev-1", name: "Tone" }]);
    expect(global.fetch).toHaveBeenCalledWith(
      "http://test-backend/evaluators?include_defaults=true",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("fetchAllEvaluators dedupes concurrent callers into one request", async () => {
    let resolveFetch: (v: unknown) => void = () => {};
    (global.fetch as jest.Mock).mockReturnValueOnce(
      new Promise((res) => {
        resolveFetch = res;
      }),
    );

    const p1 = fetchAllEvaluators("token");
    const p2 = fetchAllEvaluators("token");

    resolveFetch(mockResponse({ jsonBody: { items: [{ uuid: "ev-1" }] } }));
    const [a, b] = await Promise.all([p1, p2]);

    expect(a).toEqual([{ uuid: "ev-1" }]);
    expect(b).toEqual([{ uuid: "ev-1" }]);
    // The three consumers (evaluators page, Evaluators tab, Tests tab) that
    // mount together share a single network request.
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("fetchAllEvaluators signs out and returns [] on 401", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 401 }),
    );

    const items = await fetchAllEvaluators("token");
    expect(items).toEqual([]);
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/login?callbackUrl=%2F" });
  });

  it("fetchAllEvaluators throws on other failures", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 500 }),
    );

    await expect(fetchAllEvaluators("token")).rejects.toThrow(
      "Failed to fetch evaluators",
    );
  });

  it("addEvaluatorsToAgent signs out on 401", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 401 }),
    );

    await addEvaluatorsToAgent("agent-1", ["ev-1"], "token");
    expect(signOut).toHaveBeenCalled();
  });

  it("addEvaluatorsToAgent throws with backend detail on failure", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({
        ok: false,
        status: 404,
        headers: { "content-type": "application/json" },
        jsonBody: { detail: "Evaluator not found" },
      }),
    );

    await expect(
      addEvaluatorsToAgent("agent-1", ["ev-3"], "token"),
    ).rejects.toThrow("Evaluator not found");
  });

  it("detachEvaluatorFromAgent throws on failure", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 500, textBody: "nope" }),
    );

    await expect(
      detachEvaluatorFromAgent("agent-1", "ev-3", "token"),
    ).rejects.toThrow("nope");
  });

  it("deleteEvaluator throws on failure", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 500, textBody: "nope" }),
    );

    await expect(deleteEvaluator("ev-3", "token")).rejects.toThrow("nope");
  });

  it("deleteEvaluatorVersion calls the version address", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(mockResponse({}));

    await deleteEvaluatorVersion("ev-3", "ver-2", "token");

    expect(global.fetch).toHaveBeenCalledWith(
      "http://test-backend/evaluators/ev-3/versions/ver-2",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("deleteEvaluatorVersion passes the backend's reason on", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({
        ok: false,
        status: 400,
        headers: { "content-type": "application/json" },
        jsonBody: {
          detail:
            "Cannot delete the live version. Set another version live first.",
        },
      }),
    );

    await expect(
      deleteEvaluatorVersion("ev-3", "ver-1", "token"),
    ).rejects.toThrow("Cannot delete the live version.");
  });

  it("fetchAgentEvaluators signs out and returns [] on 401", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 401 }),
    );

    const items = await fetchAgentEvaluators("agent-1", "token");
    expect(items).toEqual([]);
    expect(signOut).toHaveBeenCalled();
  });

  it("fetchAgentEvaluators returns items for an agent", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({
        jsonBody: {
          items: [{ uuid: "ev-2", name: "Policy", is_default: true }],
          total: 1,
          limit: 100,
          offset: 0,
        },
      }),
    );

    const items = await fetchAgentEvaluators("agent-1", "token");
    expect(items).toEqual([{ uuid: "ev-2", name: "Policy", is_default: true }]);
  });

  it("addEvaluatorsToAgent POSTs the evaluator_ids array", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ jsonBody: { linked: ["ev-3"], already_linked: [] } }),
    );

    const result = await addEvaluatorsToAgent("agent-1", ["ev-3"], "token");

    expect(result.linked).toEqual(["ev-3"]);
    expect(global.fetch).toHaveBeenCalledWith(
      "http://test-backend/agents/agent-1/evaluators",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ evaluator_ids: ["ev-3"] }),
      }),
    );
  });

  it("detachEvaluatorFromAgent DELETEs the link", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(mockResponse());

    await detachEvaluatorFromAgent("agent-1", "ev-3", "token");

    expect(global.fetch).toHaveBeenCalledWith(
      "http://test-backend/agents/agent-1/evaluators/ev-3",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("saveEvaluatorTraceVariables PUTs the whole map", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(mockResponse());

    await saveEvaluatorTraceVariables(
      "agent-1",
      "ev-3",
      { ai_reply: "output.response" },
      "token",
    );

    expect(global.fetch).toHaveBeenCalledWith(
      "http://test-backend/agents/agent-1/evaluators/ev-3/trace-variables",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          trace_variables: { ai_reply: "output.response" },
        }),
      }),
    );
  });

  it("saveEvaluatorTraceVariables signs out on 401 without throwing", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 401 }),
    );

    await expect(
      saveEvaluatorTraceVariables("agent-1", "ev-3", {}, "token"),
    ).resolves.toBeUndefined();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("saveEvaluatorTraceVariables throws the backend's detail", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({
        ok: false,
        status: 422,
        headers: { "content-type": "application/json" },
        jsonBody: { detail: "Unknown trace value" },
      }),
    );

    await expect(
      saveEvaluatorTraceVariables("agent-1", "ev-3", {}, "token"),
    ).rejects.toThrow("Unknown trace value");
  });

  it("deleteEvaluator DELETEs the evaluator record", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(mockResponse());

    await deleteEvaluator("ev-3", "token");

    expect(global.fetch).toHaveBeenCalledWith(
      "http://test-backend/evaluators/ev-3",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("mutation helpers sign out on 401 without throwing", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(
      mockResponse({ ok: false, status: 401 }),
    );

    await expect(
      addEvaluatorsToAgent("agent-1", ["ev-3"], "token"),
    ).resolves.toEqual({ linked: [], already_linked: [] });
    await expect(
      detachEvaluatorFromAgent("agent-1", "ev-3", "token"),
    ).resolves.toBeUndefined();
    await expect(deleteEvaluator("ev-3", "token")).resolves.toBeUndefined();
    expect(signOut).toHaveBeenCalledTimes(3);
  });
});

describe("supportsEvaluatorVariables", () => {
  it("allows variables on the LLM-judged types and the tool call judge, and no others", () => {
    expect(supportsEvaluatorVariables("llm")).toBe(true);
    expect(supportsEvaluatorVariables("llm-general")).toBe(true);
    expect(supportsEvaluatorVariables("tool-call")).toBe(true);
    expect(supportsEvaluatorVariables("stt")).toBe(false);
    expect(supportsEvaluatorVariables("tts")).toBe(false);
    expect(supportsEvaluatorVariables("conversation")).toBe(false);
    expect(supportsEvaluatorVariables(undefined)).toBe(false);
    expect(supportsEvaluatorVariables(null)).toBe(false);
  });
});


describe("deleteEvaluatorWarning", () => {
  it("names the evaluator and says it leaves everywhere it is used", () => {
    expect(deleteEvaluatorWarning("Tone check")).toBe(
      'Permanently deleting "Tone check" will remove it from everywhere it is used and cannot be undone.',
    );
  });
});
