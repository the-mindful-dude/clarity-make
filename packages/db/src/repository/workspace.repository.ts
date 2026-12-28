import { and, desc, eq, inArray, or } from "drizzle-orm";
import { db } from "../client.js";
import {
  organizationMemberships,
  organizations,
  workspaceMemberships,
  workspaces,
  workflows
} from "../schemas/index.js";

async function getOrCreatePersonalOrganization(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string
) {
  let organization = await tx.query.organizations.findFirst({
    where: and(
      eq(organizations.createdBy, userId),
      eq(organizations.isPersonal, true)
    )
  });
  let created = false;
  if (!organization) {
    const [inserted] = await tx.insert(organizations).values({
      name: "Personal organization",
      createdBy: userId,
      isPersonal: true
    }).onConflictDoNothing().returning();
    organization = inserted ?? await tx.query.organizations.findFirst({
      where: and(
        eq(organizations.createdBy, userId),
        eq(organizations.isPersonal, true)
      )
    });
    created = inserted !== undefined;
  }
  if (!organization) throw new Error("Unable to resolve the user's Personal Organization");

  if (created) {
    await tx.insert(organizationMemberships).values({
      organizationId: organization.id,
      userId,
      role: "owner"
    }).onConflictDoNothing();
  }

  const membership = await tx.query.organizationMemberships.findFirst({
    where: and(
      eq(organizationMemberships.organizationId, organization.id),
      eq(organizationMemberships.userId, userId)
    )
  });
  if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
    throw new Error("Organization administration is required to create a Workspace");
  }
  return organization;
}

async function hasWorkspaceAdministration(
  workspaceId: string,
  userId: string
): Promise<boolean> {
  const authorized = await db.select({ id: workspaces.id })
    .from(workspaces)
    .innerJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.organizationId, workspaces.organizationId),
        eq(organizationMemberships.userId, userId)
      )
    )
    .leftJoin(
      workspaceMemberships,
      and(
        eq(workspaceMemberships.workspaceId, workspaces.id),
        eq(workspaceMemberships.organizationId, workspaces.organizationId),
        eq(workspaceMemberships.userId, userId)
      )
    )
    .where(and(
      eq(workspaces.id, workspaceId),
      or(
        inArray(organizationMemberships.role, ["owner", "admin"]),
        eq(workspaceMemberships.role, "admin")
      )
    ))
    .limit(1);
  return authorized.length > 0;
}

export async function getOrCreatePersonalWorkspace(userId: string) {
  if (!userId.trim()) throw new Error("A trusted user ID is required");
  return db.transaction(async (tx) => {
    const organization = await getOrCreatePersonalOrganization(tx, userId);
    let workspace = await tx.query.workspaces.findFirst({
      where: and(
        eq(workspaces.organizationId, organization.id),
        eq(workspaces.isPersonal, true)
      )
    });
    if (!workspace) {
      const [inserted] = await tx.insert(workspaces).values({
        organizationId: organization.id,
        userId,
        name: "Personal",
        description: "Your personal Workspace.",
        isPersonal: true
      }).onConflictDoNothing().returning();
      if (inserted) {
        await tx.insert(workspaceMemberships).values({
          workspaceId: inserted.id,
          organizationId: organization.id,
          userId,
          role: "admin"
        }).onConflictDoNothing();
      }
      workspace = inserted ?? await tx.query.workspaces.findFirst({
        where: and(
          eq(workspaces.organizationId, organization.id),
          eq(workspaces.isPersonal, true)
        )
      });
    }
    if (!workspace) throw new Error("Unable to resolve the user's Personal Workspace");

    const membership = await tx.query.workspaceMemberships.findFirst({
      where: and(
        eq(workspaceMemberships.workspaceId, workspace.id),
        eq(workspaceMemberships.organizationId, organization.id),
        eq(workspaceMemberships.userId, userId)
      )
    });
    if (!membership) {
      throw new Error("Workspace membership is required to use the Personal Workspace");
    }
    if (membership.role !== "admin" && membership.role !== "editor") {
      throw new Error("Workspace Editor or Admin access is required to create workflows");
    }
    return workspace;
  });
}

export async function createWorkspace(data: {
  userId: string;
  name: string;
  description?: string;
}) {
  return db.transaction(async (tx) => {
    const organization = await getOrCreatePersonalOrganization(tx, data.userId);
    const [workspace] = await tx.insert(workspaces).values({
      organizationId: organization.id,
      userId: data.userId,
      name: data.name.trim(),
      description: data.description,
      isPersonal: false
    }).returning();
    if (!workspace) throw new Error("Unable to create Workspace");
    await tx.insert(workspaceMemberships).values({
      workspaceId: workspace.id,
      organizationId: organization.id,
      userId: data.userId,
      role: "admin"
    });
    return workspace;
  });
}

export async function getWorkspacesByUser(userId: string) {
  const memberships = await db.select({
    workspaceId: workspaceMemberships.workspaceId
  })
    .from(workspaceMemberships)
    .innerJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.organizationId, workspaceMemberships.organizationId),
        eq(organizationMemberships.userId, workspaceMemberships.userId)
      )
    )
    .where(eq(workspaceMemberships.userId, userId));
  const workspaceIds = [...new Set(memberships.map(item => item.workspaceId))];
  if (workspaceIds.length === 0) return [];
  return db.query.workspaces.findMany({
    where: inArray(workspaces.id, workspaceIds),
    with: { workflows: true },
    orderBy: [desc(workspaces.createdAt)]
  });
}

export async function updateWorkspace(params: { id: string; userId: string; data: unknown }) {
  if (!(await hasWorkspaceAdministration(params.id, params.userId))) return undefined;
  const data = params.data && typeof params.data === "object"
    ? params.data as Record<string, unknown>
    : {};
  const [updated] = await db.update(workspaces)
    .set({
      ...(typeof data.name === "string" && data.name.trim().length > 0
        ? { name: data.name.trim() }
        : {}),
      ...(typeof data.description === "string" || data.description === null
        ? { description: data.description as string | null }
        : {}),
      updatedAt: new Date()
    })
    .where(eq(workspaces.id, params.id))
    .returning();
  return updated;
}

export async function deleteWorkspace(id: string, userId: string) {
  if (!(await hasWorkspaceAdministration(id, userId))) return undefined;
  return db.delete(workspaces).where(eq(workspaces.id, id));
}

export async function moveWorkflowToWorkspace(params: {
  workflowId: string;
  workspaceId: string | null;
  userId: string;
}) {
  const targetWorkspace = params.workspaceId
    ? params.workspaceId
    : (await getOrCreatePersonalWorkspace(params.userId)).id;

  return db.transaction(async (tx) => {
    const membership = await tx.query.workspaceMemberships.findFirst({
      where: and(
        eq(workspaceMemberships.workspaceId, targetWorkspace),
        eq(workspaceMemberships.userId, params.userId)
      )
    });
    if (!membership || (membership.role !== "admin" && membership.role !== "editor")) {
      throw new Error("Workspace not found or unauthorized");
    }

    const [updatedWorkflow] = await tx.update(workflows)
      .set({ workspaceId: targetWorkspace })
      .where(and(
        eq(workflows.id, params.workflowId),
        eq(workflows.userId, params.userId)
      ))
      .returning();

    return updatedWorkflow;
  });
}
