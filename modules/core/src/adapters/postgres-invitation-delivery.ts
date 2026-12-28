import { randomUUID } from "node:crypto";
import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { PersistencePort, PersistenceSession } from "../ports/persistence.js";
import type { CreateInvitationDeliveryIntent, InvitationDeliveryIntent, InvitationDeliveryIntentRepositoryPort } from "../ports/invitation-delivery.js";
import type { SecretCiphertextEnvelope } from "../ports/secret-encryption.js";
interface DeliveryIntentRow extends Record<string, unknown> {
  id: string; tenant_id: string; resource_type: "organization" | "workspace"; resource_id: string;
  expires_at: Date | string; encrypted_payload: unknown; lease_token: string; attempts: number;
}
const INVALID_INPUT: ApplicationError = { code:"INVALID_INVITATION_DELIVERY_INTENT",message:"The invitation delivery intent is invalid.",retryable:false };
const LEASE_LOST: ApplicationError = { code:"INVITATION_DELIVERY_LEASE_LOST",message:"The invitation delivery lease is no longer owned by this worker.",retryable:false };
const STORAGE_FAILED: ApplicationError = { code:"INVITATION_DELIVERY_STORAGE_FAILED",message:"The invitation delivery operation could not be completed.",retryable:true };
const MAX_CANCELLATION_BATCH_SIZE = 500;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validTimestamp(v:string):boolean{return Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
function validEnvelope(v:unknown):v is SecretCiphertextEnvelope {
 if(!v||typeof v!=="object")return false;const e=v as Record<string,unknown>;
 return e.formatVersion===1&&typeof e.algorithm==="string"&&!!e.algorithm&&typeof e.keyId==="string"&&!!e.keyId&&typeof e.nonce==="string"&&typeof e.authenticationTag==="string"&&typeof e.ciphertext==="string";
}
function mapRow(r:DeliveryIntentRow):Result<InvitationDeliveryIntent>{
 const expiry=r.expires_at instanceof Date?r.expires_at:new Date(r.expires_at);
 let envelope: unknown = r.encrypted_payload;
 if (typeof envelope === "string") { try { envelope = JSON.parse(envelope); } catch { return failure({code:"INVITATION_DELIVERY_ROW_INVALID",message:"A persisted invitation delivery record could not be decoded.",retryable:false}); } }
 if(typeof r.id!=="string"||typeof r.tenant_id!=="string"||(r.resource_type!=="organization"&&r.resource_type!=="workspace")||typeof r.resource_id!=="string"||!Number.isFinite(expiry.getTime())||typeof r.lease_token!=="string"||!r.lease_token||!Number.isSafeInteger(Number(r.attempts))||Number(r.attempts)<1||!validEnvelope(envelope))return failure({code:"INVITATION_DELIVERY_ROW_INVALID",message:"A persisted invitation delivery record could not be decoded.",retryable:false});
 return success({id:r.id,tenantId:r.tenant_id,resourceType:r.resource_type,resourceId:r.resource_id,expiresAt:expiry.toISOString(),envelope,leaseToken:r.lease_token,attempts:Number(r.attempts)});
}
function validLease(id:string,token:string):boolean{return !!id&&!!token;}
export function createPostgresInvitationDeliveryIntentRepository(persistence:PersistencePort):InvitationDeliveryIntentRepositoryPort{
 return {
  async create(session:PersistenceSession,input:CreateInvitationDeliveryIntent){
   if(!input||typeof input.tenantId!=="string"||!input.tenantId.trim()||typeof input.resourceId!=="string"||!input.resourceId.trim()||(input.resourceType!=="organization"&&input.resourceType!=="workspace")||!validTimestamp(input.expiresAt)||!validEnvelope(input.envelope))return failure(INVALID_INPUT);
   try{
    // PostgreSQL owns all lifecycle timestamps in this repository. Checking
    // Date.now() here would make intent creation depend on application-host
    // clock skew while claims and expiry use clock_timestamp().
    const rows=await session.query<{id:string}>({
     text:`INSERT INTO "invitation_delivery_intents" ("id","tenant_id","resource_type","resource_id","expires_at","encrypted_payload")
       SELECT $1,$2,$3,$4,$5::timestamptz,$6::jsonb
       WHERE $5::timestamptz > clock_timestamp()
       RETURNING "id"`,
     values:[input.id??randomUUID(),input.tenantId,input.resourceType,input.resourceId,input.expiresAt,JSON.stringify(input.envelope)]
    });
    if(typeof rows[0]?.id==="string")return success({id:rows[0].id});
    return failure(INVALID_INPUT);
   }catch{return failure(STORAGE_FAILED);}
  },
  async claim(input){
   if(!Number.isSafeInteger(input.limit)||input.limit<1||input.limit>100||!Number.isSafeInteger(input.leaseDurationMs)||input.leaseDurationMs<1000||input.leaseDurationMs>900000||!Number.isSafeInteger(input.maxAttempts)||input.maxAttempts<1||input.maxAttempts>20)return failure({code:"INVALID_INVITATION_DELIVERY_CLAIM",message:"The delivery claim limit, lease duration or attempt ceiling is outside the supported range.",retryable:false});
   const transaction=await persistence.transaction(async session=>{
    // Retain scheduler state for delayed retries and active leases; terminal queues need no service position.
    await session.query({text:`DELETE FROM "invitation_delivery_tenant_fairness" AS "scheduler"
      WHERE NOT EXISTS (
        SELECT 1 FROM "invitation_delivery_intents" AS "intent"
        WHERE "intent"."tenant_id" = "scheduler"."tenant_id"
          AND "intent"."status" IN ('pending', 'leased')
          AND "intent"."expires_at" > clock_timestamp()
      )`,values:[]});
    await session.query({text:`INSERT INTO "invitation_delivery_tenant_fairness" ("tenant_id")
      SELECT DISTINCT "tenant_id" FROM "invitation_delivery_intents"
      WHERE "expires_at">clock_timestamp() AND "available_at"<=clock_timestamp() AND "attempts"<$1
        AND ("status"='pending' OR ("status"='leased' AND "lease_expires_at"<=clock_timestamp()))
      ON CONFLICT ("tenant_id") DO NOTHING`,values:[input.maxAttempts]});
    return session.query<DeliveryIntentRow>({text:`WITH "exhausted" AS (
      UPDATE "invitation_delivery_intents" SET "status"='failed',"encrypted_payload"='{}'::jsonb,"last_error_code"='INVITATION_DELIVERY_ATTEMPTS_EXHAUSTED',"lease_token"=NULL,"lease_expires_at"=NULL,"updated_at"=clock_timestamp()
      WHERE "expires_at">clock_timestamp() AND "attempts">=$3 AND ("status"='pending' OR ("status"='leased' AND "lease_expires_at"<=clock_timestamp())) RETURNING "id"
    ), "expired" AS (
      UPDATE "invitation_delivery_intents" SET "status"='expired',"encrypted_payload"='{}'::jsonb,"lease_token"=NULL,"lease_expires_at"=NULL,"updated_at"=clock_timestamp()
      WHERE "status" IN ('pending','leased') AND "expires_at"<=clock_timestamp() RETURNING "id"
    ), "eligible_tenants" AS (
      SELECT DISTINCT "tenant_id" FROM "invitation_delivery_intents"
      WHERE "expires_at">clock_timestamp() AND "available_at"<=clock_timestamp() AND "attempts"<$3
        AND ("status"='pending' OR ("status"='leased' AND "lease_expires_at"<=clock_timestamp()))
    ), "locked_tenants" AS (
      SELECT "scheduler"."tenant_id","scheduler"."last_claimed_at","scheduler"."last_claimed_order"
      FROM "invitation_delivery_tenant_fairness" AS "scheduler"
      INNER JOIN "eligible_tenants" AS "eligible" ON "eligible"."tenant_id"="scheduler"."tenant_id"
      ORDER BY "scheduler"."last_claimed_order" ASC NULLS FIRST,"scheduler"."tenant_id" ASC
      LIMIT $1 FOR UPDATE OF "scheduler" SKIP LOCKED
    ), "fair_tenants" AS (
      SELECT "tenant_id",ROW_NUMBER() OVER (ORDER BY "last_claimed_order" ASC NULLS FIRST,"tenant_id" ASC) AS "fair_order"
      FROM "locked_tenants"
    ), "ranked" AS (
      SELECT "intent"."id","intent"."tenant_id","fair_tenants"."fair_order",
        ROW_NUMBER() OVER (PARTITION BY "intent"."tenant_id" ORDER BY "intent"."available_at","intent"."created_at","intent"."id") AS "tenant_position"
      FROM "invitation_delivery_intents" AS "intent"
      INNER JOIN "fair_tenants" ON "fair_tenants"."tenant_id"="intent"."tenant_id"
      WHERE "intent"."expires_at">clock_timestamp() AND "intent"."available_at"<=clock_timestamp() AND "intent"."attempts"<$3
        AND ("intent"."status"='pending' OR ("intent"."status"='leased' AND "intent"."lease_expires_at"<=clock_timestamp()))
    ), "candidates" AS (
      SELECT "intent"."id","intent"."tenant_id" FROM "invitation_delivery_intents" AS "intent"
      INNER JOIN "ranked" ON "ranked"."id"="intent"."id"
      WHERE "intent"."expires_at">clock_timestamp() AND "intent"."available_at"<=clock_timestamp() AND "intent"."attempts"<$3
        AND ("intent"."status"='pending' OR ("intent"."status"='leased' AND "intent"."lease_expires_at"<=clock_timestamp()))
      ORDER BY "ranked"."tenant_position","ranked"."fair_order","intent"."available_at","intent"."created_at","intent"."id"
      LIMIT $1 FOR UPDATE OF "intent" SKIP LOCKED
    ), "leased" AS (
      UPDATE "invitation_delivery_intents" AS "intent"
      SET "status"='leased',"attempts"="intent"."attempts"+1,"lease_token"=gen_random_uuid(),
        "lease_expires_at"=clock_timestamp()+($2*interval '1 millisecond'),"updated_at"=clock_timestamp()
      FROM "candidates" WHERE "intent"."id"="candidates"."id"
      RETURNING "intent"."id","intent"."tenant_id","intent"."resource_type","intent"."resource_id","intent"."expires_at","intent"."encrypted_payload","intent"."lease_token","intent"."attempts"
    ), "advanced" AS (
      UPDATE "invitation_delivery_tenant_fairness" AS "scheduler"
      SET "last_claimed_at"=clock_timestamp(),"last_claimed_order"=nextval('invitation_delivery_tenant_fairness_order_seq'),"updated_at"=clock_timestamp()
      FROM (SELECT DISTINCT "tenant_id" FROM "leased") AS "claimed"
      WHERE "scheduler"."tenant_id"="claimed"."tenant_id" RETURNING "scheduler"."tenant_id"
    )
    SELECT "leased"."id","leased"."tenant_id","leased"."resource_type","leased"."resource_id","leased"."expires_at","leased"."encrypted_payload","leased"."lease_token","leased"."attempts"
    FROM "leased" CROSS JOIN (SELECT COUNT(*) FROM "advanced") AS "scheduler_write"`,values:[input.limit,input.leaseDurationMs,input.maxAttempts]});
   });
   if(!transaction.ok)return transaction;
   const mapped:InvitationDeliveryIntent[]=[];
   for(const row of transaction.value){const item=mapRow(row);if(!item.ok)return item;mapped.push(item.value);}
   return success(mapped);
  },
  async isLeaseActive(id,token){
   if(!validLease(id,token))return failure(INVALID_INPUT);
   try{
    const r=await persistence.query<{id:string}>({text:'SELECT "id" FROM "invitation_delivery_intents" WHERE "id"=$1 AND "status"=$3 AND "lease_token"=$2 AND "lease_expires_at">clock_timestamp()',values:[id,token,"leased"]});
    if(!r.ok)return r;
    return success(r.value.length===1);
   }catch{return failure(STORAGE_FAILED);}
  },
  async renewLease(id,token,leaseDurationMs){
   if(!validLease(id,token)||!Number.isSafeInteger(leaseDurationMs)||leaseDurationMs<1000||leaseDurationMs>900000)return failure(INVALID_INPUT);
   const r=await persistence.query<{id:string}>({text:'UPDATE "invitation_delivery_intents" SET "lease_expires_at"=clock_timestamp()+($3*interval \'1 millisecond\'),"updated_at"=clock_timestamp() WHERE "id"=$1 AND "status"=\'leased\' AND "lease_token"=$2 AND "lease_expires_at">clock_timestamp() RETURNING "id"',values:[id,token,leaseDurationMs]});
   if(!r.ok)return r;
   return r.value.length===1?success(undefined):failure(LEASE_LOST);
  },
  async releaseLease(id,token){
   if(!validLease(id,token))return failure(INVALID_INPUT);
   const r=await persistence.query<{id:string}>({text:`UPDATE "invitation_delivery_intents" SET "status"='pending',"attempts"=GREATEST("attempts"-1,0),"available_at"=clock_timestamp(),"lease_token"=NULL,"lease_expires_at"=NULL,"updated_at"=clock_timestamp() WHERE "id"=$1 AND "status"='leased' AND "lease_token"=$2 RETURNING "id"`,values:[id,token]});
   if(!r.ok)return r;
   return r.value.length===1?success(undefined):failure(LEASE_LOST);
  },
  async markDelivered(id,token){if(!validLease(id,token))return failure(INVALID_INPUT);const r=await persistence.query<{id:string}>({text:`UPDATE "invitation_delivery_intents" SET "status"='delivered',"encrypted_payload"='{}'::jsonb,"delivered_at"=clock_timestamp(),"lease_token"=NULL,"lease_expires_at"=NULL,"updated_at"=clock_timestamp() WHERE "id"=$1 AND "status"='leased' AND "lease_token"=$2 AND "lease_expires_at">clock_timestamp() RETURNING "id"`,values:[id,token]});if(!r.ok)return r;return r.value.length===1?success(undefined):failure(LEASE_LOST);},
  async reschedule(id,token,delay,code){if(!validLease(id,token)||!Number.isSafeInteger(delay)||delay<0||delay>86400000||!/^[A-Z0-9_]{1,96}$/.test(code))return failure(INVALID_INPUT);const r=await persistence.query<{id:string}>({text:`UPDATE "invitation_delivery_intents" SET "status"='pending',"available_at"=clock_timestamp()+($3*interval '1 millisecond'),"last_error_code"=$4,"lease_token"=NULL,"lease_expires_at"=NULL,"updated_at"=clock_timestamp() WHERE "id"=$1 AND "status"='leased' AND "lease_token"=$2 AND "lease_expires_at">clock_timestamp() RETURNING "id"`,values:[id,token,delay,code]});if(!r.ok)return r;return r.value.length===1?success(undefined):failure(LEASE_LOST);},
  async markFailed(id,token,code){if(!validLease(id,token)||!/^[A-Z0-9_]{1,96}$/.test(code))return failure(INVALID_INPUT);const r=await persistence.query<{id:string}>({text:`UPDATE "invitation_delivery_intents" SET "status"='failed',"encrypted_payload"='{}'::jsonb,"last_error_code"=$3,"lease_token"=NULL,"lease_expires_at"=NULL,"updated_at"=clock_timestamp() WHERE "id"=$1 AND "status"='leased' AND "lease_token"=$2 AND "lease_expires_at">clock_timestamp() RETURNING "id"`,values:[id,token,code]});if(!r.ok)return r;return r.value.length===1?success(undefined):failure(LEASE_LOST);},
  async cancel(session,input){if(!input.resourceId.trim()||(input.resourceType!=="organization"&&input.resourceType!=="workspace"))return failure(INVALID_INPUT);try{const rows=await session.query<{id:string}>({text:`UPDATE "invitation_delivery_intents" SET "status"='cancelled',"encrypted_payload"='{}'::jsonb,"lease_token"=NULL,"lease_expires_at"=NULL,"updated_at"=clock_timestamp() WHERE "resource_type"=$1 AND "resource_id"=$2 AND "status" IN ('pending','leased') RETURNING "id"`,values:[input.resourceType,input.resourceId]});return success(rows.length);}catch{return failure(STORAGE_FAILED);}},
  async cancelMany(session,input){
   if(!input||!Array.isArray(input.resourceIds)||(input.resourceType!=="organization"&&input.resourceType!=="workspace")||
      input.resourceIds.length>MAX_CANCELLATION_BATCH_SIZE||
      input.resourceIds.some(id=>typeof id!=="string"||id.trim()!==id||!UUID_PATTERN.test(id)))return failure(INVALID_INPUT);
   const resourceIds=[...new Set(input.resourceIds)];
   if(resourceIds.length===0)return success(0);
   try{
    const rows=await session.query<{id:string}>({
     text:`UPDATE "invitation_delivery_intents"
       SET "status"='cancelled',"encrypted_payload"='{}'::jsonb,"lease_token"=NULL,
         "lease_expires_at"=NULL,"updated_at"=clock_timestamp()
       WHERE "resource_type"=$1 AND "resource_id"=ANY($2::uuid[])
         AND "status" IN ('pending','leased') RETURNING "id"`,
     values:[input.resourceType,resourceIds]
    });
    return success(rows.length);
   }catch{return failure(STORAGE_FAILED);}
  },
  async cancelForTenant(session,input){
   if(!input||typeof input.tenantId!=="string"||!input.tenantId.trim()||
      (input.resourceType!=="organization"&&input.resourceType!=="workspace"))return failure(INVALID_INPUT);
   try{
    const rows=await session.query<{count:string|number}>({
     text:`WITH "cancelled" AS (
       UPDATE "invitation_delivery_intents"
       SET "status"='cancelled',"encrypted_payload"='{}'::jsonb,"lease_token"=NULL,
         "lease_expires_at"=NULL,"updated_at"=clock_timestamp()
       WHERE "resource_type"=$1 AND "tenant_id"=$2
         AND "status" IN ('pending','leased') RETURNING 1
     )
     SELECT COUNT(*)::text AS "count" FROM "cancelled"`,
     values:[input.resourceType,input.tenantId]
    });
    const count=Number(rows[0]?.count);
    return Number.isSafeInteger(count)&&count>=0?success(count):failure(STORAGE_FAILED);
   }catch{return failure(STORAGE_FAILED);}
  },
  async cancelForResource(input){
   if(!input||typeof input.resourceId!=="string"||!input.resourceId.trim()||(input.resourceType!=="organization"&&input.resourceType!=="workspace"))return failure(INVALID_INPUT);
   const result=await persistence.transaction(async session=>{
    const rows=await session.query<{id:string}>({
     text:"UPDATE \"invitation_delivery_intents\" SET \"status\"=$3,\"encrypted_payload\"='{}'::jsonb,\"lease_token\"=NULL,\"lease_expires_at\"=NULL,\"updated_at\"=clock_timestamp() WHERE \"resource_type\"=$1 AND \"resource_id\"=$2 AND \"status\" IN ($4,$5) RETURNING \"id\"",
     values:[input.resourceType,input.resourceId,"cancelled","pending","leased"]
    });
    return rows.length;
   });
   return result.ok?success(result.value):failure(result.error);
  }
 };
}
