#!/usr/bin/env bun
/**
 * B 类工艺辅料（11103 模压清/润/打底胶 + 11099 玻封锡条/药水/油墨）月度节超对标报表生成器
 *
 * 特点：
 * - 纯 WebAPI 拉数（不依赖内网 SQL 端口，内外网随时可用）；
 * - 精准按产线/封装对标产量：TO-252 胶条对标 TO-252 产量、PDFN 胶条对标 PDFN 产量、
 *   通用胶条对标其他塑封产量、11099 辅料对标玻封部产量；
 * - 同时输出「当月节超」与「近 3 月滚动累计节超」，防止车间月初囤料/月底少领抹平异常；
 * - 基准定额取目标月之前 6 个完整月的历史滚动均值（单位 / KK）。
 *
 * 用法：
 *   bun scripts/tools/report_bclass_aux_variance.js --month=2026-11
 *   bun scripts/tools/report_bclass_aux_variance.js --month=2026-12
 */
import ExcelJS from "exceljs";
import path from "path";
import { K3CloudWebAPI } from "../../lib/k3/index.js";

function parseMonthArg() {
  const arg = process.argv.find((a) => a.startsWith("--month="));
  if (arg) {
    const m = arg.split("=")[1].trim();
    if (/^\d{4}-\d{2}$/.test(m)) return m;
    throw new Error(`--month 格式错误，应为 YYYY-MM，收到: ${m}`);
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function addMonths(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function nextMonthStart(ym) {
  return `${addMonths(ym, 1)}-01`;
}

function classifyMaterialLine(matNo, grpNo) {
  if (grpNo === "11099") return { lineKey: "GLASS", lineName: "玻封部", bizCat: "11099 玻封辅料" };
  if (["N111030001", "N111030003", "N111030005"].includes(matNo)) {
    return { lineKey: "TO252", lineName: "塑封-TO252", bizCat: "11103 模压辅料" };
  }
  if (["N111030007", "N111030008", "N111030009"].includes(matNo)) {
    return { lineKey: "PDFN", lineName: "塑封-PDFN", bizCat: "11103 模压辅料" };
  }
  if (["N111030002", "N111030004", "N111030006"].includes(matNo)) {
    return { lineKey: "SMALL", lineName: "塑封-其他小信号", bizCat: "11103 模压辅料" };
  }
  return { lineKey: "PLASTIC_ALL", lineName: "塑封部合计", bizCat: "11103 模压辅料" };
}

function classifyInstockLine(workshop, spec) {
  const ws = String(workshop ?? "");
  const sp = String(spec ?? "").toUpperCase();
  if (ws.includes("玻封")) return "GLASS";
  if (ws.includes("塑封")) {
    if (sp.includes("TO-252") || sp.includes("TO252")) return "TO252";
    if (sp.includes("PDFN")) return "PDFN";
    return "SMALL"; // 含 SOT/SOD/DFN/TOLL 等其余塑封小信号
  }
  return "OTHER";
}

async function queryAllPages(api, formId, fieldKeys, filterString, orderString = "") {
  const all = [];
  let start = 0;
  const limit = 2000;
  while (true) {
    const res = await api.post("DynamicFormService.ExecuteBillQuery", {
      data: {
        FormId: formId,
        FieldKeys: fieldKeys,
        FilterString: filterString,
        OrderString: orderString,
        StartRow: start,
        Limit: limit,
      },
    });
    api.raiseIfError(res);
    const rows = Array.isArray(res) ? res : [];
    all.push(...rows);
    if (rows.length < limit) break;
    start += limit;
  }
  return all;
}

const TARGET_MONTH = parseMonthArg();
// 基准 6 个月：目标月之前 6 个完整月；展示月份：基准 6 月 + 目标月（共 7 个月）
const BASE_MONTHS = Array.from({ length: 6 }, (_, i) => addMonths(TARGET_MONTH, i - 6));
const ALL_MONTHS = [...BASE_MONTHS, TARGET_MONTH];
const ROLLING3_MONTHS = [addMonths(TARGET_MONTH, -2), addMonths(TARGET_MONTH, -1), TARGET_MONTH];
const DATE_FROM = `${BASE_MONTHS[0]}-01`;
const DATE_TO_EXCL = nextMonthStart(TARGET_MONTH);

console.log(`=== 生成 B 类工艺辅料月度节超报表：目标月 ${TARGET_MONTH} ===`);
console.log(`基准窗口（6 个月）：${BASE_MONTHS[0]} ~ ${BASE_MONTHS[5]}`);
console.log(`滚动窗口（近 3 月）：${ROLLING3_MONTHS.join(", ")}`);

const api = new K3CloudWebAPI();
await api.login();

// 1. 拉取 11103 / 11099 全部物料档案
const matRows = await queryAllPages(
  api,
  "BD_MATERIAL",
  "FNumber,FName,FSpecification,FMaterialGroup.FNumber,FMaterialGroup.FName,FBaseUnitId.FName",
  "FMaterialGroup.FNumber IN ('11103', '11099')"
);
const matMap = new Map();
for (const [num, name, spec, grpNo, grpName, unit] of matRows) {
  const line = classifyMaterialLine(num, grpNo);
  matMap.set(num, { num, name, spec: spec ?? "", grpNo, grpName, unit: unit ?? "", ...line });
}
const matInClause = [...matMap.keys()].map((n) => `'${n}'`).join(",");

// 2. 拉取 7 个月内所有 11103 / 11099 的已审核其他出库单
console.log("正在拉取其他出库单（STK_MisDelivery）...");
const misRows = await queryAllPages(
  api,
  "STK_MisDelivery",
  "FBillNo,FDate,FDeptId.FName,FMaterialId.FNumber,FQty,FAmount,FPrice,FNote",
  `FDocumentStatus = 'C' AND FDate >= '${DATE_FROM}' AND FDate < '${DATE_TO_EXCL}' AND FMaterialId.FNumber IN (${matInClause})`,
  "FDate ASC, FBillNo ASC"
);
console.log(`  已拉取 ${misRows.length} 行领用记录`);

// 3. 拉取 7 个月内生产入库单产量（按月分页拉取，速度快且稳定）
console.log("正在拉取生产入库单（PRD_INSTOCK）按产线×封装产量...");
// outputKK[ym][lineKey] = 产量（单位：KK = 1000K）
const outputKK = {};
for (const ym of ALL_MONTHS) {
  outputKK[ym] = { TO252: 0, PDFN: 0, SMALL: 0, PLASTIC_ALL: 0, GLASS: 0, OTHER: 0 };
  const rows = await queryAllPages(
    api,
    "PRD_INSTOCK",
    "FWorkShopId1.FName,FMaterialId.FSpecification,FRealQty",
    `FDocumentStatus = 'C' AND FDate >= '${ym}-01' AND FDate < '${nextMonthStart(ym)}'`
  );
  for (const [ws, spec, realQty] of rows) {
    const kk = Number(realQty ?? 0) / 1000;
    const lk = classifyInstockLine(ws, spec);
    outputKK[ym][lk] += kk;
    if (lk === "TO252" || lk === "PDFN" || lk === "SMALL") {
      outputKK[ym].PLASTIC_ALL += kk;
    }
  }
  console.log(
    `  ${ym}: 塑封合计 ${outputKK[ym].PLASTIC_ALL.toFixed(2)} KK (TO252 ${outputKK[ym].TO252.toFixed(2)} / PDFN ${outputKK[ym].PDFN.toFixed(2)} / 小信号 ${outputKK[ym].SMALL.toFixed(2)}) | 玻封 ${outputKK[ym].GLASS.toFixed(2)} KK`
  );
}

// 4. 聚合每个 SKU 的逐月领用量、金额与当月单据明细
// skuMonthly[matNo][ym] = { qty, amt }
const skuMonthly = new Map();
const targetBillDetails = [];
for (const [billNo, rawDate, dept, matNo, qtyRaw, amtRaw, priceRaw, note] of misRows) {
  const ym = String(rawDate).slice(0, 7);
  if (!ALL_MONTHS.includes(ym)) continue;
  const qty = Number(qtyRaw ?? 0);
  const amt = Number(amtRaw ?? 0);
  if (!skuMonthly.has(matNo)) {
    const obj = {};
    for (const m of ALL_MONTHS) obj[m] = { qty: 0, amt: 0 };
    skuMonthly.set(matNo, obj);
  }
  skuMonthly.get(matNo)[ym].qty += qty;
  skuMonthly.get(matNo)[ym].amt += amt;

  if (ym === TARGET_MONTH) {
    const info = matMap.get(matNo);
    targetBillDetails.push({
      billNo,
      date: String(rawDate).slice(0, 10),
      dept: dept ?? "",
      bizCat: info.bizCat,
      lineName: info.lineName,
      matNo,
      matName: info.name,
      unit: info.unit,
      qty,
      price: Number(priceRaw ?? 0) || (qty ? amt / qty : 0),
      amt,
      note: String(note ?? "").trim(),
    });
  }
}

// 5. 计算每个有发生额 SKU 的基准单耗、当月节超、近 3 月滚动累计节超
const skuResults = [];
for (const [matNo, monthly] of skuMonthly.entries()) {
  const info = matMap.get(matNo);
  const lk = info.lineKey;

  let baseQty = 0;
  let baseAmt = 0;
  let baseOutputKK = 0;
  for (const m of BASE_MONTHS) {
    baseQty += monthly[m].qty;
    baseAmt += monthly[m].amt;
    baseOutputKK += outputKK[m][lk];
  }

  const curQty = monthly[TARGET_MONTH].qty;
  const curAmt = monthly[TARGET_MONTH].amt;
  const curOutputKK = outputKK[TARGET_MONTH][lk];

  let r3Qty = 0;
  let r3Amt = 0;
  let r3OutputKK = 0;
  for (const m of ROLLING3_MONTHS) {
    r3Qty += monthly[m].qty;
    r3Amt += monthly[m].amt;
    r3OutputKK += outputKK[m][lk];
  }

  // 若整个 7 个月完全无领用则跳过
  if (baseQty + curQty === 0) continue;

  const baseRate = baseOutputKK > 0 ? baseQty / baseOutputKK : 0; // 单位 / KK
  const baseAvgPrice = baseQty > 0 ? baseAmt / baseQty : 0;
  // 若当月尚未存货核算（curQty > 0 但 curAmt = 0），自动回退采用前 6 月历史均价估算金额
  const refPrice = curQty > 0 && curAmt > 0 ? curAmt / curQty : baseAvgPrice;
  const curEstAmt = curAmt > 0 ? curAmt : curQty * refPrice;
  const r3EstAmt = ROLLING3_MONTHS.reduce((s, m) => {
    const a = monthly[m].amt;
    const q = monthly[m].qty;
    return s + (a > 0 ? a : q * refPrice);
  }, 0);
  const isUnsettledAmt = curQty > 0 && curAmt === 0;

  const curStdQty = curOutputKK * baseRate;
  const curVarQty = curQty - curStdQty;
  const curVarRate = curStdQty > 0 ? curVarQty / curStdQty : null;
  const curVarAmt = curVarQty * refPrice;

  const r3StdQty = r3OutputKK * baseRate;
  const r3VarQty = r3Qty - r3StdQty;
  const r3VarRate = r3StdQty > 0 ? r3VarQty / r3StdQty : null;
  const r3VarAmt = r3VarQty * refPrice;

  let status = "正常";
  if (baseQty === 0 && curQty > 0) status = "新增领用(无历史基准)";
  else if (r3VarRate !== null && r3VarRate > 0.1) status = "超耗预警";
  else if (r3VarRate !== null && r3VarRate < -0.1) status = "节约";
  else if (curVarRate !== null && curVarRate > 0.25) status = "当月偏高(关注)";

  skuResults.push({
    ...info,
    baseQty,
    baseAmt,
    baseOutputKK,
    baseRate,
    refPrice,
    curOutputKK,
    curQty,
    curAmt: curEstAmt,
    rawCurAmt: curAmt,
    isUnsettledAmt,
    curStdQty,
    curVarQty,
    curVarRate,
    curVarAmt,
    r3OutputKK,
    r3Qty,
    r3Amt: r3EstAmt,
    r3StdQty,
    r3VarQty,
    r3VarRate,
    r3VarAmt,
    status,
    monthly,
  });
}

// 排序：11103 在前（按产线+金额），11099 在后（按金额）
const lineOrder = { TO252: 1, PDFN: 2, SMALL: 3, PLASTIC_ALL: 4, GLASS: 5 };
skuResults.sort((a, b) => {
  if (lineOrder[a.lineKey] !== lineOrder[b.lineKey]) return lineOrder[a.lineKey] - lineOrder[b.lineKey];
  return (b.baseAmt + b.curAmt) - (a.baseAmt + a.curAmt);
});

// 6. 生成 Excel 工作簿（简洁高级商务灰蓝风格）
const wb = new ExcelJS.Workbook();
wb.creator = "Kingdee Auto Report";
wb.created = new Date();

const COLORS = {
  headerFill: "1F2937",     // 深石板灰
  subHeaderFill: "374151",
  sectionFill: "EEF2F6",    // 极浅灰蓝
  zebraFill: "F9FAFB",
  totalFill: "E5E7EB",
  borderColor: "D1D5DB",
  redText: "B91C1C",
  redFill: "FEE2E2",
  greenText: "15803D",
  greenFill: "DCFCE7",
  amberText: "B45309",
  amberFill: "FEF3C7",
};

const thinBorder = {
  top: { style: "thin", color: { argb: COLORS.borderColor } },
  left: { style: "thin", color: { argb: COLORS.borderColor } },
  bottom: { style: "thin", color: { argb: COLORS.borderColor } },
  right: { style: "thin", color: { argb: COLORS.borderColor } },
};

function styleHeaderRow(row) {
  row.height = 26;
  row.eachCell((cell) => {
    cell.font = { name: "PingFang SC", size: 10, bold: true, color: { argb: "FFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.headerFill } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = thinBorder;
  });
}

function styleDataRow(row, isZebra = false, isTotal = false) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.font = { name: "PingFang SC", size: 10, bold: isTotal, color: { argb: "111827" } };
    if (isTotal) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.totalFill } };
    } else if (isZebra) {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.zebraFill } };
    }
    cell.border = thinBorder;
    if (!cell.alignment) cell.alignment = { vertical: "middle" };
  });
}

// ---------- Sheet 1: 管理层汇总 ----------
const ws1 = wb.addWorksheet("管理层汇总", { views: [{ state: "frozen", ySplit: 4 }] });
ws1.mergeCells("A1:K1");
ws1.getCell("A1").value = `B 类工艺辅料月度节超对标报表（${TARGET_MONTH}）`;
ws1.getCell("A1").font = { name: "PingFang SC", size: 14, bold: true, color: { argb: "111827" } };
ws1.getCell("A1").alignment = { vertical: "middle", horizontal: "left" };
ws1.getRow(1).height = 30;

const hasUnsettled = skuResults.some((x) => x.isUnsettledAmt);
ws1.mergeCells("A2:K2");
ws1.getCell("A2").value = `基准定额窗口：${BASE_MONTHS[0]} ~ ${BASE_MONTHS[5]}（前6月历史单耗均值）  |  滚动窗口：${ROLLING3_MONTHS.join(" / ")}（近3月）  |  正数=超耗，负数=节约${hasUnsettled ? "  |  注：当月尚未存货核算，金额按前6月均价估算" : ""}`;
ws1.getCell("A2").font = { name: "PingFang SC", size: 9, color: { argb: "4B5563" } };
ws1.getRow(2).height = 20;

const h1 = ws1.addRow([]); // 空行
h1.height = 8;

const sumHeader = ws1.addRow([
  "辅料大类",
  "对标产线 / 封装",
  "SKU数",
  `${TARGET_MONTH} 产量(KK)`,
  `${TARGET_MONTH} 实领金额(¥)`,
  `${TARGET_MONTH} 定额金额(¥)`,
  `${TARGET_MONTH} 节超金额(¥)`,
  `${TARGET_MONTH} 节超率`,
  "近3月实领金额(¥)",
  "近3月节超金额(¥)",
  "近3月节超率",
]);
styleHeaderRow(sumHeader);

const groups = [
  { bizCat: "11103 模压辅料", lineKey: "TO252", lineName: "塑封-TO252" },
  { bizCat: "11103 模压辅料", lineKey: "PDFN", lineName: "塑封-PDFN" },
  { bizCat: "11103 模压辅料", lineKey: "SMALL", lineName: "塑封-其他小信号" },
  { bizCat: "11099 玻封辅料", lineKey: "GLASS", lineName: "玻封部" },
];

let grandCurAmt = 0, grandCurStdAmt = 0, grandCurVarAmt = 0;
let grandR3Amt = 0, grandR3StdAmt = 0, grandR3VarAmt = 0;
let grandSkuCnt = 0;

groups.forEach((g, idx) => {
  const items = skuResults.filter((x) => x.lineKey === g.lineKey);
  const curAmt = items.reduce((s, x) => s + x.curAmt, 0);
  const curStdAmt = items.reduce((s, x) => s + x.curStdQty * x.refPrice, 0);
  const curVarAmt = curAmt - curStdAmt;
  const curVarRate = curStdAmt > 0 ? curVarAmt / curStdAmt : null;

  const r3Amt = items.reduce((s, x) => s + x.r3Amt, 0);
  const r3StdAmt = items.reduce((s, x) => s + x.r3StdQty * x.refPrice, 0);
  const r3VarAmt = r3Amt - r3StdAmt;
  const r3VarRate = r3StdAmt > 0 ? r3VarAmt / r3StdAmt : null;

  grandSkuCnt += items.length;
  grandCurAmt += curAmt;
  grandCurStdAmt += curStdAmt;
  grandCurVarAmt += curVarAmt;
  grandR3Amt += r3Amt;
  grandR3StdAmt += r3StdAmt;
  grandR3VarAmt += r3VarAmt;

  const row = ws1.addRow([
    g.bizCat,
    g.lineName,
    items.length,
    outputKK[TARGET_MONTH][g.lineKey],
    curAmt,
    curStdAmt,
    curVarAmt,
    curVarRate,
    r3Amt,
    r3VarAmt,
    r3VarRate,
  ]);
  styleDataRow(row, idx % 2 === 1, false);
  row.getCell(4).numFmt = "#,##0.00";
  [5, 6, 7, 9, 10].forEach((c) => (row.getCell(c).numFmt = "#,##0.00"));
  [8, 11].forEach((c) => (row.getCell(c).numFmt = "+0.0%;-0.0%;0.0%"));
  [3, 4, 5, 6, 7, 8, 9, 10, 11].forEach((c) => (row.getCell(c).alignment = { vertical: "middle", horizontal: "right" }));
  if (r3VarRate !== null && r3VarRate > 0.1) {
    row.getCell(10).font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.redText } };
    row.getCell(11).font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.redText } };
  } else if (r3VarRate !== null && r3VarRate < -0.1) {
    row.getCell(10).font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.greenText } };
    row.getCell(11).font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.greenText } };
  }
});

const totalRow1 = ws1.addRow([
  "合计",
  "全厂 B 类工艺辅料",
  grandSkuCnt,
  outputKK[TARGET_MONTH].PLASTIC_ALL + outputKK[TARGET_MONTH].GLASS,
  grandCurAmt,
  grandCurStdAmt,
  grandCurVarAmt,
  grandCurStdAmt > 0 ? grandCurVarAmt / grandCurStdAmt : null,
  grandR3Amt,
  grandR3VarAmt,
  grandR3StdAmt > 0 ? grandR3VarAmt / grandR3StdAmt : null,
]);
styleDataRow(totalRow1, false, true);
totalRow1.getCell(4).numFmt = "#,##0.00";
[5, 6, 7, 9, 10].forEach((c) => (totalRow1.getCell(c).numFmt = "#,##0.00"));
[8, 11].forEach((c) => (totalRow1.getCell(c).numFmt = "+0.0%;-0.0%;0.0%"));
[3, 4, 5, 6, 7, 8, 9, 10, 11].forEach((c) => (totalRow1.getCell(c).alignment = { vertical: "middle", horizontal: "right" }));

// 附：近7月产量总览
ws1.addRow([]);
const outTitle = ws1.addRow(["近 7 个月各产线生产入库产量（KK = 1,000K）"]);
outTitle.getCell(1).font = { name: "PingFang SC", size: 11, bold: true, color: { argb: "111827" } };
const outHdr = ws1.addRow(["产线 / 封装", ...ALL_MONTHS, "前6月基准合计"]);
styleHeaderRow(outHdr);
[
  ["塑封-TO252", "TO252"],
  ["塑封-PDFN", "PDFN"],
  ["塑封-其他小信号", "SMALL"],
  ["塑封部合计", "PLASTIC_ALL"],
  ["玻封部", "GLASS"],
].forEach(([label, key], idx) => {
  const baseSum = BASE_MONTHS.reduce((s, m) => s + outputKK[m][key], 0);
  const r = ws1.addRow([label, ...ALL_MONTHS.map((m) => outputKK[m][key]), baseSum]);
  styleDataRow(r, idx % 2 === 1, key === "PLASTIC_ALL");
  for (let c = 2; c <= ALL_MONTHS.length + 2; c++) {
    r.getCell(c).numFmt = "#,##0.00";
    r.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
  }
});

ws1.columns = [
  { width: 18 }, { width: 18 }, { width: 8 }, { width: 15 },
  { width: 16 }, { width: 16 }, { width: 16 }, { width: 13 },
  { width: 16 }, { width: 16 }, { width: 13 },
];

// ---------- Sheet 2: SKU级节超明细 ----------
const ws2 = wb.addWorksheet("SKU级节超明细", { views: [{ state: "frozen", ySplit: 1 }] });
const skuHdr = ws2.addRow([
  "辅料大类",
  "对标产线",
  "物料编码",
  "物料名称",
  "单位",
  "基准单耗\n(单位/KK)",
  "参考单价\n(¥)",
  `${TARGET_MONTH}\n实领量`,
  `${TARGET_MONTH}\n定额量`,
  `${TARGET_MONTH}\n节超量`,
  `${TARGET_MONTH}\n节超率`,
  `${TARGET_MONTH}\n节超金额(¥)`,
  "近3月\n实领量",
  "近3月\n定额量",
  "近3月\n节超量",
  "近3月\n节超率",
  "近3月\n节超金额(¥)",
  "状态判定",
]);
styleHeaderRow(skuHdr);
skuHdr.height = 32;

skuResults.forEach((x, idx) => {
  const row = ws2.addRow([
    x.bizCat,
    x.lineName,
    x.num,
    x.name,
    x.unit,
    x.baseRate,
    x.refPrice,
    x.curQty,
    x.curStdQty,
    x.curVarQty,
    x.curVarRate,
    x.curVarAmt,
    x.r3Qty,
    x.r3StdQty,
    x.r3VarQty,
    x.r3VarRate,
    x.r3VarAmt,
    x.status,
  ]);
  styleDataRow(row, idx % 2 === 1, false);
  row.getCell(6).numFmt = "0.000";
  [7, 8, 9, 10, 12, 13, 14, 15, 17].forEach((c) => (row.getCell(c).numFmt = "#,##0.00"));
  [11, 16].forEach((c) => (row.getCell(c).numFmt = "+0.0%;-0.0%;0.0%"));
  for (let c = 6; c <= 17; c++) row.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
  row.getCell(5).alignment = { vertical: "middle", horizontal: "center" };
  row.getCell(18).alignment = { vertical: "middle", horizontal: "center" };

  const stCell = row.getCell(18);
  if (x.status.includes("预警")) {
    stCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.redFill } };
    stCell.font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.redText } };
  } else if (x.status === "节约") {
    stCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.greenFill } };
    stCell.font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.greenText } };
  } else if (x.status.includes("偏高") || x.status.includes("新增")) {
    stCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.amberFill } };
    stCell.font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.amberText } };
  }
});

ws2.columns = [
  { width: 16 }, { width: 16 }, { width: 14 }, { width: 28 }, { width: 7 },
  { width: 12 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 11 },
  { width: 11 }, { width: 14 }, { width: 11 }, { width: 11 }, { width: 11 },
  { width: 11 }, { width: 14 }, { width: 16 },
];

// ---------- Sheet 3: 近7月单耗与金额趋势 ----------
const ws3 = wb.addWorksheet("近7月趋势", { views: [{ state: "frozen", xSplit: 4, ySplit: 1 }] });
const trHdr = ws3.addRow([
  "对标产线", "物料编码", "物料名称", "指标",
  ...ALL_MONTHS,
  "基准6月均",
]);
styleHeaderRow(trHdr);

skuResults.forEach((x, idx) => {
  // 行1：实领量
  const rQty = ws3.addRow([
    x.lineName, x.num, x.name, `实领量(${x.unit})`,
    ...ALL_MONTHS.map((m) => x.monthly[m].qty),
    x.baseQty / 6,
  ]);
  styleDataRow(rQty, idx % 2 === 1, false);
  for (let c = 5; c <= ALL_MONTHS.length + 5; c++) {
    rQty.getCell(c).numFmt = "#,##0.00";
    rQty.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
  }
  // 行2：单耗（单位/KK）
  const rRate = ws3.addRow([
    x.lineName, x.num, x.name, `单耗(${x.unit}/KK)`,
    ...ALL_MONTHS.map((m) => (outputKK[m][x.lineKey] > 0 ? x.monthly[m].qty / outputKK[m][x.lineKey] : 0)),
    x.baseRate,
  ]);
  styleDataRow(rRate, idx % 2 === 1, false);
  for (let c = 5; c <= ALL_MONTHS.length + 5; c++) {
    rRate.getCell(c).numFmt = "0.000";
    rRate.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
  }
});

ws3.columns = [
  { width: 16 }, { width: 14 }, { width: 26 }, { width: 14 },
  ...ALL_MONTHS.map(() => ({ width: 12 })),
  { width: 13 },
];

// ---------- Sheet 4: 当月领用单据明细 ----------
const ws4 = wb.addWorksheet(`${TARGET_MONTH}领用明细`, { views: [{ state: "frozen", ySplit: 1 }] });
const dHdr = ws4.addRow([
  "单据编号", "领用日期", "领料部门", "辅料大类", "对标产线",
  "物料编码", "物料名称", "单位", "领用数量", "单价(¥)", "金额(¥)", "备注",
]);
styleHeaderRow(dHdr);

targetBillDetails.forEach((d, idx) => {
  const row = ws4.addRow([
    d.billNo, d.date, d.dept, d.bizCat, d.lineName,
    d.matNo, d.matName, d.unit, d.qty, d.price, d.amt, d.note,
  ]);
  styleDataRow(row, idx % 2 === 1, false);
  [9, 10, 11].forEach((c) => {
    row.getCell(c).numFmt = "#,##0.00";
    row.getCell(c).alignment = { vertical: "middle", horizontal: "right" };
  });
});

ws4.columns = [
  { width: 18 }, { width: 12 }, { width: 14 }, { width: 16 }, { width: 15 },
  { width: 14 }, { width: 28 }, { width: 7 }, { width: 11 }, { width: 11 }, { width: 13 }, { width: 24 },
];

const outPath = path.resolve(process.cwd(), "output", `${TARGET_MONTH}_B类工艺辅料月度节超对标报表.xlsx`);
await wb.xlsx.writeFile(outPath);

// 终端打印精简管理层摘要
console.log("\n========================================================");
console.log(`✅ 报表已生成: ${outPath}`);
console.log(`【${TARGET_MONTH} 管理层汇总】`);
console.log(`  当月实领: ¥${grandCurAmt.toFixed(2)} | 当月定额: ¥${grandCurStdAmt.toFixed(2)} | 当月节超: ¥${grandCurVarAmt >= 0 ? "+" : ""}${grandCurVarAmt.toFixed(2)} (${grandCurStdAmt > 0 ? ((grandCurVarAmt / grandCurStdAmt) * 100).toFixed(1) : "N/A"}%)`);
console.log(`  近3月实领: ¥${grandR3Amt.toFixed(2)} | 近3月节超: ¥${grandR3VarAmt >= 0 ? "+" : ""}${grandR3VarAmt.toFixed(2)} (${grandR3StdAmt > 0 ? ((grandR3VarAmt / grandR3StdAmt) * 100).toFixed(1) : "N/A"}%)`);
const warns = skuResults.filter((x) => x.status.includes("预警") || x.status.includes("偏高"));
console.log(`  重点关注/超耗预警 SKU (${warns.length} 个):`);
for (const w of warns) {
  console.log(`    - ${w.lineName} | ${w.num} ${w.name}: 当月¥${w.curVarAmt >= 0 ? "+" : ""}${w.curVarAmt.toFixed(0)} (${w.curVarRate !== null ? (w.curVarRate * 100).toFixed(1) + "%" : "N/A"}), 近3月¥${w.r3VarAmt >= 0 ? "+" : ""}${w.r3VarAmt.toFixed(0)} (${w.r3VarRate !== null ? (w.r3VarRate * 100).toFixed(1) + "%" : "N/A"}) [${w.status}]`);
}
console.log("========================================================");
