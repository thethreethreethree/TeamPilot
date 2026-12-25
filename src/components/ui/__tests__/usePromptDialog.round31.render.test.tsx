// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { usePromptDialog, type PromptRequest } from "../usePromptDialog";

/**
 * Cross-exam and supervisor round 31: the dialog cannot be closed while its write runs; values that may have gone
 * through come back only for the same thing (two assets can share a name) and cannot be sent again by one press.
 */
afterEach(cleanup);

type Outcome = boolean | "unsure";
let answer: (o: Outcome) => void = () => {};
let sent: Record<string, string>[] = [];
const run = (v: Record<string, string>) => {
  sent.push(v);
  return new Promise<Outcome>((res) => {
    answer = res;
  });
};

const dispose = (id: string): PromptRequest => ({
  title: "Dispose Laptop",
  key: `dispose:${id}`,
  submitLabel: "Dispose",
  fields: [{ name: "proceeds", label: "Proceeds", defaultValue: "0" }],
  submit: run,
});

function Harness() {
  const [ask, dialog] = usePromptDialog();
  return (
    <>
      <button type="button" onClick={() => void ask(dispose("a1"))}>
        first laptop
      </button>
      <button type="button" onClick={() => void ask(dispose("a2"))}>
        second laptop
      </button>
      {dialog}
    </>
  );
}

const proceeds = () => screen.getByLabelText("Proceeds") as HTMLInputElement;
const submitBtn = () => screen.getByRole("button", { name: "Dispose" }) as HTMLButtonElement;

async function sendFirst(value: string) {
  sent = [];
  render(<Harness />);
  fireEvent.click(screen.getByText("first laptop"));
  fireEvent.change(proceeds(), { target: { value } });
  fireEvent.click(submitBtn());
  await waitFor(() => expect(sent).toHaveLength(1));
}

describe("usePromptDialog while its write runs and after no answer", () => {
  it("Cancel and Escape do nothing while the write runs, so a refusal keeps the values on screen", async () => {
    await sendFirst("250");
    const cancel = screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.click(cancel);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    await act(async () => answer(false));
    expect(proceeds().value).toBe("250");
    expect(submitBtn().disabled).toBe(false);
  });

  it("no answer: the same asset opens refilled with the button off until a value changes", async () => {
    await sendFirst("250");
    await act(async () => answer("unsure"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByText("first laptop"));
    expect(proceeds().value).toBe("250");
    expect(screen.getByRole("status").textContent).toMatch(/may have gone through/);
    expect(submitBtn().disabled).toBe(true);
    fireEvent.submit(submitBtn().closest("form")!);
    expect(sent).toHaveLength(1);
    fireEvent.change(proceeds(), { target: { value: "260" } });
    expect(submitBtn().disabled).toBe(false);
  });

  it("another asset with the same name opens clean: no refill, no note, the button on", async () => {
    await sendFirst("250");
    await act(async () => answer("unsure"));
    fireEvent.click(screen.getByText("second laptop"));
    expect(proceeds().value).toBe("0");
    expect(screen.queryByRole("status")).toBeNull();
    expect(submitBtn().disabled).toBe(false);
  });

  it("a later success forgets the refill", async () => {
    await sendFirst("250");
    await act(async () => answer("unsure"));
    fireEvent.click(screen.getByText("first laptop"));
    fireEvent.change(proceeds(), { target: { value: "240" } });
    fireEvent.click(submitBtn());
    await waitFor(() => expect(sent).toHaveLength(2));
    await act(async () => answer(true));
    fireEvent.click(screen.getByText("first laptop"));
    expect(proceeds().value).toBe("0");
    expect(screen.queryByRole("status")).toBeNull();
  });

  // Round 31 survivors PD1, PD2 and PD10.
  it("while the write runs, the button is off and a second submit does not write again", async () => {
    await sendFirst("250");
    expect(submitBtn().disabled).toBe(true);
    fireEvent.submit(submitBtn().closest("form")!);
    expect(sent).toHaveLength(1);
  });

  it("another question asked while a write runs opens ready to send", async () => {
    await sendFirst("250");
    fireEvent.click(screen.getByText("second laptop"));
    expect(proceeds().value).toBe("0");
    expect(submitBtn().disabled).toBe(false);
  });
});
