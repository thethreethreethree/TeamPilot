import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { sora } from "@/components/landing/sora";
import { Bulb } from "@/components/landing/Bulb";
import { CTA } from "@/components/landing/brand";
import { Footer } from "@/components/landing/Footer";
import styles from "@/components/eloguard/EloguardPublic.module.css";

/**
 * /eloguard — the public Eloguard page (2026-12-15), in the landing's look (matte black, signal yellow, Sora).
 *
 * Every claim here is one of the facts the Eloguard build session verified, and every picture is one of its real
 * screenshots, chosen because none of them names a client. There is no download on this page: the package is made
 * for each company and is downloaded only after sign-in (/dashboard/eloguard). No counts, ratings, prices or store
 * listing are claimed, because none exist. src/app/eloguard/__tests__/page.test.ts holds the page to that.
 */

const TITLE = "Eloguard — stop phishing before it reaches a password";
const DESC =
  "Eloguard is a Chrome extension by ELOSTATE that blocks fake login pages, scam messages and account-takeover tricks. Its checks run on each computer, with no telemetry.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESC,
  alternates: { canonical: "/eloguard" },
  openGraph: { title: TITLE, description: DESC, images: [{ url: "/eloguard/dark-dashboard-overview.png", width: 1360, height: 900, alt: "The Eloguard dashboard" }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC, images: ["/eloguard/dark-dashboard-overview.png"] },
};

const PROTECTIONS = [
  { title: "Fake websites", text: "Look-alike and known phishing sites are blocked before they load." },
  { title: "Password theft", text: "A work password can only be typed on its real login page. Only a salted PBKDF2 fingerprint is stored, never the password." },
  { title: "Account takeover apps", text: "Unapproved “Sign in with Google” and “Sign in with Microsoft” apps are blocked." },
  { title: "Scam messages", text: "Scam messages in Gmail and Booking.com inboxes get a warning on the message itself." },
  { title: "Paste-a-command tricks", text: "Pages that put a hidden “paste this command” onto the clipboard are stopped." },
  { title: "Dangerous downloads", text: "Dangerous downloads are cancelled." },
  { title: "WhatsApp hijack", text: "Tricks that try to link a WhatsApp account to someone else’s device are blocked." },
  { title: "Fake virus alerts", text: "“Your PC is infected, call this number” pages are shut down." },
  { title: "Notification spam", text: "Sites can’t pester staff into allowing pop-up notifications." },
];

export default function EloguardPage() {
  return (
    <div className={`${sora.className} ${styles.page}`}>
      <nav className={styles.nav}>
        <Link href="/" className={styles.brand} aria-label="Elostate — home">
          <Bulb size={30} />
          <span className={styles.word}>ELOSTATE</span>
        </Link>
        <div className={styles.navr}>
          <Link href="/" className={`${styles.navlink} ${styles.navHide}`}>Platform</Link>
          <Link href={CTA.signInHref} className={styles.navlink}>Sign in</Link>
          <Link href={CTA.primaryHref} className={styles.pill}>{CTA.primaryLabel}</Link>
        </div>
      </nav>

      <header className={styles.hero}>
        <Image src="/eloguard/logo-128.png" alt="" width={72} height={72} className={styles.mark} priority />
        <div className={styles.eyebrow}>Eloguard · by ELOSTATE</div>
        <h1 className={styles.headline}>
          Stop phishing <span className={styles.em}>before it reaches a password.</span>
        </h1>
        <p className={styles.sub}>
          Eloguard is a Chrome extension that blocks fake login pages, scam messages and the tricks that hand over work
          accounts. Its checks run on each computer, with no telemetry. A message they are unsure about can also get an AI
          second opinion from ELOSTATE.
        </p>
        <div className={styles.cta}>
          <Link href={CTA.signInHref} className={`${styles.btn} ${styles.btnP}`}>Customers: sign in to install</Link>
          <Link href="#protections" className={`${styles.btn} ${styles.btnS}`}>What it stops</Link>
        </div>
        <p className={styles.note}>Not in the Chrome Web Store. Companies using ELOSTATE install it from their account.</p>
      </header>

      <div className={styles.heroShot}>
        <Image
          src="/eloguard/dark-dashboard-overview.png"
          alt="The Eloguard dashboard: this computer is protected, blocks in the last seven days, and recent activity."
          width={1360}
          height={900}
          className={styles.shot}
          priority
        />
      </div>

      <section id="protections" className={styles.section}>
        <div className={styles.inner}>
          <div className={styles.secEyebrow}>Nine protections, always on</div>
          <h2 className={styles.heading}>
            Every way a work account <span className={styles.em}>gets taken.</span>
          </h2>
          <p className={styles.secSub}>
            Every protection is on from the start. Eloguard also checks the other extensions installed in the browser
            for risky access.
          </p>
          <div className={styles.grid}>
            {PROTECTIONS.map((p) => (
              <div key={p.title} className={styles.card}>
                <h3 className={styles.cardTitle}>{p.title}</h3>
                <p className={styles.cardText}>{p.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.inner}>
          <div className={styles.secEyebrow}>What staff see</div>
          <h2 className={styles.heading}>
            A clear stop, <span className={styles.em}>and what to do next.</span>
          </h2>
          <p className={styles.secSub}>
            A known fake is blocked outright. A suspicious address gets a warning and a way back to safety.
          </p>
          <div className={styles.pair}>
            <figure className={styles.figure}>
              <Image
                src="/eloguard/dark-block-page.png"
                alt="Eloguard's block page: this is a fake website, an address imitating Booking.com, with a Back to safety button."
                width={1360}
                height={900}
                className={styles.shot}
              />
              <figcaption className={styles.caption}>A fake login page, blocked before it loads.</figcaption>
            </figure>
            <figure className={styles.figure}>
              <Image
                src="/eloguard/dark-warning-page.png"
                alt="Eloguard's warning page: this may be a fake website, with what to do and a Back to safety button."
                width={1360}
                height={967}
                className={styles.shot}
              />
              <figcaption className={styles.caption}>A look-alike address, with what to do instead.</figcaption>
            </figure>
          </div>
          <div className={styles.trio}>
            <figure className={styles.figure}>
              <Image
                src="/eloguard/overlay-scareware.png"
                alt="Eloguard covering a fake virus warning: this virus warning is fake, with a Leave this page button."
                width={1360}
                height={900}
                className={styles.shot}
              />
              <figcaption className={styles.caption}>A fake virus page, covered.</figcaption>
            </figure>
            <figure className={styles.figure}>
              <Image
                src="/eloguard/dark-popup-blocked.png"
                alt="The Eloguard toolbar popup on a fake site: this address imitates a work site, close this tab."
                width={372}
                height={600}
                className={`${styles.shot} ${styles.popup}`}
              />
              <figcaption className={styles.caption}>The toolbar button names a fake site.</figcaption>
            </figure>
            <figure className={styles.figure}>
              <Image
                src="/eloguard/popup-genuine.png"
                alt="The Eloguard toolbar popup on a real login page: this is the real login page."
                width={372}
                height={600}
                className={`${styles.shot} ${styles.popup}`}
              />
              <figcaption className={styles.caption}>…and confirms the real one.</figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.inner}>
          <div className={styles.secEyebrow}>Checked on the computer</div>
          <h2 className={styles.heading}>
            Checked where it happens. <span className={styles.em}>Passwords never sent.</span>
          </h2>
          <ul className={styles.facts}>
            <li className={styles.fact}>
              <b>Checks run locally, no telemetry.</b> Blocks, warnings and staff reports stay on the computer that
              raised them.
            </li>
            <li className={styles.fact}>
              <b>An AI second opinion, only when connected.</b> When a computer is connected to an ELOSTATE account,
              messages the checks are unsure about are also checked by AI. It can make a warning stronger, never remove
              one. Emails, card numbers and phone numbers are taken out first, and the text is not kept.
            </li>
            <li className={styles.fact}>
              <b>Passwords are never stored.</b> Only a salted PBKDF2 fingerprint is kept, enough to recognize the
              password being typed in the wrong place.
            </li>
            <li className={styles.fact}>
              <b>Your own block list.</b> Paste a link or a sender you know is phishing and it is blocked everywhere it
              appears.
            </li>
            <li className={styles.fact}>
              <b>Tested.</b> 334 unit tests and 52 of 52 real-browser smoke checks.
            </li>
          </ul>
          <div className={styles.heroShot}>
            <Image
              src="/eloguard/dashboard-blocked.png"
              alt="Eloguard's Blocked sites page: block a site by pasting a link, and the block list."
              width={1360}
              height={900}
              className={styles.shot}
            />
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.inner}>
          <div className={styles.secEyebrow}>Getting it</div>
          <h2 className={styles.heading}>
            Installed from your <span className={styles.em}>ELOSTATE account.</span>
          </h2>
          <ol className={styles.steps}>
            <li className={styles.step}>
              <span className={styles.num}>1</span>
              <span>Sign in to ELOSTATE and open Eloguard.</span>
            </li>
            <li className={styles.step}>
              <span className={styles.num}>2</span>
              <span>Download your company&apos;s package and load it in Chrome (version 120 or newer).</span>
            </li>
            <li className={styles.step}>
              <span className={styles.num}>3</span>
              <span>Add each work account&apos;s password once, in Eloguard&apos;s own dashboard.</span>
            </li>
          </ol>
          <div className={styles.cta}>
            <Link href={CTA.signInHref} className={`${styles.btn} ${styles.btnP}`}>Sign in</Link>
            <Link href={CTA.primaryHref} className={`${styles.btn} ${styles.btnS}`}>{CTA.primaryLabel}</Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
