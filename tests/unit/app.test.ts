import { describe, expect, it } from "vitest";
import { app } from "../../src/app";
import { env } from "cloudflare:workers";

describe("health routes", () => {
  it("returns a minimal health response", async () => {
    const response = await app.request("/health", {}, env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: { status: "ok" },
    });
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });
});

describe("API root", () => {
  it("reports the v1 API", async () => {
    const response = await app.request("/api/v1", {}, env);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: { name: "Basbosta API", version: "v1" },
    });
  });

  it("keeps authenticated routes closed until Firebase is configured", async () => {
    const response = await app.request("/api/v1/auth/me", {}, env);
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: "AUTH_NOT_CONFIGURED",
    });
  });
});
