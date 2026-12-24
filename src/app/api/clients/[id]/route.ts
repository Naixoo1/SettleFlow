import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/db";
import { clients, projects } from "@/db/schema";
import { logServerError } from "@/lib/http";
import { validateClientInput } from "@/lib/validation";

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
  try {
    const { id } = await context.params;
    const json = await req.json();
    const parsed = updateClientSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid client payload.", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const db = await ensureDbReady();
    const [existing] = await db.select().from(clients).where(eq(clients.id, id));
    if (!existing) {
      return NextResponse.json({ error: "Client not found." }, { status: 404 });
    }

    const others = (await db.select().from(clients)).filter((c) => c.id !== id);
    const check = validateClientInput(parsed.data, others);
    if (!check.valid) {
      return NextResponse.json(
        { error: check.errors[0].message, validation: check },
        { status: 422 }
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
      .where(eq(clients.id, id))
      .returning();

    return NextResponse.json({ ok: true, client: updated });
  } catch (error) {
    logServerError("api/clients/[id] PATCH", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update client." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = await ensureDbReady();
    const [existing] = await db.select().from(clients).where(eq(clients.id, id));
    if (!existing) {
      return NextResponse.json({ error: "Client not found." }, { status: 404 });
    }

    const linkedProjects = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.clientId, id));
    if (linkedProjects.length > 0) {
      return NextResponse.json(
        {
          error:
            "Cannot delete a client with linked projects. Clear or remove dependent records first.",
        },
        { status: 422 }
      );
    }

    await db.delete(clients).where(eq(clients.id, id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    logServerError("api/clients/[id] DELETE", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to delete client." },
      { status: 500 }
    );
  }
}
