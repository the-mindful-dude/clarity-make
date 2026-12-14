export interface ActorContext {
  readonly actorId: string;
  readonly correlationId: string;
  readonly organizationId?: string;
  readonly workspaceId?: string;
}

export interface RequestContext {
  readonly correlationId: string;
  readonly actor?: ActorContext;
}
