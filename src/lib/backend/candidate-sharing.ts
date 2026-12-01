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
import {
  activeCompanyShares,
  buildCompanySharingView,
  type CompanyShareDoc,
  type SharedCompanyDetail,
} from "./company-sharing";
import { assertAdmin } from "./guards";
import { getCollection, newObjectId, parseObjectId } from "./mongo";
import { candidateShareKeyFor, type CandidateShareDoc } from "./share-cascade";
import {
  AppError,
  requireSameOrigin,
  sheetNameGuard,
  optionalSheetNameSchema,
  withSecurity,
} from "./security";
import {
  appendCandidateShareLog,
  discoverPipelineSheets,
  getApplicationRow,
  getCandidateRowIdentity,
  getPipelineOverview,
  updateCandidateSharedWith,
  updateSheetRow,
  type CandidateDetail,
  type PipelineOverview,
  type SheetsContext,
} from "./google-sheets";
import { listSheetTabs } from "./google-sheets";

type RecipientType = "department" | "user";

// Optional tab override so the Candidates page can switch its source sheet.
// The name is validated against the real tab list before any API call.
const candidateSheetSchema = z
  .object({
    sheetName: optionalSheetNameSchema,
  })
  .optional();

const resolveSheetName = sheetNameGuard(async () => {
  const { tabs } = await listSheetTabs();
  return tabs.map((tab) => tab.name);
});

/** Tabs created by the sharing flows; only admins may touch them. */
const SHARING_LOG_TABS = ["Candidate Shares", "Company Shares"];

function assertWritableSheet(name: string | undefined, profile: SessionUser) {
  const value = name?.trim();
  if (!value) return;
  if (SHARING_LOG_TABS.some((tab) => tab.toLowerCase() === value.toLowerCase())) {
    assertAdmin(profile);
  }
}

export type ShareSummary = {
  id: string;
  recipientType: RecipientType;
  recipientValue: string;
  recipientLabel: string;
  canEdit: boolean;
  createdAt: string;
  grantedByName: string;
};

export type SharedCandidateDetail = CandidateDetail & {
  sharedWith: string[];
  canEdit: boolean;
  shares: ShareSummary[];
  // Latest share relevant to the viewer, used to group rows by share date.
  sharedAt: string | null;
  sharedBy: string[];
};

export type CandidateSharingView = Omit<PipelineOverview, "candidates" | "companies"> & {
  candidates: SharedCandidateDetail[];
  companies: SharedCompanyDetail[];
  isAdmin: boolean;
};

export type ShareRecipient = {
  id: string;
  fullName: string;
  email: string;
  department: string | null;
  role: string;
};

function key(value: string): string {
  return value.trim().toUpperCase();
}

function storedShareKey(share: CandidateShareDoc): string {
  return key(share.candidateKey || share.candidateId);
}

function summary(doc: CandidateShareDoc): ShareSummary {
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

async function activeShares(): Promise<CandidateShareDoc[]> {
  const collection = await getCollection<CandidateShareDoc>("candidate_shares");
  return collection.find({ active: true }).sort({ createdAt: 1 }).toArray();
}

function labelsForCandidate(
  shares: CandidateShareDoc[],
  candidateId: string,
  candidateName?: string,
): string[] {
  return Array.from(
    new Set(
      shares
        .filter((share) => shareMatchesCandidate(share, candidateId, candidateName))
        .map((share) => share.recipientLabel),
    ),
  );
}

// Candidate IDs are optional in the sheet. Shares created before the ID
// columns were removed keep the old CAND-... key, so fall back to the name.
function shareMatchesCandidate(
  share: CandidateShareDoc,
  candidateId: string,
  candidateName?: string,
): boolean {
  if (storedShareKey(share) === key(candidateId)) return true;
  const name = candidateName?.trim();
  if (!name) return false;
  return key(share.candidateName) === key(name);
}

function sharesForCandidate(
  shares: CandidateShareDoc[],
  candidateId: string,
  candidateName?: string,
): ShareSummary[] {
  return shares
    .filter((share) => shareMatchesCandidate(share, candidateId, candidateName))
    .map(summary);
}

function matchesUser(share: ShareSummary, profile: SessionUser): boolean {
  if (share.recipientType === "user") return share.recipientValue === profile.id;
  return Boolean(profile.department && share.recipientValue === profile.department);
}

function statsForCandidates(candidates: SharedCandidateDetail[], overview: PipelineOverview) {
  const applications = candidates.flatMap((candidate) => candidate.applications);
  return {
    totalCandidates: candidates.length,
    mockPassed: candidates.filter(
      (candidate) => candidate.mockStatus.trim().toLowerCase() === "passed",
    ).length,
    companiesApplied: candidates.reduce((sum, candidate) => sum + candidate.companiesApplied, 0),
    totalApplications: applications.length,
    offers: candidates.reduce((sum, candidate) => sum + candidate.offers, 0),
    pendingFollowUps: applications.filter((app) => app.emailSent.trim().toLowerCase() !== "yes")
      .length,
    totalReschedules: candidates.reduce((sum, candidate) => sum + candidate.reschedules, 0),
    pendingAppSyncs: applications.filter((app) => app.syncStatus.trim().toLowerCase() !== "synced")
      .length,
  };
}

export function buildCandidateSharingView(
  profile: SessionUser,
  overview: PipelineOverview,
  shares: CandidateShareDoc[],
  companyShares: CompanyShareDoc[] = [],
): CandidateSharingView {
  const isAdmin = profile.role === "admin";
  const candidates: SharedCandidateDetail[] = overview.candidates.flatMap((candidate) => {
    const candidateShares = sharesForCandidate(
      shares,
      candidateShareKeyFor(candidate, overview.sheetNames.candidates),
      candidate.name,
    );
    const viewerShares = isAdmin
      ? candidateShares
      : candidateShares.filter((share) => matchesUser(share, profile));
    if (!isAdmin && viewerShares.length === 0) return [];
    const sharedAt = viewerShares.reduce<string | null>(
      (latest, share) => (!latest || share.createdAt > latest ? share.createdAt : latest),
      null,
    );
    return [
      {
        ...candidate,
        sharedWith: Array.from(new Set(candidateShares.map((share) => share.recipientLabel))),
        canEdit:
          isAdmin || candidateShares.some((share) => matchesUser(share, profile) && share.canEdit),
        shares: candidateShares,
        sharedAt,
        sharedBy: Array.from(
          new Set(viewerShares.map((share) => share.grantedByName).filter(Boolean)),
        ),
      },
    ];
  });
  return {
    ...overview,
    candidates,
    companies: buildCompanySharingView(profile, overview.companies, companyShares).companies,
    stats: statsForCandidates(candidates, overview),
    isAdmin: profile.role === "admin",
  };
}

export async function getVisibleCandidatePipeline(
  profile: SessionUser,
  candidateSheetOverride?: string | null,
): Promise<CandidateSharingView> {
  const [overview, shares, companyShares] = await Promise.all([
    getPipelineOverview(null, candidateSheetOverride),
    activeShares(),
    activeCompanyShares(),
  ]);
  return buildCandidateSharingView(profile, overview, shares, companyShares);
}

async function activeSharesForCandidate(
  candidateId: string,
  candidateName?: string,
): Promise<ShareSummary[]> {
  const shares = await activeShares();
  return sharesForCandidate(shares, candidateId, candidateName);
}

async function assertCandidateAccess(
  profile: SessionUser,
  candidateId: string,
  requireEdit: boolean,
  candidateName?: string,
) {
  if (profile.role === "admin") return;
  const matching = (await activeSharesForCandidate(candidateId, candidateName)).filter((share) =>
    matchesUser(share, profile),
  );
  if (matching.length === 0) {
    throw new AppError("This candidate has not been shared with you", 403);
  }
  if (requireEdit && !matching.some((share) => share.canEdit)) {
    throw new AppError("You can view this candidate but cannot edit its row", 403);
  }
}

export async function assertCanUpdateSheetRow(
  profile: SessionUser,
  { rowNumber, sheetName }: { rowNumber: number; sheetName?: string | null },
) {
  const sheet = sheetName?.trim() || (await discoverPipelineSheets()).names.candidates;
  const identity = await getCandidateRowIdentity(rowNumber, sheet);
  const isCandidateTab =
    identity.headers.some((header) => key(header) === "NAME") &&
    identity.headers.some((header) => key(header) === "MOCK STATUS");
  if (!isCandidateTab) {
    // Only the candidate tab is editable through this path. Everything else is
    // managed by the sharing flows and must not be written here.
    throw new AppError("That tab cannot be edited from the candidates page", 403);
  }
  await assertCandidateAccess(
    profile,
    candidateShareKeyFor({ candidateId: identity.candidateId, rowNumber }, sheet),
    true,
    identity.candidateName,
  );
}

export async function assertCanUpdateApplicationRow(
  profile: SessionUser,
  { rowNumber, sheetName }: { rowNumber: number; sheetName?: string | null },
) {
  if (profile.role === "admin") return;
  const row = await getApplicationRow(rowNumber, sheetName);
  if (!row) {
    throw new AppError("That application row was not found in the applications tab", 404);
  }
  let shareKey = row.candidateId ? key(row.candidateId) : "";
  if (!shareKey && row.candidateName) {
    const overview = await getPipelineOverview();
    const candidate = overview.candidates.find((item) => key(item.name) === key(row.candidateName));
    if (candidate) shareKey = candidateShareKeyFor(candidate, overview.sheetNames.candidates);
  }
  if (!shareKey) {
    throw new AppError("This application is not linked to a shared candidate", 403);
  }
  await assertCandidateAccess(profile, shareKey, true, row.candidateName);
}

export const getCandidateSharingView = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator(candidateSheetSchema)
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: SheetsContext;
        data?: { sheetName?: string | undefined } | undefined;
      }) => {
        const profile = await requireSessionProfile(context);
        const sheetName = await resolveSheetName(data?.sheetName);
        return getVisibleCandidatePipeline(profile, sheetName);
      },
    ),
  );

export const listShareRecipients = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(
    withSecurity(async ({ context }: { context: SheetsContext }) => {
      const profile = await requireSessionProfile(context);
      assertAdmin(profile);
      const collection = await getCollection<UserDoc>("users");
      const users = await collection
        .find({ active: { $ne: false } })
        .sort({ fullName: 1 })
        .toArray();
      const recipients: ShareRecipient[] = users.map((user) => ({
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        department: user.department ?? null,
        role: user.role,
      }));
      return { departments: [...DEPARTMENTS] as string[], users: recipients };
    }),
  );

export const shareCandidateWithRecipient = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      candidateId: z.string().trim().max(200).optional().default(""),
      rowNumber: z.number().int().min(1).max(100000).optional(),
      candidateName: z.string().trim().max(200).optional(),
      recipientType: z.enum(["department", "user"]),
      recipientValue: z.string().trim().min(1).max(200),
      canEdit: z.boolean().optional().default(false),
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
        data: {
          candidateId: string;
          rowNumber?: number | undefined;
          candidateName?: string | undefined;
          recipientType: RecipientType;
          recipientValue: string;
          canEdit: boolean;
          sheetName?: string | undefined;
        };
      }) => {
        const profile = await requireSessionProfile(context);
        assertAdmin(profile);
        const sheetName =
          (await resolveSheetName(data.sheetName)) ??
          (await discoverPipelineSheets()).names.candidates;
        const candidateId = data.candidateId.trim();
        const shareKey =
          candidateId ||
          (data.rowNumber
            ? candidateShareKeyFor({ candidateId: "", rowNumber: data.rowNumber }, sheetName)
            : "");
        if (!shareKey) throw new AppError("Select a candidate row to share");
        const candidateName = data.candidateName || candidateId || `Row ${data.rowNumber}`;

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

        const collection = await getCollection<CandidateShareDoc>("candidate_shares");
        const filter = {
          candidateKey: key(shareKey),
          recipientType: data.recipientType,
          recipientValue: data.recipientValue,
        };
        // Re-sharing a row that was shared under the old candidate ID updates the
        // existing permission instead of creating a duplicate.
        const existing =
          (await collection.findOne(filter)) ??
          (data.candidateName
            ? await collection.findOne({
                candidateName: data.candidateName,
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
              candidateId: shareKey,
              candidateKey: key(shareKey),
              rowNumber: data.rowNumber ?? existing?.rowNumber ?? null,
              candidateName,
              recipientType: data.recipientType,
              recipientValue: data.recipientValue,
              recipientLabel,
              canEdit: data.canEdit,
              active: true,
              // A share created here is granted directly by an admin and must
              // survive revocation of any company share.
              direct: true,
              grantedBy: profile.id,
              grantedByName: profile.fullName,
              updatedAt: now,
            },
            $setOnInsert: { _id: id, createdAt: now },
          },
          { upsert: true },
        );

        const all = await activeShares();
        const sheet = await updateCandidateSharedWith(
          shareKey,
          labelsForCandidate(all, shareKey, candidateName),
          sheetName,
          data.rowNumber,
          candidateName,
        );
        const log = await appendCandidateShareLog({
          shareId: String(id),
          action: existing?.active ? "updated" : "shared",
          candidateId: shareKey,
          candidateName,
          recipientType: data.recipientType,
          recipient: recipientLabel,
          canEdit: data.canEdit,
          grantedBy: profile.fullName,
        });
        await logActivity({
          actorId: profile.id,
          action: "candidate_shared",
          entityType: "candidate",
          entityId: shareKey,
          details: {
            recipientType: data.recipientType,
            recipient: recipientLabel,
            canEdit: data.canEdit,
          },
        });
        await grantSharedPageAccess(data.recipientType, data.recipientValue);

        return {
          id: String(id),
          candidateId: shareKey,
          recipientType: data.recipientType,
          recipient: recipientLabel,
          canEdit: data.canEdit,
          sheet,
          log,
        };
      },
    ),
  );

export const revokeCandidateShare = createServerFn({ method: "POST" })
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
        const collection = await getCollection<CandidateShareDoc>("candidate_shares");
        const share = await collection.findOne({ _id: objectId, active: true });
        if (!share) throw new AppError("Share not found", 404);

        await collection.updateOne(
          { _id: objectId },
          { $set: { active: false, updatedAt: new Date() } },
        );
        const all = await activeShares();
        const sheetName =
          (await resolveSheetName(data.sheetName)) ??
          share.candidateSheetName ??
          (await discoverPipelineSheets()).names.candidates;
        const sheet = await updateCandidateSharedWith(
          share.candidateId,
          labelsForCandidate(all, share.candidateId, share.candidateName),
          sheetName,
          share.rowNumber,
          share.candidateName,
        );
        const log = await appendCandidateShareLog({
          shareId: String(share._id),
          action: "revoked",
          candidateId: share.candidateId,
          candidateName: share.candidateName,
          recipientType: share.recipientType,
          recipient: share.recipientLabel,
          canEdit: share.canEdit,
          grantedBy: profile.fullName,
        });
        await logActivity({
          actorId: profile.id,
          action: "candidate_share_revoked",
          entityType: "candidate",
          entityId: share.candidateId,
          details: { recipientType: share.recipientType, recipient: share.recipientLabel },
        });

        return { candidateId: share.candidateId, sheet, log };
      },
    ),
  );

export const updateSharedCandidateRow = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      rowNumber: z.number().int().min(2).max(100000),
      values: z.array(z.string().max(1000)).min(1).max(26),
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
        data: { rowNumber: number; values: string[]; sheetName?: string | undefined };
      }) => {
        const profile = await requireSessionProfile(context);
        const sheetName =
          (await resolveSheetName(data.sheetName)) ??
          (await discoverPipelineSheets()).names.candidates;
        const identity = await getCandidateRowIdentity(data.rowNumber, sheetName);
        const shareKey = candidateShareKeyFor(
          { candidateId: identity.candidateId, rowNumber: data.rowNumber },
          sheetName,
        );
        await assertCandidateAccess(profile, shareKey, true, identity.candidateName);
        const result = await updateSheetRow(data.rowNumber, data.values, sheetName);
        await logActivity({
          actorId: profile.id,
          action: "candidate_row_updated",
          entityType: "candidate",
          entityId: shareKey,
          details: { rowNumber: data.rowNumber, sheetName, columnCount: data.values.length },
        });
        return result;
      },
    ),
  );
