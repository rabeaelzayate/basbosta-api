import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getFirebaseMessagingToken,
  sendFirebaseNotification,
} from "../../src/lib/firebase-messaging";
import type { Env } from "../../src/types/env";

afterEach(() => vi.unstubAllGlobals());

describe("Firebase Cloud Messaging integration", () => {
  it("stays inactive when service-account credentials are absent", async () => {
    await expect(getFirebaseMessagingToken({} as Env)).resolves.toBeNull();
  });

  it("sends only the supplied generic notification and string data", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ name: "projects/test/messages/1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      sendFirebaseNotification(
        { FIREBASE_PROJECT_ID: "test-project" } as Env,
        "access-token",
        "device-token",
        "Basbosta ❤️",
        "You have a new message.",
        { notificationId: "notification-1", messageId: "message-1" },
      ),
    ).resolves.toBe("sent");
    const request = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(request[0]).toContain("/projects/test-project/messages:send");
    expect(JSON.parse(String(request[1].body))).toMatchObject({
      message: {
        token: "device-token",
        notification: { body: "You have a new message." },
        data: { notificationId: "notification-1" },
      },
    });
  });

  it("marks an unregistered token for removal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { details: [{ errorCode: "UNREGISTERED" }] },
          }),
          { status: 404 },
        ),
      ),
    );
    await expect(
      sendFirebaseNotification(
        { FIREBASE_PROJECT_ID: "test-project" } as Env,
        "access-token",
        "device-token",
        "title",
        "body",
        {},
      ),
    ).resolves.toBe("invalid_token");
  });
});
