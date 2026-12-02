/**
 * Seeds demo data into the local MongoDB used by this app.
 * Safe to re-run: only documents created by this script are replaced.
 *
 * Usage: npm run seed
 */
import fs from "node:fs";
import bcrypt from "bcryptjs";
import { MongoClient, ObjectId } from "mongodb";
import { DEMO_ACCOUNTS } from "./demo-accounts.mjs";

const SEED_TAG = "demo-seed-v1";

const envFile = fs.readFileSync(".env", "utf8");
const env = Object.fromEntries(
  envFile
    .split(/\r?\n/)
    .filter((line) => /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/.test(line))
    .map((line) => {
      const index = line.indexOf("=");
      const key = line.slice(0, index).trim();
      const value = line
        .slice(index + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      return [key, value];
    }),
);

if (!env.MONGODB_URI) throw new Error("Missing MONGODB_URI in .env");

const dbName = env.MONGODB_DB || "simple_system";
if(process.env.ALLOW_TEST_SEED!=="true"||!dbName.endsWith("_test"))throw new Error("Demo seed disabled for real databases. Use an isolated _test database and explicit ALLOW_TEST_SEED=true.");
const client = new MongoClient(env.MONGODB_URI);
await client.connect();
const db = client.db(dbName);

// Ten login accounts so concurrent sign-ins can be tested locally.
// Existing accounts are never overwritten.
const users = db.collection("users");
for (const [email, password, fullName, department, role] of DEMO_ACCOUNTS) {
  const now = new Date();
  await users.updateOne(
    { email },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        __seedTag: SEED_TAG,
        email,
        passwordHash: await bcrypt.hash(password, 10),
        fullName,
        department,
        role,
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  );
}

const admin = await users.findOne({ role: "admin", active: { $ne: false } });
const member =
  (await users.findOne({ email: "member@simplesystem.local" })) ??
  (await users.findOne({ role: "member" }));
if (!admin || !member) {
  throw new Error(
    "No users found. Sign in once to create the default users, then run npm run seed.",
  );
}

const adminId = String(admin._id);
const memberId = String(member._id);

// Clear only the data this script created; leave real user data untouched.
await Promise.all(
  ["tasks", "eod_reports", "activity_logs"].map((name) =>
    db.collection(name).deleteMany({ __seedTag: SEED_TAG }),
  ),
);

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const isoDate = (days) => daysAgo(days).toISOString().slice(0, 10);

const taskSeeds = [
  [
    "Prepare quarterly operations review",
    "Collect inputs from each department and draft the summary deck.",
    memberId,
    "completed",
    "high",
    5,
    null,
    "Deck shared with the admin for final review.",
  ],
  [
    "Update onboarding checklist",
    "Add the new account provisioning steps to the onboarding document.",
    memberId,
    "in_progress",
    "normal",
    2,
    1,
    "Provisioning section drafted; waiting on access approval.",
  ],
  [
    "Fix dashboard filters on the reports page",
    "Date filters should preserve selection across navigation.",
    memberId,
    "assigned",
    "high",
    0,
    0,
    "",
  ],
  [
    "Review daily EOD submissions",
    "Check completeness of this week's reports and follow up on gaps.",
    adminId,
    "in_progress",
    "normal",
    0,
    0,
    "Two reports still pending.",
  ],
  [
    "Document the task update workflow",
    "Write a short guide for members on updating task status.",
    memberId,
    "assigned",
    "low",
    3,
    -2,
    "",
  ],
  [
    "Back up project documentation",
    "Export docs and store them in the shared drive.",
    adminId,
    "completed",
    "low",
    4,
    null,
    "Backup completed and verified.",
  ],
  [
    "Set up weekly team sync agenda",
    "Collect agenda items and circulate the invite.",
    memberId,
    "completed",
    "normal",
    7,
    null,
    "Agenda sent to the team.",
  ],
  [
    "Clean up stale activity entries",
    "Archive logs older than 90 days.",
    adminId,
    "assigned",
    "low",
    6,
    -1,
    "",
  ],
];

const taskDocs = taskSeeds.map(
  ([
    title,
    description,
    assigneeId,
    status,
    priority,
    createdDaysAgo,
    deadlineDays,
    progressNote,
  ]) => ({
    _id: new ObjectId(),
    __seedTag: SEED_TAG,
    title,
    description,
    assigneeId,
    assignedBy: adminId,
    deadline: deadlineDays === null ? null : isoDate(deadlineDays),
    priority,
    status,
    progressNote,
    createdAt: daysAgo(createdDaysAgo),
    updatedAt: daysAgo(Math.min(createdDaysAgo, 1)),
  }),
);
await db.collection("tasks").insertMany(taskDocs);

const eodSeeds = [
  [
    0,
    "Finished the dashboard filter fix and reviewed the onboarding checklist.",
    "Running final QA on the filter change.",
    "None",
    "Document the QA results and close the task.",
  ],
  [
    1,
    "Drafted the operations review deck and collected department inputs.",
    "Waiting on the final numbers from finance.",
    "Finance numbers were delayed.",
    "Complete the deck and share it with the admin.",
  ],
  [
    2,
    "Updated the onboarding document with new provisioning steps.",
    "Reviewing access approval workflow.",
    "Access approval is pending.",
    "Follow up on access approval.",
  ],
  [
    3,
    "Closed two support requests and cleaned up the task list.",
    "",
    "",
    "Prepare the weekly sync agenda.",
  ],
  [
    4,
    "Set up the weekly team sync and circulated the agenda.",
    "Archiving old activity entries.",
    "",
    "Review archived logs.",
  ],
];

const eodDocs = eodSeeds.map(
  ([dateDaysAgo, completedWork, inProgress, blockers, tomorrowPlan], index) => ({
    _id: new ObjectId(),
    __seedTag: SEED_TAG,
    userId: memberId,
    reportDate: isoDate(dateDaysAgo),
    completedWork,
    inProgress,
    blockers,
    tomorrowPlan,
    additionalNotes: "",
    submittedAt: daysAgo(dateDaysAgo),
    updatedAt: new Date(Date.now() - index * 60 * 60 * 1000),
  }),
);

eodDocs.push({
  _id: new ObjectId(),
  __seedTag: SEED_TAG,
  userId: adminId,
  reportDate: isoDate(0),
  completedWork: "Reviewed team progress and finalised the operations review deck.",
  inProgress: "Following up on pending task updates.",
  blockers: "",
  tomorrowPlan: "Run the weekly team sync.",
  additionalNotes: "",
  submittedAt: daysAgo(0),
  updatedAt: daysAgo(0),
});
await db.collection("eod_reports").insertMany(eodDocs);

const activitySeeds = [
  [adminId, "task_created", "task", String(taskDocs[3]._id), { title: taskDocs[3].title }],
  [memberId, "task_updated", "task", String(taskDocs[1]._id), { status: "in_progress" }],
  [memberId, "task_updated", "task", String(taskDocs[0]._id), { status: "completed" }],
  [adminId, "task_created", "task", String(taskDocs[5]._id), { title: taskDocs[5].title }],
  [
    memberId,
    "eod_submitted",
    "eod_report",
    String(eodDocs[0]._id),
    { reportDate: eodDocs[0].reportDate },
  ],
  [
    memberId,
    "eod_submitted",
    "eod_report",
    String(eodDocs[1]._id),
    { reportDate: eodDocs[1].reportDate },
  ],
  [
    memberId,
    "eod_edited",
    "eod_report",
    String(eodDocs[2]._id),
    { reportDate: eodDocs[2].reportDate },
  ],
  [adminId, "eod_submitted", "eod_report", String(eodDocs.at(-1)._id), { reportDate: isoDate(0) }],
];

const activityDocs = activitySeeds.map(
  ([actorId, action, entityType, entityId, details], index) => ({
    _id: new ObjectId(),
    __seedTag: SEED_TAG,
    actorId,
    action,
    entityType,
    entityId,
    details,
    createdAt: new Date(Date.now() - index * 3 * 60 * 60 * 1000),
  }),
);
await db.collection("activity_logs").insertMany(activityDocs);

console.log(
  `Seeded ${dbName}: ${await users.countDocuments({ active: { $ne: false } })} active users, ` +
    `${taskDocs.length} tasks, ${eodDocs.length} EOD reports, ${activityDocs.length} activity logs.`,
);
await client.close();
