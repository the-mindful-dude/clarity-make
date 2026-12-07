import type {AssemblyDraft,AssemblyError,AssemblyId,CreateAssemblyDraftInput,ReviseAssemblyDraftInput} from "../domain/assembly.js";
export interface AssembliesQueryRepository {
 list(projectId:string):Promise<{ok:true;value:readonly AssemblyDraft[]}|{ok:false;error:AssemblyError}>;
 get(id:AssemblyId):Promise<{ok:true;value:AssemblyDraft|null}|{ok:false;error:AssemblyError}>;
 create(input:CreateAssemblyDraftInput):Promise<{ok:true;value:AssemblyDraft}|{ok:false;error:AssemblyError}>;
 revise(input:ReviseAssemblyDraftInput):Promise<{ok:true;value:AssemblyDraft}|{ok:false;error:AssemblyError}>;
}
export const assemblyQueryKeys={all:()=>["assemblies"] as const,lists:()=>["assemblies","list"] as const,list:(projectId:string)=>["assemblies","list",projectId] as const,details:()=>["assemblies","detail"] as const,detail:(id:AssemblyId)=>["assemblies","detail",id] as const};
export function createAssemblyQueryOptions(repository:AssembliesQueryRepository){return {list:(projectId:string)=>({queryKey:assemblyQueryKeys.list(projectId),queryFn:()=>repository.list(projectId)}),detail:(id:AssemblyId)=>({queryKey:assemblyQueryKeys.detail(id),queryFn:()=>repository.get(id)})}}
export function createAssemblyMutationOptions(repository:AssembliesQueryRepository){return {create:{mutationKey:["assemblies","create"] as const,mutationFn:(input:CreateAssemblyDraftInput)=>repository.create(input)},revise:{mutationKey:["assemblies","revise"] as const,mutationFn:(input:ReviseAssemblyDraftInput)=>repository.revise(input)}}}
