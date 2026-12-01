import type { ObjectId } from "mongodb";
import { z } from "zod";
import { createServerFn } from "@tanstack/react-start";
import { DEPARTMENTS, type Department } from "@/lib/domain";
import {
  getUserById,
  grantSharedPageAccess,
  requireAuth,
  requireSessionProfile,
  type SessionUser,
  type UserDoc,
} from "./auth";
import { logActivity } from "./activity";
import { assertAdmin } from "./guards";
import { getCollection, newObjectId, parseObjectId } from "./mongo";
import { revokeCandidatesForCompany, shareCandidatesForCompany } from "./share-cascade";
import {
  AppError,
  requireSameOrigin,
  optionalSheetNameSchema,
  sheetNameGuard,
  withSecurity,
} from "./security";
import {
  appendCompanyShareLog,
  companyRowKey,
  getCompanyRowIdentity,
  updateCompanySharedWith,
  updateCompanyDetails,
  listSheetTabs,
  type CompanySummary,
  type SheetsContext,
} from "./google-sheets";

const resolveSheetName = sheetNameGuard(async () => {
  const { tabs } = await listSheetTabs();
  return tabs.map((tab) => tab.name);
});

type RecipientType = "department" | "user";

export type CompanyShareDoc = {
  _id: ObjectId;
  companyId: string;
  companyKey: string;
  rowNumber?: number | null;
  companyName: string;
  recipientType: RecipientType;
  recipientValue: string;
  recipientLabel: string;
  canEdit: boolean;
  active: boolean;
  grantedBy: string;
  grantedByName: string;
  createdAt: Date;
  updatedAt: Date;
};

export type CompanyShareSummary = {
  id: string;
  recipientType: RecipientType;
  recipientValue: string;
  recipientLabel: string;
  canEdit: boolean;
  createdAt: string;
  grantedByName: string;
};

export type SharedCompanyDetail = CompanySummary & {
  sharedWith: string[];
  canEdit: boolean;
  isSharedWithViewer: boolean;
  shares: CompanyShareSummary[];
  sharedAt: string | null;
  sharedBy: string[];
};

export type CompanySharingView = {
  companies: SharedCompanyDetail[];
  isAdmin: boolean;
};

function key(value: string): string {
  return value.trim().toUpperCase();
}

function summary(doc: CompanyShareDoc): CompanyShareSummary {
  return {
    id: String(doc._id),
    recipientType: doc.recipientType,
    recipientValue: doc.recipientValue,
    recipientLabel: doc.recipientLabel,
    canEdit: Boolean(doc.canEdit),
    createdAt: new Date(doc.createdAt).toISOString(),
    grantedByName: doc.grantedByName ?? "",
  };
}

export async function activeCompanyShares(): Promise<CompanyShareDoc[]> {
  const collection = await getCollection<CompanyShareDoc>("company_shares");
  return collection.find({ active: true }).sort({ createdAt: 1 }).toArray();
}

function matchesUser(share: CompanyShareSummary, profile: SessionUser): boolean {
  if (share.recipientType === "user") return share.recipientValue === profile.id;
  return Boolean(profile.department && share.recipientValue === profile.department);
}

function shareMatchesCompany(
  share: CompanyShareDoc,
  company: Pick<CompanySummary, "companyId" | "name" | "rowNumber">,
): boolean {
  if (storedKey(share) === key(company.companyId) && company.companyId) return true;
  if (key(share.companyName) === key(company.name) && company.name) return true;
  if (share.rowNumber && share.rowNumber === company.rowNumber) return true;
  return false;
}

function storedKey(share: CompanyShareDoc): string {
  return key(share.companyKey || share.companyId);
}

function sharesForCompany(
  shares: CompanyShareDoc[],
  company: Pick<CompanySummary, "companyId" | "name" | "rowNumber">,
): CompanyShareSummary[] {
  return shares.filter((share) => shareMatchesCompany(share, company)).map(summary);
}

export function buildCompanySharingView(
  profile: SessionUser,
  companies: CompanySummary[],
  shares: CompanyShareDoc[],
): CompanySharingView {
  const isAdmin = profile.role === "admin";
  const enriched: SharedCompanyDetail[] = companies.map((company) => {
    const companyShares = sharesForCompany(shares, company);
    const viewerShares = companyShares.filter((share) => matchesUser(share, profile));
    return {
      ...company,
      sharedWith: Array.from(new Set(companyShares.map((share) => share.recipientLabel))),
      canEdit: isAdmin || viewerShares.some((share) => share.canEdit),
      isSharedWithViewer: isAdmin || viewerShares.length > 0,
      shares: companyShares,
      sharedAt: viewerShares.reduce<string | null>(
        (latest, share) => (!latest || share.createdAt > latest ? share.createdAt : latest),
        null,
      ),
      sharedBy: Array.from(
        new Set(viewerShares.map((share) => share.grantedByName).filter(Boolean)),
      ),
    };
  });
  return { companies: isAdmin ? enriched : enriched.filter(company => company.isSharedWithViewer).map(company => ({...company, shares: company.shares.filter(share => matchesUser(share, profile)), sharedWith: company.shares.filter(share => matchesUser(share, profile)).map(share => share.recipientLabel)})), isAdmin };
}

async function assertCompanyAccess(
  profile: SessionUser,
  company: Pick<CompanySummary, "companyId" | "name" | "rowNumber">,
  requireEdit: boolean,
) {
  if (profile.role === "admin") return;
  const matching = sharesForCompany(await activeCompanyShares(), company).filter((share) =>
    matchesUser(share, profile),
  );
  if (matching.length === 0) {
    throw new AppError("This company has not been shared with you", 403);
  }
  if (requireEdit && !matching.some((share) => share.canEdit)) {
    throw new AppError("You can view this company but cannot edit its row", 403);
  }
}

export async function assertCanUpdateCompanyRow(
  profile: SessionUser,
  { rowNumber, sheetName }: { rowNumber: number; sheetName?: string | null },
) {
  if (profile.role === "admin") return;
  const identity = await getCompanyRowIdentity(rowNumber, sheetName);
  const company = {
    companyId: identity.companyId,
    name: identity.companyName,
    rowNumber,
  };
  await assertCompanyAccess(profile, company, true);
}

export const shareCompanyWithRecipient = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      companyId: z.string().trim().max(200).optional().default(""),
      rowNumber: z.number().int().min(2).max(100000).optional(),
      companyName: z.string().trim().max(200).optional(),
      sheetName: optionalSheetNameSchema,
      candidateSheetName: optionalSheetNameSchema,
      recipientType: z.enum(["department", "user"]),
      recipientValue: z.string().trim().min(1).max(200),
      canEdit: z.boolean().optional().default(false),
      shareCandidates: z.boolean().optional().default(true),
    }),
  )
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: SheetsContext;
        data: {
          companyId: string;
          rowNumber?: number | undefined;
          companyName?: string | undefined;
          sheetName?: string | undefined;
          candidateSheetName?: string | undefined;
          recipientType: RecipientType;
          recipientValue: string;
          canEdit: boolean;
          shareCandidates: boolean;
        };
      }) => {
        const profile = await requireSessionProfile(context);
        assertAdmin(profile);
        const companyName = data.companyName || data.companyId || `Row ${data.rowNumber}`;
        const shareKey = companyRowKey(data.companyId ?? "", companyName, data.rowNumber);
        if (!shareKey || shareKey === "ROW-0") {
          throw new AppError("Select a company row to share");
        }
        const sheetName = await resolveSheetName(data.sheetName);
        const candidateSheetName = await resolveSheetName(data.candidateSheetName);

        let recipientLabel = data.recipientValue;
        if (data.recipientType === "department") {
          if (!DEPARTMENTS.includes(data.recipientValue as Department)) {
            throw new AppError(`Unknown department "${data.recipientValue}"`);
          }
        } else {
          const user = await getUserById(data.recipientValue);
          if (!user || user.active === false) {
            throw new AppError("That teammate is not available");
          }
          recipientLabel = `${user.fullName} (${user.email})`;
        }

        const collection = await getCollection<CompanyShareDoc>("company_shares");
        const filter = {
          companyKey: key(shareKey),
          recipientType: data.recipientType,
          recipientValue: data.recipientValue,
        };
        const existing =
          (await collection.findOne(filter)) ??
          (companyName
            ? await collection.findOne({
                companyName,
                recipientType: data.recipientType,
                recipientValue: data.recipientValue,
              })
            : null);
        const id = existing?._id ?? (await newObjectId());
        const now = new Date();
        await collection.updateOne(
          existing ? { _id: existing._id } : filter,
          {
            $set: {
              companyId: shareKey,
              companyKey: key(shareKey),
              rowNumber: data.rowNumber ?? existing?.rowNumber ?? null,
              companyName,
              recipientType: data.recipientType,
              recipientValue: data.recipientValue,
              recipientLabel,
              canEdit: data.canEdit,
              active: true,
              grantedBy: profile.id,
              grantedByName: profile.fullName,
              updatedAt: now,
            },
            $setOnInsert: { _id: id, createdAt: now },
          },
          { upsert: true },
        );

        const all = await activeCompanyShares();
        const labels = Array.from(
          new Set(
            all
              .filter((share) =>
                shareMatchesCompany(share, {
                  companyId: shareKey,
                  name: companyName,
                  rowNumber: data.rowNumber ?? 0,
                }),
              )
              .map((share) => share.recipientLabel),
          ),
        );
        const sheet = await updateCompanySharedWith(
          shareKey,
          labels,
          sheetName,
          data.rowNumber,
          companyName,
        );
        const log = await appendCompanyShareLog({
          shareId: String(id),
          action: existing?.active ? "updated" : "shared",
          companyId: shareKey,
          companyName,
          recipientType: data.recipientType,
          recipient: recipientLabel,
          canEdit: data.canEdit,
          grantedBy: profile.fullName,
        });
        await logActivity({
          actorId: profile.id,
          action: "company_shared",
          entityType: "company",
          entityId: shareKey,
          details: {
            recipientType: data.recipientType,
            recipient: recipientLabel,
            canEdit: data.canEdit,
          },
        });

        // Sharing a company also shares the candidate rows of everyone who
        // applied to it, so the recipient can open their details from either view.
        const cascade = data.shareCandidates
          ? await shareCandidatesForCompany({
              companyKey: shareKey,
              companyName,
              recipientType: data.recipientType,
              recipientValue: data.recipientValue,
              recipientLabel,
              canEdit: data.canEdit,
              grantedBy: profile.id,
              grantedByName: profile.fullName,
              candidateSheetName,
            })
          : { candidatesShared: 0, candidateNames: [] };

        await grantSharedPageAccess(data.recipientType, data.recipientValue);

        return {
          id: String(id),
          companyId: shareKey,
          recipientType: data.recipientType,
          recipient: recipientLabel,
          canEdit: data.canEdit,
          candidatesShared: cascade.candidatesShared,
          candidateNames: cascade.candidateNames,
          sheet,
          log,
        };
      },
    ),
  );

export const revokeCompanyShare = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      shareId: z.string().trim().min(1),
      sheetName: optionalSheetNameSchema,
    }),
  )
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: SheetsContext;
        data: { shareId: string; sheetName?: string | undefined };
      }) => {
        const profile = await requireSessionProfile(context);
        assertAdmin(profile);
        const objectId = await parseObjectId(data.shareId);
        if (!objectId) throw new AppError("Invalid share ID");
        const collection = await getCollection<CompanyShareDoc>("company_shares");
        const share = await collection.findOne({ _id: objectId, active: true });
        if (!share) throw new AppError("Share not found", 404);

        await collection.updateOne(
          { _id: objectId },
          { $set: { active: false, updatedAt: new Date() } },
        );
        const all = await activeCompanyShares();
        const company = {
          companyId: share.companyId,
          name: share.companyName,
          rowNumber: share.rowNumber ?? 0,
        };
        const labels = Array.from(
          new Set(
            all
              .filter((item) => shareMatchesCompany(item, company))
              .map((item) => item.recipientLabel),
          ),
        );
        const sheetName = await resolveSheetName(data.sheetName);
        const sheet = await updateCompanySharedWith(
          share.companyId,
          labels,
          sheetName,
          share.rowNumber,
          share.companyName,
        );
        const log = await appendCompanyShareLog({
          shareId: String(share._id),
          action: "revoked",
          companyId: share.companyId,
          companyName: share.companyName,
          recipientType: share.recipientType,
          recipient: share.recipientLabel,
          canEdit: share.canEdit,
          grantedBy: profile.fullName,
        });
        await logActivity({
          actorId: profile.id,
          action: "company_share_revoked",
          entityType: "company",
          entityId: share.companyId,
          details: { recipientType: share.recipientType, recipient: share.recipientLabel },
        });

        // Remove only the candidate access that came from this company share.
        // Individually granted candidate shares remain active.
        const cascade = await revokeCandidatesForCompany({
          companyKey: key(share.companyId || share.companyKey),
          recipientType: share.recipientType,
          recipientValue: share.recipientValue,
          grantedByName: profile.fullName,
        });

        return {
          companyId: share.companyId,
          candidatesRevoked: cascade.candidatesRevoked,
          sheet,
          log,
        };
      },
    ),
  );

export const updateSharedCompanyRow = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      rowNumber: z.number().int().min(2).max(100000),
      sheetName: optionalSheetNameSchema,
      role: z.string().max(500).optional(),
      status: z.string().max(200).optional(),
      openPositions: z.string().max(200).optional(),
      notified: z.string().max(200).optional(),
    }),
  )
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: SheetsContext;
        data: {
          rowNumber: number;
          sheetName?: string | undefined;
          role?: string | undefined;
          status?: string | undefined;
          openPositions?: string | undefined;
          notified?: string | undefined;
        };
      }) => {
        const profile = await requireSessionProfile(context);
        const sheetName = await resolveSheetName(data.sheetName);
        await assertCanUpdateCompanyRow(profile, {
          rowNumber: data.rowNumber,
          sheetName: sheetName ?? null,
        });
        const result = await updateCompanyDetails(
          {
            rowNumber: data.rowNumber,
            role: data.role,
            status: data.status,
            openPositions: data.openPositions,
            notified: data.notified,
          },
          sheetName,
        );
        await logActivity({
          actorId: profile.id,
          action: "company_row_updated",
          entityType: "company",
          entityId: companyRowKey("", "", data.rowNumber),
          details: { rowNumber: data.rowNumber, sheetName: result.sheetName },
        });
        return result;
      },
    ),
  );
