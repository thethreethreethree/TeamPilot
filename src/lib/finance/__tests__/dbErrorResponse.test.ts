import { describe, it, expect, vi } from "vitest";
import { finDbError } from "../dbErrorResponse";

const read = async (r: Response) => ({ status: r.status, error: ((await r.json()) as { error: string }).error });

describe("finDbError — a finance route never hands the database's own text to a person (review 2026-12-14)", () => {
  it("a finance function's refusal (P0001) keeps its message and the route's status", async () => {
    expect(await read(finDbError({ code: "P0001", message: "Not authorized to pay bills" }, 400, "ap/pay"))).toEqual({ status: 400, error: "Not authorized to pay bills" });
  });
  it("a finance rule's 42501 keeps its message; a row-level security 42501 does not name the table", async () => {
    expect(await read(finDbError({ code: "42501", message: "Enter the code from your authenticator app to continue.", hint: "mfa_required" }, 400, "x"))).toEqual({ status: 403, error: "Enter the code from your authenticator app to continue." });
    const rls = await read(finDbError({ code: "42501", message: 'new row violates row-level security policy for table "fin_budgets"' }, 403, "budgets"));
    expect(rls).toEqual({ status: 403, error: "You don't have permission to do that." });
  });
  it("constraint errors get plain words, never the constraint name", async () => {
    expect((await read(finDbError({ code: "23505", message: 'duplicate key value violates unique constraint "fin_accounts_code_key"' }, 400, "accounts"))).status).toBe(409);
    expect((await read(finDbError({ code: "23503", message: "fk" }, 400, "x"))).status).toBe(400);
    expect((await read(finDbError({ code: "22P02", message: "invalid input syntax for type uuid" }, 400, "x"))).error).toBe("One of the values isn't valid.");
  });
  it("anything else is logged and answered as a plain 500", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await read(finDbError({ code: "57014", message: "canceling statement due to statement timeout" }, 400, "close-year"));
    expect(r).toEqual({ status: 500, error: "Couldn't complete that just now. Try again." });
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("close-year"));
    spy.mockRestore();
  });
});
