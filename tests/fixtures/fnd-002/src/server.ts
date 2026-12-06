/**
 * Explicit server-only package subpath.
 * It is intentionally not re-exported by the browser-safe package root.
 */

import type {
  AuthorizationContext,
  SampleRecord,
  SampleRecordRepository,
} from "./index.js";

export interface SampleRecordReader {
  get(
    id: string,
    context: AuthorizationContext,
    repository: SampleRecordRepository,
  ): Promise<SampleRecord | null>;
}

export const sampleRecordReader: SampleRecordReader = {
  get: (id, context, repository) => repository.findById(id, context),
};
