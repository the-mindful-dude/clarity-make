export interface ActorContext {
  readonly actorId: string;
  readonly correlationId: string;
  /** Provider-verified email address, when the authentication provider supplies one. */
  readonly email?: string;
  /** True only when the authentication provider confirms the email address. */
  readonly emailVerified?: boolean;
  readonly organizationId?: string;
  readonly workspaceId?: string;
}

export interface RequestContext {
  readonly correlationId: string;
  readonly actor?: ActorContext;
}
