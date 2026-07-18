import { createHash } from "node:crypto";
import { chmod, mkdir } from "node:fs/promises";
import path from "node:path";

import { AppServerClient } from "./app-server-client.mjs";
import { GatewayError } from "./errors.mjs";

function sessionKey(sessionId) {
  return createHash("sha256").update(sessionId, "utf8").digest("hex");
}

export class SessionManager {
  constructor(config, createClient = AppServerClient.create) {
    this.config = config;
    this.createClient = createClient;
    this.sessions = new Map();
    this.creating = new Map();
    this.pruneTimer = setInterval(() => this.prune(), Math.min(config.idleMs, 60_000));
    this.pruneTimer.unref?.();
  }

  get size() {
    return this.sessions.size;
  }

  async initialize() {
    const sessionsDir = path.join(this.config.dataDir, "sessions");
    await mkdir(sessionsDir, {
      recursive: true,
      mode: 0o700,
    });
    await chmod(sessionsDir, 0o700);
  }

  async account(sessionId) {
    return this.#withSession(sessionId, (client) => client.account());
  }

  async startDeviceLogin(sessionId) {
    return this.#withSession(sessionId, (client) => client.startDeviceLogin());
  }

  async logout(sessionId) {
    return this.#withSession(sessionId, (client) => client.logout());
  }

  async generate(sessionId, request) {
    return this.#withSession(sessionId, (client) => client.generate(request));
  }

  async #withSession(sessionId, callback) {
    const runtime = await this.#get(sessionId);
    runtime.active += 1;
    runtime.lastUsed = Date.now();
    try {
      return await callback(runtime.client);
    } finally {
      runtime.active -= 1;
      runtime.lastUsed = Date.now();
      if (runtime.client.closed) {
        this.sessions.delete(runtime.key);
      }
    }
  }

  async #get(sessionId) {
    const key = sessionKey(sessionId);
    const existing = this.sessions.get(key);
    if (existing && !existing.client.closed) return existing;
    if (existing) this.sessions.delete(key);

    const inFlight = this.creating.get(key);
    if (inFlight) return inFlight;

    if (this.sessions.size + this.creating.size >= this.config.maxSessions) {
      await this.#evictOne();
    }
    if (this.sessions.size + this.creating.size >= this.config.maxSessions) {
      throw new GatewayError(
        503,
        "session_capacity",
        "The Codex companion is at session capacity.",
      );
    }

    const creation = this.#create(key);
    this.creating.set(key, creation);
    try {
      return await creation;
    } finally {
      this.creating.delete(key);
    }
  }

  async #create(key) {
    const codexHome = path.join(this.config.dataDir, "sessions", key);
    const workspaceDir = path.join(codexHome, "workspace");
    const client = await this.createClient({
      codexHome,
      workspaceDir,
      codexBin: this.config.codexBin,
      rpcTimeoutMs: this.config.rpcTimeoutMs,
      generationTimeoutMs: this.config.generationTimeoutMs,
      loginTimeoutMs: this.config.loginTimeoutMs,
      maxOutputBytes: this.config.maxOutputBytes,
    });
    const runtime = {
      key,
      client,
      active: 0,
      lastUsed: Date.now(),
    };
    this.sessions.set(key, runtime);
    client.once("closed", () => this.sessions.delete(key));
    return runtime;
  }

  async #evictOne() {
    const candidate = [...this.sessions.values()]
      .filter((runtime) => runtime.active === 0 && !runtime.client.hasPendingLogin)
      .sort((left, right) => left.lastUsed - right.lastUsed)[0];
    if (!candidate) return;
    this.sessions.delete(candidate.key);
    await candidate.client.close();
  }

  prune() {
    const cutoff = Date.now() - this.config.idleMs;
    for (const runtime of this.sessions.values()) {
      if (
        runtime.active === 0 &&
        !runtime.client.hasPendingLogin &&
        runtime.lastUsed < cutoff
      ) {
        this.sessions.delete(runtime.key);
        runtime.client.close().catch(() => {});
      }
    }
  }

  async close() {
    clearInterval(this.pruneTimer);
    const clients = [...this.sessions.values()].map((runtime) => runtime.client);
    this.sessions.clear();
    await Promise.allSettled(clients.map((client) => client.close()));
  }
}
