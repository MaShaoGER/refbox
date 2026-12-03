import { execFileSync } from "node:child_process";

const [image, commit, baseCommit] = process.argv.slice(2);
const commitPattern = /^[0-9a-f]{40}$/;
const imagePattern = /^ghcr\.io\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*@sha256:[0-9a-f]{64}$/;

if (!imagePattern.test(image) || !commitPattern.test(commit)) {
  throw new Error("Expected a GHCR digest reference and a full Git commit SHA");
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

function comparisonBase() {
  if (!commitPattern.test(baseCommit) || /^0+$/.test(baseCommit)) return null;

  try {
    execFileSync("git", ["merge-base", "--is-ancestor", baseCommit, commit], { stdio: "ignore" });
    return baseCommit;
  } catch (error) {
    if (error.status === 1 || error.status === 128) return null;
    throw error;
  }
}

const base = comparisonBase();
// A rename out of a DB or storage path still affects the original path.
const paths = base ? git("diff", "--name-only", "--no-renames", "-z", base, commit).split("\0") : [];
const revisions = base ? [`${base}..${commit}`] : ["-1", commit];
const trailers = git("log", "--format=%(trailers:key=RefBox-Migration,valueonly)", ...revisions)
  .trim().toLowerCase().split(/\s+/);

function dataImpact(scope, pathPattern) {
  if (trailers.includes(scope)) return "migration-declared";
  if (!base || paths.some((path) => pathPattern.test(path))) return "review-required";
  return "no-signal";
}

const manifest = {
  schemaVersion: 1,
  commit,
  commitMessage: git("log", "-1", "--format=%B", commit).trimEnd(),
  image,
  platform: "linux/amd64",
  dataChanges: {
    baseCommit: base,
    sqlite: dataImpact("sqlite", /^(src\/db\/|drizzle\/|drizzle\.config\.|src\/lib\/paths\.ts$|docker-compose\.yml$)/),
    storage: dataImpact("storage", /^(src\/lib\/storage\/|src\/lib\/(paths|crypto)\.ts$|docker-compose\.yml$)/),
  },
};

process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
