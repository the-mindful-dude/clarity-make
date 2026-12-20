import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { EventConsumerCheckpointPort } from "../ports/event-consumer-checkpoint.js";
import type { EventConsumerRebuild, EventConsumerRebuildLeasePort } from "../ports/event-consumer-rebuild-lease.js";

export interface EventConsumerRebuildBatch { readonly processed:number; readonly hasMore:boolean; readonly checkpointCursor:string|null; readonly checkpointRevision:number; }
export interface EventConsumerRebuildWorkerOptions {
 readonly consumerId:string; readonly leases:EventConsumerRebuildLeasePort; readonly checkpoints:EventConsumerCheckpointPort;
 readonly restoreSnapshot:(leaseToken:string)=>Promise<Result<unknown>>;
 readonly createConsumer:(leaseToken:string)=>{processBatch(input:{readonly limit:number}):Promise<Result<EventConsumerRebuildBatch>>};
 readonly leaseSeconds:number; readonly batchSize:number; readonly maxBatches:number;
}
export interface EventConsumerRebuildWorkerSummary { readonly status:"completed"|"yielded"; readonly batchesProcessed:number; readonly eventsProcessed:number; readonly checkpointCursor:string|null; readonly checkpointRevision:number; readonly lease:EventConsumerRebuild; }
const invalid:ApplicationError={code:"INVALID_EVENT_CONSUMER_REBUILD_WORKER",message:"The rebuild worker configuration is invalid.",retryable:false};
const inconsistent:ApplicationError={code:"EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT",message:"The durable rebuild cursor does not agree with the consumer checkpoint.",retryable:false};
function valid(o:EventConsumerRebuildWorkerOptions):boolean{return typeof o.consumerId==="string"&&o.consumerId.trim().length>0&&o.consumerId.length<=200&&Number.isSafeInteger(o.leaseSeconds)&&o.leaseSeconds>=10&&o.leaseSeconds<=3600&&Number.isSafeInteger(o.batchSize)&&o.batchSize>=1&&o.batchSize<=500&&Number.isSafeInteger(o.maxBatches)&&o.maxBatches>=1&&o.maxBatches<=100;}
function safeCode(e:ApplicationError):string{return /^[A-Z0-9_]{1,96}$/.test(e.code)?e.code:"REBUILD_FAILED";}
/** Bounded projection rebuild; the durable checkpoint, never lease counters, is the recovery authority. */
export function createEventConsumerRebuildWorker(options:EventConsumerRebuildWorkerOptions){return{
 async run():Promise<Result<EventConsumerRebuildWorkerSummary>>{
  if(!valid(options))return failure(invalid);
  const acquired=await options.leases.acquire({consumerId:options.consumerId,leaseSeconds:options.leaseSeconds});if(!acquired.ok)return failure(acquired.error);
  let lease=acquired.value;const token=lease.leaseToken;if(!token)return failure({code:"EVENT_CONSUMER_REBUILD_LEASE_INVALID",message:"The acquired rebuild lease has no fencing token.",retryable:false});
  const fail=async(e:ApplicationError):Promise<Result<EventConsumerRebuildWorkerSummary>>=>{await options.leases.fail({consumerId:options.consumerId,leaseToken:token,errorCode:safeCode(e)});return failure(e);};
  let checkpoint=await options.checkpoints.load(options.consumerId);if(!checkpoint.ok)return fail(checkpoint.error);
  if(checkpoint.value.consumerId!==options.consumerId||!Number.isSafeInteger(checkpoint.value.revision)||checkpoint.value.revision<0||(checkpoint.value.revision===0&&checkpoint.value.cursor!==null)||(checkpoint.value.revision>0&&(typeof checkpoint.value.cursor!=="string"||!checkpoint.value.cursor)))return fail(inconsistent);
  if(checkpoint.value.revision===0){const restored=await options.restoreSnapshot(token);if(!restored.ok)return fail(restored.error);checkpoint=await options.checkpoints.load(options.consumerId);if(!checkpoint.ok)return fail(checkpoint.error);if(checkpoint.value.consumerId!==options.consumerId||checkpoint.value.revision<1||typeof checkpoint.value.cursor!=="string"||!checkpoint.value.cursor)return fail(inconsistent);}
  // A replay page can commit before a crash prevents the lease progress write. Reconcile from the checkpoint.
  if(lease.lastCursor!==checkpoint.value.cursor){if(!checkpoint.value.cursor)return fail(inconsistent);const sync=await options.leases.recordProgress({consumerId:options.consumerId,leaseToken:token,cursor:checkpoint.value.cursor,batchesProcessed:0,eventsProcessed:0});if(!sync.ok)return fail(sync.error);lease=sync.value;}
  const consumer=options.createConsumer(token);let batches=0;let events=0;let currentCursor=checkpoint.value.cursor;let currentRevision=checkpoint.value.revision;
  while(batches<options.maxBatches){
   const renewed=await options.leases.renew({consumerId:options.consumerId,leaseToken:token,leaseSeconds:options.leaseSeconds});if(!renewed.ok)return failure(renewed.error);lease=renewed.value;
   const processed=await consumer.processBatch({limit:options.batchSize});if(!processed.ok)return fail(processed.error);const b=processed.value;
   if(!Number.isSafeInteger(b.processed)||b.processed<0||!Number.isSafeInteger(b.checkpointRevision)||b.checkpointRevision<0||(b.processed>0&&(typeof b.checkpointCursor!=="string"||!b.checkpointCursor))||(b.processed===0&&b.hasMore))return fail(inconsistent);
   if(b.processed===0&&(b.checkpointCursor!==currentCursor||b.checkpointRevision!==currentRevision))return fail(inconsistent);
   if(b.processed>0&&(b.checkpointCursor===currentCursor||b.checkpointRevision<=currentRevision))return fail(inconsistent);
   if(b.processed===0){const done=await options.leases.complete({consumerId:options.consumerId,leaseToken:token});if(!done.ok)return failure(done.error);return success({status:"completed",batchesProcessed:batches,eventsProcessed:events,checkpointCursor:b.checkpointCursor,checkpointRevision:b.checkpointRevision,lease:done.value});}
   const progress=await options.leases.recordProgress({consumerId:options.consumerId,leaseToken:token,cursor:b.checkpointCursor as string,batchesProcessed:1,eventsProcessed:b.processed});if(!progress.ok)return failure(progress.error);lease=progress.value;batches++;events+=b.processed;currentCursor=b.checkpointCursor;currentRevision=b.checkpointRevision;
   if(!b.hasMore){const done=await options.leases.complete({consumerId:options.consumerId,leaseToken:token});if(!done.ok)return failure(done.error);return success({status:"completed",batchesProcessed:batches,eventsProcessed:events,checkpointCursor:b.checkpointCursor,checkpointRevision:b.checkpointRevision,lease:done.value});}
  }
  const released=await options.leases.release({consumerId:options.consumerId,leaseToken:token});if(!released.ok)return failure(released.error);
  return success({status:"yielded",batchesProcessed:batches,eventsProcessed:events,checkpointCursor:currentCursor,checkpointRevision:currentRevision,lease:released.value});
 }
};}
