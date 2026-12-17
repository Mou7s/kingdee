#!/usr/bin/env bun
/**
 * 总账余额表（T_GL_BALANCE）缺失余额行补算 / 修复工具
 *
 * 背景：数据库底层恢复、余额表重建或异常中断后，个别期间的余额行可能整体或按维度缺失。
 * 科目余额表按“区间内余额行发生额累计 + 起始期间期初”计算期末，缺失行会导致
 * 余额表与明细账（凭证）不一致，常见症状是某供应商/维度出现“幽灵余额”。
 *
 * 本工具默认只读：
 *   1) 按凭证推导指定期间应存在但缺失的余额行（账户级 + 维度级，含综合本位币与原币行）；
 *   2) 校验前后期衔接（上期期末 + 本期发生 = 下期期初）；
 *   3) 输出补行预案 JSON 到 output/。
 * 只有显式 --apply 才会在单事务内插入缺失行；执行前须核对预案并取得明确授权。
 *
 * 用法：
 *   bun scripts/tools/rebuild_gl_missing_balance_rows.js --period 202511
 *   bun scripts/tools/rebuild_gl_missing_balance_rows.js --period 202511 --account 2241.02
 *   bun scripts/tools/rebuild_gl_missing_balance_rows.js --period 202511 --skip-chain-issues --apply
 *
 * `--skip-chain-issues`：跳过无法由凭证推导的键（前后期衔接异常），其余照常补行；
 * 被跳过的键会写入预案 JSON 的 skipped 字段，须另行用恢复前余额数据核对。
 */
import fs from "node:fs";
import { connectK3Db } from "../../lib/k3/index.js";

const args = process.argv.slice(2);
const getArg = (name, def = null) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return def;
  if (hit.includes("=")) return hit.split("=").slice(1).join("=");
  const idx = args.indexOf(hit);
  return args[idx + 1] ?? def;
};

const periodRaw = getArg("period", "");
if (!/^\d{6}$/.test(periodRaw)) {
  console.error("用法: bun scripts/tools/rebuild_gl_missing_balance_rows.js --period YYYYMM [--apply]");
  process.exit(2);
}
const PERIOD = Number(periodRaw);
const Y = Math.floor(PERIOD / 100);
const P = PERIOD % 100;
const BOOK = Number(getArg("book", "100087"));
const ACCOUNT_NO = getArg("account", "");
const APPLY = args.includes("--apply");
const SKIP_CHAIN = args.includes("--skip-chain-issues");

const round6 = (v) => Math.round(Number(v) * 1e6) / 1e6;
const shift = (yyyymm, delta) => {
  const y = Math.floor(yyyymm / 100);
  let m = (yyyymm % 100) + delta;
  let yy = y;
  while (m <= 0) { m += 12; yy -= 1; }
  while (m > 12) { m -= 12; yy += 1; }
  return yy * 100 + m;
};
const PREV = shift(PERIOD, -1);
const NEXT = shift(PERIOD, 1);

const db = await connectK3Db();

const prevRow = async (acct, detail, cur) => {
  const r = await db.query(`SELECT TOP 1 FBEGINBALANCE, FDEBIT, FCREDIT, FYTDDEBIT, FYTDCREDIT, FENDBALANCE, FENDBALANCEFOR FROM T_GL_BALANCE WHERE FACCOUNTBOOKID=${BOOK} AND FACCOUNTID=${acct} AND FDETAILID=${detail} AND FCURRENCYID=${cur} AND FYEARPERIOD=${PREV}`);
  return r.recordset[0] ?? null;
};
const nextRow = async (acct, detail, cur) => {
  const r = await db.query(`SELECT TOP 1 FBEGINBALANCE, FDEBIT, FCREDIT, FYTDDEBIT, FYTDCREDIT, FENDBALANCE FROM T_GL_BALANCE WHERE FACCOUNTBOOKID=${BOOK} AND FACCOUNTID=${acct} AND FDETAILID=${detail} AND FCURRENCYID=${cur} AND FYEARPERIOD=${NEXT}`);
  return r.recordset[0] ?? null;
};

// 本期凭证：账户级 + 维度级、按币别的原币/本位币发生额
const vAgg = await db.query(`
SELECT v.FACCOUNTID, v.FDETAILID, v.FCURRENCYID,
       SUM(v.DBFOR) AS DBFOR, SUM(v.CRFOR) AS CRFOR, SUM(v.DBAMT) AS DBAMT, SUM(v.CRAMT) AS CRAMT
FROM (
  SELECT e.FACCOUNTID, e.FDETAILID, e.FCURRENCYID,
         e.FDEBIT AS DBFOR, e.FCREDIT AS CRFOR,
         CASE WHEN e.FDEBIT <> 0 THEN e.FAMOUNT ELSE 0 END AS DBAMT,
         CASE WHEN e.FCREDIT <> 0 THEN e.FAMOUNT ELSE 0 END AS CRAMT
  FROM T_GL_VOUCHERENTRY e
  JOIN T_GL_VOUCHER v ON v.FVOUCHERID=e.FVOUCHERID
  WHERE v.FYEAR=${Y} AND v.FPERIOD=${P}
) v
GROUP BY v.FACCOUNTID, v.FDETAILID, v.FCURRENCYID`);
const vRows = vAgg.recordset;

// 需要的行：凭证出现的 (账户,维度,原币) + 综合本位币行；另加账户级(维度0)行
const need = new Map();
const addNeed = (acct, detail, cur) => need.set(`${acct}|${detail}|${cur}`, { acct, detail, cur });
for (const r of vRows) {
  addNeed(r.FACCOUNTID, r.FDETAILID, r.FCURRENCYID);
  addNeed(r.FACCOUNTID, r.FDETAILID, 0);
}
const acctSet = new Set(vRows.map((r) => r.FACCOUNTID));
for (const acct of acctSet) {
  const adj = await db.query(`SELECT DISTINCT FCURRENCYID FROM T_GL_BALANCE WHERE FACCOUNTBOOKID=${BOOK} AND FACCOUNTID=${acct} AND FDETAILID=0 AND FYEARPERIOD IN (${PREV},${NEXT})`);
  const curs = new Set(adj.recordset.map((r) => r.FCURRENCYID));
  if (!curs.size) curs.add(0), curs.add(1);
  for (const c of curs) addNeed(acct, 0, c);
}

// 结转行：上期有余额或下期有期初，本期也应有一行（即使本期无发生额）
const carryKeys = await db.query(`
  SELECT FACCOUNTID, FDETAILID, FCURRENCYID FROM T_GL_BALANCE
  WHERE FACCOUNTBOOKID=${BOOK} AND FYEARPERIOD=${PREV} AND ABS(FENDBALANCE)>0.005
  UNION
  SELECT FACCOUNTID, FDETAILID, FCURRENCYID FROM T_GL_BALANCE
  WHERE FACCOUNTBOOKID=${BOOK} AND FYEARPERIOD=${NEXT} AND ABS(FBEGINBALANCE)>0.005`);
for (const r of carryKeys.recordset) {
  addNeed(r.FACCOUNTID, r.FDETAILID, r.FCURRENCYID);
  addNeed(r.FACCOUNTID, r.FDETAILID, 0);
}

const existing = await db.query(`SELECT FACCOUNTID, FDETAILID, FCURRENCYID FROM T_GL_BALANCE WHERE FACCOUNTBOOKID=${BOOK} AND FYEARPERIOD=${PERIOD}`);
const have = new Set(existing.recordset.map((r) => `${r.FACCOUNTID}|${r.FDETAILID}|${r.FCURRENCYID}`));

const flows = new Map();
for (const r of vRows) {
  flows.set(`${r.FACCOUNTID}|${r.FDETAILID}|${r.FCURRENCYID}`, r);
}

const plan = [];
const issues = [];
for (const { acct, detail, cur } of need.values()) {
  const key = `${acct}|${detail}|${cur}`;
  if (have.has(key)) continue;
  // 账户级行：若上期/下期都没有账户级行且本期没有维度0凭证，视为该科目本期无账户级数据，跳过
  if (detail === 0) {
    const p0 = await prevRow(acct, 0, cur);
    const n0 = await nextRow(acct, 0, cur);
    if (!p0 && !n0) continue;
  }
  const f = flows.get(key);
  let dbFor = 0, crFor = 0, dbAmt = 0, crAmt = 0;
  if (detail === 0) {
    // 账户级：汇总该科目本期全部凭证
    for (const r of vRows) {
      if (r.FACCOUNTID !== acct) continue;
      if (cur === 0) { dbAmt += Number(r.DBAMT); crAmt += Number(r.CRAMT); dbFor += Number(r.DBAMT); crFor += Number(r.CRAMT); }
      else {
        if (r.FCURRENCYID !== cur) continue;
        dbFor += Number(r.DBFOR); crFor += Number(r.CRFOR); dbAmt += Number(r.DBAMT); crAmt += Number(r.CRAMT);
      }
    }
  } else if (cur === 0) {
    // 维度级综合本位币行：汇总该维度的本位币发生额
    for (const r of vRows) {
      if (r.FACCOUNTID !== acct || r.FDETAILID !== detail) continue;
      dbAmt += Number(r.DBAMT); crAmt += Number(r.CRAMT); dbFor += Number(r.DBAMT); crFor += Number(r.CRAMT);
    }
  } else if (f) {
    dbFor = Number(f.DBFOR); crFor = Number(f.CRFOR); dbAmt = Number(f.DBAMT); crAmt = Number(f.CRAMT);
  }
  // 无凭证发生额的结转行：借/贷保持 0，按上期期末结转

  const prev = await prevRow(acct, detail, cur);
  const next = await nextRow(acct, detail, cur);
  const beginFor = prev ? Number(prev.FENDBALANCEFOR ?? 0) : 0;
  const begin = prev ? Number(prev.FENDBALANCE ?? 0) : 0;
  const endFor = beginFor + dbFor - crFor;
  const end = begin + dbAmt - crAmt;

  let ytdDb, ytdCr, ytdDbFor, ytdCrFor;
  if (next) {
    ytdDb = Number(next.FYTDDEBIT) - Number(next.FDEBIT);
    ytdCr = Number(next.FYTDCREDIT) - Number(next.FCREDIT);
    ytdDbFor = Number(next.FYTDDEBITFOR ?? next.FYTDDEBIT) - Number(next.FDEBITFOR ?? next.FDEBIT);
    ytdCrFor = Number(next.FYTDCREDITFOR ?? next.FYTDCREDIT) - Number(next.FCREDITFOR ?? next.FCREDIT);
  } else if (prev) {
    ytdDb = Number(prev.FYTDDEBIT) + dbAmt;
    ytdCr = Number(prev.FYTDCREDIT) + crAmt;
    ytdDbFor = Number(prev.FYTDDEBITFOR ?? prev.FYTDDEBIT) + dbFor;
    ytdCrFor = Number(prev.FYTDCREDITFOR ?? prev.FYTDCREDIT) + crFor;
  } else {
    ytdDb = dbAmt; ytdCr = crAmt; ytdDbFor = dbFor; ytdCrFor = crFor;
  }

  const chainOk = next ? Math.abs(Number(next.FBEGINBALANCE) - end) < 0.005 : null;
  if (chainOk === false) issues.push({ key, calcEnd: end, nextBegin: Number(next.FBEGINBALANCE) });

  plan.push({
    FACCOUNTBOOKID: BOOK, FYEAR: Y, FPERIOD: P, FACCOUNTID: acct, FDETAILID: detail, FCURRENCYID: cur,
    FBEGINBALANCEFOR: round6(beginFor), FBEGINBALANCE: round6(begin),
    FDEBITFOR: round6(dbFor), FDEBIT: round6(dbAmt), FCREDITFOR: round6(crFor), FCREDIT: round6(crAmt),
    FYTDDEBITFOR: round6(ytdDbFor), FYTDDEBIT: round6(ytdDb), FYTDCREDITFOR: round6(ytdCrFor), FYTDCREDIT: round6(ytdCr),
    FENDBALANCEFOR: round6(endFor), FENDBALANCE: round6(end), FADJUSTPERIOD: 0, FYEARPERIOD: PERIOD,
    _chainOk: chainOk,
  });
}

let scopePlan = plan;
if (ACCOUNT_NO) {
  const acc = await db.query(`SELECT FACCTID FROM T_BD_ACCOUNT WHERE FNUMBER='${ACCOUNT_NO.replace(/'/g, "''")}'`);
  if (!acc.recordset.length) {
    console.error(`未找到科目 ${ACCOUNT_NO}`);
    process.exit(2);
  }
  const ids = new Set(acc.recordset.map((r) => r.FACCTID));
  scopePlan = plan.filter((r) => ids.has(r.FACCOUNTID));
  for (let i = issues.length - 1; i >= 0; i--) {
    const acct = Number(issues[i].key.split("|")[0]);
    if (!ids.has(acct)) issues.splice(i, 1);
  }
}

let skippedRows = [];
if (SKIP_CHAIN && issues.length) {
  const bad = new Set(issues.map((i) => i.key));
  skippedRows = scopePlan.filter((r) => bad.has(`${r.FACCOUNTID}|${r.FDETAILID}|${r.FCURRENCYID}`));
  scopePlan = scopePlan.filter((r) => !bad.has(`${r.FACCOUNTID}|${r.FDETAILID}|${r.FCURRENCYID}`));
  issues.length = 0;
}

const acctName = async (id) => {
  const r = await db.query(`SELECT a.FNUMBER, l.FNAME FROM T_BD_ACCOUNT a LEFT JOIN T_BD_ACCOUNT_L l ON l.FACCTID=a.FACCTID AND l.FLOCALEID=2052 WHERE a.FACCTID=${id}`);
  return r.recordset[0] ?? {};
};
console.log(`期间 ${PERIOD}（上期 ${PREV} / 下期 ${NEXT}），账簿 ${BOOK}${ACCOUNT_NO ? `，科目 ${ACCOUNT_NO}` : ""}`);
console.log(`应补行数: ${scopePlan.length}  账户级: ${scopePlan.filter((r) => r.FDETAILID === 0).length}  维度级: ${scopePlan.filter((r) => r.FDETAILID !== 0).length}`);
console.log(`借方(本位币)合计: ${scopePlan.reduce((s, r) => s + r.FDEBIT, 0).toFixed(2)}  贷方(本位币)合计: ${scopePlan.reduce((s, r) => s + r.FCREDIT, 0).toFixed(2)}`);
console.log(`前后期衔接异常: ${issues.length}${skippedRows.length ? `（已跳过衔接异常行: ${skippedRows.length}）` : ""}`);
for (const [acct, rows] of [...scopePlan.reduce((m, r) => m.set(r.FACCOUNTID, [...(m.get(r.FACCOUNTID) ?? []), r]), new Map())]) {
  const info = await acctName(acct);
  console.log(`  ${info.FNUMBER ?? acct} ${info.FNAME ?? ""}: ${rows.length} 行，借 ${rows.reduce((s, r) => s + r.FDEBIT, 0).toFixed(2)} / 贷 ${rows.reduce((s, r) => s + r.FCREDIT, 0).toFixed(2)}`);
}

fs.mkdirSync("output", { recursive: true });
const scopeTag = ACCOUNT_NO ? `-${ACCOUNT_NO.replace(/[^\w.-]/g, "_")}` : "";
const outPath = `output/gl-missing-balance-${PERIOD}${scopeTag}-plan.json`;
fs.writeFileSync(outPath, JSON.stringify({ period: PERIOD, book: BOOK, account: ACCOUNT_NO || null, generatedAt: new Date().toISOString(), apply: APPLY, issues, skipped: skippedRows, rows: scopePlan }, null, 2));
console.log(`\n预案已写出: ${outPath}`);

if (!APPLY) {
  console.log("只读模式结束。确认预案并取得授权后再加 --apply 执行写入。");
  await db.close();
  process.exit(0);
}

if (issues.length) {
  console.error("存在前后期衔接异常，停止写入。请先核对预案。");
  await db.close();
  process.exit(1);
}

const tx = db.transaction();
await tx.begin();
try {
  const req = tx.request();
  const values = scopePlan.map((r) =>
    `(${r.FACCOUNTBOOKID},${r.FYEAR},${r.FPERIOD},${r.FACCOUNTID},${r.FDETAILID},${r.FCURRENCYID},` +
    `${r.FBEGINBALANCEFOR},${r.FBEGINBALANCE},${r.FDEBITFOR},${r.FDEBIT},${r.FCREDITFOR},${r.FCREDIT},` +
    `${r.FYTDDEBITFOR},${r.FYTDDEBIT},${r.FYTDCREDITFOR},${r.FYTDCREDIT},${r.FENDBALANCEFOR},${r.FENDBALANCE},${r.FADJUSTPERIOD})`
  ).join(",");
  // FYEARPERIOD 是计算列（FYear*100+FPeriod），不能直接插入
  const sql = `INSERT INTO T_GL_BALANCE (FACCOUNTBOOKID,FYEAR,FPERIOD,FACCOUNTID,FDETAILID,FCURRENCYID,FBEGINBALANCEFOR,FBEGINBALANCE,FDEBITFOR,FDEBIT,FCREDITFOR,FCREDIT,FYTDDEBITFOR,FYTDDEBIT,FYTDCREDITFOR,FYTDCREDIT,FENDBALANCEFOR,FENDBALANCE,FADJUSTPERIOD)
    SELECT v.* FROM (VALUES ${values}) v(FACCOUNTBOOKID,FYEAR,FPERIOD,FACCOUNTID,FDETAILID,FCURRENCYID,FBEGINBALANCEFOR,FBEGINBALANCE,FDEBITFOR,FDEBIT,FCREDITFOR,FCREDIT,FYTDDEBITFOR,FYTDDEBIT,FYTDCREDITFOR,FYTDCREDIT,FENDBALANCEFOR,FENDBALANCE,FADJUSTPERIOD)
    WHERE NOT EXISTS (SELECT 1 FROM T_GL_BALANCE b WHERE b.FACCOUNTBOOKID=v.FACCOUNTBOOKID AND b.FYEARPERIOD=v.FYEAR*100+v.FPERIOD AND b.FACCOUNTID=v.FACCOUNTID AND b.FDETAILID=v.FDETAILID AND b.FCURRENCYID=v.FCURRENCYID)`;
  const res = await req.query(sql);
  console.log(`已插入行数: ${res.rowsAffected?.[0] ?? res.rowsAffected}`);
  const check = await tx.request().query(`SELECT COUNT(*) AS N FROM T_GL_BALANCE WHERE FACCOUNTBOOKID=${BOOK} AND FYEARPERIOD=${PERIOD}`);
  console.log(`期间 ${PERIOD} 现有余额行: ${check.recordset[0].N}`);
  await tx.commit();
  console.log("已提交。请重新生成科目余额表并与明细账核对。");
} catch (e) {
  await tx.rollback();
  console.error("写入失败，已回滚:", e.message);
  process.exitCode = 1;
}
await db.close();
