// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { usePromptDialog, type PromptRequest } from "../usePromptDialog";

/**
 * Cross-exam round 32 survivors PD6 and PD13: a write that throws must leave the dialog able to close, and a write with
 * no answer is remembered even when another question has replaced the dialog meanwhile.
 */
afterEach(cleanup);

type Outcome = boolean | "unsure";
let answer: (o: Outcome) => void = () => {};
let fail: (e: Error) => void = () => {};
let sent: Record<string, string>[] = [];
const run = (v: Record<string, string>) => {
  sent.push(v);
  return new Promise<Outcome>((res, rej) => { answer = res; fail = rej; });
};
const req = (id: string, title: string): PromptRequest => ({
  title, key: `dispose:${id}`, submitLabel: "Dispose", fields: [{ name: "proceeds", label: "Proceeds", defaultValue: "0" }], submit: run,
});

function Harness() {
  const [ask, dialog] = usePromptDialog();
  return (
    <>
      <button type="button" onClick={() => void ask(req("a1", "Dispose Laptop"))}>laptop</button>
      <button type="button" onClick={() => void ask(req("b9", "Dispose Phone"))}>phone</button>
      {dialog}
    </>
  );
}
const proceeds = () => screen.getByLabelText("Proceeds") as HTMLInputElement;

async function sendLaptop(value: string) {
  sent = [];
  render(<Harness />);
  fireEvent.click(screen.getByText("laptop"));
  fireEvent.change(proceeds(), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Dispose" }));
  await waitFor(() => expect(sent).toHaveLength(1));
}

describe("usePromptDialog edges", () => {
  it("a write that throws leaves the dialog able to be cancelled (PD13)", async () => {
    await sendLaptop("250");
    await act(async () => { fail(new Error("boom")); });
    const cancel = screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(false);
    fireEvent.click(cancel);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("no answer after another question replaced the dialog: the first opens again refilled and held (PD6)", async () => {
    await sendLaptop("250");
    fireEvent.click(screen.getByText("phone"));
    expect(await screen.findByText("Dispose Phone")).toBeTruthy();
    await act(async () => { answer("unsure"); });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByText("laptop"));
    expect(proceeds().value).toBe("250");
    expect((screen.getByRole("button", { name: "Dispose" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
