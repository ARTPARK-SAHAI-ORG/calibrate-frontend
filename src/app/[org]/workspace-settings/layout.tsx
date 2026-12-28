import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Your workspace | Calibrate",
};

export default function WorkspaceSettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
