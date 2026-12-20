import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresPersistenceAdapter } from "../src/adapters/postgres-persistence.js";
import { createPostgresEventConsumerRebuildLeaseAdapter } from "../src/adapters/postgres-event-consumer-rebuild-lease.js";
import { createPostgresEventConsumerRebuildHealthReader } from "../src/adapters/postgres-event-consumer-rebuild-health.js";

const databaseUrl=process.env.DATABASE_URL;
const describeWithDatabase=databaseUrl?describe:describe.skip;

describeWithDatabase("PostgreSQL projection rebuild coordination integration",()=>{
 const client=databaseUrl?createDatabaseClient(databaseUrl):undefined;
 const persistence=client?createPostgresPersistenceAdapter(client):undefined;
 const leases=persistence?createPostgresEventConsumerRebuildLeaseAdapter(persistence):undefined;
 const health=persistence?createPostgresEventConsumerRebuildHealthReader(persistence):undefined;
 const consumerId="rebuild-it-"+randomUUID();
 afterAll(async()=>{if(persistence)await persistence.query({text:'DELETE FROM "event_consumer_rebuilds" WHERE "consumer_id"=$1',values:[consumerId]});if(client)await client.end({timeout:5})});

 it("serializes competing owners, fences the previous token and preserves progress on expired-lease recovery",async()=>{
  const [first,second]=await Promise.all([leases!.acquire({consumerId,leaseSeconds:60}),leases!.acquire({consumerId,leaseSeconds:60})]);
  expect([first.ok,second.ok].filter(Boolean)).toHaveLength(1);
  const owner=first.ok?first.value:second.ok?second.value:null;
  if(!owner?.leaseToken)throw new Error("Exactly one initial rebuild owner was expected");
  await expect(leases!.recordProgress({consumerId,leaseToken:owner.leaseToken,cursor:"opaque-cursor-1",batchesProcessed:3,eventsProcessed:42})).resolves.toMatchObject({ok:true});
  await persistence!.query({text:'UPDATE "event_consumer_rebuilds" SET "lease_expires_at"=clock_timestamp()-interval \'1 second\' WHERE "consumer_id"=$1',values:[consumerId]});
  const reclaimed=await leases!.acquire({consumerId,leaseSeconds:60});
  expect(reclaimed).toMatchObject({ok:true,value:{status:"running",lastCursor:"opaque-cursor-1",batchesProcessed:3,eventsProcessed:42}});
  if(!reclaimed.ok||!reclaimed.value.leaseToken)throw new Error("Expired rebuild lease was not reclaimed");
  expect(reclaimed.value.leaseToken).not.toBe(owner.leaseToken);
  await expect(leases!.renew({consumerId,leaseToken:owner.leaseToken,leaseSeconds:60})).resolves.toMatchObject({ok:false,error:{code:"EVENT_CONSUMER_REBUILD_LEASE_LOST"}});
  await expect(leases!.renew({consumerId,leaseToken:reclaimed.value.leaseToken,leaseSeconds:60})).resolves.toMatchObject({ok:true});
  await expect(leases!.complete({consumerId,leaseToken:reclaimed.value.leaseToken})).resolves.toMatchObject({ok:true,value:{status:"completed"}});
  const nextGeneration=await leases!.acquire({consumerId,leaseSeconds:60});
  expect(nextGeneration).toMatchObject({ok:true,value:{status:"running",lastCursor:null,batchesProcessed:0,eventsProcessed:0}});
 });

 it("reports rebuild lifecycle and progress through aggregate-only health metrics",async()=>{
  const snapshot=await health!.read();
  expect(snapshot.ok).toBe(true);
  if(!snapshot.ok)throw new Error("Rebuild health query failed");
  expect(snapshot.value.runningCount).toBeGreaterThanOrEqual(1);
  expect(snapshot.value.completedCount).toBeGreaterThanOrEqual(1);
  expect(snapshot.value.eventsProcessed).toBeGreaterThanOrEqual(42);
 });
});
