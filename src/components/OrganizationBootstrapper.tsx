"use client";

import { useEffect } from "react";
import { installOrgFetchInterceptor } from "@/lib/fetchInterceptor";
import { useAccessToken } from "@/hooks/useAccessToken";
import { loadPreferences } from "@/lib/preferences";

/**
 * Puts the workspace on requests made with the browser's own fetch rather than
 * through `src/lib/api.ts`. The workspace itself comes from the address (see
 * `src/lib/routes.ts`), so there is nothing to look up and nothing to wait for.
 * Also reads the signed-in person's preferences once they have a login.
 */
export function OrganizationBootstrapper() {
  const accessToken = useAccessToken();

  useEffect(() => {
    installOrgFetchInterceptor();
  }, []);

  useEffect(() => {
    if (accessToken) void loadPreferences(accessToken);
  }, [accessToken]);

  return null;
}
