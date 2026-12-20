import {describe,expect,it,vi} from "vitest";
import {failure,success} from "../src/contracts/result.js";
import type {PersistencePort,SqlStatement} from "../src/ports/persistence.js";
import {createPostgresEventConsumerRebuildHealthReader} from "../src/adapters/postgres-event-consumer-rebuild-health.js";
const row={running_count:"2",completed_count:"8",failed_count:"1",expired_lease_count:"1",oldest_running_age_ms:"42000",oldest_failed_age_ms:"9000",batches_processed:"120",events_processed:"9000"};
function setup(){const query=vi.fn(async(_s:SqlStatement)=>success([row]));return{reader:createPostgresEventConsumerRebuildHealthReader({query,transaction:vi.fn()} as unknown as PersistencePort),query};}
describe("PostgreSQL projection rebuild health",()=>{
 it("returns aggregate metrics without selecting private identifiers",async()=>{const{reader,query}=setup();await expect(reader.read()).resolves.toEqual(success({runningCount:2,completedCount:8,failedCount:1,expiredLeaseCount:1,oldestRunningAgeMs:42000,oldestFailedAgeMs:9000,batchesProcessed:120,eventsProcessed:9000}));const sql=query.mock.calls[0]?.[0]?.text??"";expect(sql).toContain('FROM "event_consumer_rebuilds"');for(const field of ['"consumer_id"','"lease_token"','"last_cursor"'])expect(sql).not.toContain(field)});
 it("rejects malformed metrics and sanitizes persistence failures",async()=>{for(const value of ["-1","1.5","9007199254740992","bad",null]){const{reader,query}=setup();query.mockResolvedValueOnce(success([{...row,events_processed:value}]) as never);await expect(reader.read()).resolves.toMatchObject({ok:false,error:{code:"EVENT_CONSUMER_REBUILD_HEALTH_UNAVAILABLE"}})}const{reader,query}=setup();query.mockRejectedValueOnce(new Error("private connection"));await expect(reader.read()).resolves.toMatchObject({ok:false,error:{code:"EVENT_CONSUMER_REBUILD_HEALTH_UNAVAILABLE"}})});
});
