import { createPortToken } from "./token.js";
import type { DomainEvent } from "../contracts/events.js";
import type { Result } from "../contracts/result.js";

export interface EventHistoryRecord {
  readonly event: DomainEvent;
  readonly sequence: string;
  readonly recordedAt: string;
}
export interface ReplayEventHistory {
  readonly after?: string | null;
  readonly limit: number;
}
export interface EventHistoryPage {
  readonly records: readonly EventHistoryRecord[];
  readonly nextCursor: string | null;
  readonly checkpointCursor: string | null;
  readonly retainedFrom: string;
  readonly hasMore: boolean;
}
export interface PruneEventHistory {
  readonly before: string;
  readonly limit: number;
}
export interface EventHistoryPruneResult {
  readonly prunedCount: number;
  readonly retainedFrom: string;
  readonly complete: boolean;
}
export interface EventHistoryPort {
  replay(input: ReplayEventHistory): Promise<Result<EventHistoryPage>>;
  pruneBefore(input: PruneEventHistory): Promise<Result<EventHistoryPruneResult>>;
}
export const eventHistoryPort = createPortToken<EventHistoryPort>("core.event-history");
