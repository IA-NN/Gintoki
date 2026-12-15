"use client";

import { io, type Socket } from "socket.io-client";
import type { EventEnvelope } from "@avo/contracts";
import { API_URL } from "./api";
import { socketAuth } from "./auth";
import { useOffice } from "./store";

/**
 * Sambungkan ke gateway Socket.IO backend dan masuk ke room workspace.
 * Setelah reconnect, data diambil ulang lewat REST (event yang terlewat tidak diputar ulang).
 */
export async function connectOffice(workspaceId: string): Promise<() => void> {
  const auth = await socketAuth();
  const socket: Socket = io(API_URL, { auth, transports: ["websocket", "polling"] });
  let joinedOnce = false;
  const store = useOffice.getState;

  socket.on("connect", () => {
    socket.emit("join_workspace", { workspace_id: workspaceId }, (res: { ok?: boolean; error?: string }) => {
      if (!res?.ok) {
        store().toast(`Gagal bergabung ke kantor realtime: ${res?.error ?? "tidak diketahui"}`, "error");
        return;
      }
      store().setConnected(true);
      if (joinedOnce) void store().resync().catch(() => undefined);
      joinedOnce = true;
    });
  });
  socket.on("disconnect", () => store().setConnected(false));
  socket.on("connect_error", () => store().setConnected(false));
  socket.on("event", (e: EventEnvelope) => store().handleEvent(e));

  return () => {
    socket.emit("leave_workspace", { workspace_id: workspaceId });
    socket.disconnect();
  };
}
