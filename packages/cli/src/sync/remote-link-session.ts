/**
 * Drives one remote's connection lifecycle for `notecove link`: connect, send our
 * handshake, periodic polling (`sync-request` per configured SD), ping/pong heartbeat,
 * and exponential-backoff reconnect. Independent of any particular `Transport` medium
 * (`ssh-frame`, `local-fs`, or `InMemoryTransport` in tests) — see `transport.ts`.
 *
 * Per the B5 failure-isolation contract (ADR/architecture/headless-disconnected-mode.md):
 * every failure this session can hit — a transport-level error, a `send()` rejection, a
 * heartbeat timeout — is caught here and turned into a state transition plus a backoff
 * reconnect attempt. Nothing ever escapes as an uncaught exception/unhandled rejection,
 * and nothing here touches any other remote's state, so one remote misbehaving cannot
 * affect another's poller/heartbeat/backoff (`notecove link` just runs one
 * `RemoteLinkSession` per remote with no shared state between them).
 *
 * Heartbeat liveness is tracked from ANY inbound message, not only `pong` replies to our
 * own `ping` — a `sync-batch`, `ack`, or `sync-response` arriving is just as much proof
 * the connection is alive, and treating only `pong` as liveness would falsely declare a
 * busy-but-healthy connection dead.
 *
 * Outbound batch assembly (the actual diffing/chunking that decides what goes in a
 * `sync-batch`) is deliberately out of scope here — that logic lives in
 * `SyncAgentBridge.handleSyncRequest`/`assembleOutboundBatch`. This class only drives
 * the cadence (connect, handshake, poll, heartbeat, reconnect) and the raw frame
 * pipe; `notecove link` is expected to feed each inbound frame to a bridge (`onMessage`)
 * and also feed a synthetic `sync-request` into its OWN local bridge on every poll tick
 * (`onPoll`) — the remote's `sync-agent` never sends one back on its own, so `onPoll` is
 * the only thing that ever asks our side to offer our own new data — pushing whatever
 * frames either produces back out via this session's `send()`.
 *
 * Phase E (file-watch-triggered proactive push) layers on top via `triggerPoll`: an
 * fs-watch event on a local SD's activity log calls `triggerPoll(sdId)` to do
 * immediately what the next poll tick would have done anyway (send our `sync-request`,
 * fire `onPoll`), instead of waiting out `pollIntervalMs`. Because of that, the periodic
 * poll is now purely a backstop against a missed/coalesced fs-watch event, so its
 * default interval is lengthened accordingly (see `DEFAULT_POLL_INTERVAL_MS`).
 *
 * `verifyIntervalMs` (gh#111 Phase 4) is a second, independent, opt-in timer: when set,
 * a `verify-request` frame is sent for each configured SD every `verifyIntervalMs`
 * (`includeHashes` per `verifyHash`), and `onVerifyTick` fires alongside each one --
 * mirroring `pollIntervalMs`/`onPoll` exactly, but for the out-of-band manifest-verify
 * protocol instead of the sync protocol. `triggerVerify` mirrors `triggerPoll`: it does
 * immediately what the next verify tick would have done, for the SIGUSR1 manual-trigger
 * handler and for `VerifyMonitor`'s own post-mismatch recheck. Off (no timer, no
 * sending) whenever `verifyIntervalMs` is omitted -- this feature is opt-in.
 */

import type { Transport, TransportMessage } from './transport';

export type RemoteLinkState = 'connecting' | 'connected' | 'reconnecting' | 'stopped';

/**
 * Purely a backstop now that Phase E's fs-watch-triggered `triggerPoll` handles the
 * common case immediately — lengthened from the original 5s (when polling was the only
 * sync trigger) since a missed fs-watch event is the rare case this exists to catch.
 */
export const DEFAULT_POLL_INTERVAL_MS = 30_000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 10_000;
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 30_000;
export const DEFAULT_BACKOFF_SCHEDULE_MS = [5_000, 10_000, 20_000, 40_000, 60_000];

export interface RemoteLinkSessionOptions {
  /** Produces a fresh connected Transport. Called on start and after every disconnect. */
  connect: () => Promise<Transport>;
  /** This side's handshake frame, (re)sent immediately after every successful connect. */
  localHandshake: TransportMessage;
  /** SD ids to send a periodic `sync-request` for. */
  sdIds: string[];
  /** Forwards every received frame that isn't purely heartbeat/housekeeping. */
  onMessage?: (message: TransportMessage) => void;
  /**
   * Fired for each configured SD on every poll tick, alongside (not instead of) sending
   * our own `sync-request` to the remote. The remote's own `sync-agent` is deliberately
   * reactive with no timer of its own (see `SyncAgentBridge`'s doc comment) — it never
   * sends a `sync-request` back to us, so nothing would ever ask our side's bridge to
   * assemble and offer OUR new data unless this side does it too. The caller is expected
   * to feed a synthetic `sync-request` for `sdId` into its own local bridge here and push
   * whatever batch it produces back out via this session's `send()` — the same way
   * `onMessage` is expected to do for frames that actually arrived from the remote.
   */
  onPoll?: (sdId: string) => void;
  onStateChange?: (state: RemoteLinkState) => void;
  /** Fired each time a `ping` heartbeat is sent (C9 observability), before the send itself. */
  onHeartbeatSent?: () => void;
  /**
   * Fired for each configured SD on every verify tick (and on every `triggerVerify`
   * call) -- the verify-protocol counterpart of `onPoll`. The caller is expected to
   * route the eventual `verify-response` frame (arriving via `onMessage`, like any other
   * inbound frame) to a `VerifyMonitor` for that SD.
   */
  onVerifyTick?: (sdId: string) => void;
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  backoffScheduleMs?: number[];
  /** Opt-in (gh#111 Phase 4): omit to disable the verify timer entirely (default). */
  verifyIntervalMs?: number;
  /** Whether `verify-request`s ask the peer to include a content hash per file. Default false. */
  verifyHash?: boolean;
}

export class RemoteLinkSession {
  private readonly opts: Required<
    Pick<
      RemoteLinkSessionOptions,
      | 'pollIntervalMs'
      | 'heartbeatIntervalMs'
      | 'heartbeatTimeoutMs'
      | 'backoffScheduleMs'
      | 'verifyHash'
    >
  > &
    RemoteLinkSessionOptions;

  private state: RemoteLinkState = 'stopped';
  private transport: Transport | null = null;
  private reconnectAttempt = 0;
  private pollTimer: NodeJS.Timeout | null = null;
  private verifyTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private deadManTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  /** Guards against a connect() that resolves after stop()/a newer connect() has won. */
  private connectGeneration = 0;

  constructor(options: RemoteLinkSessionOptions) {
    this.opts = {
      pollIntervalMs: DEFAULT_POLL_INTERVAL_MS,
      heartbeatIntervalMs: DEFAULT_HEARTBEAT_INTERVAL_MS,
      heartbeatTimeoutMs: DEFAULT_HEARTBEAT_TIMEOUT_MS,
      backoffScheduleMs: DEFAULT_BACKOFF_SCHEDULE_MS,
      verifyHash: false,
      ...options,
    };
  }

  getState(): RemoteLinkState {
    return this.state;
  }

  getReconnectAttempt(): number {
    return this.reconnectAttempt;
  }

  /**
   * Sends a frame to this remote over its current transport — used by `notecove link`
   * to push a `SyncAgentBridge`-generated reply (e.g. a `sync-batch` or `ack` produced
   * while handling an inbound frame) back out. Rejects if not currently connected; a
   * send failure is routed through the same `handleDisconnect` path as every other
   * failure source (heartbeat, poll, transport `onError`), so the caller doesn't need
   * its own reconnect handling.
   */
  async send(message: TransportMessage): Promise<void> {
    if (this.state !== 'connected' || !this.transport) {
      throw new Error(`Cannot send: RemoteLinkSession is ${this.state}, not connected`);
    }
    try {
      await this.transport.send(message);
    } catch (err) {
      this.handleDisconnect();
      throw err;
    }
  }

  start(): void {
    if (this.state !== 'stopped') return;
    this.setState('connecting');
    this.attemptConnect();
  }

  async stop(): Promise<void> {
    this.connectGeneration++;
    this.clearAllTimers();
    const transport = this.transport;
    this.transport = null;
    this.setState('stopped');
    if (transport) {
      await transport.close().catch(() => undefined);
    }
  }

  private setState(state: RemoteLinkState): void {
    this.state = state;
    this.opts.onStateChange?.(state);
  }

  private attemptConnect(): void {
    const generation = this.connectGeneration;
    this.opts
      .connect()
      .then((transport) => {
        if (generation !== this.connectGeneration) {
          // stop() or a subsequent attemptConnect() already moved on.
          void transport.close().catch(() => undefined);
          return;
        }
        this.onConnected(transport);
      })
      .catch(() => {
        if (generation !== this.connectGeneration) return;
        this.scheduleReconnect();
      });
  }

  private onConnected(transport: Transport): void {
    this.transport = transport;
    this.setState('connected');

    transport.onMessage((message) => {
      this.resetDeadMan();
      this.opts.onMessage?.(message);
    });
    transport.onError(() => {
      this.handleDisconnect();
    });

    // Only reset the backoff counter once the handshake send actually succeeds, not on
    // raw connect() resolution: for `ssh-frame`, connect() resolves as soon as the local
    // `ssh` process spawns, which says nothing about whether the remote command actually
    // started. Resetting here unconditionally meant a remote that dies right after spawn
    // looked "healthy" every cycle, so reconnectAttempt kept getting wiped back to 0
    // before backoff ever had a chance to escalate past its first rung.
    void transport
      .send(this.opts.localHandshake)
      .then(() => {
        if (this.transport === transport) this.reconnectAttempt = 0;
      })
      .catch(() => {
        this.handleDisconnect();
      });

    this.resetDeadMan();
    this.heartbeatTimer = setInterval(() => {
      this.opts.onHeartbeatSent?.();
      void this.transport
        ?.send({ header: { type: 'ping' }, payload: new Uint8Array(0) })
        .catch(() => {
          this.handleDisconnect();
        });
    }, this.opts.heartbeatIntervalMs);

    this.pollTimer = setInterval(() => {
      for (const sdId of this.opts.sdIds) {
        this.pollOne(sdId);
      }
    }, this.opts.pollIntervalMs);

    if (this.opts.verifyIntervalMs !== undefined) {
      this.verifyTimer = setInterval(() => {
        for (const sdId of this.opts.sdIds) {
          this.verifyOne(sdId);
        }
      }, this.opts.verifyIntervalMs);
    }
  }

  private pollOne(sdId: string): void {
    void this.transport
      ?.send({ header: { type: 'sync-request', sdId }, payload: new Uint8Array(0) })
      .catch(() => {
        this.handleDisconnect();
      });
    this.opts.onPoll?.(sdId);
  }

  private verifyOne(sdId: string): void {
    void this.transport
      ?.send({
        header: { type: 'verify-request', sdId, includeHashes: this.opts.verifyHash },
        payload: new Uint8Array(0),
      })
      .catch(() => {
        this.handleDisconnect();
      });
    this.opts.onVerifyTick?.(sdId);
  }

  /**
   * Phase E: lets an fs-watch event on `sdId`'s local activity log do immediately what
   * the next poll tick would have done anyway, instead of waiting out
   * `pollIntervalMs` (now a pure backstop). A no-op while not connected — there's
   * nothing to send to yet, and the backstop poll (or the reconnect's own fresh
   * handshake/poll cycle) picks it up once connected.
   */
  triggerPoll(sdId: string): void {
    if (this.state !== 'connected' || !this.transport) return;
    this.pollOne(sdId);
  }

  /**
   * gh#111 Phase 4: forces an immediate verify pass for `sdId`, bypassing
   * `verifyIntervalMs` -- used by `VerifyMonitor`'s post-mismatch recheck and by the
   * SIGUSR1 manual-trigger handler. A no-op while not connected, same as `triggerPoll`.
   */
  triggerVerify(sdId: string): void {
    if (this.state !== 'connected' || !this.transport) return;
    this.verifyOne(sdId);
  }

  private resetDeadMan(): void {
    if (this.deadManTimer) clearTimeout(this.deadManTimer);
    this.deadManTimer = setTimeout(() => {
      this.handleDisconnect();
    }, this.opts.heartbeatTimeoutMs);
  }

  /** A single entry point for every failure source: transport error, send() rejection,
   *  or heartbeat silence timing out. Idempotent — a second call while already
   *  reconnecting/stopped is a no-op. */
  private handleDisconnect(): void {
    if (this.state === 'stopped' || this.state === 'reconnecting') return;

    this.clearAllTimers();
    const transport = this.transport;
    this.transport = null;
    this.setState('reconnecting');
    if (transport) void transport.close().catch(() => undefined);

    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.state === 'stopped') return;
    this.setState('reconnecting');
    const schedule = this.opts.backoffScheduleMs;
    const delay = schedule[Math.min(this.reconnectAttempt, schedule.length - 1)];
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.attemptConnect();
    }, delay);
  }

  private clearAllTimers(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.verifyTimer) clearInterval(this.verifyTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.deadManTimer) clearTimeout(this.deadManTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.pollTimer = null;
    this.verifyTimer = null;
    this.heartbeatTimer = null;
    this.deadManTimer = null;
    this.reconnectTimer = null;
  }
}
