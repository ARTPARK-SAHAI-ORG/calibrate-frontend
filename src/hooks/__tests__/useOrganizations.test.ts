// The address on screen decides which workspace the page is in, so the tests
// set it per case. Everything else about next/navigation is unused here.
let pathname = "/";

jest.mock("next/navigation", () => ({
  __esModule: true,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect: jest.fn(),
  notFound: jest.fn(),
}));

import { renderHook, act, waitFor } from "@testing-library/react";
import {
  useOrganizations,
  useActiveOrgUuid,
  useOrgMembers,
  useWorkspaceApiKeys,
  useProviderKeys,
  clearOrgsCache,
  seedOrgsCache,
  fetchOrganizationsDedup,
} from "@/hooks/useOrganizations";
import { apiClient, apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { clearOrgLimitsCache } from "@/hooks/useOrgLimits";
import { clearEnabledProvidersCache } from "@/hooks/useEnabledProviders";
import {
  ACTIVE_ORG_CHANGED_EVENT,
  ACTIVE_ORG_UUID_KEY,
  ORGANIZATIONS_CHANGED_EVENT,
  setActiveOrgUuid,
  type Organization,
  type OrganizationMember,
  type OrganizationApiKeyWithSecret,
} from "@/lib/orgs";
import { reportError } from "@/lib/reportError";
import { clearAllRequestCaches } from "@/lib/requestCache";

// Use relative specifiers here (not the "@/" alias): next/jest's SWC
// transform rewrites "@/..." to relative paths only in import/export
// declarations, not in arbitrary string arguments like jest.mock()'s first
// argument. Jest's own resolver has no moduleNameMapper for "@/", so
// jest.mock("@/lib/api", ...) fails to resolve. Jest mocks are keyed by the
// resolved absolute file path though, so a relative specifier here still
// intercepts the hook's "@/lib/api" import (same underlying file).
jest.mock("../../lib/api", () => ({
  apiClient: jest.fn(),
  apiDelete: jest.fn(),
  apiGet: jest.fn(),
  apiPost: jest.fn(),
  apiPut: jest.fn(),
  getBackendUrl: () => "http://backend",
  getDefaultHeaders: () => ({ Authorization: "Bearer tok", "X-Org-UUID": "x" }),
}));

jest.mock("../useOrgLimits", () => ({
  clearOrgLimitsCache: jest.fn(),
}));

jest.mock("../useEnabledProviders", () => ({
  clearEnabledProvidersCache: jest.fn(),
}));

jest.mock("../../lib/orgs", () => {
  const actual = jest.requireActual("../../lib/orgs");
  return {
    ...actual,
    setActiveOrgUuid: jest.fn(),
    notifyOrganizationsChanged: jest.fn(actual.notifyOrganizationsChanged),
  };
});

jest.mock("../../lib/reportError", () => ({
  reportError: jest.fn(),
}));

const mockApiGet = apiGet as jest.Mock;
const mockApiPost = apiPost as jest.Mock;
const mockApiClient = apiClient as jest.Mock;
const mockApiDelete = apiDelete as jest.Mock;
const mockSetActiveOrgUuid = setActiveOrgUuid as jest.Mock;

// A workspace id is always a uuid: a first part of the address shaped like
// anything else is deliberately not read as a workspace.
const ORG_IN_ADDRESS = "8f3c1a2b-4d5e-4f6a-8b9c-0d1e2f3a4b5c";
const ORG_LAST_OPENED = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

const org1: Organization = {
  uuid: "org-1",
  name: "Org One",
  is_personal: true,
  created_by_user_id: "u1",
  member_role: "owner",
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
};

const org2: Organization = {
  uuid: "org-2",
  name: "Org Two",
  is_personal: false,
  created_by_user_id: "u1",
  member_role: "admin",
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
};

describe("useOrganizations hooks", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pathname = "/";
    window.localStorage.clear();
    clearOrgsCache();
    // useOrgMembers / useWorkspaceApiKeys cache at module scope keyed by token;
    // wipe between tests so each case starts from a clean fetch.
    clearAllRequestCaches();
  });

  describe("clearOrgsCache / seedOrgsCache / fetchOrganizationsDedup", () => {
    it("fetches and caches organizations", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const result = await fetchOrganizationsDedup("token-a");
      expect(result).toEqual([org1]);
      expect(mockApiGet).toHaveBeenCalledWith("/organizations", "token-a");
    });

    it("dedupes concurrent in-flight fetches for the same token", async () => {
      let resolveFn: (v: Organization[]) => void;
      mockApiGet.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFn = resolve;
        }),
      );
      const p1 = fetchOrganizationsDedup("token-b");
      const p2 = fetchOrganizationsDedup("token-b");
      resolveFn!([org2]);
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toEqual([org2]);
      expect(r2).toEqual([org2]);
      expect(mockApiGet).toHaveBeenCalledTimes(1);
    });

    it("returns null and reports error on failure", async () => {
      mockApiGet.mockRejectedValueOnce(new Error("boom"));
      const result = await fetchOrganizationsDedup("token-c");
      expect(result).toBeNull();
      expect(reportError).toHaveBeenCalledWith(
        "Error fetching organizations:",
        expect.any(Error),
      );
    });

    it("seedOrgsCache seeds a fresh cache used to hydrate a new hook instance", async () => {
      seedOrgsCache([org1, org2], "seeded-token");
      const { result } = renderHook(() => useOrganizations("seeded-token"));
      // Hydrated synchronously from cache, no loading flash.
      expect(result.current.isLoading).toBe(false);
      expect(result.current.organizations).toEqual([org1, org2]);
    });
  });

  describe("useOrganizations", () => {
    it("does nothing when accessToken is null/undefined", async () => {
      const { result } = renderHook(() => useOrganizations(null));
      // The mount effect bails out early for a null token without ever
      // calling setIsLoading(false), so isLoading stays at its initial
      // (true) value until something explicitly calls refetch().
      expect(result.current.isLoading).toBe(true);
      expect(result.current.organizations).toEqual([]);

      const created = await act(async () =>
        result.current.createOrganization("x"),
      );
      expect(created).toBeNull();

      const renamed = await act(async () =>
        result.current.updateOrganization("u", { name: "x" }),
      );
      expect(renamed).toBeNull();
      expect(
        await act(async () =>
          result.current.uploadLogo("u", new File([], "a")),
        ),
      ).toBeNull();
      expect(await act(async () => result.current.removeLogo("u"))).toBeNull();

      const refetched = await act(async () => result.current.refetch());
      expect(refetched).toBeNull();
      // refetch() itself does set isLoading false when accessToken is null.
      expect(result.current.isLoading).toBe(false);
    });

    it("fetches organizations on mount and sets loading states", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result } = renderHook(() => useOrganizations("tok"));
      expect(result.current.isLoading).toBe(true);

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.organizations).toEqual([org1]);
      expect(result.current.error).toBeNull();
    });

    it("sets an error when the fetch fails", async () => {
      mockApiGet.mockRejectedValueOnce(new Error("fail"));
      const { result } = renderHook(() => useOrganizations("tok-err"));

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.error).toBe("Failed to load workspaces");
      expect(result.current.organizations).toEqual([]);
    });

    it("skips the mount fetch when a fresh cache already exists for the token", async () => {
      seedOrgsCache([org1], "cached-tok");
      const { result } = renderHook(() => useOrganizations("cached-tok"));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.organizations).toEqual([org1]);
      // Wait a tick to ensure no fetch happens.
      await waitFor(() => expect(mockApiGet).not.toHaveBeenCalled());
    });

    it("hydrates from the cache while the token is still being read", async () => {
      // The first render of every mount has a null token; a cached list must
      // show at once, or callers flash their loading state on every page.
      seedOrgsCache([org1], "cached-tok");
      const { result } = renderHook(() => useOrganizations(null));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.organizations).toEqual([org1]);
    });

    it("adopts a cache that lands after mount, instead of loading forever", async () => {
      const { result, rerender } = renderHook(
        ({ token }: { token: string | null }) => useOrganizations(token),
        { initialProps: { token: null as string | null } },
      );
      expect(result.current.isLoading).toBe(true);

      // The bootstrapper's fetch lands while this instance sits tokenless.
      seedOrgsCache([org1], "cached-tok");
      rerender({ token: "cached-tok" });

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.organizations).toEqual([org1]);
      expect(mockApiGet).not.toHaveBeenCalled();
    });

    it("createOrganization posts, updates state/cache, and notifies other instances", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiPost.mockResolvedValueOnce(org2);
      let created: Organization | null = null;
      await act(async () => {
        created = await result.current.createOrganization("Org Two");
      });
      expect(created).toEqual(org2);
      expect(mockApiPost).toHaveBeenCalledWith("/organizations", "tok", {
        name: "Org Two",
      });
      expect(result.current.organizations).toEqual([org1, org2]);
    });

    it("createOrganization reports and rethrows on failure", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      const err = new Error("create failed");
      mockApiPost.mockRejectedValueOnce(err);
      await expect(
        act(async () => {
          await result.current.createOrganization("bad");
        }),
      ).rejects.toThrow("create failed");
      expect(reportError).toHaveBeenCalledWith(
        "Error creating organization:",
        err,
      );
    });

    it("updateOrganization patches, updates matching entry, and notifies", async () => {
      mockApiGet.mockResolvedValueOnce([org1, org2]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      const renamedOrg = { ...org1, name: "Renamed" };
      mockApiClient.mockResolvedValueOnce(renamedOrg);
      let updated: Organization | null = null;
      await act(async () => {
        updated = await result.current.updateOrganization("org-1", {
          name: "Renamed",
        });
      });
      expect(updated).toEqual(renamedOrg);
      expect(mockApiClient).toHaveBeenCalledWith(
        "/organizations/org-1",
        "tok",
        {
          method: "PATCH",
          body: { name: "Renamed" },
        },
      );
      expect(result.current.organizations).toEqual([renamedOrg, org2]);
    });

    it("updateOrganization reports and rethrows on failure", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      const err = new Error("rename failed");
      mockApiClient.mockRejectedValueOnce(err);
      await expect(
        act(async () => {
          await result.current.updateOrganization("org-1", { name: "bad" });
        }),
      ).rejects.toThrow("rename failed");
      expect(reportError).toHaveBeenCalledWith(
        "Error updating organization:",
        err,
      );
    });

    it("updateOrganization sends only what it was given", async () => {
      mockApiGet.mockResolvedValueOnce([org1, org2]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      const settings = {
        model_benchmarking: { run_models_in_parallel: false },
      };
      const changed = { ...org1, settings };
      mockApiClient.mockResolvedValueOnce(changed);
      await act(async () => {
        await result.current.updateOrganization("org-1", { settings });
      });

      // The name must not travel with it: sending one thing cannot overwrite
      // another.
      expect(mockApiClient).toHaveBeenCalledWith(
        "/organizations/org-1",
        "tok",
        {
          method: "PATCH",
          body: { settings },
        },
      );
      expect(result.current.organizations).toEqual([changed, org2]);
    });

    describe("the logo", () => {
      const fetchMock = jest.fn();
      beforeEach(() => {
        global.fetch = fetchMock as unknown as typeof fetch;
        fetchMock.mockReset();
      });

      it("uploadLogo sends the file without the workspace header and stores the answer", async () => {
        mockApiGet.mockResolvedValueOnce([org1, org2]);
        const { result } = renderHook(() => useOrganizations("tok"));
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        const withLogo = { ...org1, logo_url: "https://x/logo.png" };
        fetchMock.mockResolvedValueOnce({
          ok: true,
          json: async () => withLogo,
        });
        const file = new File(["png"], "logo.png", { type: "image/png" });
        let updated: Organization | null = null;
        await act(async () => {
          updated = await result.current.uploadLogo("org-1", file);
        });

        expect(updated).toEqual(withLogo);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("http://backend/organizations/org-1/logo");
        expect(init.method).toBe("POST");
        expect(init.headers).toEqual({ Authorization: "Bearer tok" });
        expect((init.body as FormData).get("file")).toBe(file);
        expect(result.current.organizations).toEqual([withLogo, org2]);
      });

      it("uploadLogo rethrows the backend's reason", async () => {
        mockApiGet.mockResolvedValueOnce([org1]);
        const { result } = renderHook(() => useOrganizations("tok"));
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        fetchMock.mockResolvedValueOnce({
          ok: false,
          status: 413,
          json: async () => ({ detail: "The logo is larger than 5 MB" }),
        });
        await expect(
          act(async () => {
            await result.current.uploadLogo("org-1", new File([], "a.png"));
          }),
        ).rejects.toThrow("The logo is larger than 5 MB");
        await waitFor(() =>
          expect(reportError).toHaveBeenCalledWith(
            "Error uploading workspace logo:",
            expect.any(Error),
          ),
        );
      });

      it("removeLogo deletes it and stores the answer", async () => {
        mockApiGet.mockResolvedValueOnce([{ ...org1, logo_url: "u" }]);
        const { result } = renderHook(() => useOrganizations("tok"));
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        const without = { ...org1, logo_url: null };
        mockApiClient.mockResolvedValueOnce(without);
        await act(async () => {
          await result.current.removeLogo("org-1");
        });
        expect(mockApiClient).toHaveBeenCalledWith(
          "/organizations/org-1/logo",
          "tok",
          { method: "DELETE" },
        );
        expect(result.current.organizations).toEqual([without]);
      });

      it("removeLogo reports and rethrows on failure", async () => {
        mockApiGet.mockResolvedValueOnce([org1]);
        const { result } = renderHook(() => useOrganizations("tok"));
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        mockApiClient.mockRejectedValueOnce(new Error("nope"));
        await expect(
          act(async () => {
            await result.current.removeLogo("org-1");
          }),
        ).rejects.toThrow("nope");
        expect(reportError).toHaveBeenCalledWith(
          "Error removing workspace logo:",
          expect.any(Error),
        );
      });
    });

    it("refetches when another instance dispatches ORGANIZATIONS_CHANGED_EVENT with a different source", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiGet.mockResolvedValueOnce([org1, org2]);
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(ORGANIZATIONS_CHANGED_EVENT, {
            detail: { source: Symbol("other-instance") },
          }),
        );
      });
      await waitFor(() =>
        expect(result.current.organizations).toEqual([org1, org2]),
      );
    });

    it("skips refetch when the event's source matches its own instance (createOrganization path)", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiGet.mockClear();
      mockApiPost.mockResolvedValueOnce(org2);
      await act(async () => {
        await result.current.createOrganization("Org Two");
      });
      // The instance's own notifyOrganizationsChanged should not trigger
      // an additional refetch (apiGet not called again).
      expect(mockApiGet).not.toHaveBeenCalled();
    });

    it("cleans up the ORGANIZATIONS_CHANGED_EVENT listener on unmount", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result, unmount } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      const removeSpy = jest.spyOn(window, "removeEventListener");
      unmount();
      expect(removeSpy).toHaveBeenCalledWith(
        ORGANIZATIONS_CHANGED_EVENT,
        expect.any(Function),
      );
      removeSpy.mockRestore();
    });

    it("event handler falls back to getActiveOrgUuid-less refetch when detail is undefined", async () => {
      mockApiGet.mockResolvedValueOnce([org1]);
      const { result } = renderHook(() => useOrganizations("tok"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiGet.mockResolvedValueOnce([org1, org2]);
      await act(async () => {
        window.dispatchEvent(new CustomEvent(ORGANIZATIONS_CHANGED_EVENT));
      });
      await waitFor(() =>
        expect(result.current.organizations).toEqual([org1, org2]),
      );
    });
  });

  describe("useActiveOrgUuid", () => {
    it("uses the workspace in the address, right on the first render", () => {
      pathname = `/${ORG_IN_ADDRESS}/agents`;
      window.localStorage.setItem(ACTIVE_ORG_UUID_KEY, ORG_LAST_OPENED);

      const { result } = renderHook(() => useActiveOrgUuid());

      expect(result.current[0]).toBe(ORG_IN_ADDRESS);
    });

    it("stays on the workspace in the address when another one is opened elsewhere", () => {
      pathname = `/${ORG_IN_ADDRESS}/agents`;
      const { result } = renderHook(() => useActiveOrgUuid());

      act(() => {
        window.dispatchEvent(
          new CustomEvent(ACTIVE_ORG_CHANGED_EVENT, {
            detail: { uuid: ORG_LAST_OPENED },
          }),
        );
      });

      expect(result.current[0]).toBe(ORG_IN_ADDRESS);
    });

    it("uses the workspace last opened when the address names none", async () => {
      pathname = "/login";
      window.localStorage.setItem(ACTIVE_ORG_UUID_KEY, ORG_LAST_OPENED);

      const { result } = renderHook(() => useActiveOrgUuid());

      await waitFor(() => expect(result.current[0]).toBe(ORG_LAST_OPENED));
    });

    it("does not read a first part of the address that is not a workspace", async () => {
      pathname = "/agents";
      window.localStorage.setItem(ACTIVE_ORG_UUID_KEY, ORG_LAST_OPENED);

      const { result } = renderHook(() => useActiveOrgUuid());

      await waitFor(() => expect(result.current[0]).toBe(ORG_LAST_OPENED));
    });

    it("follows the workspace change while the address names none", async () => {
      pathname = "/login";
      window.localStorage.setItem(ACTIVE_ORG_UUID_KEY, ORG_LAST_OPENED);
      const { result } = renderHook(() => useActiveOrgUuid());
      await waitFor(() => expect(result.current[0]).toBe(ORG_LAST_OPENED));

      act(() => {
        window.dispatchEvent(
          new CustomEvent(ACTIVE_ORG_CHANGED_EVENT, {
            detail: { uuid: ORG_IN_ADDRESS },
          }),
        );
      });

      expect(result.current[0]).toBe(ORG_IN_ADDRESS);
    });

    it("reads the stored workspace when the change carries none", async () => {
      pathname = "/login";
      window.localStorage.setItem(ACTIVE_ORG_UUID_KEY, ORG_LAST_OPENED);
      const { result } = renderHook(() => useActiveOrgUuid());
      await waitFor(() => expect(result.current[0]).toBe(ORG_LAST_OPENED));

      window.localStorage.setItem(ACTIVE_ORG_UUID_KEY, ORG_IN_ADDRESS);
      act(() => {
        window.dispatchEvent(new CustomEvent(ACTIVE_ORG_CHANGED_EVENT));
      });

      expect(result.current[0]).toBe(ORG_IN_ADDRESS);
    });

    it("has nothing to report when the address names none and none was opened", async () => {
      pathname = "/login";
      const { result } = renderHook(() => useActiveOrgUuid());
      await waitFor(() => expect(result.current[0]).toBeNull());
    });

    it("exposes persistActiveOrgUuid (setActiveOrgUuid) as the setter", () => {
      const { result } = renderHook(() => useActiveOrgUuid());
      act(() => {
        result.current[1](ORG_IN_ADDRESS);
      });
      expect(mockSetActiveOrgUuid).toHaveBeenCalledWith(ORG_IN_ADDRESS);
    });

    it("removes the event listener on unmount", async () => {
      pathname = "/login";
      const { unmount } = renderHook(() => useActiveOrgUuid());
      const removeSpy = jest.spyOn(window, "removeEventListener");
      unmount();
      expect(removeSpy).toHaveBeenCalledWith(
        ACTIVE_ORG_CHANGED_EVENT,
        expect.any(Function),
      );
      removeSpy.mockRestore();
    });
  });

  describe("useOrgMembers", () => {
    const member: OrganizationMember = {
      user_id: "u1",
      email: "a@b.com",
      first_name: "A",
      last_name: "B",
      role: "owner",
      created_at: "2024-01-01",
    };

    it("clears members and skips fetch when accessToken or orgUuid is missing", async () => {
      const { result, rerender } = renderHook(
        ({ token, uuid }) => useOrgMembers(token, uuid),
        {
          initialProps: {
            token: null as string | null,
            uuid: null as string | null,
          },
        },
      );
      expect(result.current.isLoading).toBe(false);
      expect(result.current.members).toEqual([]);

      rerender({ token: "tok", uuid: null });
      expect(result.current.members).toEqual([]);
      expect(mockApiGet).not.toHaveBeenCalled();
    });

    it("fetches members successfully", async () => {
      mockApiGet.mockResolvedValueOnce([member]);
      const { result } = renderHook(() => useOrgMembers("tok", "org-1"));
      expect(result.current.isLoading).toBe(true);

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.members).toEqual([member]);
      expect(mockApiGet).toHaveBeenCalledWith(
        "/organizations/org-1/members",
        "tok",
      );
    });

    it("sets error message from an Error instance on fetch failure", async () => {
      mockApiGet.mockRejectedValueOnce(new Error("members failed"));
      const { result } = renderHook(() => useOrgMembers("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.error).toBe("members failed");
      expect(reportError).toHaveBeenCalledWith(
        "Error fetching members:",
        expect.any(Error),
      );
    });

    it("sets a generic error message when a non-Error is thrown", async () => {
      mockApiGet.mockRejectedValueOnce("weird failure");
      const { result } = renderHook(() => useOrgMembers("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.error).toBe("Failed to load members");
    });

    it("addMember posts and appends to the list", async () => {
      mockApiGet.mockResolvedValueOnce([]);
      const { result } = renderHook(() => useOrgMembers("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiPost.mockResolvedValueOnce(member);
      let added: OrganizationMember | null = null;
      await act(async () => {
        added = await result.current.addMember("a@b.com");
      });
      expect(added).toEqual(member);
      expect(mockApiPost).toHaveBeenCalledWith(
        "/organizations/org-1/members",
        "tok",
        { email: "a@b.com" },
      );
      expect(result.current.members).toEqual([member]);
    });

    // It used to answer null here, which a caller could not tell apart from a
    // member who was added, so the reader was told everybody was in when
    // nobody was. It throws now, the same as removeMember.
    it("addMember refuses when there is no sign-in or no workspace", async () => {
      const { result } = renderHook(() => useOrgMembers(null, null));
      await expect(result.current.addMember("x@y.com")).rejects.toThrow(
        "Not signed in",
      );
      expect(mockApiPost).not.toHaveBeenCalled();
    });

    it("removeMember deletes and filters the list", async () => {
      mockApiGet.mockResolvedValueOnce([member]);
      const { result } = renderHook(() => useOrgMembers("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiDelete.mockResolvedValueOnce(undefined);
      await act(async () => {
        await result.current.removeMember("u1");
      });
      expect(mockApiDelete).toHaveBeenCalledWith(
        "/organizations/org-1/members/u1",
        "tok",
      );
      expect(result.current.members).toEqual([]);
    });

    it("removeMember throws when not signed in", async () => {
      const { result } = renderHook(() => useOrgMembers(null, null));
      await expect(
        act(async () => {
          await result.current.removeMember("u1");
        }),
      ).rejects.toThrow("Not signed in");
    });

    it("dedupes concurrent mounts for the same token+org into one request", async () => {
      mockApiGet.mockResolvedValue([member]);
      const a = renderHook(() => useOrgMembers("tok", "org-1"));
      const b = renderHook(() => useOrgMembers("tok", "org-1"));

      await waitFor(() => expect(a.result.current.isLoading).toBe(false));
      await waitFor(() => expect(b.result.current.isLoading).toBe(false));

      expect(mockApiGet).toHaveBeenCalledTimes(1);
    });

    it("hydrates a later mount from cache without refetching", async () => {
      mockApiGet.mockResolvedValue([member]);
      const first = renderHook(() => useOrgMembers("tok", "org-1"));
      await waitFor(() => expect(first.result.current.isLoading).toBe(false));
      expect(mockApiGet).toHaveBeenCalledTimes(1);

      const second = renderHook(() => useOrgMembers("tok", "org-1"));
      expect(second.result.current.isLoading).toBe(false);
      expect(second.result.current.members).toEqual([member]);
      expect(mockApiGet).toHaveBeenCalledTimes(1);
    });

    it("addMember updates the cache so a remount shows the appended member", async () => {
      mockApiGet.mockResolvedValue([member]);
      const { result } = renderHook(() => useOrgMembers("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      const newMember: OrganizationMember = {
        ...member,
        user_id: "u2",
        email: "c@d.com",
      };
      mockApiPost.mockResolvedValueOnce(newMember);
      await act(async () => {
        await result.current.addMember("c@d.com");
      });

      const again = renderHook(() => useOrgMembers("tok", "org-1"));
      expect(again.result.current.members.map((m) => m.user_id)).toEqual([
        "u1",
        "u2",
      ]);
      expect(mockApiGet).toHaveBeenCalledTimes(1);
    });
  });

  describe("useWorkspaceApiKeys", () => {
    const keyWithSecret: OrganizationApiKeyWithSecret = {
      uuid: "k1",
      name: "CI key",
      last_four: "ab12",
      masked_key: "sk_****ab12",
      last_used_at: null,
      created_at: "2024-01-01",
      updated_at: "2024-01-01",
      key: "sk_full_plaintext_secret",
    };

    it("clears keys and skips fetch when accessToken or orgUuid missing", async () => {
      const { result } = renderHook(() => useWorkspaceApiKeys(null, null));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.apiKeys).toEqual([]);
      expect(mockApiGet).not.toHaveBeenCalled();
    });

    it("fetches api keys successfully", async () => {
      const { key: _key, ...masked } = keyWithSecret;
      void _key;
      mockApiGet.mockResolvedValueOnce([masked]);
      const { result } = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      expect(result.current.isLoading).toBe(true);

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.apiKeys).toEqual([masked]);
      expect(mockApiGet).toHaveBeenCalledWith("/api-keys", "tok");
    });

    it("sets error message from an Error instance on fetch failure", async () => {
      mockApiGet.mockRejectedValueOnce(new Error("keys failed"));
      const { result } = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.error).toBe("keys failed");
      expect(reportError).toHaveBeenCalledWith(
        "Error fetching API keys:",
        expect.any(Error),
      );
    });

    it("sets a generic error message when a non-Error is thrown", async () => {
      mockApiGet.mockRejectedValueOnce("weird failure");
      const { result } = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.error).toBe("Failed to load API keys");
    });

    it("createApiKey posts, strips the secret from stored list, and returns the full response", async () => {
      mockApiGet.mockResolvedValueOnce([]);
      const { result } = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiPost.mockResolvedValueOnce(keyWithSecret);
      let created: OrganizationApiKeyWithSecret | null = null;
      await act(async () => {
        created = await result.current.createApiKey("CI key");
      });
      expect(created).toEqual(keyWithSecret);
      expect(mockApiPost).toHaveBeenCalledWith("/api-keys", "tok", {
        name: "CI key",
      });
      expect(result.current.apiKeys).toEqual([
        {
          uuid: "k1",
          name: "CI key",
          last_four: "ab12",
          masked_key: "sk_****ab12",
          last_used_at: null,
          created_at: "2024-01-01",
          updated_at: "2024-01-01",
        },
      ]);
    });

    it("createApiKey throws when not signed in", async () => {
      const { result } = renderHook(() => useWorkspaceApiKeys(null, null));
      await expect(
        act(async () => {
          await result.current.createApiKey("x");
        }),
      ).rejects.toThrow("Not signed in");
    });

    it("revokeApiKey deletes and filters the list", async () => {
      const { key: _key, ...masked } = keyWithSecret;
      void _key;
      mockApiGet.mockResolvedValueOnce([masked]);
      const { result } = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiDelete.mockResolvedValueOnce(undefined);
      await act(async () => {
        await result.current.revokeApiKey("k1");
      });
      expect(mockApiDelete).toHaveBeenCalledWith("/api-keys/k1", "tok");
      expect(result.current.apiKeys).toEqual([]);
    });

    it("revokeApiKey throws when not signed in", async () => {
      const { result } = renderHook(() => useWorkspaceApiKeys(null, null));
      await expect(
        act(async () => {
          await result.current.revokeApiKey("k1");
        }),
      ).rejects.toThrow("Not signed in");
    });

    it("dedupes concurrent mounts and hydrates a later mount from cache", async () => {
      const { key: _key, ...masked } = keyWithSecret;
      void _key;
      mockApiGet.mockResolvedValue([masked]);

      const a = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      const b = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      await waitFor(() => expect(a.result.current.isLoading).toBe(false));
      await waitFor(() => expect(b.result.current.isLoading).toBe(false));
      expect(mockApiGet).toHaveBeenCalledTimes(1);

      const later = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      expect(later.result.current.isLoading).toBe(false);
      expect(later.result.current.apiKeys).toEqual([masked]);
      expect(mockApiGet).toHaveBeenCalledTimes(1);
    });

    it("revoke updates the cache so a remount shows the pruned list", async () => {
      const { key: _key, ...masked } = keyWithSecret;
      void _key;
      mockApiGet.mockResolvedValue([masked]);
      const { result } = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiDelete.mockResolvedValueOnce(undefined);
      await act(async () => {
        await result.current.revokeApiKey("k1");
      });

      const again = renderHook(() => useWorkspaceApiKeys("tok", "org-1"));
      expect(again.result.current.apiKeys).toEqual([]);
      expect(mockApiGet).toHaveBeenCalledTimes(1);
    });
  });

  describe("useProviderKeys", () => {
    const openrouter = {
      provider: "openrouter" as const,
      masked_value: "sk-or-****1234",
      updated_at: "2024-01-01",
    };

    it("skips the fetch when accessToken or orgUuid is missing", () => {
      const { result } = renderHook(() => useProviderKeys(null, null));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.keys).toEqual([]);
      expect(result.current.usesOwnKeys).toBe(false);
      expect(mockApiGet).not.toHaveBeenCalled();
    });

    it("loads the saved keys", async () => {
      mockApiGet.mockResolvedValueOnce({
        uses_own_keys: true,
        keys: [openrouter],
      });
      const { result } = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.keys).toEqual([openrouter]);
      expect(result.current.usesOwnKeys).toBe(true);
      expect(mockApiGet).toHaveBeenCalledWith("/provider-keys", "tok");
    });

    it("reuses the stored keys on the next mount", async () => {
      mockApiGet.mockResolvedValueOnce({
        uses_own_keys: true,
        keys: [openrouter],
      });
      const first = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(first.result.current.isLoading).toBe(false));
      first.unmount();

      const again = renderHook(() => useProviderKeys("tok", "org-1"));
      expect(again.result.current.isLoading).toBe(false);
      expect(again.result.current.keys).toEqual([openrouter]);
      expect(mockApiGet).toHaveBeenCalledTimes(1);
    });

    it("asks the backend again on refetch instead of reusing the stored keys", async () => {
      mockApiGet.mockResolvedValueOnce({ uses_own_keys: false, keys: [] });
      const { result } = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiGet.mockResolvedValueOnce({
        uses_own_keys: true,
        keys: [openrouter],
      });
      await act(async () => {
        await result.current.refetch();
      });
      expect(mockApiGet).toHaveBeenCalledTimes(2);
      expect(result.current.keys).toEqual([openrouter]);
    });

    it("shows the backend's message when the load fails", async () => {
      mockApiGet.mockRejectedValueOnce(
        new Error('Request failed: 409 - {"detail":"Keys are unreadable."}'),
      );
      const { result } = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.error).toBe("Keys are unreadable.");
    });

    it("reports a failed load", async () => {
      mockApiGet.mockRejectedValueOnce("weird failure");
      const { result } = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.error).toBe("Failed to load provider keys");
    });

    it("saving the first key switches the workspace to its own keys and forgets the limits and providers", async () => {
      mockApiGet.mockResolvedValueOnce({ uses_own_keys: false, keys: [] });
      const { result } = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      (apiPut as jest.Mock).mockResolvedValueOnce(openrouter);
      await act(async () => {
        await result.current.saveProviderKey("openrouter", "sk-or-secret");
      });
      expect(apiPut).toHaveBeenCalledWith("/provider-keys/openrouter", "tok", {
        value: "sk-or-secret",
      });
      expect(result.current.keys).toEqual([openrouter]);
      expect(result.current.usesOwnKeys).toBe(true);
      expect(clearOrgLimitsCache).toHaveBeenCalled();
      expect(clearEnabledProvidersCache).toHaveBeenCalled();
    });

    it("replacing a key keeps one row for the provider", async () => {
      mockApiGet.mockResolvedValueOnce({
        uses_own_keys: true,
        keys: [openrouter],
      });
      const { result } = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      const replaced = { ...openrouter, masked_value: "sk-or-****9999" };
      (apiPut as jest.Mock).mockResolvedValueOnce(replaced);
      await act(async () => {
        await result.current.saveProviderKey("openrouter", "sk-or-new");
      });
      expect(result.current.keys).toEqual([replaced]);
    });

    it("removing the last key switches the workspace back", async () => {
      mockApiGet.mockResolvedValueOnce({
        uses_own_keys: true,
        keys: [openrouter],
      });
      const { result } = renderHook(() => useProviderKeys("tok", "org-1"));
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockApiDelete.mockResolvedValueOnce({});
      await act(async () => {
        await result.current.removeProviderKey("openrouter");
      });
      expect(mockApiDelete).toHaveBeenCalledWith(
        "/provider-keys/openrouter",
        "tok",
      );
      expect(result.current.keys).toEqual([]);
      expect(result.current.usesOwnKeys).toBe(false);
      expect(clearOrgLimitsCache).toHaveBeenCalled();
    });

    it("refuses to save or remove when signed out", async () => {
      const { result } = renderHook(() => useProviderKeys(null, "org-1"));
      await expect(
        result.current.saveProviderKey("openai", "x"),
      ).rejects.toThrow("Not signed in");
      await expect(result.current.removeProviderKey("openai")).rejects.toThrow(
        "Not signed in",
      );
    });
  });
});
