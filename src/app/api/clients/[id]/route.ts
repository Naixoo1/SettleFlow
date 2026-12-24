import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady, getDbDriverInfo } from "@/db";
import { clients, projects } from "@/db/schema";
import { classifyDbError, logServerError } from "@/lib/http";
import { validateClientInput } from "@/lib/validation";
import {
  finalizeWorkspaceResponse,
  resolveWorkspaceFromRequest,
} from "@/lib/workspace";

const updateClientSchema = z.object({
  companyName: z.string(),
  picName: z.string(),
  billingEmail: z.string(),
  phone: z.string().optional().default(""),
  address: z.string().optional().default(""),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const { id } = await context.params;
    const json = await req.json();
    const parsed = updateClientSchema.safeParse(json);
    if (!parsed.success) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: "Invalid client payload.", issues: parsed.error.issues },
          { status: 400 }
        ),
        ws
      );
    }

    const db = await ensureDbReady();
    const [existing] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, id), eq(clients.workspaceId, ws.workspaceId)));
    if (!existing) {
      if (getDbDriverInfo().ephemeral) {
        return finalizeWorkspaceResponse(
          NextResponse.json(
            {
              error:
                "Workspace storage is running in temporary memory, so records cannot be edited across requests. Configure a cloud PostgreSQL database and redeploy.",
            },
            { status: 503 }
          ),
          ws
        );
      }
      return finalizeWorkspaceResponse(
        NextResponse.json({ error: "Client not found." }, { status: 404 }),
        ws
      );
    }

    const others = (
      await db
        .select()
        .from(clients)
        .where(eq(clients.workspaceId, ws.workspaceId))
    ).filter((c) => c.id !== id);
    const check = validateClientInput(parsed.data, others);
    if (!check.valid) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          { error: check.errors[0].message, validation: check },
          { status: 422 }
        ),
        ws
      );
    }

    const [updated] = await db
      .update(clients)
      .set({
        companyName: parsed.data.companyName.trim(),
        picName: parsed.data.picName.trim(),
        billingEmail: parsed.data.billingEmail.trim(),
        phone: parsed.data.phone.trim(),
        address: parsed.data.address.trim(),
      })
      .where(and(eq(clients.id, id), eq(clients.workspaceId, ws.workspaceId)))
      .returning();

    return finalizeWorkspaceResponse(
      NextResponse.json({ ok: true, client: updated }),
      ws
    );
  } catch (error) {
    logServerError("api/clients/[id] PATCH", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to update client.") },
        { status: 500 }
      ),
      ws
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ws = resolveWorkspaceFromRequest(req);
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();
    const [existing] = await db
      .select()
      .from(clients)
      .where(and(eq(clients.id, id), eq(clients.workspaceId, ws.workspaceId)));
    if (!existing) {
      if (getDbDriverInfo().ephemeral) {
        return finalizeWorkspaceResponse(
          NextResponse.json(
            {
              error:
                "Workspace storage is running in temporary memory, so records cannot be edited across requests. Configure a cloud PostgreSQL database and redeploy.",
            },
            { status: 503 }
          ),
          ws
        );
      }
      return finalizeWorkspaceResponse(
        NextResponse.json({ error: "Client not found." }, { status: 404 }),
        ws
      );
    }

    const linkedProjects = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(eq(projects.clientId, id), eq(projects.workspaceId, ws.workspaceId))
      );
    if (linkedProjects.length > 0) {
      return finalizeWorkspaceResponse(
        NextResponse.json(
          {
            error:
              "Cannot delete a client with linked projects. Clear or remove dependent records first.",
          },
          { status: 422 }
        ),
        ws
      );
    }

    await db
      .delete(clients)
      .where(and(eq(clients.id, id), eq(clients.workspaceId, ws.workspaceId)));
    return finalizeWorkspaceResponse(NextResponse.json({ ok: true }), ws);
  } catch (error) {
    logServerError("api/clients/[id] DELETE", error);
    return finalizeWorkspaceResponse(
      NextResponse.json(
        { error: classifyDbError(error, "Failed to delete client.") },
        { status: 500 }
      ),
      ws
    );
  }
}
