import {createIdentifier,err,ok,type Identifier,type Result} from "@repo/core";
export type AssemblyId = Identifier<"AssemblyId">;
export type ProjectRef = Identifier<"ProjectId">;
export type JsonValue = string|number|boolean|null|readonly JsonValue[]|{readonly [key:string]:JsonValue};
export type JsonObject = {readonly [key:string]:JsonValue};
/** Opaque source. This module validates JSON safety, not Neuron execution semantics. */
export interface AssemblySourceDocument {readonly formatVersion:1;readonly content:JsonObject}
export interface AssemblyDraft {readonly id:AssemblyId;readonly projectId:ProjectRef;readonly name:string;readonly source:AssemblySourceDocument;readonly revision:number;readonly createdAt:string;readonly updatedAt:string}
export interface CreateAssemblyDraftInput {readonly id:string;readonly projectId:string;readonly name:string;readonly source:AssemblySourceDocument;readonly createdAt:string}
export interface ReviseAssemblyDraftInput {readonly draft:AssemblyDraft;readonly expectedRevision:number;readonly changes:{readonly name?:string;readonly source?:AssemblySourceDocument};readonly updatedAt:string}
export type AssemblyError =
 | {readonly code:"assemblies.invalid_id";readonly field:"id"|"projectId"}
 | {readonly code:"assemblies.invalid_name"|"assemblies.invalid_source"|"assemblies.invalid_revision"|"assemblies.revision_exhausted"}
 | {readonly code:"assemblies.invalid_timestamp";readonly field:"createdAt"|"updatedAt"}
 | {readonly code:"assemblies.revision_conflict";readonly expectedRevision:number;readonly actualRevision:number};
export interface AssembliesDomain {create(input:CreateAssemblyDraftInput):Result<AssemblyDraft,AssemblyError>;revise(input:ReviseAssemblyDraftInput):Result<AssemblyDraft,AssemblyError>}
function iso(value:string):boolean {const time=Date.parse(value);return Number.isFinite(time)&&new Date(time).toISOString()===value}
function json(value:unknown,seen=new Set<object>()):value is JsonValue {
 if(value===null||typeof value==="string"||typeof value==="boolean")return true;
 if(typeof value==="number")return Number.isFinite(value);
 if(typeof value!=="object"||seen.has(value))return false;
 seen.add(value);
 const valid=Array.isArray(value)?value.every(v=>json(v,seen)):(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)&&Object.values(value as Record<string,unknown>).every(v=>json(v,seen));
 seen.delete(value);return valid;
}
function sourceSnapshot(value:AssemblySourceDocument):AssemblySourceDocument|null {
 try {
  if(value.formatVersion!==1||!value.content||typeof value.content!=="object"||Array.isArray(value.content)||!json(value.content))return null;
  const clone=JSON.parse(JSON.stringify(value.content)) as Record<string,JsonValue>;
  const freeze=(v:JsonValue):JsonValue=>Array.isArray(v)?Object.freeze(v.map(freeze)):v!==null&&typeof v==="object"?Object.freeze(Object.fromEntries(Object.entries(v).map(([k,c])=>[k,freeze(c)]))):v;
  return Object.freeze({formatVersion:1,content:freeze(clone) as JsonObject});
 } catch {return null}
}
function name(value:string):string|null {const normalized=value.trim();return normalized.length>0&&normalized.length<=120?normalized:null}
export const assembliesDomain:AssembliesDomain = {
 create(input) {
  if(!input.id.trim()||input.id.trim()!==input.id)return err({code:"assemblies.invalid_id",field:"id"});
  if(!input.projectId.trim()||input.projectId.trim()!==input.projectId)return err({code:"assemblies.invalid_id",field:"projectId"});
  const normalized=name(input.name);if(!normalized)return err({code:"assemblies.invalid_name"});
  const snapshot=sourceSnapshot(input.source);if(!snapshot)return err({code:"assemblies.invalid_source"});
  if(!iso(input.createdAt))return err({code:"assemblies.invalid_timestamp",field:"createdAt"});
  return ok(Object.freeze({id:createIdentifier<"AssemblyId">(input.id),projectId:createIdentifier<"ProjectId">(input.projectId),name:normalized,source:snapshot,revision:1,createdAt:input.createdAt,updatedAt:input.createdAt}));
 },
 revise(input) {
  const {draft,expectedRevision}=input;
  if(!Number.isSafeInteger(draft.revision)||draft.revision<1||!Number.isSafeInteger(expectedRevision)||expectedRevision<1)return err({code:"assemblies.invalid_revision"});
  if(expectedRevision!==draft.revision)return err({code:"assemblies.revision_conflict",expectedRevision,actualRevision:draft.revision});
  const normalized=input.changes.name===undefined?draft.name:name(input.changes.name);if(!normalized)return err({code:"assemblies.invalid_name"});
  const snapshot=input.changes.source===undefined?draft.source:sourceSnapshot(input.changes.source);if(!snapshot)return err({code:"assemblies.invalid_source"});
  if(!iso(input.updatedAt)||input.updatedAt<draft.updatedAt)return err({code:"assemblies.invalid_timestamp",field:"updatedAt"});
  if(normalized===draft.name&&snapshot===draft.source)return ok(draft);
  if(draft.revision===Number.MAX_SAFE_INTEGER)return err({code:"assemblies.revision_exhausted"});
  return ok(Object.freeze({...draft,name:normalized,source:snapshot,revision:draft.revision+1,updatedAt:input.updatedAt}));
 }
};
