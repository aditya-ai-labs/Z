import { ApiError, api, type TelemetryEvent } from "@/lib/api";

const FLUSH_INTERVAL_MS = 4000;
const MAX_BATCH_SIZE = 100;
const AUTO_FLUSH_SIZE = 10;

class TelemetryBatcher {
  private queue: TelemetryEvent[] = [];
  private flushing = false;
  private timer: number | undefined;

  start(): void {
    if (typeof window === "undefined" || this.timer !== undefined) return;
    this.timer = window.setInterval(() => {
      void this.flush();
    }, FLUSH_INTERVAL_MS);
    window.addEventListener("pagehide", this.handlePageHide);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    window.addEventListener("project-z-auth-expired", this.handleAuthExpired);
  }

  record(event: TelemetryEvent): void {
    this.queue.push(event);
    if (this.queue.length >= AUTO_FLUSH_SIZE) void this.flush();
  }

  async flush(keepalive = false): Promise<void> {
    if (this.flushing || this.queue.length === 0) return;
    this.flushing = true;
    const batch = this.queue.splice(0, MAX_BATCH_SIZE);
    try {
      await api.telemetry.events(batch, { keepalive });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.queue = [];
        this.flushing = false;
        return;
      }
      this.queue = [...batch, ...this.queue];
      this.flushing = false;
      if (!keepalive) {
        console.warn("Reading telemetry could not be uploaded; it will be retried.", error);
      }
      return;
    }
    try {
      await api.telemetry.flush({ keepalive });
    } catch (error) {
      if (!keepalive) {
        console.warn("Telemetry is queued in Redis but could not yet be committed.", error);
      }
    } finally {
      this.flushing = false;
      if (this.queue.length >= AUTO_FLUSH_SIZE) void this.flush(keepalive);
    }
  }

  private readonly handlePageHide = () => {
    void this.flush(true);
  };

  private readonly handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") void this.flush(true);
  };

  private readonly handleAuthExpired = () => {
    this.queue = [];
  };
}

let batcher: TelemetryBatcher | null = null;

export function getTelemetryBatcher(): TelemetryBatcher {
  if (!batcher) batcher = new TelemetryBatcher();
  batcher.start();
  return batcher;
}
