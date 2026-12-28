import { Metadata } from "next";
import WorkspacePage from "./WorkspacePage";

export const metadata: Metadata = {
  title: "Your workspace | Calibrate",
};

/**
 * The page is drawn here rather than in `[[...tab]]/page.tsx`, so following a
 * link from one tab's address to another's (the API keys entry in the menus)
 * keeps the page on screen, along with anything typed on the Settings tab.
 */
export default function WorkspaceLayout() {
  return <WorkspacePage />;
}
