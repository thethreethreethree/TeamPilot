import Link from "next/link";
import TopBar from "@/components/layout/TopBar";
import { EloguardDownload } from "@/components/eloguard/EloguardDownload";
import { NO_BUILD_TEXT } from "@/lib/eloguard/access";
import { ELOGUARD_EXTENSION_ID } from "@/lib/eloguard/extensionId";
// The shipped manifest is the one source of the version, so the page can never name a different one.
import eloguardManifest from "../../../../extension-eloguard/manifest.json";

/**
 * /dashboard/eloguard — the Eloguard module (2026-12-15): what it protects, the download, and the install steps.
 *
 * Follows the Sales Coach extension page (/extension/download-sales), with one difference: the package is not a
 * public file. The route behind the button zips it for a signed-in company that has a build (src/lib/eloguard/access.ts).
 * Eloguard is not in the Chrome Web Store, so install is "Load unpacked" in Developer mode.
 */

const VERSION = eloguardManifest.version;

const code = "px-1 py-0.5 rounded bg-surface text-primary text-[0.9em]";

const PROTECTS = [
  "Blocks look-alike and known phishing sites before they load.",
  "Stops work passwords from being typed anywhere but the real login page. Only a salted fingerprint is kept, never the password.",
  "Blocks unapproved “Sign in with Google / Microsoft” apps.",
  "Warns on scam messages in Gmail and Booking.com inboxes.",
  "Strips “paste this command” clipboard tricks.",
  "Cancels dangerous downloads.",
  "Blocks WhatsApp-linking tricks, fake virus pages and notification spam.",
  "Checks the other extensions installed in the browser for risky access.",
];

const STEPS: Array<{ title: string; body: React.ReactNode }> = [
  {
    title: "Download and unzip",
    body: (
      <>
        Download the package above and unzip it into a folder you&apos;ll keep (for example{" "}
        <code className={code}>Documents/eloguard</code>). Chrome runs the extension from that folder, so don&apos;t
        delete it after installing.
      </>
    ),
  },
  {
    title: "Open Chrome's extensions page",
    body: (
      <>
        Paste <code className={code}>chrome://extensions</code> into the address bar and press Enter.
      </>
    ),
  },
  {
    title: "Turn on Developer mode",
    body: (
      <>
        Flip the <strong className="text-primary">Developer mode</strong> switch in the top-right corner. It lets
        Chrome load an extension that isn&apos;t from the Chrome Web Store.
      </>
    ),
  },
  {
    title: "Load the unpacked folder",
    body: (
      <>
        Click <strong className="text-primary">Load unpacked</strong> and choose the <code className={code}>eloguard</code>{" "}
        folder (the one containing <code className={code}>manifest.json</code>). Check that the ID shown on the
        Eloguard card is <code className={code}>{ELOGUARD_EXTENSION_ID}</code>.
      </>
    ),
  },
  {
    title: "Pin it and protect the work accounts",
    body: (
      <>
        Click the puzzle-piece icon and pin <strong className="text-primary">Eloguard</strong>. Open it, choose{" "}
        <strong className="text-primary">Open dashboard</strong>, and on <strong className="text-primary">Accounts</strong>{" "}
        add each work account&apos;s password once, so it can&apos;t be typed into a fake login page.
      </>
    ),
  },
];

export default function EloguardModulePage() {
  return (
    <>
      <TopBar title="Eloguard" subtitle="Anti-phishing protection for the browser" />
      <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 py-6 md:px-8">
        <p className="mb-6 text-sm leading-relaxed text-secondary">
          Eloguard is a Chrome extension that stops phishing on the computers your team works from. Its checks run
          on each computer, with no telemetry. A message they are unsure about can also get an AI second opinion from
          ELOSTATE once the computer is connected, and the text is not kept.
        </p>

        <EloguardDownload version={VERSION} noBuildText={NO_BUILD_TEXT} />

        <h2 className="mb-3 mt-10 text-base font-semibold text-primary">What it protects against</h2>
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-secondary">
          {PROTECTS.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>

        <h2 className="mb-5 mt-10 text-base font-semibold text-primary">Install it</h2>
        <ol className="space-y-6">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span className="grid h-7 w-7 flex-none place-items-center rounded-full border border-default bg-surface text-sm font-bold tabular-nums text-brand">
                {i + 1}
              </span>
              <div className="pt-0.5">
                <h3 className="mb-1 font-semibold text-primary">{step.title}</h3>
                <p className="text-sm leading-relaxed text-secondary">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-10 rounded-xl border border-default bg-surface p-5">
          <h2 className="mb-2 text-sm font-bold text-primary">Good to know</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-secondary">
            <li>Eloguard needs Chrome 120 or newer. It isn&apos;t in the Chrome Web Store yet.</li>
            <li>Alerts and reports stay on the computer that raised them; they are not sent to ELOSTATE.</li>
            <li>
              The public overview is at{" "}
              <Link href="/eloguard" className="text-brand underline">
                elostate.com/eloguard
              </Link>
              .
            </li>
          </ul>
        </div>
      </div>
    </>
  );
}
