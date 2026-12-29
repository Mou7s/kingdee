import fs from "node:fs";
import path from "node:path";
import { K3CloudWebAPI, connectK3Db } from "../../lib/k3/index.js";

const apply = process.argv.includes("--apply");

const CATEGORY = {
  FNumber: "MO_PKG_SPLIT",
  FName: "封装拆单标准",
  FDescription: "生产订单智能拆单配置：编码=封装，名称=封装=标准整批(K)，备注=标准整批(K)/尾数合并红线(%)",
  FTopClassId: { FName: "基础管理" },
};

// 17 条实测封装标准批（2026-10 ~ 2026-12 近万条拆单数据众数，默认全局 30% 尾数合并红线）
const ENTRIES = [
  { num: "TO-252", qty: "13.44", rate: "30" },
  { num: "SOD-123", qty: "102.4", rate: "30" },
  { num: "SOD-323", qty: "90.72", rate: "30" },
  { num: "SOT-23(27R)", qty: "129.6", rate: "30" },
  { num: "SOT-23(6R)", qty: "92.16", rate: "30" },
  { num: "PDFN3X3", qty: "22.4", rate: "30" },
  { num: "PDFN3.3*3.3-8", qty: "22.4", rate: "30" },
  { num: "PDFN5X6", qty: "19.2", rate: "30" },
  { num: "PDFN5*6-8L", qty: "19.2", rate: "30" },
  { num: "PDFN5*6-8", qty: "19.2", rate: "30" },
  { num: "SOD-523", qty: "153.6", rate: "30" },
  { num: "LL-34", qty: "205.32", rate: "30" },
  { num: "LL-41", qty: "40.32", rate: "30" },
  { num: "SOT23-6L", qty: "96", rate: "30" },
  { num: "SOT23-3L", qty: "96", rate: "30" },
  { num: "TOLL", qty: "4.8", rate: "30" },
  { num: "DFN1006-2L", qty: "204.96", rate: "30" },
];

async function main() {
  const api = new K3CloudWebAPI();
  await api.login();

  const existingCat = await api.executeBillQuery(
    "BOS_ASSISTANTDATA",
    "FID,FNumber,FName",
    `FNumber='${CATEGORY.FNumber}'`,
    5
  );
  let catId = existingCat[0]?.[0] ?? null;

  const existingEntries = catId
    ? await api.executeBillQuery(
        "BOS_ASSISTANTDATA_DETAIL",
        "FEntryID,FNumber,FDataValue,FDescription,FDocumentStatus,FForbidStatus",
        `FId.FNumber='${CATEGORY.FNumber}'`,
        100
      )
    : [];
  const existingMap = new Map(existingEntries.map((r) => [r[1], r]));

  console.log(`=== MODE: ${apply ? "APPLY" : "DRY-RUN"} ===`);
  console.log("Category MO_PKG_SPLIT exists:", Boolean(catId), catId ?? "(will create)");
  console.log("Existing detail entries:", existingEntries.length);

  if (!apply) {
    for (const e of ENTRIES) {
      const targetVal = `${e.num}=${e.qty}`;
      const targetDesc = `${e.qty}/${e.rate}`;
      const cur = existingMap.get(e.num);
      if (!cur) {
        console.log(`  [CREATE] ${e.num} => FDataValue="${targetVal}", FDescription="${targetDesc}"`);
      } else if (cur[2] !== targetVal || cur[3] !== targetDesc) {
        console.log(`  [UPDATE] ${e.num} (${cur[0]}): "${cur[2]}"/"${cur[3]}" -> "${targetVal}"/"${targetDesc}"`);
      } else {
        console.log(`  [SKIP]   ${e.num} already aligned`);
      }
    }
    console.log("\n>>> DRY-RUN 结束，未写入。加 --apply 执行。 <<<");
    return;
  }

  // 1. Create category if missing
  if (!catId) {
    const saveCat = await api.post("DynamicFormService.Save", {
      formid: "BOS_ASSISTANTDATA",
      data: {
        Model: {
          FNumber: CATEGORY.FNumber,
          FName: CATEGORY.FName,
          FDescription: CATEGORY.FDescription,
          FTopClassId: CATEGORY.FTopClassId,
        },
      },
    });
    const rs = saveCat?.Result?.ResponseStatus;
    if (!rs?.IsSuccess) {
      throw new Error("Create BOS_ASSISTANTDATA failed: " + JSON.stringify(rs?.Errors));
    }
    catId = saveCat?.Result?.Id;
    console.log("Created category MO_PKG_SPLIT, FID =", catId);
  }

  // 2. Create or update each detail entry
  const actions = [];
  for (const e of ENTRIES) {
    const targetVal = `${e.num}=${e.qty}`;
    const targetDesc = `${e.qty}/${e.rate}`;
    const cur = existingMap.get(e.num);

    if (cur) {
      const [entryId, , curVal, curDesc, curStatus] = cur;
      if (curVal === targetVal && curDesc === targetDesc && curStatus === "C") {
        actions.push({ num: e.num, action: "skip", entryId });
        continue;
      }
      if (curStatus === "C") {
        const un = await api.unAuditBill("BOS_ASSISTANTDATA_DETAIL", [String(entryId)]);
        if (!un?.Result?.ResponseStatus?.IsSuccess) {
          throw new Error(`UnAudit ${e.num} failed: ` + JSON.stringify(un?.Result?.ResponseStatus?.Errors));
        }
      }
      const saveUpd = await api.post("DynamicFormService.Save", {
        formid: "BOS_ASSISTANTDATA_DETAIL",
        data: {
          NeedUpDateFields: ["FDataValue", "FDescription"],
          Model: {
            FEntryID: String(entryId),
            FDataValue: targetVal,
            FDescription: targetDesc,
          },
        },
      });
      if (!saveUpd?.Result?.ResponseStatus?.IsSuccess) {
        throw new Error(`Update ${e.num} failed: ` + JSON.stringify(saveUpd?.Result?.ResponseStatus?.Errors));
      }
      const sub = await api.submitBill("BOS_ASSISTANTDATA_DETAIL", [String(entryId)]);
      if (!sub?.Result?.ResponseStatus?.IsSuccess) {
        throw new Error(`Submit ${e.num} failed: ` + JSON.stringify(sub?.Result?.ResponseStatus?.Errors));
      }
      const aud = await api.auditBill("BOS_ASSISTANTDATA_DETAIL", [String(entryId)]);
      if (!aud?.Result?.ResponseStatus?.IsSuccess) {
        throw new Error(`Audit ${e.num} failed: ` + JSON.stringify(aud?.Result?.ResponseStatus?.Errors));
      }
      actions.push({ num: e.num, action: "updated", entryId, targetVal, targetDesc });
      console.log(`[UPDATED] ${e.num} (${entryId}): ${targetVal} | ${targetDesc} [C/A]`);
      continue;
    }

    const saveDet = await api.post("DynamicFormService.Save", {
      formid: "BOS_ASSISTANTDATA_DETAIL",
      data: {
        Model: {
          FId: { FNumber: CATEGORY.FNumber },
          FNumber: e.num,
          FDataValue: targetVal,
          FDescription: targetDesc,
        },
      },
    });
    const rs = saveDet?.Result?.ResponseStatus;
    if (!rs?.IsSuccess) {
      throw new Error(`Save detail ${e.num} failed: ` + JSON.stringify(rs?.Errors));
    }
    const entryId = saveDet?.Result?.Id;
    const sub = await api.submitBill("BOS_ASSISTANTDATA_DETAIL", [String(entryId)]);
    if (!sub?.Result?.ResponseStatus?.IsSuccess) {
      throw new Error(`Submit detail ${e.num} failed: ` + JSON.stringify(sub?.Result?.ResponseStatus?.Errors));
    }
    const aud = await api.auditBill("BOS_ASSISTANTDATA_DETAIL", [String(entryId)]);
    if (!aud?.Result?.ResponseStatus?.IsSuccess) {
      throw new Error(`Audit detail ${e.num} failed: ` + JSON.stringify(aud?.Result?.ResponseStatus?.Errors));
    }
    actions.push({ num: e.num, action: "created", entryId, targetVal, targetDesc });
    console.log(`[CREATED] ${e.num} (${entryId}): ${targetVal} | ${targetDesc} [C/A]`);
  }

  // 3. Independent re-login WebAPI + SQL double-channel recheck
  console.log("\n=== Independent Re-Login & SQL Recheck ===");
  const api2 = new K3CloudWebAPI();
  await api2.login();
  const webapiRecheck = await api2.executeBillQuery(
    "BOS_ASSISTANTDATA_DETAIL",
    "FEntryID,FNumber,FDataValue,FDescription,FDocumentStatus,FForbidStatus",
    `FId.FNumber='${CATEGORY.FNumber}'`,
    100
  );
  console.log("WebAPI recheck count:", webapiRecheck.length);

  const pool = await connectK3Db();
  let sqlRecheck = [];
  try {
    const r = await pool.request().query(`
      SELECT e.FENTRYID, e.FNUMBER, l.FDATAVALUE, l.FDESCRIPTION, e.FDOCUMENTSTATUS, e.FFORBIDSTATUS
      FROM T_BAS_ASSISTANTDATA a
      JOIN T_BAS_ASSISTANTDATAENTRY e ON a.FID = e.FID
      JOIN T_BAS_ASSISTANTDATAENTRY_L l ON e.FENTRYID = l.FENTRYID AND l.FLOCALEID = 2052
      WHERE a.FNUMBER = '${CATEGORY.FNumber}'
      ORDER BY e.FNUMBER
    `);
    sqlRecheck = r.recordset;
    console.log("SQL recheck count:", sqlRecheck.length);
    console.table(sqlRecheck);
  } finally {
    await pool.close();
  }

  const outPath = path.resolve("output/mo-pkg-split-assistant-20261227.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify({ executedAt: new Date().toISOString(), catId, actions, webapiRecheck, sqlRecheck }, null, 2),
    "utf8"
  );
  console.log(`\nSaved evidence to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
