import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { pageMetadata, SITE_URL } from "@/lib/site";
import { SessionProvider } from "@/components/providers/SessionProvider";
import { FloatingButtonProvider } from "@/components/providers/FloatingButtonProvider";
import { OrganizationBootstrapper } from "@/components/OrganizationBootstrapper";
import { OnboardingTour } from "@/components/OnboardingTour";
import { Analytics } from "@vercel/analytics/next";
import { GoogleAnalytics } from "@next/third-parties/google";
import { Toaster } from "sonner";

// The fonts are kept in the repo rather than read from Google Fonts, so a
// build or a dev server never waits on fonts.gstatic.com. When that download
// failed, the dev server never started and CI ran no tests. These are the
// latin files Google Fonts serves; each font is under the SIL Open Font
// License, whose text sits beside it.
const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
});

// Google Fonts serves this one file for each of the weights 400 to 700.
const dmSans = localFont({
  src: "./fonts/DMSans-Variable.woff2",
  variable: "--font-dm-sans",
  weight: "400 700",
});

export const metadata: Metadata = {
  // The landing page cannot set any of this itself: it is a client component,
  // and those cannot export metadata. The canonical link and the preview box
  // come from here for that reason.
  //
  // Pages behind sign-in inherit the lot and so claim to be the home page,
  // which never reaches a crawler because it is sent to the login page first.
  // Every page open to everyone writes its own through the same helper.
  ...pageMetadata({
    path: "/",
    title: "Calibrate",
    description: "Open-source tool to operationalise AI evals within non-profits",
  }),
  // Names the site once, so every page below can write a canonical link or a
  // preview image as a short path and still emit a full address. Without it
  // Next guesses, and on Vercel it guesses the throwaway deployment address.
  metadataBase: new URL(SITE_URL),
  // Only the root carries this. A page passes the whole tab title it wants, so
  // the template leaves it alone.
  title: {
    default: "Calibrate",
    template: "%s",
  },
  twitter: { card: "summary_large_image" },
};

const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.add(d?"dark":"light")}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The script sets a class on this tag before React loads, so React must
    // not complain that the tag differs from what the server sent.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Puts the saved light or dark colours on before the page is drawn,
            so a dark page never opens white first. `src/lib/theme.ts` takes
            over once the page has loaded. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body
        className={`${geistMono.variable} ${dmSans.variable} antialiased`}
      >
        <SessionProvider>
          <OrganizationBootstrapper />
          <OnboardingTour />
          <FloatingButtonProvider>{children}</FloatingButtonProvider>
        </SessionProvider>
        <Toaster richColors position="top-right" closeButton />
        <Analytics />
        {process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID && (
          <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID} />
        )}
      </body>
    </html>
  );
}
