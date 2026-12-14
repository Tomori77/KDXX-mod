import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

globalThis.window = globalThis;
const root = path.resolve(process.cwd());
for (const f of ["data.js", "catalog.js", "engine.js"]) {
  const code = fs.readFileSync(path.join(root, "js", f), "utf8");
  (0, eval)(code);
}
const ED = globalThis.ED;

const outDir = path.join(root, ".selftest", "com.test.editor");
fs.rmSync(path.join(root, ".selftest"), { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, "items"), { recursive: true });
fs.mkdirSync(path.join(outDir, "icons", "runtime"), { recursive: true });
fs.mkdirSync(path.join(outDir, "icons", "release"), { recursive: true });
const iconSrcRoot = path.resolve("D:/1orca/KDXXmod/Shen-Yi-Pin/package/com.tomori77.shenyipin/icons");
fs.copyFileSync(path.join(iconSrcRoot, "runtime", "shenyipin-yinlu.png"), path.join(outDir, "icons", "runtime", "test-icon.png"));
fs.copyFileSync(path.join(iconSrcRoot, "release", "shenyipin-yinlu.png"), path.join(outDir, "icons", "release", "test-icon.png"));
const manifest = {
  id: "com.test.editor",
  name: "编辑器自测包",
  version: "0.0.1",
  modApiVersion: 1,
  enabled: true,
  compatibility: { contentEditions: ["full"] },
  dependencies: { "com.tomori77.shenyipin.core": ">=1.0.0 <2.0.0" },
  domains: { items: { schemaVersion: 10, path: "items" } },
};
fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
// 复制前置包（buffs）供跨包引用校验
fs.cpSync(
  path.resolve("D:/1orca/KDXXmod/Shen-Yi-Pin-Core/package/com.tomori77.shenyipin.core"),
  path.join(root, ".selftest", "com.tomori77.shenyipin.core"),
  { recursive: true }
);

let idSpell = 890001;
let idScripture = 190001;
let idPill = 390001;

function baseState(category, numericId) {
  const s = ED.createState();
  s.base = "test";
  s.meta.category = category;
  s.meta.numericId = numericId;
  s.meta.iconBasename = "test-icon";
  s.meta.name = "测试道具" + numericId;
  s.meta.description = "这是一段测试用风味描述。";
  s.meta.grade = "common";
  s.meta.element = "water";
  s.meta.tags = "test, 自测";
  s.meta.isPublished = true;
  s.meta.isObtainable = true;
  return s;
}

const samples = [];
function writeItem(fileObj, errors) {
  const item = fileObj.item;
  const p = path.join(outDir, "items", `${item.numericId}.json`);
  fs.writeFileSync(p, JSON.stringify(fileObj, null, 2));
  if (errors.length) {
    console.log(`  [engine errors] ${item.numericId}:`, errors.map((e) => e.message).join(" | "));
  }
  return { id: item.numericId, name: item.name, errors };
}

// 1) 功法模板
for (const tpl of ED.templates.scripture) {
  const id = idScripture++;
  const s = baseState("scripture", id);
  s.meta.name = "功法测试" + tpl.name.slice(0, 6);
  s.scripture.layerCount = 3;
  s.scripture.affixes.push({
    uid: ED.newUid(),
    rootId: ED.nextRootId(s, "layer"),
    templateId: tpl.id,
    params: ED.defaultParams(tpl),
    labelOverride: "",
    layerScope: "all",
    fromLayer: 1,
  });
  const built = ED.build(s);
  const issues = ED.validate(s, built, []);
  samples.push(writeItem(built.file, issues.filter((x) => x.level === "error")));
}
// 额外功法：全部词条合并
{
  const id = idScripture++;
  const s = baseState("scripture", id);
  s.meta.name = "功法全能测试";
  s.scripture.layerCount = 4;
  for (const tpl of ED.templates.scripture) {
    s.scripture.affixes.push({
      uid: ED.newUid(),
      rootId: ED.nextRootId(s, "layer"),
      templateId: tpl.id,
      params: ED.defaultParams(tpl),
      labelOverride: "",
      layerScope: tpl.id === "sc-passive-cap" ? "from" : "all",
      fromLayer: 2,
    });
  }
  const built = ED.build(s);
  const issues = ED.validate(s, built, []);
  samples.push(writeItem(built.file, issues.filter((x) => x.level === "error")));
}

// 2) 主动招式模板（每模板一个招式）
for (const tpl of ED.templates.active) {
  const id = idSpell++;
  const s = baseState("spell", id);
  s.spell = { sourceScriptureNumericId: 190001, unlockLayer: 2, rewardKind: "choice", triggerMode: "active", role: "offense" };
  s.active = { uid: "active", rootId: ED.nextRootId(s, "active"), cooldownSec: 5, labelOverride: "", requirements: ED.emptyReq(), executors: [] };
  s.active.executors.push({ uid: ED.newUid(), templateId: tpl.id, params: ED.defaultParams(tpl) });
  const built = ED.build(s);
  const issues = ED.validate(s, built, []);
  samples.push(writeItem(built.file, issues.filter((x) => x.level === "error")));
}
// 主动组合：多个执行器同根
{
  const id = idSpell++;
  const s = baseState("spell", id);
  s.meta.name = "主动组合测试";
  s.spell = { sourceScriptureNumericId: 190001, unlockLayer: 2, rewardKind: "choice", triggerMode: "active", role: "offense" };
  s.active = { uid: "active", rootId: ED.nextRootId(s, "active"), cooldownSec: 5, labelOverride: "", requirements: { ...ED.emptyReq(), thresholds: [{ buffId: "dew", comparator: "atLeast", count: 3 }] }, executors: [] };
  for (const tid of ["active-damage", "active-remove-self-buff", "active-buff-gain"]) {
    const tpl = ED.findTemplate(tid);
    s.active.executors.push({ uid: ED.newUid(), templateId: tid, params: ED.defaultParams(tpl) });
  }
  const built = ED.build(s);
  const issues = ED.validate(s, built, []);
  samples.push(writeItem(built.file, issues.filter((x) => x.level === "error")));
}

// 3) 周期模板（启用容器级 scaling 与条件门槛）
for (const tpl of ED.templates.periodic) {
  const id = idSpell++;
  const s = baseState("spell", id);
  s.spell = { sourceScriptureNumericId: 190001, unlockLayer: 2, rewardKind: "choice", triggerMode: "rotation", role: "support" };
  s.periodic.push({
    uid: ED.newUid(),
    rootId: ED.nextRootId(s, "pulse"),
    templateId: tpl.id,
    params: ED.defaultParams(tpl),
    intervalSec: 6,
    labelOverride: "",
    scaling: { ...ED.emptyScaling(), enabled: true, source: "adjacentItems", elements: ["fire"] },
    requirements: { ...ED.emptyReq(), thresholds: [{ buffId: "dew", comparator: "atMost", count: 19 }] },
  });
  const built = ED.build(s);
  const issues = ED.validate(s, built, []);
  samples.push(writeItem(built.file, issues.filter((x) => x.level === "error")));
}

// 4) 触发与被动模板（丹药类别）
for (const tpl of [...ED.templates.triggered, ...ED.templates.passive]) {
  const id = idPill++;
  const s = baseState("pill", id);
  const isTrig = ED.templates.triggered.some((t) => t.id === tpl.id);
  const entry = {
    uid: ED.newUid(),
    rootId: ED.nextRootId(s, isTrig ? "trig" : "pass"),
    templateId: tpl.id,
    params: ED.defaultParams(tpl),
    labelOverride: "",
  };
  if (isTrig) s.triggered.push(entry);
  else s.passive.push(entry);
  const built = ED.build(s);
  const issues = ED.validate(s, built, []);
  samples.push(writeItem(built.file, issues.filter((x) => x.level === "error")));
}

// 5) 自定义模板
{
  const id = idPill++;
  const s = baseState("pill", id);
  const tpl = ED.templates.custom[0];
  s.custom.push({ uid: ED.newUid(), rootId: ED.nextRootId(s, "custom"), templateId: "custom-root", params: ED.defaultParams(tpl) });
  const built = ED.build(s);
  const issues = ED.validate(s, built, []);
  samples.push(writeItem(built.file, issues.filter((x) => x.level === "error")));
}

console.log(`Generated ${samples.length} sample items; engine errors in ${samples.filter((x) => x.errors.length).length} items.`);

// 运行 SDK 校验
const validator = path.resolve("D:/steam/steamapps/common/Pocket Cultivation/ModSDK/bin/validate-mod.ps1");
const reportPath = path.join(root, ".selftest", "report.json");
let code = 0;
try {
  const out = execFileSync("pwsh", ["-NoLogo", "-NoProfile", "-File", validator, "-ModDirectory", path.join(root, ".selftest"), "-All", "-ReportPath", reportPath], { encoding: "utf8", timeout: 180000 });
  if (out) console.log(out.slice(0, 1500));
} catch (e) {
  code = e.status ?? 1;
  console.log("validator exit", code);
  console.log(((e.stdout || "") + (e.stderr || "")).slice(0, 3000));
}
if (fs.existsSync(reportPath)) {
  const rep = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  console.log("report keys", Object.keys(rep));
  console.log("validatorInvocation", JSON.stringify(rep.validatorInvocation || "n/a"));
  function collectIssues(o, outArr) {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) {
      for (const x of o) collectIssues(x, outArr);
      return;
    }
    if (o.code && (o.message || o.path)) outArr.push(o);
    for (const k of Object.keys(o)) collectIssues(o[k], outArr);
  }
  const issues = [];
  collectIssues(rep, issues);
  console.log("issues count", issues.length);
  for (const it of issues.slice(0, 40)) {
    console.log("-", it.code, it.numericId ?? "", it.path ?? "", String(it.message ?? JSON.stringify(it)).slice(0, 240));
  }
  const disc = rep.discovered || [];
  for (const d of disc) console.log("discovered", d.modId || d.id || "", "loaded=", d.loaded, "issues=", (d.issues || []).length, "runtime=", (d.runtimeIssues || []).length);
}
console.log("DONE code", code);
