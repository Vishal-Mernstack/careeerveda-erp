import { describe,it,expect } from "vitest";
import { parseMockSheet,uniqueMockRecords } from "./mock-sheet";
describe("mock interview ingestion",()=>{
  it("detects headers after titles and preserves physical row numbers",()=>{
    const result=parseMockSheet("Sheet2",[["December report"],[],["Student Name","Mock Score","Mock Status"],["Asha","8","Passed"],["Mock Status","Student Name","Mock Score"],["Pending","Ravi",""]]);
    expect(result.headerCount).toBe(2);
    expect(result.records.map(r=>[r.name,r.score,r.rowNumber])).toEqual([["Asha","8",4],["Ravi","",6]]);
  });
  it("does not interpret unrelated application tabs as mock interviews",()=>{
    expect(parseMockSheet("Applications",[["Candidate Name","Interview Date","Status"],["Asha","1 Dec","Done"]]).records).toEqual([]);
  });
  it("deduplicates identical identified interviews but retains unidentified attempts and conflicts",()=>{
    const records=parseMockSheet("Mock Interviews",[["Name","Interview ID","Score","Status"],["Asha","M1","8","Passed"],["Asha","M1","8","Passed"],["Asha","M1","9","Passed"],["Ravi","","7","Passed"],["Ravi","","7","Passed"]]).records;
    expect(uniqueMockRecords(records)).toHaveLength(4);
  });
});
