// ミニゲーム集 中継サーバー (Cloudflare Workers + Durable Objects)
// server-full7.js と同じプロトコル: join{room} -> role{role,peer} / peerJoined / peerLeft / roomFull
// それ以外のメッセージは同じルームの相手へそのまま転送する。

export class Relay {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("minigame relay ok\n", {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ room: null, role: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  peers(room, except) {
    return this.ctx.getWebSockets().filter((ws) => {
      if (ws === except) return false;
      const att = ws.deserializeAttachment() || {};
      return att.room === room;
    });
  }

  send(ws, obj) {
    try { ws.send(JSON.stringify(obj)); } catch (e) {}
  }

  async webSocketMessage(ws, data) {
    let msg = null;
    try { msg = JSON.parse(data); } catch (e) { return; }
    const att = ws.deserializeAttachment() || { room: null, role: null };

    if (msg.type === "join") {
      const room = String(msg.room || "default").slice(0, 64);
      const existing = this.peers(room, ws);
      if (existing.length >= 2) {
        this.send(ws, { type: "roomFull" });
        return;
      }
      const hasP1 = existing.some(
        (c) => (c.deserializeAttachment() || {}).role === "p1"
      );
      const role = hasP1 ? "p2" : "p1";
      ws.serializeAttachment({ room, role });
      const peer = existing.length === 1;
      this.send(ws, { type: "role", role, peer });
      existing.forEach((other) => this.send(other, { type: "peerJoined" }));
      return;
    }

    if (att.room) {
      const text = typeof data === "string" ? data : new TextDecoder().decode(data);
      this.peers(att.room, ws).forEach((other) => {
        try { other.send(text); } catch (e) {}
      });
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment() || {};
    if (att.room) {
      this.peers(att.room, ws).forEach((other) =>
        this.send(other, { type: "peerLeft" })
      );
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade") === "websocket") {
      const id = env.RELAY.idFromName("lobby");
      return env.RELAY.get(id).fetch(request);
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return env.ASSETS.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
