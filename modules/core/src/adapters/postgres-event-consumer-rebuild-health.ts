import { failure } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { PersistencePort } from "../ports/persistence.js";
import type { EventConsumerRebuildHealthReader, EventConsumerRebuildHealthSnapshot } from "../ports/event-consumer-rebuild-health.js";
interface Row extends Record<string,unknown> { running_count:unknown; completed_count:unknown; failed_count:unknown; expired_lease_count:unknown; oldest_running_age_ms:unknown; oldest_failed_age_ms:unknown; batches_processed:unknown; events_processed:unknown; }
const UNAVAILABLE={code:"EVENT_CONSUMER_REBUILD_HEALTH_UNAVAILABLE",message:"Projection rebuild health could not be read.",retryable:true} as const;
function integer(value:unknown):number|undefined { const n=typeof value==="number"||typeof value==="string"?Number(value):Number.NaN; return Number.isSafeInteger(n)&&n>=0?n:undefined; }
/** Aggregate-only telemetry. Consumer IDs, replay cursors and lease tokens are never selected. */
export function createPostgresEventConsumerRebuildHealthReader(db:PersistencePort):EventConsumerRebuildHealthReader {
 return { async read():Promise<Result<EventConsumerRebuildHealthSnapshot>> {
  try {
   const result=await db.query<Row>({text:`SELECT
    CAST(COUNT(*) FILTER (WHERE "status"='running') AS text) AS "running_count",
    CAST(COUNT(*) FILTER (WHERE "status"='completed') AS text) AS "completed_count",
    CAST(COUNT(*) FILTER (WHERE "status"='failed') AS text) AS "failed_count",
    CAST(COUNT(*) FILTER (WHERE "status"='running' AND "lease_expires_at"<=clock_timestamp()) AS text) AS "expired_lease_count",
    CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp()-MIN("started_at") FILTER (WHERE "status"='running')))*1000),0) AS text) AS "oldest_running_age_ms",
    CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp()-MIN("updated_at") FILTER (WHERE "status"='failed')))*1000),0) AS text) AS "oldest_failed_age_ms",
    CAST(COALESCE(SUM("batches_processed"),0) AS text) AS "batches_processed",
    CAST(COALESCE(SUM("events_processed"),0) AS text) AS "events_processed"
    FROM "event_consumer_rebuilds"` ,values:[]});
   if(!result.ok||!result.value[0])return failure(UNAVAILABLE);
   const row=result.value[0];
   const values=[row.running_count,row.completed_count,row.failed_count,row.expired_lease_count,row.oldest_running_age_ms,row.oldest_failed_age_ms,row.batches_processed,row.events_processed].map(integer);
   if(values.some(value=>value===undefined))return failure(UNAVAILABLE);
   return {ok:true,value:{runningCount:values[0]!,completedCount:values[1]!,failedCount:values[2]!,expiredLeaseCount:values[3]!,oldestRunningAgeMs:values[4]!,oldestFailedAgeMs:values[5]!,batchesProcessed:values[6]!,eventsProcessed:values[7]!}};
  } catch { return failure(UNAVAILABLE); }
 }};
}
