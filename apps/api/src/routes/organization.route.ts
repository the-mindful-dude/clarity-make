import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { ApiApplication } from "@repo/application/api";

const organizationRole = z.enum(["owner", "admin", "member"]);
const invitationRole = z.enum(["admin", "member"]);

function authenticationInput(req: Request) {
  const match = req.header("authorization")?.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]?.trim()) return null;
  return {
    credentials: { accessToken: match[1].trim() },
    context: { correlationId: randomUUID() }
  };
}

function requireAuthentication(req: Request, res: Response) {
  const authentication = authenticationInput(req);
  if (authentication) return authentication;
  res.status(401).json({
    error: {
      code: "AUTH_CREDENTIALS_MISSING",
      message: "A bearer access token is required.",
      retryable: false
    }
  });
  return null;
}

function statusForError(code: string): number {
  if (code.startsWith("AUTH_")) return 401;
  // Persisted-row decoding failures are server/data-integrity faults, not bad client input.
  if (code.includes("_ROW_INVALID")) return 500;
  if (code.includes("FORBIDDEN") || code.includes("ACCESS_DENIED")) return 403;
  if (code.includes("NOT_FOUND")) return 404;
  if (code.includes("CONFLICT") || code.includes("LAST_") || code.includes("ALREADY_") || code.includes("HAS_")) return 409;
  if (code.startsWith("INVALID_") || code.endsWith("_INVALID")) return 400;
  return 500;
}

function sendResult(
  res: Response,
  result: { readonly ok: true; readonly value: unknown } | {
    readonly ok: false;
    readonly error: { readonly code: string; readonly message: string; readonly retryable: boolean };
  },
  successStatus = 200
) {
  if (!result.ok) {
    return res.status(statusForError(result.error.code)).json({
      error: {
        code: result.error.code,
        message: result.error.message,
        retryable: result.error.retryable
      }
    });
  }
  return res.status(successStatus).json({ data: result.value });
}

export function createOrganizationRouter(application: ApiApplication): Router {
  const router = Router();

  const uuidParam = z.string().uuid();
  router.param("organizationId", (_req, res, nextParam, value) => {
    if (!uuidParam.safeParse(value).success) {
      res.status(400).json({ error: { code: "INVALID_ORGANIZATION_ID", message: "A valid Organization identifier is required.", retryable: false } });
      return;
    }
    nextParam();
  });
  router.param("userId", (_req, res, nextParam, value) => {
    if (!uuidParam.safeParse(value).success) {
      res.status(400).json({ error: { code: "INVALID_ORGANIZATION_MEMBER_ID", message: "A valid Organization member identifier is required.", retryable: false } });
      return;
    }
    nextParam();
  });
  router.param("invitationId", (_req, res, nextParam, value) => {
    if (!uuidParam.safeParse(value).success) {
      res.status(400).json({ error: { code: "INVALID_ORGANIZATION_INVITATION_ID", message: "A valid Organization invitation identifier is required.", retryable: false } });
      return;
    }
    nextParam();
  });

  router.post("/", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const body = z.object({ name: z.string().trim().min(1).max(255) }).strict().safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: { code: "INVALID_ORGANIZATION_NAME", message: "An Organization name between 1 and 255 characters is required.", retryable: false } });
    return sendResult(res, await application.createOrganization({ authentication, name: body.data.name }), 201);
  });

  router.delete("/:organizationId", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    return sendResult(res, await application.deleteOrganization({ authentication, organizationId: req.params.organizationId }));
  });

  router.get("/page", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(100).optional(),
      cursor: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
      search: z.string().trim().min(1).max(255).optional()
    }).strict().safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: { code: "INVALID_ORGANIZATION_LIST_PAGE", message: "Organization discovery pagination is invalid.", retryable: false } });
    return sendResult(res, await application.listOrganizationsPage({ ...authentication, ...query.data }));
  });

  router.get("/", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    return sendResult(res, await application.listOrganizations(authentication));
  });

  router.patch("/:organizationId", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const body = z.object({
      name: z.string().trim().min(1).max(255),
      expectedUpdatedAt: z.string().datetime({ offset: true })
    }).strict().safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: {
        code: "INVALID_ORGANIZATION_METADATA",
        message: "A valid Organization name and expectedUpdatedAt timestamp are required.",
        retryable: false
      } });
    }
    return sendResult(res, await application.updateOrganizationMetadata({
      authentication, organizationId: req.params.organizationId, ...body.data
    }));
  });

  router.get("/:organizationId", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(100).optional(),
      memberCursor: z.string().min(1).max(512).regex(/^[A-Za-z0-9_-]+$/).optional(),
      invitationCursor: z.string().min(1).max(512).regex(/^[A-Za-z0-9_-]+$/).optional(),
      memberSearch: z.string().trim().min(1).max(320).optional(),
      memberRole: organizationRole.optional(),
      invitationSearch: z.string().trim().min(1).max(320).optional(),
      invitationRole: invitationRole.optional()
    }).strict().safeParse(req.query);
    if (!query.success) {
      return res.status(400).json({ error: {
        code: "INVALID_ORGANIZATION_DIRECTORY_PAGE",
        message: "Directory pagination, search terms, or role filters are invalid.",
        retryable: false
      } });
    }
    return sendResult(res, await application.getOrganizationDirectory({
      authentication,
      organizationId: req.params.organizationId,
      ...query.data
    }));
  });

  router.post("/:organizationId/members/:userId/role", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const body = z.object({
      currentRole: organizationRole,
      nextRole: organizationRole
    }).strict().safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: {
        code: "INVALID_ORGANIZATION_ROLE_CHANGE",
        message: "A valid currentRole and nextRole are required.",
        retryable: false
      } });
    }
    return sendResult(res, await application.changeOrganizationMemberRole({
      authentication,
      organizationId: req.params.organizationId,
      userId: req.params.userId,
      ...body.data
    }));
  });

  router.delete("/:organizationId/members/:userId", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const body = z.object({ targetRole: organizationRole }).strict().safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: {
        code: "INVALID_ORGANIZATION_MEMBER_REMOVAL",
        message: "A valid targetRole is required.",
        retryable: false
      } });
    }
    return sendResult(res, await application.removeOrganizationMember({
      authentication,
      organizationId: req.params.organizationId,
      userId: req.params.userId,
      targetRole: body.data.targetRole
    }));
  });

  router.post("/:organizationId/ownership", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const body = z.object({ nextOwnerId: z.string().trim().min(1).max(128) }).strict().safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: {
        code: "INVALID_OWNERSHIP_TRANSFER",
        message: "A valid nextOwnerId is required.",
        retryable: false
      } });
    }
    return sendResult(res, await application.transferOrganizationOwnership({
      authentication,
      organizationId: req.params.organizationId,
      nextOwnerId: body.data.nextOwnerId
    }));
  });

  router.post("/:organizationId/invitations", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const body = z.object({
      email: z.string().trim().email().max(320),
      role: invitationRole
    }).strict().safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: {
        code: "INVALID_ORGANIZATION_INVITATION",
        message: "A valid email and invitation role are required.",
        retryable: false
      } });
    }
    return sendResult(res, await application.createOrganizationInvitation({
      authentication,
      organizationId: req.params.organizationId,
      ...body.data
    }), 201);
  });

  router.delete("/:organizationId/invitations/:invitationId", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    return sendResult(res, await application.revokeOrganizationInvitation({
      authentication,
      organizationId: req.params.organizationId,
      invitationId: req.params.invitationId
    }));
  });

  router.post("/invitations/accept", async (req, res) => {
    const authentication = requireAuthentication(req, res);
    if (!authentication) return;
    const body = z.object({ token: z.string().trim().min(32).max(512) }).strict().safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: {
        code: "INVALID_ORGANIZATION_INVITATION_TOKEN",
        message: "A valid invitation token is required.",
        retryable: false
      } });
    }
    return sendResult(res, await application.acceptOrganizationInvitation({
      authentication,
      token: body.data.token
    }));
  });

  return router;
}
