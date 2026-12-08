import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/lib/auth/session-context";
import type { SessionUser } from "@/lib/backend/auth";
import { parseMockSheet, SHEET9_HEADERS, summarizeMockRecords } from "@/lib/mock-sheet";
import { AdminMockInterviews } from "./AdminMockInterviews";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  updateField: vi.fn(),
}));
vi.mock("@/lib/backend/mock-mongo", () => ({
  listMongoMockRows: api.list,
  listSharedMockCandidates: api.list,
  updateMongoMockRecord: api.update,
  updateMongoMockField: api.updateField,
  assignMongoMockCandidate: vi.fn(),
  importMongoMockRows: vi.fn(),
}));
vi.mock("@/lib/backend/mock-access", () => ({
  listMockSheetRecipients: vi.fn(),
  setMockSheetRecipient: vi.fn(),
}));
const employee: SessionUser = {
  id: "000000000000000000000001",
  email: "employee@example.test",
  fullName: "Test employee",
  department: "Backend",
  role: "member",
  active: true,
  navPermissions: { shared: true, candidates: true, sheets: false },
};
const clients: QueryClient[] = [];
function mount(permission: "edit" | "view") {
  const parsed = parseMockSheet("Sheet9", [
    [...SHEET9_HEADERS],
    [
      "8",
      "Synthetic candidate",
      "9000000000",
      "candidate@example.test",
      "Product Management",
      "June",
      "",
      "",
      "booked",
      "",
      "",
      "",
      "Done",
      "",
      "",
      "Not yet",
      "4",
      "Not yet",
    ],
  ]).records[0]!;
  const record = {
    ...parsed,
    recordId: "Sheet9:8",
    version: 3,
    recordAccess: permission,
    editableFields: permission === "edit" ? parsed.editableFields : [],
    assignments: [
      {
        userId: employee.id,
        name: employee.fullName,
        department: employee.department,
        permission,
        assignedBy: "admin",
        assignedAt: "2026-12-08T00:00:00Z",
      },
    ],
  };
  api.list.mockResolvedValue({
    access: permission,
    records: [record],
    summary: summarizeMockRecords([record]),
    generatedAt: "2026-12-08T00:00:00Z",
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <SessionProvider value={employee}>
        <AdminMockInterviews mode="shared" />
      </SessionProvider>
    </QueryClientProvider>,
  );
}
async function openEditor() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Edit full record Synthetic candidate" }),
  );
  return within(await screen.findByRole("dialog", { name: "Edit candidate record" }));
}
function enabledOptions(element: HTMLElement) {
  return Array.from((element as HTMLSelectElement).options)
    .filter((option) => !option.disabled)
    .map((option) => option.value);
}
beforeEach(() => {
  vi.resetAllMocks();
  api.update.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
});

describe("shared candidate editor", () => {
  it("renders exactly the requested options, allows cross-department editing and saves only changed fields", async () => {
    mount("edit");
    const dialog = await openEditor();
    const calling = dialog.getByRole("combobox", { name: "Calling status" });
    const email = dialog.getByRole("combobox", { name: "Email sent" });
    const cv = dialog.getByRole("combobox", { name: "CV received" });
    expect(enabledOptions(calling)).toEqual([
      "booked",
      "1st attempt dnp",
      "2nd attempt dnp",
      "3rd attempt dnp",
      "not interested",
      "pending",
      "closed",
    ]);
    expect(enabledOptions(email)).toEqual(["Yes", "Not yet"]);
    expect(enabledOptions(cv)).toEqual(["Yes", "Not yet"]);
    expect(dialog.getByLabelText("Feedback")).toBeEnabled();
    expect(dialog.getByLabelText("Rating")).toBeEnabled();
    const save = dialog.getByRole("button", { name: "Save all changes" });
    expect(save).toBeDisabled();
    fireEvent.change(calling, { target: { value: "1st attempt dnp" } });
    fireEvent.change(email, { target: { value: "Yes" } });
    fireEvent.change(cv, { target: { value: "Yes" } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith({
        data: {
          recordId: "Sheet9:8",
          version: 3,
          changes: [
            { field: "callingStatus", value: "1st attempt dnp" },
            { field: "cvReceived", value: "Yes" },
            { field: "emailSent", value: "Yes" },
          ],
        },
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Edit candidate record" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows the candidate to a Viewer without exposing editing controls", async () => {
    mount("view");
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Synthetic candidate" }));
    expect(dialog.getByText("CV received")).toBeInTheDocument();
    expect(dialog.getByText("Email sent")).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Edit permitted fields" })).not.toBeInTheDocument();
    expect(api.update).not.toHaveBeenCalled();
  });

  it("keeps unsaved changes visible when the server rejects a stale edit", async () => {
    mount("edit");
    api.update.mockRejectedValue(new Error("Record changed; refresh and try again"));
    const dialog = await openEditor();
    const email = dialog.getByRole("combobox", { name: "Email sent" });
    fireEvent.change(email, { target: { value: "Yes" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save all changes" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "Record changed; refresh and try again",
    );
    expect(email).toHaveValue("Yes");
    expect(dialog.getByRole("button", { name: "Save all changes" })).toBeEnabled();
  });
});
