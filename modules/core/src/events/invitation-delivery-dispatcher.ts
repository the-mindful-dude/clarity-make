import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { InvitationDeliveryIntentRepositoryPort, InvitationDeliveryPayload, InvitationDeliveryTransportPort } from "../ports/invitation-delivery.js";
import type { SecretEncryptionPort } from "../ports/secret-encryption.js";
const INVALID_PAYLOAD:ApplicationError={code:"INVITATION_DELIVERY_PAYLOAD_INVALID",message:"The encrypted invitation delivery payload is invalid.",retryable:false};
export interface InvitationDeliveryDispatcher {run(input?:{readonly limit?:number}):Promise<Result<{readonly claimed:number;readonly delivered:number;readonly retried:number;readonly failed:number;readonly skipped:number}>>;}
export interface InvitationDeliveryDispatcherOptions {readonly repository:InvitationDeliveryIntentRepositoryPort;readonly encryption:SecretEncryptionPort;readonly transport:InvitationDeliveryTransportPort;readonly leaseDurationMs?:number;readonly maxAttempts?:number;readonly baseRetryDelayMs?:number;readonly maxRetryDelayMs?:number;}
function decodePayload(value:string):Result<InvitationDeliveryPayload>{try{const p:unknown=JSON.parse(value);if(!p||typeof p!=="object")return failure(INVALID_PAYLOAD);const v=p as Record<string,unknown>;if(typeof v.recipientEmail!=="string"||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.recipientEmail)||typeof v.invitationToken!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(v.invitationToken))return failure(INVALID_PAYLOAD);return success({recipientEmail:v.recipientEmail,invitationToken:v.invitationToken});}catch{return failure(INVALID_PAYLOAD);}}
function retryDelay(attempt:number,base:number,max:number):number{return Math.min(max,base*2**Math.min(20,Math.max(0,attempt-1)));}
export function createInvitationDeliveryDispatcher(options:InvitationDeliveryDispatcherOptions):InvitationDeliveryDispatcher{
 const lease=options.leaseDurationMs??60000,maxAttempts=options.maxAttempts??8,base=options.baseRetryDelayMs??5000,maxDelay=options.maxRetryDelayMs??3600000;
 return {async run(input={}){
  const limit=input.limit??25;if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(lease)||lease<1000||lease>900000||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>20||!Number.isSafeInteger(base)||base<1||!Number.isSafeInteger(maxDelay)||maxDelay<base)return failure({code:"INVALID_INVITATION_DELIVERY_CONFIGURATION",message:"The invitation delivery worker configuration is invalid.",retryable:false});
  const claimed=await options.repository.claim({limit,leaseDurationMs:lease});if(!claimed.ok)return claimed;let delivered=0,retried=0,failed=0,skipped=0;
  for(const intent of claimed.value){
   const active=await options.repository.isLeaseActive(intent.id,intent.leaseToken);
   if(!active.ok)return failure(active.error);
   if(!active.value){skipped++;continue;}
   const context={purpose:"invitation-delivery",tenantId:intent.tenantId,resourceType:intent.resourceType+"-invitation",resourceId:intent.resourceId,expiresAt:intent.expiresAt};
   let payloadResult:Result<InvitationDeliveryPayload>;
   try{const decrypted=await options.encryption.decrypt({envelope:intent.envelope,context});payloadResult=decrypted.ok?decodePayload(decrypted.value):failure(decrypted.error);}catch{payloadResult=failure({code:"SECRET_DECRYPTION_FAILED",message:"The invitation payload could not be decrypted.",retryable:false});}
   let error:ApplicationError=INVALID_PAYLOAD;
   if(payloadResult.ok){
    try{const sent=await options.transport.send({idempotencyKey:intent.id,recipientEmail:payloadResult.value.recipientEmail,invitationToken:payloadResult.value.invitationToken,resourceType:intent.resourceType,resourceId:intent.resourceId,expiresAt:intent.expiresAt});if(sent.ok){const ack=await options.repository.markDelivered(intent.id,intent.leaseToken);if(!ack.ok)return failure(ack.error);delivered++;continue;}error=sent.error;}catch{error={code:"INVITATION_DELIVERY_TRANSPORT_FAILED",message:"The invitation delivery transport failed.",retryable:true};}
   }else error=payloadResult.error;
   const code=/^[A-Z0-9_]{1,96}$/.test(error.code)?error.code:"INVITATION_DELIVERY_FAILED";
   if(!error.retryable||intent.attempts>=maxAttempts){const terminal=await options.repository.markFailed(intent.id,intent.leaseToken,code);if(!terminal.ok)return failure(terminal.error);failed++;}
   else{const scheduled=await options.repository.reschedule(intent.id,intent.leaseToken,retryDelay(intent.attempts,base,maxDelay),code);if(!scheduled.ok)return failure(scheduled.error);retried++;}
  }
  return success({claimed:claimed.value.length,delivered,retried,failed,skipped});
 }};
}
