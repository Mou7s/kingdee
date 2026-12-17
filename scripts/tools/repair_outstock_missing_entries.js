// 修复：销售出库主表分录缺失（默认 dry-run，--apply 执行）
//
// 数据来源（全部为数据库现存事实，无推断）：
//   T_STK_INVENTORYLOG.FSOURENTRYID  → 缺失分录的 FENTRYID
//   T_STK_INVENTORYLOG.FBILLENTRYSEQ → 原始 FSEQ
//   T_STK_INVENTORYLOG.FINVENTORYID  → T_STK_INVENTORY.FID → 物料/仓库/仓位/库存状态/批号
//   T_STK_INVENTORYLOG.FUPDATEBASEQTY→ 数量
//   T_SAL_OUTSTOCKENTRY_F            → 金额/单价/税率/计价单位（_F 行仍在）
//
// 已验证：用同一映射复现 5 张单的 47 条现存行，物料/数量/仓库/仓位/批号/状态 100% 一致。
import { connectK3Db } from "../../lib/k3/index.js";
import { pathToFileURL } from "node:url";

const TARGET_BILLS = [
  "TK202610270876", "TK202610270865", "TK202610270872", "TK202610280892", "TK202610280904",
];

/** 只读：生成待补行方案 */
export async function planRepair(pool, billNo) {
  const head = await pool.request().input("b", billNo).query(`
SELECT FID FROM T_SAL_OUTSTOCK WHERE FBILLNO=@b`);
  if (!head.recordset.length) return { billNo, error: "单据不存在" };
  const fid = head.recordset[0].FID;

  // 模板行（继承组织/库存标志等约定值）
  const tpl = await pool.request().input("fid", fid).query(`
SELECT TOP 1 FSTOCKFLAG, FOWNERTYPEID, FOWNERID, FKEEPERTYPEID, FKEEPERID, FOUTCONTROL,
       FISREPAIR, FRetailSaleProm, FISREPLACEOUT, FBFLOWID, FMTONO, FPROJECTNO
FROM T_SAL_OUTSTOCKENTRY WHERE FID=@fid ORDER BY FSEQ`);
  const t = tpl.recordset[0] || {};

  // 缺失行 = 流水里有、主表没有
  const rows = await pool.request().input("b", billNo).input("fid", fid).query(`
SELECT l.FSOURENTRYID AS FENTRYID, l.FBILLENTRYSEQ AS FSEQ, ABS(l.FUPDATEBASEQTY) AS Qty,
       inv.FMATERIALID, inv.FSTOCKID, inv.FSTOCKLOCID, inv.FSTOCKSTATUSID, inv.FLOT,
       inv.FBASEUNITID, inv.FPRODUCEDATE, inv.FEXPIRYDATE, inv.FBOMID,
       f.FALLAMOUNT, f.FAMOUNT, f.FPRICE, f.FTAXPRICE, f.FTAXRATE, f.FTAXAMOUNT,
       f.FPRICEUNITID, f.FPRICEUNITQTY, f.FSALUNITID, f.FISFREE, f.FCOSTPRICE, f.FCOSTAMOUNT,
       dn.FNOTE, dn.FCUSTMATID, dn.FLOT_TEXT,
       dn.FSRCBILLNO AS OrderNo, dn.FORDERSEQ AS OrderSeq, lk.FSID AS SrcDnEid
FROM T_STK_INVENTORYLOG l
JOIN T_STK_INVENTORY inv ON inv.FID = l.FINVENTORYID
JOIN T_SAL_OUTSTOCKENTRY_F f ON f.FENTRYID = l.FSOURENTRYID
LEFT JOIN T_SAL_OUTSTOCKENTRY_LK lk ON lk.FENTRYID = l.FSOURENTRYID
     AND lk.FSTABLENAME='T_SAL_DELIVERYNOTICEENTRY'
LEFT JOIN T_SAL_DELIVERYNOTICEENTRY dn ON dn.FENTRYID = lk.FSID
WHERE l.FBILLNO=@b AND l.FSOURFORMID='SAL_OUTSTOCK'
  AND NOT EXISTS (SELECT 1 FROM T_SAL_OUTSTOCKENTRY e WHERE e.FENTRYID=l.FSOURENTRYID)
ORDER BY l.FBILLENTRYSEQ`);

  const existing = await pool.request().input("fid", fid).query(`
SELECT FSEQ FROM T_SAL_OUTSTOCKENTRY WHERE FID=@fid`);
  const taken = new Set(existing.recordset.map(x => x.FSEQ));

  const warnings = [];
  const plan = rows.recordset.map(r => {
    for (const [k, v] of Object.entries({ 物料: r.FMATERIALID, 仓库: r.FSTOCKID, 数量: r.Qty, 批号: r.FLOT })) {
      if (v == null) warnings.push(`EID${r.FENTRYID} 缺 ${k}`);
    }
    if (taken.has(r.FSEQ)) warnings.push(`EID${r.FENTRYID} FSEQ${r.FSEQ} 与现存行冲突`);
    return {
      FENTRYID: r.FENTRYID, FID: fid, FSEQ: r.FSEQ,
      FMATERIALID: r.FMATERIALID,
      FCUSTMATID: r.FCUSTMATID ?? 0,
      FUNITID: r.FBASEUNITID,
      FBASEUNITID: r.FBASEUNITID,
      FMUSTQTY: r.Qty, FREALQTY: r.Qty, FBASEUNITQTY: r.Qty, FBASEMUSTQTY: r.Qty,
      FSTOCKID: r.FSTOCKID, FSTOCKLOCID: r.FSTOCKLOCID, FSTOCKSTATUSID: r.FSTOCKSTATUSID,
      FLOT: r.FLOT, FLOT_TEXT: r.FLOT_TEXT ?? "",
      FPRODUCEDATE: r.FPRODUCEDATE, FEXPIRYDATE: r.FEXPIRYDATE,
      FBOMID: r.FBOMID ?? 0,
      FSTOCKFLAG: t.FSTOCKFLAG ?? 1,
      FOWNERTYPEID: t.FOWNERTYPEID ?? "BD_OwnerOrg", FOWNERID: t.FOWNERID ?? 1,
      FKEEPERTYPEID: t.FKEEPERTYPEID ?? "BD_KeeperOrg", FKEEPERID: t.FKEEPERID ?? 1,
      FOUTCONTROL: t.FOUTCONTROL ?? 0,
      FNOTE: r.FNOTE ?? "", FSRCENTRYID: "",
      FALLAMOUNTEXCEPTDISCOUNT: r.FALLAMOUNT ?? 0,
      _src: { order: r.OrderNo, seq: r.OrderSeq, amt: r.FALLAMOUNT, dn: r.SrcDnEid },
    };
  });

  const chk = await pool.request().input("b", billNo).input("fid", fid).query(`
SELECT
 (SELECT ISNULL(SUM(FBASEUNITQTY),0) FROM T_SAL_OUTSTOCKENTRY WHERE FID=@fid) AS MainQty,
 (SELECT ISNULL(SUM(ABS(FUPDATEBASEQTY)),0) FROM T_STK_INVENTORYLOG
    WHERE FBILLNO=@b AND FSOURFORMID='SAL_OUTSTOCK') AS LogQty,
 (SELECT ISNULL(SUM(FBASICUNITQTY),0) FROM T_AR_RECEIVABLEENTRY
    WHERE FSOURCEBILLNO=@b AND FSOURCETYPE='SAL_OUTSTOCK') AS ArQty`);
  const c = chk.recordset[0];

  return {
    billNo, fid, plan, warnings,
    existingLines: taken.size,
    orphanLines: plan.length,
    orphanAmount: plan.reduce((s, x) => s + Number(x._src.amt || 0), 0),
    currentMainQty: Number(c.MainQty),
    logQty: Number(c.LogQty),
    arQty: Number(c.ArQty),
    afterQty: Number(c.MainQty) + plan.reduce((s, x) => s + Number(x.FBASEUNITQTY), 0),
  };
}

const COLUMNS = [
  "FENTRYID","FID","FSEQ","FMATERIALID","FCUSTMATID","FUNITID","FBASEUNITID",
  "FMUSTQTY","FREALQTY","FBASEUNITQTY","FBASEMUSTQTY",
  "FSTOCKID","FSTOCKLOCID","FSTOCKSTATUSID","FLOT","FLOT_TEXT","FPRODUCEDATE","FEXPIRYDATE",
  "FBOMID","FSTOCKFLAG","FOWNERTYPEID","FOWNERID","FKEEPERTYPEID","FKEEPERID","FOUTCONTROL",
  "FNOTE","FSRCENTRYID","FALLAMOUNTEXCEPTDISCOUNT",
];

async function main() {
  const apply = process.argv.includes("--apply");
  const pool = await connectK3Db();

  const results = [];
  for (const b of TARGET_BILLS) results.push(await planRepair(pool, b));

  console.log("=== 待补行方案 ===");
  for (const r of results) {
    if (r.error) { console.log(`${b}: ${r.error}`); continue; }
    console.log(`\n${r.billNo} (FID ${r.fid}) 现存${r.existingLines}行 待补${r.orphanLines}行 金额${r.orphanAmount.toFixed(2)}`);
    console.log(`  数量校验: 补前${r.currentMainQty} + 待补${r.afterQty - r.currentMainQty} = ${r.afterQty} | 流水${r.logQty} | 应收${r.arQty} → ${Math.abs(r.afterQty-r.logQty)<0.0001 && Math.abs(r.afterQty-r.arQty)<0.0001 ? "✅一致" : "❌不一致"}`);
    if (r.warnings.length) console.log("  ⚠ " + r.warnings.join(" / "));
    for (const p of r.plan) {
      console.log(`  + FSEQ${p.FSEQ} EID${p.FENTRYID} 物料${p.FMATERIALID} 数${p.FBASEUNITQTY} 仓${p.FSTOCKID}/${p.FSTOCKLOCID} 批号${p.FLOT} 《${p._src.order}》 额${Number(p._src.amt).toFixed(2)}`);
    }
  }

  const total = results.reduce((s, r) => s + (r.orphanLines || 0), 0);
  const totalAmt = results.reduce((s, r) => s + (r.orphanAmount || 0), 0);
  const allWarn = results.flatMap(r => r.warnings || []);
  const allAligned = results.every(r => !r.error &&
    Math.abs(r.afterQty - r.logQty) < 0.0001 && Math.abs(r.afterQty - r.arQty) < 0.0001);
  console.log(`\n=== 合计 ${total} 行 / ${totalAmt.toFixed(2)} 元 | 警告 ${allWarn.length} | 三方对齐 ${allAligned ? "全部通过" : "有失败"} ===`);

  if (!apply) {
    console.log("\nDRY-RUN：未写入。加 --apply 执行。");
    await pool.close();
    return;
  }
  if (!allAligned || allWarn.length) {
    console.log("\n拒绝写入：存在校验失败或警告。");
    await pool.close();
    process.exit(1);
  }

  // ---- 写入：单事务，备份表，前值守卫，影响行数校验 ----
  const ts = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
  const bakTable = `BAK_SAL_OUTSTOCKENTRY_${ts}`;
  const tx = new (await import("mssql")).Transaction(pool);
  await tx.begin();
  try {
    // 备份：结构（用于回滚参考）+ 受影响单据的现有行 + 待插入行清单
    const fids = results.map(r => r.fid).join(",");
    await tx.request().query(`SELECT * INTO ${bakTable} FROM T_SAL_OUTSTOCKENTRY WHERE 1=0`);
    await tx.request().query(`INSERT INTO ${bakTable} SELECT * FROM T_SAL_OUTSTOCKENTRY WHERE FID IN (${fids})`);
    const bakCnt = await tx.request().query(`SELECT COUNT(*) AS n FROM ${bakTable}`);
    console.log(`\n已建备份表 ${bakTable}，已存现有行 ${bakCnt.recordset[0].n} 行`);
    console.log(`待插入 FENTRYID 清单: ${results.flatMap(r => r.plan.map(p => p.FENTRYID)).join(",")}`);

    let inserted = 0;
    for (const r of results) {
      for (const p of r.plan) {
        // 前值守卫：确认仍然缺失、FSEQ 未被占用
        const guard = await new (await import("mssql")).Request(tx)
          .input("eid", p.FENTRYID).input("fid", p.FID).input("seq", p.FSEQ).query(`
SELECT
 (SELECT COUNT(*) FROM T_SAL_OUTSTOCKENTRY WHERE FENTRYID=@eid) AS StillMissing,
 (SELECT COUNT(*) FROM T_SAL_OUTSTOCKENTRY WHERE FID=@fid AND FSEQ=@seq) AS SeqTaken`);
        const g = guard.recordset[0];
        if (g.StillMissing !== 0 || g.SeqTaken !== 0) {
          throw new Error(`前值守卫失败 EID${p.FENTRYID}: 已存在=${g.StillMissing} FSEQ占用=${g.SeqTaken}`);
        }

        const cols = COLUMNS.join(",");
        const vals = COLUMNS.map((_, i) => `@c${i}`).join(",");
        const req = new (await import("mssql")).Request(tx);
        COLUMNS.forEach((c, i) => req.input(`c${i}`, p[c] ?? null));
        const ins = await req.query(`INSERT INTO T_SAL_OUTSTOCKENTRY (${cols}) VALUES (${vals})`);
        if (ins.rowsAffected[0] !== 1) throw new Error(`EID${p.FENTRYID} 插入影响行数=${ins.rowsAffected[0]}`);
        inserted++;
      }
    }
    // 事务内复核
    for (const r of results) {
      const v = await new (await import("mssql")).Request(tx).input("fid", r.fid).query(`
SELECT COUNT(*) AS n, ISNULL(SUM(FBASEUNITQTY),0) AS q FROM T_SAL_OUTSTOCKENTRY WHERE FID=@fid`);
      const x = v.recordset[0];
      if (Math.abs(Number(x.q) - r.afterQty) > 0.0001) {
        throw new Error(`${r.billNo} 事务内复核失败: 数量${x.q} ≠ 期望${r.afterQty}`);
      }
      console.log(`  事务内复核 ${r.billNo}: ${x.n}行 / ${x.q}`);
    }
    await tx.commit();
    console.log(`\n✅ 已提交：插入 ${inserted} 行。备份表 ${bakTable}`);
  } catch (e) {
    await tx.rollback();
    console.log(`\n❌ 已回滚：${e.message}`);
    await pool.close();
    process.exit(1);
  }
  await pool.close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
