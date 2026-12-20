import type { Result } from "../contracts/result.js";
import { createPortToken } from "./token.js";
export interface EventConsumerRebuildHealthSnapshot {
 readonly runningCount:number; readonly completedCount:number; readonly failedCount:number;
 readonly expiredLeaseCount:number; readonly oldestRunningAgeMs:number; readonly oldestFailedAgeMs:number;
 readonly batchesProcessed:number; readonly eventsProcessed:number;
}
export interface EventConsumerRebuildHealthReader { read():Promise<Result<EventConsumerRebuildHealthSnapshot>>; }
export const eventConsumerRebuildHealthReaderPort=createPortToken<EventConsumerRebuildHealthReader>("core.event-consumer-rebuild-health-reader");
