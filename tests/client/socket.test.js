import { afterEach, describe, expect, it, vi } from "vitest";
import { emitAck } from "../../client/src/socket.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("emitAck", () => {
  it("resolves with the server ack", async () => {
    const socket = {
      emit(event, payload, ack) {
        expect(event).toBe("room:join");
        ack({ ok: true, code: "ABCD" });
      },
    };
    const res = await emitAck(socket, "room:join", { code: "ABCD" });
    expect(res).toEqual({ ok: true, code: "ABCD" });
  });

  it("times out instead of hanging when the server never acks", async () => {
    vi.useFakeTimers();
    const socket = { emit() {} };
    const promise = emitAck(socket, "room:join", { code: "ABCD" });
    await vi.advanceTimersByTimeAsync(10_050);
    const res = await promise;
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("TIMEOUT");
  });

  it("resolves immediately when there is no socket", async () => {
    const res = await emitAck(null, "room:join", {});
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe("NO_SOCKET");
  });

  it("does not buffer game actions while disconnected", async () => {
    const socket = { connected: false, emit: vi.fn() };
    const res = await emitAck(socket, "vote:cast", {});
    expect(res.error.code).toBe("DISCONNECTED");
    expect(socket.emit).not.toHaveBeenCalled();
  });
});
