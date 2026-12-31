import { failure } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { PersistencePort } from "../ports/persistence.js";
import type { InvitationDeliveryHealthReader, InvitationDeliveryHealthSnapshot } from "../ports/invitation-delivery.js";
interface HealthRow extends Record<string,unknown> { pending_count:unknown; leased_count:unknown; delivered_count:unknown; failed_count:unknown; cancelled_count:unknown; expired_count:unknown; oldest_pending_age_ms:unknown; oldest_leased_age_ms:unknown; ready_pending_count:unknown; expired_lease_count:unknown; retry_exhausted_count:unknown; oldest_failed_age_ms:unknown; }
const STORAGE_FAILED={code:"INVITATION_DELIVERY_HEALTH_UNAVAILABLE",message:"Invitation delivery health could not be read.",retryable:true} as const;
function nonNegativeInteger(value:unknown):number|undefined { const n=typeof value==="number"||typeof value==="string"?Number(value):Number.NaN; return Number.isSafeInteger(n)&&n>=0?n:undefined; }
export function createPostgresInvitationDeliveryHealthReader(persistence:PersistencePort):InvitationDeliveryHealthReader {
 return { async read():Promise<Result<InvitationDeliveryHealthSnapshot>> {
  try {
   const result=await persistence.query<HealthRow>({text:`SELECT
    CAST(COUNT(*) FILTER (WHERE "status"='pending') AS text) AS "pending_count",
    CAST(COUNT(*) FILTER (WHERE "status"='leased') AS text) AS "leased_count",
    CAST(COUNT(*) FILTER (WHERE "status"='delivered') AS text) AS "delivered_count",
    CAST(COUNT(*) FILTER (WHERE "status"='failed') AS text) AS "failed_count",
    CAST(COUNT(*) FILTER (WHERE "status"='cancelled') AS text) AS "cancelled_count",
    CAST(COUNT(*) FILTER (WHERE "status"='expired') AS text) AS "expired_count",
    CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp()-MIN("created_at") FILTER (WHERE "status"='pending')))*1000),0) AS text) AS "oldest_pending_age_ms",
    CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp()-MIN("created_at") FILTER (WHERE "status"='leased')))*1000),0) AS text) AS "oldest_leased_age_ms",
    CAST(COUNT(*) FILTER (WHERE "status"='pending' AND "available_at"<=clock_timestamp() AND "expires_at">clock_timestamp()) AS text) AS "ready_pending_count",
    CAST(COUNT(*) FILTER (WHERE "status"='leased' AND "lease_expires_at"<=clock_timestamp() AND "expires_at">clock_timestamp()) AS text) AS "expired_lease_count",
    CAST(COUNT(*) FILTER (WHERE "status"='failed' AND "last_error_code"='INVITATION_DELIVERY_ATTEMPTS_EXHAUSTED') AS text) AS "retry_exhausted_count",
    CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp()-MIN("created_at") FILTER (WHERE "status"='failed')))*1000),0) AS text) AS "oldest_failed_age_ms"
   FROM "invitation_delivery_intents"`, values: []});
   if(!result.ok)return failure(STORAGE_FAILED);
   const row=result.value[0]; if(!row)return failure(STORAGE_FAILED);
   const values=[row.pending_count,row.leased_count,row.delivered_count,row.failed_count,row.cancelled_count,row.expired_count,row.oldest_pending_age_ms,row.oldest_leased_age_ms,row.ready_pending_count,row.expired_lease_count,row.retry_exhausted_count,row.oldest_failed_age_ms].map(nonNegativeInteger);
   if(values.some(v=>v===undefined))return failure(STORAGE_FAILED);
   return {ok:true,value:{pendingCount:values[0]!,leasedCount:values[1]!,deliveredCount:values[2]!,failedCount:values[3]!,cancelledCount:values[4]!,expiredCount:values[5]!,oldestPendingAgeMs:values[6]!,oldestLeasedIntentAgeMs:values[7]!,readyPendingCount:values[8]!,expiredLeaseCount:values[9]!,retryExhaustedCount:values[10]!,oldestFailedAgeMs:values[11]!}};
  } catch { return failure(STORAGE_FAILED); }
 }};
}
