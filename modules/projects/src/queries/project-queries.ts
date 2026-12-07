import type { CreateProjectInput, Project, ProjectError, ProjectId, ReviseProjectInput } from "../domain/project.js";
export interface ProjectsQueryRepository {
  list(workspaceId: string): Promise<{ok:true;value:readonly Project[]}|{ok:false;error:ProjectError}>;
  get(projectId: ProjectId): Promise<{ok:true;value:Project|null}|{ok:false;error:ProjectError}>;
  create(input: CreateProjectInput): Promise<{ok:true;value:Project}|{ok:false;error:ProjectError}>;
  revise(input: ReviseProjectInput): Promise<{ok:true;value:Project}|{ok:false;error:ProjectError}>;
}
export const projectQueryKeys = {
  all: () => ["projects"] as const,
  lists: () => ["projects","list"] as const,
  list: (workspaceId: string) => ["projects","list",workspaceId] as const,
  details: () => ["projects","detail"] as const,
  detail: (projectId: ProjectId) => ["projects","detail",projectId] as const,
};
export function createProjectQueryOptions(repository: ProjectsQueryRepository) {
  return {
    list: (workspaceId: string) => ({queryKey:projectQueryKeys.list(workspaceId),queryFn:()=>repository.list(workspaceId)}),
    detail: (projectId: ProjectId) => ({queryKey:projectQueryKeys.detail(projectId),queryFn:()=>repository.get(projectId)}),
  };
}
export function createProjectMutationOptions(repository: ProjectsQueryRepository) {
  return {
    create: {mutationKey:["projects","create"] as const,mutationFn:(input:CreateProjectInput)=>repository.create(input)},
    revise: {mutationKey:["projects","revise"] as const,mutationFn:(input:ReviseProjectInput)=>repository.revise(input)},
  };
}
