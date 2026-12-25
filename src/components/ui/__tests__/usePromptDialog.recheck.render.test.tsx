// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";
import { usePromptDialog, type PromptRequest } from "../usePromptDialog";

/**
 * Sweep 2026-12-25: values refilled after a submit with no answer could only be sent again by changing one, and the
 * person may want the same value. A question with `recheck` has Try again, which reads whether they landed: shown done
 * closes as a submit that worked; shown not done offers "… again anyway" with the same values; a failed read says so and
 * keeps the hold. A submit that answers "absent" (a read that worked showed nothing landed) refills with "again anyway".
 */
afterEach(cleanup);

type Outcome = boolean | "unsure" | "absent";
let answer: (o: Outcome) => void = () => {};
let sent: Record<string, string>[] = [];
let checks: Array<boolean | null> = [];
let asked: Record<string, string>[] = [];
let results: Array<Record<string, string> | null> = [];
const req = (withRecheck: boolean): PromptRequest => ({
  title: "Dispose Laptop",
  key: "dispose:a1",
  submitLabel: "Dispose",
  fields: [{ name: "proceeds", label: "Proceeds", defaultValue: "0" }],
  submit: (v) => {
    sent.push(v);
    return new Promise<Outcome>((res) => { answer = res; });
  },
  ...(withRecheck ? { recheck: async (v: Record<string, string>) => { asked.push(v); return checks.shift() ?? null; } } : {}),
});
function Harness({ withRecheck = true }: { withRecheck?: boolean }) {
  const [ask, dialog] = usePromptDialog();
  return (
    <>
      <button type="button" onClick={() => void ask(req(withRecheck)).then((v) => results.push(v))}>open</button>
      {dialog}
    </>
  );
}
const proceeds = () => screen.getByLabelText("Proceeds") as HTMLInputElement;
const submitBtn = () => screen.getByRole("button", { name: /^Dispose/ }) as HTMLButtonElement;
async function lost(o: Outcome, withRecheck = true) {
  sent = []; asked = []; results = [];
  render(<Harness withRecheck={withRecheck} />);
  fireEvent.click(screen.getByText("open"));
  fireEvent.change(proceeds(), { target: { value: "250" } });
  fireEvent.click(submitBtn());
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(async () => answer(o));
  fireEvent.click(screen.getByText("open"));
}
const HELD = /Dispose waits until Try again reads whether it did, so it is not done twice\./;

describe("usePromptDialog — a held question settled by a read", () => {
  it("Try again that fails says so and keeps Dispose off; one showing nothing landed offers Dispose again anyway, same value", async () => {
    checks = [null, false];
    await lost("unsure");
    const line = screen.getByText(HELD).closest("[role=alert]") as HTMLElement;
    expect(line.textContent).not.toMatch(/change a value/);
    expect(submitBtn().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((screen.getByText(HELD).closest("[role=alert]") as HTMLElement).textContent).toMatch(/It still did not load\./));
    expect(submitBtn().disabled).toBe(true);
    expect(asked[0]).toEqual({ proceeds: "250" });
    fireEvent.click(within(screen.getByText(HELD).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect((await screen.findByText(/probably did not go through: Dispose again anyway sends it\./)).closest("[role=status]")).toBeTruthy();
    expect(submitBtn().textContent).toBe("Dispose again anyway");
    expect(submitBtn().disabled).toBe(false);
    expect(proceeds().value).toBe("250");
    fireEvent.click(submitBtn());
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ proceeds: "250" });
  });
  it("Try again showing it landed closes the dialog as done and forgets the values", async () => {
    checks = [true];
    await lost("unsure");
    fireEvent.click(within(screen.getByText(HELD).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(results.at(-1)).toEqual({ proceeds: "250" });
    fireEvent.click(screen.getByText("open"));
    expect(proceeds().value).toBe("0");
    expect(submitBtn().textContent).toBe("Dispose");
  });
  it("a submit answering absent refills with Dispose again anyway, on", async () => {
    await lost("absent");
    expect(proceeds().value).toBe("250");
    expect(submitBtn().textContent).toBe("Dispose again anyway");
    expect(submitBtn().disabled).toBe(false);
    fireEvent.change(proceeds(), { target: { value: "260" } });
    expect(submitBtn().textContent).toBe("Dispose");
    expect(screen.queryByText(/again anyway sends it/)).toBeNull();
  });
  it("without recheck the held line never says to change a value", async () => {
    await lost("unsure", false);
    expect(screen.getByRole("status").textContent).toMatch(/may have gone through\. Check it first: the button stays off for these same values/);
    expect(screen.getByRole("status").textContent).not.toMatch(/change a value/);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(submitBtn().disabled).toBe(true);
  });
});
