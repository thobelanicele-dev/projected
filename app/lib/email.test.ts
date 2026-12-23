import { afterEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

import { sendPasswordResetEmail } from "./email";

describe("recording what happened to an email", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("logs the reason when Resend refuses, without the address or the link", async () => {
    vi.stubEnv("RESEND_API_KEY", "test");
    send.mockResolvedValue({ data: null, error: { name: "validation_error", message: "Domain not verified" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await sendPasswordResetEmail("owner@example.com", "secret-token");
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).toContain("Domain not verified");
    expect(log.mock.calls[0][0]).not.toMatch(/secret-token|owner@/);
  });

  it("never logs the link on the live site when there's no key", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    const logs = [vi.spyOn(console, "error"), vi.spyOn(console, "log")].map((l) => l.mockImplementation(() => {}));
    await sendPasswordResetEmail("owner@example.com", "secret-token");
    const text = JSON.stringify(logs.map((l) => l.mock.calls));
    expect(text).toContain("RESEND_API_KEY is not set");
    expect(text).not.toContain("secret-token");
  });
});
