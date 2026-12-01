// Local demo accounts used by the seed script and the concurrency check.
// [email, password, fullName, department, role]
export const DEMO_ACCOUNTS = [
  ["admin@simplesystem.local", "Admin@12345", "Super Admin", null, "admin"],
  ["member@simplesystem.local", "Member@12345", "Team Member", "Developer", "member"],
  ...Array.from({ length: 8 }, (_, i) => {
    const n = String(i + 3).padStart(2, "0");
    const departments = ["Developer", "Designer", "Backend", "HR"];
    return [
      `user${n}@simplesystem.local`,
      "User@12345",
      `Team Member ${n}`,
      departments[i % departments.length],
      "member",
    ];
  }),
];
