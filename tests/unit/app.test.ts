import { describe, expect, it } from "vitest";
import { app } from "../../src/app";
import { env } from "cloudflare:workers";

const unconfiguredEnv = {
  ...env,
  FIREBASE_PROJECT_ID: undefined,
  AUTHORIZED_RABEA_UID: undefined,
  AUTHORIZED_BASBOSA_UID: undefined,
};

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
    const response = await app.request("/api/v1/auth/me", {}, unconfiguredEnv);
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: "AUTH_NOT_CONFIGURED",
    });
  });

  it("keeps the new private modules behind the Firebase allowlist", async () => {
    for (const path of [
      "/api/v1/relationship",
      "/api/v1/dreams",
      "/api/v1/calendar/events",
      "/api/v1/love-notes",
      "/api/v1/memories",
      "/api/v1/encryption/devices",
      "/api/v1/calls/ice-config",
      "/api/v1/attachments/initiate",
      "/api/v1/realtime/ticket",
      "/api/v1/scheduled-messages",
      "/api/v1/notifications",
      "/api/v1/usage/limits",
    ]) {
      const response = await app.request(path, {}, unconfiguredEnv);
      expect(response.status, path).toBe(503);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        code: "AUTH_NOT_CONFIGURED",
      });
    }
  });

  it("keeps session creation unavailable until the Firebase allowlist is configured", async () => {
    const response = await app.request(
      "/api/v1/auth/session",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: "Test phone", platform: "android" }),
      },
      unconfiguredEnv,
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: "AUTH_NOT_CONFIGURED",
    });
  });
});
