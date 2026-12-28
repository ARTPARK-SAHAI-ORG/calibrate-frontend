"use client";

import { useEffect, useRef, useState } from "react";
import { RichTextEditor } from "@/components/rich-text/RichText";
import { SegmentedFilter } from "@/components/ui/SegmentedFilter";
import { CheckboxInput } from "@/components/ui/SelectCheckbox";
import { BRAND_FILL, brandStyle, type WelcomeForm } from "@/lib/branding";
import type { LabellingJobKind } from "@/lib/onboarding/tours/labellingJob";
import { LabellingJobIntro } from "./LabellingJobIntro";

const INPUT =
  "w-full h-10 px-3 rounded-md border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-foreground/10";
const LABEL = "block mb-1.5 text-sm font-medium text-foreground";

/** The welcome window's fields, with a preview beside them that follows
 *  every change. Used by the workspace settings and by a labelling task. */
export function WelcomeSettingsFields({
  value,
  onChange,
  kind,
  logoUrl,
  colour,
  taskName = "Clinic helpline replies",
}: {
  value: WelcomeForm;
  onChange: (value: WelcomeForm) => void;
  kind: LabellingJobKind;
  logoUrl: string | null;
  colour: string | null;
  taskName?: string;
}) {
  const [device, setDevice] = useState<"laptop" | "phone">("laptop");
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-6 mt-4">
      <div className="space-y-4">
        <div>
          <label htmlFor="welcome-heading" className={LABEL}>
            Welcome heading
          </label>
          <input
            id="welcome-heading"
            type="text"
            value={value.heading}
            onChange={(e) => onChange({ ...value, heading: e.target.value })}
            className={INPUT}
          />
        </div>
        <div>
          <p id="welcome-description-label" className={LABEL}>
            Welcome description
          </p>
          <RichTextEditor
            value={value.description}
            onChange={(description) => onChange({ ...value, description })}
            labelledBy="welcome-description-label"
          />
          <label className="mt-3 flex items-center gap-2.5 text-sm text-foreground cursor-pointer">
            <CheckboxInput
              checked={value.showExampleImage}
              onChange={(e) =>
                onChange({ ...value, showExampleImage: e.target.checked })
              }
            />
            Show the example image
          </label>
        </div>
      </div>
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <p className="text-sm font-medium text-foreground">Preview</p>
          <SegmentedFilter
            ariaLabel="Preview on"
            value={device}
            onChange={setDevice}
            options={[
              { value: "laptop", label: "Laptop" },
              { value: "phone", label: "Phone" },
            ]}
          />
        </div>
        <WelcomePreview
          device={device}
          form={value}
          kind={kind}
          logoUrl={logoUrl}
          colour={colour}
          taskName={taskName}
        />
      </div>
    </div>
  );
}

/** The width of the box `ref` is on, followed as it changes. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(636);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const BUBBLE_USER =
  "ml-auto max-w-[330px] bg-muted border border-border rounded-xl px-3.5 py-2.5 text-sm";
const BUBBLE_AGENT =
  "mt-1.5 max-w-[284px] border border-border rounded-xl px-3 py-2.5 text-sm";

function Conversation() {
  return (
    <>
      <p className={BUBBLE_USER}>Can I move my appointment to Friday?</p>
      <div className="mt-4 border-l-2 border-blue-500 pl-4">
        <p className="text-sm">Agent</p>
        <p className={BUBBLE_AGENT}>
          Yes, your appointment is now on Friday at 10 in the morning.
        </p>
      </div>
    </>
  );
}

/** The welcome window over a small picture of the labelling page, on a
 *  laptop or a phone. Nothing in it can be clicked. */
function WelcomePreview({
  device,
  form,
  kind,
  logoUrl,
  colour,
  taskName,
}: {
  device: "laptop" | "phone";
  form: WelcomeForm;
  kind: LabellingJobKind;
  logoUrl: string | null;
  colour: string | null;
  taskName: string;
}) {
  const phone = device === "phone";
  const [ref, width] = useWidth();
  const intro = (
    <LabellingJobIntro
      contained
      phone={phone}
      kind={kind}
      heading={form.heading}
      description={form.description}
      showExampleImage={form.showExampleImage}
      logoUrl={logoUrl}
      colour={colour}
      onSkip={() => {}}
      onStart={() => {}}
    />
  );
  if (phone) {
    return (
      <div
        ref={ref}
        className="w-full h-[470px] border border-border rounded-xl bg-muted flex justify-center pt-5"
      >
        <div className="w-[215px] h-[430px] overflow-hidden rounded-lg shadow">
          <div
            inert
            style={brandStyle(colour)}
            className="relative w-[390px] h-[780px] origin-top-left scale-[0.551] bg-background text-foreground overflow-hidden"
          >
            <div className="h-16 flex flex-col items-center justify-center border-b-4 border-muted">
              <p className="text-base font-semibold">{taskName}</p>
              <p className="text-xs text-muted-foreground">Item 1 of 6</p>
            </div>
            <div className="px-4 py-3.5">
              <Conversation />
            </div>
            <div className="absolute inset-x-0 bottom-0 border-t border-border rounded-t-2xl px-4 pt-10 pb-3.5">
              <div
                className={`h-12 rounded-xl flex items-center justify-center text-base font-semibold ${BRAND_FILL}`}
              >
                Label this item
              </div>
            </div>
            {intro}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      ref={ref}
      style={{ height: (width * 800) / 1280 }}
      className="w-full border border-border rounded-xl overflow-hidden"
    >
      <div
        inert
        style={{ ...brandStyle(colour), transform: `scale(${width / 1280})` }}
        className="relative w-[1280px] h-[800px] origin-top-left bg-background text-foreground overflow-hidden"
      >
        <div className="flex items-center gap-3 px-6 pt-6 pb-3">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt=""
              className="h-8 w-auto max-w-[150px] object-contain"
            />
          )}
          <p className="text-xl font-semibold">{taskName}</p>
        </div>
        <div className="mx-6 h-[702px] border border-border rounded-xl flex flex-col overflow-hidden">
          <div className="h-16 border-b border-border flex items-center justify-between px-6 text-sm">
            <span className="font-medium">Question 1</span>
            <span className="text-muted-foreground">Item 1 of 6</span>
            <span
              className={`h-9 px-4 rounded-md flex items-center font-medium ${BRAND_FILL}`}
            >
              Submit &amp; Next
            </span>
          </div>
          <div className="flex-1 flex min-h-0">
            <div className="w-20 border-r border-border flex flex-col items-center gap-2 pt-4">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className={`w-14 h-10 rounded-md flex items-center justify-center text-sm ${
                    n === 1 ? BRAND_FILL : "border border-border"
                  }`}
                >
                  {n}
                </div>
              ))}
            </div>
            <div className="flex-1 px-12 py-5 border-r-4 border-border">
              <Conversation />
            </div>
            <div className="w-[436px] px-5 py-4 space-y-3">
              {["Is the reply correct?", "Is it easy to understand?"].map(
                (q) => (
                  <div
                    key={q}
                    className="border border-border rounded-lg px-4 py-3.5"
                  >
                    <p className="text-[15px] font-semibold">{q}</p>
                    <div className="flex gap-2 mt-3">
                      <span className="h-8 px-3 rounded-md border border-border flex items-center text-[13px]">
                        Correct
                      </span>
                      <span className="h-8 px-3 rounded-md border border-border flex items-center text-[13px]">
                        Wrong
                      </span>
                    </div>
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
        {intro}
      </div>
    </div>
  );
}
