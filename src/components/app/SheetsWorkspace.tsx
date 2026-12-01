import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  appendGoogleSheetRow,
  getGoogleSheetsStatus,
  listGoogleSheetsTabs,
  readAllGoogleSheets,
  readGoogleSheet,
  testGoogleSheetsConnection,
  updateGoogleSheetRow,
} from "@/lib/backend/sheets";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function setCell(list: string[], index: number, value: string): string[] {
  const next = [...list];
  while (next.length <= index) next.push("");
  next[index] = value;
  return next;
}

function ColumnFields({
  idPrefix,
  columns,
  values,
  onChange,
}: {
  idPrefix: string;
  columns: string[];
  values: string[];
  onChange: (index: number, value: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {columns.map((label, index) => (
        <div className="space-y-2" key={`${idPrefix}-${index}`}>
          <Label htmlFor={`${idPrefix}-${index}`}>{label}</Label>
          <Input
            id={`${idPrefix}-${index}`}
            value={values[index] ?? ""}
            onChange={(event) => onChange(index, event.target.value)}
            placeholder={`Value for ${label}`}
          />
        </div>
      ))}
    </div>
  );
}

export function SheetsWorkspace() {
  const qc = useQueryClient();
  const statusQ = useQuery({
    queryKey: ["google-sheets-status"],
    queryFn: () => getGoogleSheetsStatus(),
  });
  const status = statusQ.data;
  const tabsQ = useQuery({
    queryKey: ["google-sheet-tabs"],
    queryFn: () => listGoogleSheetsTabs(),
    enabled: Boolean(status?.configured),
  });
  const [selectedSheet, setSelectedSheet] = useState<string | null>(null);
  const [appendValues, setAppendValues] = useState<string[]>([]);
  const [updateRow, setUpdateRow] = useState("2");
  const [updateValues, setUpdateValues] = useState<string[]>([]);

  const tabs = tabsQ.data?.tabs ?? [];
  const dataTabs = tabs.filter((tab) => tab.name.trim().toLowerCase() !== "overview");
  const activeSheet =
    selectedSheet && tabs.some((tab) => tab.name === selectedSheet)
      ? selectedSheet
      : (dataTabs[0]?.name ?? tabs[0]?.name ?? status?.sheetName ?? "Sheet1");

  const rowsQ = useQuery({
    queryKey: ["google-sheet-rows", activeSheet],
    queryFn: () => readGoogleSheet({ data: { limit: 200, sheetName: activeSheet } }),
    enabled: false,
  });
  const allQ = useQuery({
    queryKey: ["google-sheet-all-tabs"],
    queryFn: () => readAllGoogleSheets({ data: { limit: 200 } }),
    enabled: false,
  });
  const columns = useMemo(() => {
    const headers = rowsQ.data?.headers ?? [];
    return headers.length ? headers : ["A", "B", "C", "D"];
  }, [rowsQ.data]);

  const test = useMutation({
    mutationFn: () => testGoogleSheetsConnection({ data: { sheetName: activeSheet } }),
    onSuccess: async (result) => {
      toast.success(`Connected to ${result.spreadsheetTitle ?? "spreadsheet"}`);
      await qc.invalidateQueries({ queryKey: ["google-sheet-tabs"] });
      await rowsQ.refetch();
    },
    onError: (error) => toast.error(error.message),
  });

  const append = useMutation({
    mutationFn: () =>
      appendGoogleSheetRow({
        data: {
          sheetName: activeSheet,
          values: columns.map((_, index) => appendValues[index] ?? ""),
        },
      }),
    onSuccess: async (result) => {
      toast.success(
        result.updatedRange ? `Row appended at ${result.updatedRange}` : "Row appended",
      );
      setAppendValues([]);
      await Promise.all([
        rowsQ.refetch(),
        qc.invalidateQueries({ queryKey: ["candidates-pipeline"] }),
      ]);
    },
    onError: (error) => toast.error(error.message),
  });

  const update = useMutation({
    mutationFn: () =>
      updateGoogleSheetRow({
        data: {
          rowNumber: Number(updateRow),
          sheetName: activeSheet,
          values: columns.map((_, index) => updateValues[index] ?? ""),
        },
      }),
    onSuccess: async (result) => {
      toast.success(result.updatedRange ? `Row updated at ${result.updatedRange}` : "Row updated");
      await Promise.all([
        rowsQ.refetch(),
        qc.invalidateQueries({ queryKey: ["candidates-pipeline"] }),
      ]);
    },
    onError: (error) => toast.error(error.message),
  });

  const rowNumber = Number(updateRow);
  const canAppend =
    Boolean(status?.configured) &&
    columns.some((_, index) => (appendValues[index] ?? "").trim().length > 0);
  const canUpdate =
    Boolean(status?.configured) &&
    Number.isInteger(rowNumber) &&
    rowNumber >= 2 &&
    columns.some((_, index) => (updateValues[index] ?? "").trim().length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Google Sheets</h1>
          <p className="text-sm text-slate-500">
            Connect, preview, and write spreadsheet data. Authentication stays on the server; no API
            key is used.
          </p>
        </div>
        <Button
          className="bg-blue-900 hover:bg-blue-800"
          disabled={!status?.configured || test.isPending}
          onClick={() => test.mutate()}
        >
          {test.isPending ? "Testing..." : "Test connection"}
        </Button>
      </div>

      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Configuration</CardTitle>
        </CardHeader>
        <CardContent>
          {statusQ.isLoading ? (
            <div className="text-sm text-slate-500">Loading configuration...</div>
          ) : null}
          {statusQ.error ? (
            <div className="text-sm text-red-600">{(statusQ.error as Error).message}</div>
          ) : null}
          {status ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Connection</div>
                  <div
                    className={`mt-1 text-sm font-medium ${status.configured ? "text-emerald-700" : "text-amber-700"}`}
                  >
                    {status.configured ? "Configured" : "Setup required"}
                  </div>
                </div>
                <div className="rounded-md border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Spreadsheet ID</div>
                  <div
                    className="mt-1 truncate text-sm font-medium text-slate-900"
                    title={status.spreadsheetId ?? ""}
                  >
                    {status.spreadsheetId ?? "Not set"}
                  </div>
                </div>
                <div className="rounded-md border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">Active sheet</div>
                  <div
                    className="mt-1 truncate text-sm font-medium text-slate-900"
                    title={activeSheet}
                  >
                    {activeSheet}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {tabs.length || 1} tab(s) available
                  </div>
                </div>
              </div>

              <div className="max-w-sm space-y-2">
                <Label htmlFor="sheet-tab">Sheet tab</Label>
                <Select
                  value={activeSheet}
                  onValueChange={(value) => {
                    setSelectedSheet(value);
                    setAppendValues([]);
                    setUpdateValues([]);
                  }}
                  disabled={!tabs.length}
                >
                  <SelectTrigger id="sheet-tab">
                    <SelectValue placeholder="Select a sheet tab" />
                  </SelectTrigger>
                  <SelectContent>
                    {tabs.length ? (
                      tabs.map((tab) => (
                        <SelectItem key={`${tab.sheetId ?? tab.name}`} value={tab.name}>
                          {tab.name}
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value={status.sheetName}>{status.sheetName}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
                {tabsQ.error ? (
                  <p className="text-xs text-red-600">{(tabsQ.error as Error).message}</p>
                ) : null}
              </div>

              <div className="text-sm text-slate-600">
                Credentials:{" "}
                <span className="font-medium text-slate-900">
                  {status.credentialsSource.replace(/-/g, " ")}
                </span>
                {status.serviceAccountEmail ? (
                  <span className="block text-xs text-slate-500">
                    Service account: {status.serviceAccountEmail}
                  </span>
                ) : null}
              </div>

              {status.setupHint ? (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  {status.setupHint}
                </div>
              ) : null}

              {status.serviceAccountEmail ? (
                <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                  Share the spreadsheet with <strong>{status.serviceAccountEmail}</strong> as{" "}
                  <strong>Editor</strong>, and make sure the Sheets API is enabled in Google Cloud.
                </div>
              ) : null}

              {status.spreadsheetId ? (
                <a
                  className="inline-block text-sm text-blue-800 hover:underline"
                  href={`https://docs.google.com/spreadsheets/d/${status.spreadsheetId}/edit`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open spreadsheet
                </a>
              ) : null}

              {test.data ? (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                  <div className="font-medium">
                    Connected to {test.data.spreadsheetTitle ?? "spreadsheet"}
                  </div>
                  <div className="mt-1">
                    Available tabs: {test.data.availableSheets.join(", ") || "—"}
                  </div>
                  <div className="mt-1">
                    Headers: {test.data.headerRow.join(" | ") || "No header row found"}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="border-slate-200 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-base">Spreadsheet preview · {activeSheet}</CardTitle>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!status?.configured || allQ.isFetching}
              onClick={() => allQ.refetch()}
            >
              {allQ.isFetching ? "Checking..." : "Read all tabs"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!status?.configured || rowsQ.isFetching}
              onClick={() => rowsQ.refetch()}
            >
              {rowsQ.isFetching ? "Reading..." : "Read rows"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {allQ.error ? (
            <div className="text-sm text-red-600">{(allQ.error as Error).message}</div>
          ) : null}
          {allQ.data ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="text-sm font-medium text-slate-900">
                All tabs checked: {allQ.data.sheets.length}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {allQ.data.sheets.map((sheet) => (
                  <span
                    key={sheet.sheetName}
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${sheet.error ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}
                    title={sheet.error ?? sheet.headers.join(" | ")}
                  >
                    {sheet.sheetName}: {sheet.error ? "error" : `${sheet.rowCount} rows`}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {!rowsQ.data ? (
            <div className="text-sm text-slate-500">
              Click “Test connection” or “Read rows” to load spreadsheet data.
            </div>
          ) : null}
          {rowsQ.error ? (
            <div className="text-sm text-red-600">{(rowsQ.error as Error).message}</div>
          ) : null}
          {rowsQ.data && rowsQ.data.rows.length === 0 ? (
            <div className="text-sm text-slate-500">No data rows found.</div>
          ) : null}
          {rowsQ.data && rowsQ.data.rows.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Row</TableHead>
                    {columns.map((header, index) => (
                      <TableHead key={`${header}-${index}`}>{header}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rowsQ.data.rows.map((row) => (
                    <TableRow key={row.rowNumber}>
                      <TableCell className="font-medium text-slate-500">{row.rowNumber}</TableCell>
                      {columns.map((_, index) => (
                        <TableCell key={`${row.rowNumber}-${index}`}>
                          {row.values[index] ?? ""}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-slate-200 shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Append a row</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-slate-500">
              Columns come from the first row of the sheet. Read rows first to see real headers.
            </p>
            <ColumnFields
              idPrefix="append"
              columns={columns}
              values={appendValues}
              onChange={(index, value) =>
                setAppendValues((current) => setCell(current, index, value))
              }
            />
            <Button
              className="bg-blue-900 hover:bg-blue-800"
              disabled={!canAppend || append.isPending}
              onClick={() => append.mutate()}
            >
              {append.isPending ? "Appending..." : "Append row"}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Update a row</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sheet-row-number">Row number</Label>
              <Input
                id="sheet-row-number"
                type="number"
                min={2}
                value={updateRow}
                onChange={(event) => setUpdateRow(event.target.value)}
              />
            </div>
            <ColumnFields
              idPrefix="update"
              columns={columns}
              values={updateValues}
              onChange={(index, value) =>
                setUpdateValues((current) => setCell(current, index, value))
              }
            />
            <Button
              className="bg-blue-900 hover:bg-blue-800"
              disabled={!canUpdate || update.isPending}
              onClick={() => update.mutate()}
            >
              {update.isPending ? "Updating..." : "Update row"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
