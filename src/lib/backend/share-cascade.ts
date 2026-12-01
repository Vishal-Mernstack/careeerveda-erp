import type { ObjectId } from "mongodb";
import {
  appendCandidateShareLog,
  discoverPipelineSheets,
  getPipelineOverview,
  updateCandidateSharedWith,
} from "./google-sheets";
import { logActivity } from "./activity";
import { getCollection, newObjectId } from "./mongo";

type RecipientType = "department" | "user";

/**
 * Candidate share documents, including shares created automatically when a
 * company is shared. `sourceCompanyKeys` records those company shares so that
 * revoking the company does not remove a share granted independently.
 */
export type CandidateShareDoc = {
  _id: ObjectId;
  candidateId: string;
  candidateKey: string;
  rowNumber?: number | null;
  candidateSheetName?: string;
  candidateName: string;
  recipientType: RecipientType;
  recipientValue: string;
  recipientLabel: string;
  canEdit: boolean;
  active: boolean;
  direct?: boolean;
  sourceCompanyKeys?: string[];
  grantedBy: string;
  grantedByName: string;
  createdAt: Date;
  updatedAt: Date;
};

function key(value: string): string {
  return value.trim().toUpperCase();
}

function sheetTag(name: string): string {
  const tag = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 12);
  return tag || "SHEET";
}

/** Rows without a Candidate ID are identified by their tab and row number. */
export function candidateShareKeyFor(
  candidate: { candidateId: string; rowNumber: number },
  sheetName: string,
): string {
  const id = candidate.candidateId?.trim();
  return id ? key(id) : `ROW-${sheetTag(sheetName)}-${candidate.rowNumber}`;
}

async function activeCandidateShares(): Promise<CandidateShareDoc[]> {
  const collection = await getCollection<CandidateShareDoc>("candidate_shares");
  return collection.find({ active: true }).sort({ createdAt: 1 }).toArray();
}

function labelsForCandidate(
  shares: CandidateShareDoc[],
  shareKey: string,
  candidateName: string,
): string[] {
  return Array.from(
    new Set(
      shares
        .filter(
          (share) =>
            key(share.candidateKey) === key(shareKey) ||
            (candidateName && key(share.candidateName) === key(candidateName)),
        )
        .map((share) => share.recipientLabel),
    ),
  );
}

async function refreshCandidateSheet(share: CandidateShareDoc): Promise<void> {
  const candidateSheetName = share.rowNumber
    ? share.candidateSheetName?.trim() || (await discoverPipelineSheets()).names.candidates
    : null;
  if (!candidateSheetName) return;
  const labels = labelsForCandidate(
    await activeCandidateShares(),
    share.candidateId,
    share.candidateName,
  );
  await updateCandidateSharedWith(
    share.candidateId,
    labels,
    candidateSheetName,
    share.rowNumber ?? undefined,
    share.candidateName,
  );
}

export type CompanyShareCascadeInput = {
  companyKey: string;
  companyName: string;
  recipientType: RecipientType;
  recipientValue: string;
  recipientLabel: string;
  canEdit: boolean;
  grantedBy: string;
  grantedByName: string;
  candidateSheetName?: string | undefined;
};

/**
 * Share every candidate who applied to this company with the same recipient.
 * Existing direct candidate shares are left untouched so granting a company
 * never silently upgrades or downgrades a separately granted permission.
 */
export async function shareCandidatesForCompany(
  input: CompanyShareCascadeInput,
): Promise<{ candidatesShared: number; candidateNames: string[] }> {
  const overview = await getPipelineOverview(500, input.candidateSheetName ?? null);
  const companyKey = key(input.companyKey);
  const candidates = new Map<string, { name: string; shareKey: string; rowNumber: number }>();

  for (const candidate of overview.candidates) {
    const applied = candidate.applications.some((application) => {
      if (key(application.companyName) === companyKey) return true;
      if (application.companyId && key(application.companyId) === companyKey) return true;
      return (
        Boolean(application.companyName) && key(application.companyName) === key(input.companyName)
      );
    });
    if (!applied) continue;
    const shareKey = candidateShareKeyFor(
      { candidateId: candidate.candidateId, rowNumber: candidate.rowNumber },
      overview.sheetNames.candidates,
    );
    if (!candidates.has(shareKey)) {
      candidates.set(shareKey, {
        name: candidate.name,
        shareKey,
        rowNumber: candidate.rowNumber,
      });
    }
  }

  const collection = await getCollection<CandidateShareDoc>("candidate_shares");
  const now = new Date();
  let candidatesShared = 0;
  const candidateNames: string[] = [];

  for (const candidate of candidates.values()) {
    const filter = {
      candidateKey: key(candidate.shareKey),
      recipientType: input.recipientType,
      recipientValue: input.recipientValue,
      active: true,
    };
    const existing =
      (await collection.findOne(filter)) ??
      (candidate.name
        ? await collection.findOne({
            candidateName: candidate.name,
            recipientType: input.recipientType,
            recipientValue: input.recipientValue,
            active: true,
          })
        : null);

    // A share granted directly on the candidate stays under the admin's
    // original settings; it does not become tied to this company.
    if (existing && existing.direct !== false && !existing.sourceCompanyKeys?.length) continue;

    const sourceCompanyKeys = Array.from(
      new Set([...(existing?.sourceCompanyKeys ?? []), companyKey]),
    );
    const id = existing?._id ?? (await newObjectId());
    const canEdit = Boolean(input.canEdit || existing?.canEdit);
    await collection.updateOne(
      existing ? { _id: existing._id } : filter,
      {
        $set: {
          candidateId: candidate.shareKey,
          candidateKey: key(candidate.shareKey),
          rowNumber: candidate.rowNumber,
          candidateSheetName: overview.sheetNames.candidates,
          candidateName: candidate.name,
          recipientType: input.recipientType,
          recipientValue: input.recipientValue,
          recipientLabel: input.recipientLabel,
          canEdit,
          active: true,
          // Explicitly marks this permission as originating from a company.
          direct: false,
          sourceCompanyKeys,
          grantedBy: input.grantedBy,
          grantedByName: input.grantedByName,
          updatedAt: now,
        },
        $setOnInsert: { _id: id, createdAt: now },
      },
      { upsert: true },
    );

    await refreshCandidateSheet({
      ...(existing ?? ({} as CandidateShareDoc)),
      _id: id,
      candidateId: candidate.shareKey,
      candidateKey: key(candidate.shareKey),
      rowNumber: candidate.rowNumber,
      candidateSheetName: overview.sheetNames.candidates,
      candidateName: candidate.name,
      recipientType: input.recipientType,
      recipientValue: input.recipientValue,
      recipientLabel: input.recipientLabel,
      canEdit,
      active: true,
      direct: false,
      sourceCompanyKeys,
      grantedBy: input.grantedBy,
      grantedByName: input.grantedByName,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    await appendCandidateShareLog({
      shareId: String(id),
      action: existing?.active ? "updated" : "shared",
      candidateId: candidate.shareKey,
      candidateName: candidate.name,
      recipientType: input.recipientType,
      recipient: input.recipientLabel,
      canEdit,
      grantedBy: input.grantedByName,
    });
    candidatesShared += 1;
    candidateNames.push(candidate.name);
  }

  if (candidatesShared > 0) {
    await logActivity({
      actorId: input.grantedBy,
      action: "candidate_shared_via_company",
      entityType: "company",
      entityId: companyKey,
      details: {
        company: input.companyName,
        recipient: input.recipientLabel,
        candidatesShared,
      },
    });
  }

  return { candidatesShared, candidateNames };
}

export type CompanyShareRevokeInput = {
  companyKey: string;
  recipientType: RecipientType;
  recipientValue: string;
  grantedByName: string;
};

/** Undo only the candidate permissions granted by this company share. */
export async function revokeCandidatesForCompany(
  input: CompanyShareRevokeInput,
): Promise<{ candidatesRevoked: number }> {
  const collection = await getCollection<CandidateShareDoc>("candidate_shares");
  const shares = await collection
    .find({
      active: true,
      recipientType: input.recipientType,
      recipientValue: input.recipientValue,
      sourceCompanyKeys: key(input.companyKey),
    })
    .toArray();
  const now = new Date();
  let candidatesRevoked = 0;

  for (const share of shares) {
    const remaining = (share.sourceCompanyKeys ?? []).filter(
      (item) => key(item) !== key(input.companyKey),
    );
    const keepActive = remaining.length > 0 || share.direct === true;
    const updated: CandidateShareDoc = {
      ...share,
      active: keepActive,
      sourceCompanyKeys: remaining,
      updatedAt: now,
    };
    await collection.updateOne(
      { _id: share._id },
      { $set: { active: keepActive, sourceCompanyKeys: remaining, updatedAt: now } },
    );
    await refreshCandidateSheet(updated);
    await appendCandidateShareLog({
      shareId: String(share._id),
      action: keepActive ? "updated" : "revoked",
      candidateId: share.candidateId,
      candidateName: share.candidateName,
      recipientType: share.recipientType,
      recipient: share.recipientLabel,
      canEdit: share.canEdit,
      grantedBy: input.grantedByName,
    });
    if (!keepActive) candidatesRevoked += 1;
  }

  return { candidatesRevoked };
}
