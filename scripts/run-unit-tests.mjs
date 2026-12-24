import { execFileSync } from "node:child_process";
import path from "node:path";

const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

const TEST_FILES = [
  "src/lib/auth/__tests__/task017-password-recovery.test.ts",
  "src/lib/documents/__tests__/task007-008-auth-pdf.test.ts",
  "src/lib/documents/__tests__/task009.test.ts",
  "src/lib/documents/__tests__/task014-production-readiness.test.ts",
  "src/lib/search/__tests__/task010.test.ts",
  "src/lib/chat/__tests__/task011.test.ts",
  "src/lib/notes/__tests__/task012-notes-backend.test.ts",
  "src/lib/notes/__tests__/task012-notes-crud.test.ts",
  "src/lib/notes/__tests__/task012-notes-api.test.ts",
  "src/lib/notes/__tests__/task012-notes-ui.test.ts",
  "src/lib/notes/__tests__/task012-notes-embedding.test.ts",
  "src/lib/notes/__tests__/task013-workflows.test.ts",
];

for (const relativePath of TEST_FILES) {
  const fullPath = path.resolve(process.cwd(), relativePath);
  console.log(`\n=== Running ${relativePath} ===`);
  if (process.platform === "win32") {
    execFileSync("cmd.exe", ["/d", "/s", "/c", "pnpm", "exec", "jiti", fullPath], {
      stdio: "inherit",
      env: process.env,
    });
  } else {
    execFileSync(pnpmCmd, ["exec", "jiti", fullPath], {
      stdio: "inherit",
      env: process.env,
    });
  }
}

console.log(`\nCompleted ${TEST_FILES.length} test suites successfully.`);
