import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { Result } from "../src/contracts/result.js";
import type { EventConsumerCheckpointPort } from "../src/ports/event-consumer-checkpoint.js";
import type { EventConsumerRebuild, EventConsumerRebuildLeasePort } from "../src/ports/event-consumer-rebuild-lease.js";
import { createEventConsumerRebuildWorker } from "../src/events/event-consumer-rebuild-worker.js";

const initialLease: EventConsumerRebuild = {
  consumerId: "project-projection-v1", status: "running", leaseToken: "fence-1",
  leaseExpiresAt: "2026-12-20T01:00:00.000Z", startedAt: "2026-12-20T00:00:00.000Z",
  completedAt: null, lastCursor: null, batchesProcessed: 0, eventsProcessed: 0,
  lastErrorCode: null, revision: 1, updatedAt: "2026-12-20T00:00:00.000Z"
};
function harness(input: { cursor?: string | null; revision?: number; pages?: { processed:number; hasMore:boolean; checkpointCursor:string|null; checkpointRevision:number }[]; maxBatches?:number } = {}) {
  let checkpoint = { consumerId:"project-projection-v1", cursor:input.cursor??null, revision:input.revision??0, updatedAt:null as string|null };
  let lease = { ...initialLease };
  const load = vi.fn(async () => success(checkpoint));
  const acquire = vi.fn(async () => success(lease));
  const renew = vi.fn(async () => success(lease));
  const recordProgress = vi.fn(async (i:{cursor:string;batchesProcessed:number;eventsProcessed:number}) => {
    lease = { ...lease, lastCursor:i.cursor, batchesProcessed:lease.batchesProcessed+i.batchesProcessed, eventsProcessed:lease.eventsProcessed+i.eventsProcessed, revision:lease.revision+1 };
    return success(lease);
  });
  const release = vi.fn(async () => { lease={...lease,leaseExpiresAt:"2026-12-20T00:00:00.000Z"};return success(lease); });
  const complete = vi.fn(async () => { lease={...lease,status:"completed",leaseToken:null,leaseExpiresAt:null,completedAt:"2026-12-20T00:01:00.000Z"};return success(lease); });
  const fail = vi.fn(async () => success(lease));
  const leases = { acquire, renew, recordProgress, release, complete, fail } as unknown as EventConsumerRebuildLeasePort;
  const checkpoints = { load } as unknown as EventConsumerCheckpointPort;
  const restoreSnapshot = vi.fn(async (_token:string) => {
    checkpoint={consumerId:"project-projection-v1",cursor:"snapshot-cursor",revision:1,updatedAt:null};
    return success({cursor:"snapshot-cursor"});
  });
  const pages = [...(input.pages??[{processed:2,hasMore:false,checkpointCursor:"replay-cursor",checkpointRevision:2}])];
  const processBatch = vi.fn(async ():Promise<Result<{processed:number;hasMore:boolean;checkpointCursor:string|null;checkpointRevision:number}>> => success(pages.shift() ?? {processed:0,hasMore:false,checkpointCursor:checkpoint.cursor,checkpointRevision:checkpoint.revision}));
  const createConsumer = vi.fn((_token:string) => ({processBatch}));
  const worker = createEventConsumerRebuildWorker({
    consumerId:"project-projection-v1",leases,checkpoints,restoreSnapshot,createConsumer,
    leaseSeconds:input.leaseSeconds??60,batchSize:100,maxBatches:input.maxBatches??10
  });
  return {worker,load,acquire,renew,recordProgress,release,complete,fail,restoreSnapshot,createConsumer,processBatch};
}
describe("resumable event consumer rebuild worker",()=>{
  it("restores a snapshot once, replays from it and completes the fenced rebuild",async()=>{
    const h=harness();
    await expect(h.worker.run()).resolves.toMatchObject({ok:true,value:{status:"completed",batchesProcessed:1,eventsProcessed:2,checkpointCursor:"replay-cursor",checkpointRevision:2,lease:{status:"completed"}}});
    expect(h.restoreSnapshot).toHaveBeenCalledWith("fence-1");
    expect(h.createConsumer).toHaveBeenCalledWith("fence-1");
    expect(h.recordProgress).toHaveBeenCalledWith(expect.objectContaining({cursor:"replay-cursor",batchesProcessed:1,eventsProcessed:2}));
    expect(h.complete).toHaveBeenCalledTimes(1);
  });
  it("resumes an existing checkpoint without restoring or resetting projection state",async()=>{
    const h=harness({cursor:"committed-cursor",revision:8,pages:[{processed:0,hasMore:false,checkpointCursor:"committed-cursor",checkpointRevision:8}]});
    await expect(h.worker.run()).resolves.toMatchObject({ok:true,value:{status:"completed",checkpointCursor:"committed-cursor",checkpointRevision:8}});
    expect(h.restoreSnapshot).not.toHaveBeenCalled();
    expect(h.recordProgress).toHaveBeenCalledWith(expect.objectContaining({cursor:"committed-cursor",batchesProcessed:0,eventsProcessed:0}));
  });
  it("reconciles a page committed before a crash but not reflected in lease progress",async()=>{
    const h=harness({cursor:"checkpoint-after-crash",revision:12,pages:[{processed:0,hasMore:false,checkpointCursor:"checkpoint-after-crash",checkpointRevision:12}]});
    await h.worker.run();
    expect(h.restoreSnapshot).not.toHaveBeenCalled();
    expect(h.recordProgress).toHaveBeenCalledWith(expect.objectContaining({cursor:"checkpoint-after-crash",batchesProcessed:0,eventsProcessed:0}));
  });
  it("yields after its batch budget and releases the lease without losing the cursor",async()=>{
    const h=harness({cursor:"start-cursor",revision:3,maxBatches:1,pages:[{processed:5,hasMore:true,checkpointCursor:"next-cursor",checkpointRevision:4}]});
    await expect(h.worker.run()).resolves.toMatchObject({ok:true,value:{status:"yielded",batchesProcessed:1,eventsProcessed:5,checkpointCursor:"next-cursor",checkpointRevision:4}});
    expect(h.release).toHaveBeenCalledTimes(1);
    expect(h.complete).not.toHaveBeenCalled();
  });
  it("rejects a replay batch that reports events without advancing its durable checkpoint",async()=>{
    const h=harness({cursor:"stable-cursor",revision:4,pages:[{processed:1,hasMore:false,checkpointCursor:"stable-cursor",checkpointRevision:5}]});
    await expect(h.worker.run()).resolves.toMatchObject({ok:false,error:{code:"EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT"}});
    expect(h.fail).toHaveBeenCalledWith(expect.objectContaining({errorCode:"EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT"}));
  });
  it("rejects an empty replay page that disagrees with the durable checkpoint",async()=>{
    const h=harness({cursor:"committed-cursor",revision:8,pages:[{processed:0,hasMore:false,checkpointCursor:"other-cursor",checkpointRevision:8}]});
    await expect(h.worker.run()).resolves.toMatchObject({ok:false,error:{code:"EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT"}});
  });
  it("rejects malformed page metadata instead of treating it as end-of-history",async()=>{
    const h=harness();
    h.processBatch.mockResolvedValueOnce(success({processed:1,hasMore:undefined,checkpointCursor:"next",checkpointRevision:2} as never));
    await expect(h.worker.run()).resolves.toMatchObject({ok:false,error:{code:"EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT"}});
    expect(h.complete).not.toHaveBeenCalled();
    expect(h.fail).toHaveBeenCalledWith(expect.objectContaining({errorCode:"EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT"}));
  });
  it("rejects replay batches larger than the requested page bound",async()=>{
    const h=harness();
    h.processBatch.mockResolvedValueOnce(success({processed:101,hasMore:false,checkpointCursor:"next",checkpointRevision:2}));
    await expect(h.worker.run()).resolves.toMatchObject({ok:false,error:{code:"EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT"}});
    expect(h.recordProgress).toHaveBeenCalledWith(expect.objectContaining({cursor:"snapshot-cursor",batchesProcessed:0,eventsProcessed:0}));
    expect(h.recordProgress).toHaveBeenCalledTimes(1);
  });
  it("fails the rebuild with a sanitized application error when replay fails",async()=>{
    const h=harness();
    h.processBatch.mockResolvedValueOnce(failure({code:"PROJECTION_REPLAY_FAILED",message:"Projection failed.",retryable:true}));
    await expect(h.worker.run()).resolves.toEqual(failure({code:"PROJECTION_REPLAY_FAILED",message:"Projection failed.",retryable:true}));
    expect(h.fail).toHaveBeenCalledWith(expect.objectContaining({errorCode:"PROJECTION_REPLAY_FAILED"}));
  });
});
