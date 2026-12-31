import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";
export type EventConsumerRebuildStatus = "running" | "completed" | "failed";
export interface EventConsumerRebuild {
 readonly consumerId:string; readonly status:EventConsumerRebuildStatus; readonly leaseToken:string|null;
 readonly leaseExpiresAt:string|null; readonly startedAt:string; readonly completedAt:string|null;
 readonly lastCursor:string|null; readonly batchesProcessed:number; readonly eventsProcessed:number;
 readonly lastErrorCode:string|null; readonly revision:number; readonly updatedAt:string;
}
export interface EventConsumerRebuildLeasePort {
 load(consumerId:string):Promise<Result<EventConsumerRebuild|null>>;
 acquire(input:{consumerId:string;leaseSeconds:number}):Promise<Result<EventConsumerRebuild>>;
 renew(input:{consumerId:string;leaseToken:string;leaseSeconds:number}):Promise<Result<EventConsumerRebuild>>;
 recordProgress(input:{consumerId:string;leaseToken:string;cursor:string;batchesProcessed:number;eventsProcessed:number}):Promise<Result<EventConsumerRebuild>>;
 release(input:{consumerId:string;leaseToken:string}):Promise<Result<EventConsumerRebuild>>;
 complete(input:{consumerId:string;leaseToken:string}):Promise<Result<EventConsumerRebuild>>;
 fail(input:{consumerId:string;leaseToken:string;errorCode:string}):Promise<Result<EventConsumerRebuild>>;
}
export const eventConsumerRebuildLeasePort=createPortToken<EventConsumerRebuildLeasePort>("core.event-consumer-rebuild-lease");
