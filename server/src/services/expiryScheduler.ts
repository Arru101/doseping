import { MinHeap } from '../utils/minHeap';
import { prisma } from '../db/prisma';

interface ExpiryItem {
  broadcastId: string;
  expiresAtMs: number;
}

type ExpiryCallback = (broadcastId: string) => void;

/**
 * O(log N) Min-Heap TTL Expiry Scheduler.
 * Schedules a single Node timer for the earliest upcoming expiration
 * instead of polling MySQL repeatedly.
 */
export class ExpiryScheduler {
  private heap = new MinHeap<ExpiryItem>((a, b) => a.expiresAtMs - b.expiresAtMs);
  private cancelled = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private onExpire: ExpiryCallback | null = null;

  setHandler(handler: ExpiryCallback): void {
    this.onExpire = handler;
  }

  schedule(broadcastId: string, expiresAt: Date): void {
    this.cancelled.delete(broadcastId);
    this.heap.push({ broadcastId, expiresAtMs: expiresAt.getTime() });
    this.armTimer();
  }

  cancel(broadcastId: string): void {
    this.cancelled.add(broadcastId);
  }

  async bootstrapOpenBroadcasts(): Promise<void> {
    try {
      const open = await prisma.broadcastRequest.findMany({
        where: { status: 'OPEN' },
        select: { id: true, expiresAt: true },
      });
      for (const item of open) {
        this.schedule(item.id, item.expiresAt);
      }
    } catch (err) {
      console.error('[expiryScheduler] bootstrap skipped:', (err as Error)?.message);
    }
  }

  private armTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    while (this.heap.size > 0) {
      const top = this.heap.peek()!;
      if (this.cancelled.has(top.broadcastId)) {
        this.heap.pop();
        this.cancelled.delete(top.broadcastId);
        continue;
      }

      const delay = Math.max(0, top.expiresAtMs - Date.now());
      this.timer = setTimeout(() => {
        void this.flushDue();
      }, Math.min(delay, 2_147_483_647));
      this.timer.unref?.();
      break;
    }
  }

  private async flushDue(): Promise<void> {
    const now = Date.now();
    const dueIds: string[] = [];

    while (this.heap.size > 0 && this.heap.peek()!.expiresAtMs <= now + 50) {
      const item = this.heap.pop()!;
      if (this.cancelled.has(item.broadcastId)) {
        this.cancelled.delete(item.broadcastId);
        continue;
      }
      dueIds.push(item.broadcastId);
    }

    if (dueIds.length > 0) {
      try {
        await prisma.broadcastRequest.updateMany({
          where: { id: { in: dueIds }, status: 'OPEN' },
          data: { status: 'EXPIRED', closedAt: new Date() },
        });
        for (const id of dueIds) {
          this.onExpire?.(id);
        }
      } catch (err) {
        console.error('[expiryScheduler] flush error:', (err as Error)?.message);
      }
    }

    this.armTimer();
  }
}

export const expiryScheduler = new ExpiryScheduler();
