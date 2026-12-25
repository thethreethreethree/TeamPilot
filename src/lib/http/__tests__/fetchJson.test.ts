import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchJson, FetchJsonError, jsonNamingRefusal, sendJson, readAgainShows, UNREACHABLE, MAY_HAVE_GONE_THROUGH } from "../fetchJson";

/**
 * fetchJson turns every detectable failure into a typed throw, so a caller can
 * tell a load FAILURE from a genuinely-empty result — the fix for the
 * error-dressed-as-no-data class. These lock each failure mode + the happy path.
 */

/** Build a minimal Response-like stub (fetchJson only calls .ok/.status/.text()). */
function resp(status: number, bodyText: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => bodyText,
  } as unknown as Response;
}

const stubFetch = (impl: () => Promise<Response>) =>
  vi.stubGlobal("fetch", vi.fn(impl));

afterEach(() => vi.unstubAllGlobals());

describe("fetchJson", () => {
  it("returns the parsed body on a 2xx JSON response", async () => {
    stubFetch(async () => resp(200, JSON.stringify({ items: [1, 2, 3] })));
    const data = await fetchJson<{ items: number[] }>("/api/x");
    expect(data.items).toEqual([1, 2, 3]);
  });

  it("returns undefined on a 2xx with an empty body", async () => {
    stubFetch(async () => resp(204, ""));
    await expect(fetchJson("/api/x")).resolves.toBeUndefined();
  });

  it("throws with the server's error message on a non-2xx JSON body", async () => {
    stubFetch(async () => resp(500, JSON.stringify({ error: "ledger exploded" })));
    await expect(fetchJson("/api/x")).rejects.toMatchObject({
      name: "FetchJsonError",
      status: 500,
      message: "ledger exploded",
    });
  });

  it("throws a generic message on a non-2xx NON-JSON body (e.g. an HTML 500 page)", async () => {
    stubFetch(async () => resp(502, "<html>Bad Gateway</html>"));
    await expect(fetchJson("/api/x")).rejects.toMatchObject({
      status: 502,
      message: "The server had a problem. Try again in a moment.",
    });
  });

  it("throws (status 0) on a network/transport failure", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const err = await fetchJson("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FetchJsonError);
    const fe = err as FetchJsonError;
    expect(fe.status).toBe(0);
    expect(fe.message).toBe("Failed to fetch");
  });

  it("throws on a 2xx body carrying a string error field (default soft-error handling)", async () => {
    stubFetch(async () => resp(200, JSON.stringify({ error: "not initialized" })));
    await expect(fetchJson("/api/x")).rejects.toMatchObject({
      status: 200,
      message: "not initialized",
    });
  });

  it("does NOT treat a 2xx {error} as a failure when treatBodyErrorAsFailure is false", async () => {
    stubFetch(async () => resp(200, JSON.stringify({ error: "soft", ok: true })));
    const data = await fetchJson<{ error: string; ok: boolean }>("/api/x", {
      treatBodyErrorAsFailure: false,
    });
    expect(data.error).toBe("soft");
  });

  it("ignores a non-string / empty error field on a 2xx (real data, not a soft error)", async () => {
    stubFetch(async () => resp(200, JSON.stringify({ error: null, rows: 5 })));
    const data = await fetchJson<{ error: null; rows: number }>("/api/x");
    expect(data.rows).toBe(5);
  });

  it("wraps a body-read failure (res.text() rejects) as a FetchJsonError, not a raw error", async () => {
    const bad = {
      ok: true,
      status: 200,
      text: async () => {
        throw new TypeError("network error while reading body");
      },
    } as unknown as Response;
    stubFetch(async () => bad);
    const err = await fetchJson("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FetchJsonError);
    expect((err as FetchJsonError).message).toBe("network error while reading body");
  });

  it("says the answer could not be read on a 2xx with a malformed body", async () => {
    stubFetch(async () => resp(200, "{not json"));
    await expect(fetchJson("/api/x")).rejects.toMatchObject({
      status: 200,
      message: "The server sent an answer that could not be read. Try again in a moment.",
    });
  });
});

describe("sendJson — never throws, so a write always reaches its failure branch", () => {
  it("a write with no answer may have gone through: unknown, and says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const r = await sendJson("/x", { method: "POST" });
    expect(r).toEqual({ ok: false, status: 0, unknown: true, j: { error: MAY_HAVE_GONE_THROUGH } });
    vi.unstubAllGlobals();
  });
  it("a read with no answer simply failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await sendJson("/x")).toEqual({ ok: false, status: 0, unknown: false, j: { error: UNREACHABLE } });
    expect(await sendJson("/x", { method: "head" })).toMatchObject({ unknown: false });
    vi.unstubAllGlobals();
  });
  it("a write answered by a gateway page or a timeout may have gone through", async () => {
    for (const [body, status] of [["<html>oops</html>", 500], ["<html>Bad gateway</html>", 502], ["", 504], ['{"message":"Internal"}', 500], ["", 408]] as const) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
      const r = await sendJson("/x", { method: "PATCH" });
      expect(r).toMatchObject({ ok: false, status, unknown: true, j: { error: MAY_HAVE_GONE_THROUGH } });
    }
    vi.unstubAllGlobals();
  });
  it("a read answered by a gateway page is a plain failure, so the caller's own wording shows", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>oops</html>", { status: 500 })));
    expect(await sendJson("/x")).toEqual({ ok: false, status: 500, unknown: false, j: {} });
    vi.unstubAllGlobals();
  });
  it("a route that names its error has answered: a refusal in its words, even on a 5xx", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Couldn't save the bill." }), { status: 500 })));
    expect(await sendJson("/x", { method: "POST" })).toEqual({ ok: false, status: 500, unknown: false, j: { error: "Couldn't save the bill." } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>nope</html>", { status: 403 })));
    expect(await sendJson("/x", { method: "POST" })).toEqual({ ok: false, status: 403, unknown: false, j: {} });
    vi.unstubAllGlobals();
  });
  it("JSON answers pass through, including a route's error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Period closed" }), { status: 409 })));
    expect(await sendJson("/x", { method: "POST" })).toEqual({ ok: false, status: 409, unknown: false, j: { error: "Period closed" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "a" }), { status: 200 })));
    expect(await sendJson("/x", { method: "POST" })).toEqual({ ok: true, status: 200, unknown: false, j: { id: "a" } });
    vi.unstubAllGlobals();
  });
});

describe("jsonNamingRefusal — a refused read always names an error", () => {
  const res = (status: number, body: string) => new Response(body, { status, headers: { "Content-Type": "application/json" } });

  it("a 2xx body comes back unchanged", async () => {
    expect(await jsonNamingRefusal(res(200, JSON.stringify({ roles: [1] })))).toEqual({ roles: [1] });
  });

  it("a refused answer keeps the route's own error", async () => {
    expect(await jsonNamingRefusal(res(500, JSON.stringify({ error: "Could not load roles." })))).toEqual({ error: "Could not load roles." });
  });

  it("a refused answer with no error is given one, keeping its other fields", async () => {
    expect(await jsonNamingRefusal(res(502, JSON.stringify({ message: "Bad gateway" })))).toEqual({ message: "Bad gateway", error: "The server had a problem. Try again in a moment." });
    expect(await jsonNamingRefusal(res(503, JSON.stringify([])))).toEqual({ error: "The server had a problem. Try again in a moment." });
    expect(await jsonNamingRefusal(res(500, JSON.stringify({ error: "  " })))).toEqual({ error: "The server had a problem. Try again in a moment." });
  });

  it("a body that isn't JSON still rejects, as res.json() did", async () => {
    await expect(jsonNamingRefusal(res(504, "<html>timeout</html>"))).rejects.toThrow();
  });
});

describe("a refusal with no sentence of its own", () => {
  const refused = (status: number, body = "{}") => new Response(body, { status, headers: { "content-type": "application/json" } });
  it.each([
    [401, "Your sign-in has ended. Sign in again."],
    [403, "You do not have access to this."],
    [404, "This could not be found."],
    [408, "The server took too long to answer. Try again in a moment."],
    [504, "The server took too long to answer. Try again in a moment."],
    [413, "That is too large to send."],
    [429, "Too many requests at once. Try again in a moment."],
    [500, "The server had a problem. Try again in a moment."],
    [502, "The server had a problem. Try again in a moment."],
    [409, "The server refused this request."],
  ])("%i reads as a sentence, never a status code", async (status, sentence) => {
    expect((await jsonNamingRefusal(refused(status))).error).toBe(sentence);
    vi.stubGlobal("fetch", vi.fn(async () => refused(status)));
    await expect(fetchJson("/x")).rejects.toMatchObject({ status, message: sentence });
    vi.stubGlobal("fetch", vi.fn(async () => refused(status, "<html>gateway</html>")));
    await expect(fetchJson("/x")).rejects.toMatchObject({ status, message: sentence });
    vi.unstubAllGlobals();
  });
  it("a server sentence is kept as it is", async () => {
    expect((await jsonNamingRefusal(refused(502, JSON.stringify({ error: "Could not load payroll runs." })))).error).toBe("Could not load payroll runs.");
  });
  it("an answer that is not JSON says it could not be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>ok</html>", { status: 200 })));
    await expect(fetchJson("/x")).rejects.toMatchObject({ message: "The server sent an answer that could not be read. Try again in a moment." });
    vi.unstubAllGlobals();
  });
});


describe("a signed-out answer says so in one sentence, whatever the route wrote (supervisor round 7, 2026-12-24)", () => {
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const SIGNED_OUT = "Your sign-in has ended. Sign in again.";
  const MFA = { error: "Enter your authenticator code to continue.", mfa: true };
  afterEach(() => vi.unstubAllGlobals());

  it("jsonNamingRefusal: the route's 401 sentence is replaced; the MFA step keeps its own", async () => {
    expect((await jsonNamingRefusal(answer(401, { error: "Not authenticated." }))).error).toBe(SIGNED_OUT);
    expect((await jsonNamingRefusal(answer(401, MFA))).error).toBe(MFA.error);
    expect((await jsonNamingRefusal(answer(403, { error: "Not allowed here." }))).error).toBe("Not allowed here.");
  });

  it("sendJson: a write refused for a signed-out person says so; the MFA step and other refusals keep their words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(401, { error: "Not authenticated." })));
    expect((await sendJson("/x")).j.error).toBe(SIGNED_OUT);
    vi.stubGlobal("fetch", vi.fn(async () => answer(401, MFA)));
    expect((await sendJson("/x")).j).toMatchObject(MFA);
    vi.stubGlobal("fetch", vi.fn(async () => answer(409, { error: "Already closed." })));
    expect((await sendJson("/x")).j.error).toBe("Already closed.");
  });

  it("fetchJson: the thrown message is the one sentence; the MFA step keeps its own", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(401, { error: "Not authenticated." })));
    await expect(fetchJson("/x")).rejects.toMatchObject({ status: 401, message: SIGNED_OUT });
    vi.stubGlobal("fetch", vi.fn(async () => answer(401, MFA)));
    await expect(fetchJson("/x")).rejects.toMatchObject({ status: 401, message: MFA.error });
  });
});

describe("readAgainShows (sweep 2026-12-25)", () => {
  it("answers whether the list shows the write, and null when the read failed", async () => {
    stubFetch(async () => resp(200, JSON.stringify({ rows: [{ name: "Acme" }] })));
    await expect(readAgainShows("/x", (j) => j.rows.some((r: { name: string }) => r.name === "Acme"))).resolves.toBe(true);
    await expect(readAgainShows("/x", (j) => j.rows.length > 1)).resolves.toBe(false);
    stubFetch(async () => resp(500, ""));
    await expect(readAgainShows("/x", () => true)).resolves.toBeNull();
    stubFetch(async () => { throw new TypeError("Failed to fetch"); });
    await expect(readAgainShows("/x", () => true)).resolves.toBeNull();
  });
});
