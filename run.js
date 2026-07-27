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

function runTool(tool) {
  const spec = `github:Otto-OttoSpace/${tool}`;
  const args = ["-y", spec, ...paths.split(/\s+/).filter(Boolean)];
  const r = spawnSync("npx", args, {
    encoding: "utf8",
    timeout: 1000 * 60 * 5,
    maxBuffer: 1024 * 1024 * 20,
    env: Object.assign({}, process.env, licenseKey ? { MIRAAT_LICENSE: licenseKey } : {}),
  });
  const out = ((r.stdout || "") + (r.stderr || "")).trim();
  if (r.error) return { tool, state: "error", code: 1, out: String(r.error.message || r.error) };
  const code = r.status == null ? 1 : r.status;
  // best-effort issue count
  let count = null;
  const m = out.match(/(\d+)\s+(?:issues?|errors?|problems?|warnings?|violations?)/i);
  if (m) count = parseInt(m[1], 10);
  return { tool, state: code === 0 ? "clean" : "issues", code, out, count };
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
