#!/usr/bin/env node
"use strict";
/*
 * miraat-action — runs the Miraat suite on a repo, builds an Arabic/RTL report,
 * posts/updates a PR comment + a job summary, and (optionally) gates the merge.
 * Zero dependencies: Node 20 built-ins only.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");

const inp = (n, d) => {
  const v = process.env["INPUT_" + n.toUpperCase().replace(/-/g, "_")];
  return v == null || v === "" ? d : v;
};

const tools = inp("tools", "miraat,kashida,lahja,daleel,mizan")
  .split(",").map(s => s.trim()).filter(Boolean);
const paths = inp("paths", ".").trim();
const failOn = inp("fail-on", "error").toLowerCase();   // error | any | off
const doComment = String(inp("comment", "true")) === "true";
const token = inp("token", process.env.GITHUB_TOKEN || "");
const licenseKey = inp("license-key", "");
const MARK = "<!-- miraat-action -->";
const MAX = 2500; // per-tool output shown in the collapsible

function clean(s) {
  return s
    .replace(/\x1b\[[0-9;]*m/g, "")                                  // strip ANSI colour
    .split("\n").filter(l => !/^\s*npm (notice|warn)/i.test(l)).join("\n")
    .trim();
}
// The Miraat tools exit 0 even when they find issues — so read the count from
// their summary line (e.g. "5 to review", "2 untranslated", "3 DGA gaps", "0 type").
function countIssues(out) {
  const re = /(\d+)\s+(?:to review|auto-fixable|untranslated|un-localized|DGA gaps?|issues?|errors?|problems?|warnings?|violations?|flags?|\btype\b)/gi;
  let total = 0, found = false, m;
  while ((m = re.exec(out))) { total += parseInt(m[1], 10); found = true; }
  if (!found && /\bclean\b|nothing that would break|no issues|^\s*✓/im.test(out)) return 0;
  return found ? total : null;
}
function runTool(tool) {
  const spec = `github:Otto-OttoSpace/${tool}`;
  const args = ["-y", spec, ...paths.split(/\s+/).filter(Boolean)];
  const r = spawnSync("npx", args, {
    encoding: "utf8",
    timeout: 1000 * 60 * 5,
    maxBuffer: 1024 * 1024 * 20,
    env: Object.assign({}, process.env, licenseKey ? { MIRAAT_LICENSE: licenseKey } : {}),
  });
  if (r.error) return { tool, state: "error", code: 1, out: clean(String(r.error.message || r.error)), count: null };
  const out = clean((r.stdout || "") + "\n" + (r.stderr || ""));
  const code = r.status == null ? 0 : r.status;
  const count = countIssues(out);
  let state;
  if (count === null) state = code === 0 ? "clean" : "issues";
  else state = count > 0 ? "issues" : "clean";
  return { tool, state, code, out, count };
}

function icon(s) { return s === "clean" ? "✅" : s === "issues" ? "⚠️" : "🚫"; }
function label(r) {
  if (r.state === "clean") return "clean";
  if (r.state === "error") return "could not run";
  return r.count != null ? `${r.count} issue${r.count === 1 ? "" : "s"}` : "issues found";
}

function buildReport(results) {
  const anyIssues = results.some(r => r.state === "issues");
  const anyError = results.some(r => r.state === "error");
  const head = anyIssues
    ? "### 🪞 Miraat — Arabic & RTL audit found issues"
    : "### 🪞 Miraat — Arabic & RTL audit passed ✅";
  let md = head + "\n\n| Tool | Result |\n|---|---|\n";
  for (const r of results) md += `| \`${r.tool}\` | ${icon(r.state)} ${label(r)} |\n`;
  md += "\n";
  for (const r of results) {
    if (r.state === "clean") continue;
    const body = (r.out || "(no output)").slice(0, MAX) + (r.out && r.out.length > MAX ? "\n… (truncated)" : "");
    md += `<details><summary>${icon(r.state)} <code>${r.tool}</code> — ${label(r)}</summary>\n\n\`\`\`\n${body}\n\`\`\`\n</details>\n\n`;
  }
  md += "---\n";
  md += licenseKey
    ? "_Miraat Pro · DGA rule pack active._ "
    : "_🔒 Miraat Pro adds the private **DGA compliance** rule pack + priority support — [ottospace.co](https://ottospace.co)._ ";
  md += "Powered by the [Miraat suite](https://github.com/Otto-OttoSpace) — Arabic/RTL correctness for developers.";
  return { md, anyIssues, anyError };
}

async function upsertComment(body) {
  if (!doComment || !token) return;
  let ev = {};
  try { ev = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")); } catch (e) { return; }
  const prNum = ev.pull_request && ev.pull_request.number;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!prNum || !repo) return;
  const api = "https://api.github.com";
  const h = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "content-type": "application/json",
    "user-agent": "miraat-action",
  };
  const payload = JSON.stringify({ body: body + "\n" + MARK });
  try {
    const list = await fetch(`${api}/repos/${repo}/issues/${prNum}/comments?per_page=100`, { headers: h }).then(r => r.json());
    const existing = Array.isArray(list) ? list.find(c => c.body && c.body.includes(MARK)) : null;
    if (existing) await fetch(`${api}/repos/${repo}/issues/comments/${existing.id}`, { method: "PATCH", headers: h, body: payload });
    else await fetch(`${api}/repos/${repo}/issues/${prNum}/comments`, { method: "POST", headers: h, body: payload });
  } catch (e) { console.log("miraat-action: could not post PR comment:", e.message); }
}

(async () => {
  console.log(`Miraat — auditing "${paths}" with: ${tools.join(", ")}`);
  const results = tools.map(runTool);
  const { md, anyIssues, anyError } = buildReport(results);
  console.log("\n" + md.replace(/<\/?details>|<summary>|<\/summary>/g, ""));
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n"); } catch (e) {}
  }
  await upsertComment(md);
  if (anyError) console.log("::warning::One or more Miraat tools could not run (see report).");
  const gate = failOn !== "off" && failOn !== "warn";
  if (gate && anyIssues) {
    console.log(`::error::Arabic/RTL issues found (fail-on: ${failOn}). Fix them or set fail-on: off.`);
    process.exit(1);
  }
  process.exit(0);
})();
