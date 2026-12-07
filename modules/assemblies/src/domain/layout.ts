import {err,ok,type Result} from "@repo/core";
import type {AssemblyId} from "./assembly.js";
/** Presentation-only canvas state; never included in the Assembly source document. */
export interface AssemblyNodePosition {readonly nodeId:string;readonly x:number;readonly y:number}
export interface AssemblyViewport {readonly x:number;readonly y:number;readonly zoom:number}
export interface AssemblyCanvasLayout {readonly assemblyId:AssemblyId;readonly revision:number;readonly positions:readonly AssemblyNodePosition[];readonly viewport:AssemblyViewport}
export type AssemblyLayoutError =
 | {readonly code:"assemblies.layout.invalid"}
 | {readonly code:"assemblies.layout.revision_conflict";readonly expectedRevision:number;readonly actualRevision:number}
 | {readonly code:"assemblies.layout.revision_exhausted"};
function valid(positions:readonly AssemblyNodePosition[],viewport:AssemblyViewport):boolean {
 if(!Number.isFinite(viewport.x)||!Number.isFinite(viewport.y)||!Number.isFinite(viewport.zoom)||viewport.zoom<=0)return false;
 const ids=new Set<string>();for(const p of positions){if(!p.nodeId||p.nodeId.trim()!==p.nodeId||ids.has(p.nodeId)||!Number.isFinite(p.x)||!Number.isFinite(p.y))return false;ids.add(p.nodeId)}return true;
}
export function createAssemblyCanvasLayout(assemblyId:AssemblyId,positions:readonly AssemblyNodePosition[]=[],viewport:AssemblyViewport={x:0,y:0,zoom:1}):Result<AssemblyCanvasLayout,AssemblyLayoutError>{
 if(!valid(positions,viewport))return err({code:"assemblies.layout.invalid"});
 return ok(Object.freeze({assemblyId,revision:1,positions:Object.freeze(positions.map(p=>Object.freeze({...p}))),viewport:Object.freeze({...viewport})}));
}
export function reviseAssemblyCanvasLayout(input:{readonly layout:AssemblyCanvasLayout;readonly expectedRevision:number;readonly positions:readonly AssemblyNodePosition[];readonly viewport:AssemblyViewport}):Result<AssemblyCanvasLayout,AssemblyLayoutError>{
 if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1)return err({code:"assemblies.layout.invalid"});
 if(input.expectedRevision!==input.layout.revision)return err({code:"assemblies.layout.revision_conflict",expectedRevision:input.expectedRevision,actualRevision:input.layout.revision});
 if(!valid(input.positions,input.viewport))return err({code:"assemblies.layout.invalid"});
 if(input.layout.revision===Number.MAX_SAFE_INTEGER)return err({code:"assemblies.layout.revision_exhausted"});
 return ok(Object.freeze({assemblyId:input.layout.assemblyId,revision:input.layout.revision+1,positions:Object.freeze(input.positions.map(p=>Object.freeze({...p}))),viewport:Object.freeze({...input.viewport})}));
}
