import { getCollection, newObjectId } from "./mongo";

type ActivityInput = {
  actorId: string;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  details?: Record<string, unknown>;
};

export async function logActivity(input: ActivityInput) {
  try {
    const col = await getCollection<any>("activity_logs");
    await col.insertOne({
      _id: await newObjectId(),
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      details: input.details ?? {},
      createdAt: new Date(),
    });
  } catch (e) {
    console.warn("[activity log]",e instanceof Error?e.name:"UnknownError");
  }
}
