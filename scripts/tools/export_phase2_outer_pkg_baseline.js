#!/usr/bin/env bun
/**
 * 导出「二期 A 类通用外包材单耗基准表」Excel（纯 WebAPI 只读查询，不改任何 ERP 数据）
 *
 * 覆盖 208(防静电袋/铝箔袋)、209(干燥剂/温湿度卡)、211(泡棉/保护带)、205(内盒)、204(外箱)
 * 统计 2026-06-01 ~ 2026-11-30（完整已结账 6 个月）真实领用金额与数量，
 * 自动区分「通用/中性」与「客户定制」，并按主力封装输出「待包装部/工程部确认」的每 1K 单耗基准表。
 */
import ExcelJS from "exceljs";
import path from "path";
import { K3CloudWebAPI } from "../../lib/k3/index.js";

const DATE_FROM = "2026-06-01";
const DATE_TO_EXCL = "2026-12-01";

function isCustomBox(grpNo, name, spec) {
  if (!["204", "205"].includes(grpNo)) return false;
  const txt = `${name ?? ""} ${spec ?? ""}`.toUpperCase();
  if (txt.includes("中性") || txt.includes("无字") || txt.includes("内卡") || txt.includes("刀卡")) return false;
  // 带客户代码或 CTK 印字 / 特定品牌定制标识
  if (/(APM|CTK|HD|GD|XRW|HERTZ|XD|SK|YYW|JXW|微电子|定制|有字|双色印刷)/i.test(txt)) return true;
  return false;
}

async function queryAll(api, formId, fieldKeys, filter) {
  const all = [];
  let start = 0;
  while (true) {
    const res = await api.post("DynamicFormService.ExecuteBillQuery", {
      data: { FormId: formId, FieldKeys: fieldKeys, FilterString: filter, StartRow: start, Limit: 2000 },
    });
    api.raiseIfError(res);
    const rows = Array.isArray(res) ? res : [];
    all.push(...rows);
    if (rows.length < 2000) break;
    start += 2000;
  }
  return all;
}

const api = new K3CloudWebAPI();
await api.login();

console.log("正在拉取外包材（204/205/208/209/211）物料主档...");
const mats = await queryAll(
  api,
  "BD_MATERIAL",
  "FNumber,FName,FSpecification,FMaterialGroup.FNumber,FMaterialGroup.FName,FBaseUnitId.FName,FForbidStatus",
  "FMaterialGroup.FNumber IN ('204', '205', '208', '209', '211') AND FDocumentStatus = 'C'"
);

const matMap = new Map();
for (const [num, name, spec, grpNo, grpName, unit, forbid] of mats) {
  matMap.set(num, {
    num,
    name: name ?? "",
    spec: spec ?? "",
    grpNo,
    grpName: grpName ?? "",
    unit: unit ?? "",
    forbid,
    isCustom: isCustomBox(grpNo, name, spec),
  });
}

console.log(`正在拉取 ${DATE_FROM} ~ 2026-11-30（完整 6 个月）外包材其他出库数据...`);
const agg = new Map();
for (const g of ["208", "209", "211", "205", "204"]) {
  const gMats = mats.filter((m) => m[3] === g).map((m) => `'${m[0]}'`);
  for (let i = 0; i < gMats.length; i += 200) {
    const chunk = gMats.slice(i, i + 200).join(",");
    const rows = await queryAll(
      api,
      "STK_MisDelivery",
      "FMaterialId.FNumber,FQty,FAmount",
      `FDocumentStatus = 'C' AND FDate >= '${DATE_FROM}' AND FDate < '${DATE_TO_EXCL}' AND FMaterialId.FNumber IN (${chunk})`
    );
    for (const [mNo, qty, amt] of rows) {
      const cur = agg.get(mNo) ?? { cnt: 0, qty: 0, amt: 0 };
      cur.cnt++;
      cur.qty += Number(qty ?? 0);
      cur.amt += Number(amt ?? 0);
      agg.set(mNo, cur);
    }
  }
}

const activeItems = [...agg.entries()]
  .map(([mNo, v]) => ({
    ...matMap.get(mNo),
    ...v,
    avgPrice: v.qty > 0 ? v.amt / v.qty : 0,
  }))
  .sort((a, b) => b.amt - a.amt);

const genericItems = activeItems.filter((x) => !x.isCustom);
const customItems = activeItems.filter((x) => x.isCustom);

// ---------- 构建 Excel ----------
const wb = new ExcelJS.Workbook();
wb.creator = "Kingdee Phase2 Baseline";
wb.created = new Date();

const COLORS = {
  headerFill: "1F2937",
  zebraFill: "F9FAFB",
  totalFill: "E5E7EB",
  borderColor: "D1D5DB",
  warnFill: "FEF3C7",
  warnText: "B45309",
  blueFill: "EFF6FF",
  blueText: "1D4ED8",
};
const thinBorder = {
  top: { style: "thin", color: { argb: COLORS.borderColor } },
  left: { style: "thin", color: { argb: COLORS.borderColor } },
  bottom: { style: "thin", color: { argb: COLORS.borderColor } },
  right: { style: "thin", color: { argb: COLORS.borderColor } },
};

function styleHeader(row, h = 28) {
  row.height = h;
  row.eachCell((c) => {
    c.font = { name: "PingFang SC", size: 10, bold: true, color: { argb: "FFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.headerFill } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = thinBorder;
  });
}

function styleRow(row, zebra = false, bold = false) {
  row.height = 22;
  row.eachCell((c) => {
    c.font = { name: "PingFang SC", size: 10, bold, color: { argb: "111827" } };
    if (bold) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.totalFill } };
    else if (zebra) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.zebraFill } };
    c.border = thinBorder;
    if (!c.alignment) c.alignment = { vertical: "middle" };
  });
}

// ---------- Sheet 1: 二期外包材总览 ----------
const ws1 = wb.addWorksheet("二期外包材总览", { views: [{ state: "frozen", ySplit: 4 }] });
ws1.mergeCells("A1:I1");
ws1.getCell("A1").value = "二期 A 类外包材结构总览与优先入 BOM 范围（2026-06 ~ 2026-11 真实领用）";
ws1.getCell("A1").font = { name: "PingFang SC", size: 14, bold: true, color: { argb: "111827" } };
ws1.getRow(1).height = 30;

ws1.mergeCells("A2:I2");
ws1.getCell("A2").value = "策略：优先推进 100% 无客户定制的 208/209/211 与中性箱盒（覆盖二期主体金额）；客户专属定制箱盒留待二期后半段按客户分组挂接。";
ws1.getCell("A2").font = { name: "PingFang SC", size: 9, color: { argb: "4B5563" } };
ws1.getRow(2).height = 20;
ws1.addRow([]).height = 8;

styleHeader(
  ws1.addRow([
    "物料组", "大类名称", "活跃SKU数", "6个月总金额(¥)", "通用/中性SKU数",
    "通用/中性金额(¥)", "客户定制金额(¥)", "通用金额占比", "二期建议推进顺序",
  ])
);

const grpOrder = [
  ["208", "防静电袋 / 铝箔袋", "二期首批（100% 通用，2大主力料占96%）"],
  ["209", "干燥剂 / 温湿度卡", "二期首批（注意 N209000003 按罐计，须换算罐/K）"],
  ["211", "保护带 / 泡棉海绵", "二期首批（按13寸/7寸盘宽精准对应封装）"],
  ["205", "内盒 / 内卡", "中性盒入二期首批；客户定制盒留二期后半段"],
  ["204", "外箱", "中性箱入二期首批；客户定制箱留二期后半段"],
];

let tSku = 0, tAmt = 0, tGenSku = 0, tGenAmt = 0, tCusAmt = 0;
grpOrder.forEach(([g, label, advice], idx) => {
  const allG = activeItems.filter((x) => x.grpNo === g);
  const genG = allG.filter((x) => !x.isCustom);
  const cusG = allG.filter((x) => x.isCustom);
  const sumA = allG.reduce((s, x) => s + x.amt, 0);
  const sumGA = genG.reduce((s, x) => s + x.amt, 0);
  const sumCA = cusG.reduce((s, x) => s + x.amt, 0);
  tSku += allG.length; tAmt += sumA; tGenSku += genG.length; tGenAmt += sumGA; tCusAmt += sumCA;

  const r = ws1.addRow([
    g, label, allG.length, sumA, genG.length, sumGA, sumCA, sumA > 0 ? sumGA / sumA : 0, advice,
  ]);
  styleRow(r, idx % 2 === 1, false);
  r.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
  [3, 4, 5, 6, 7, 8].forEach((c) => (r.getCell(c).alignment = { vertical: "middle", horizontal: "right" }));
  [4, 6, 7].forEach((c) => (r.getCell(c).numFmt = "#,##0.00"));
  r.getCell(8).numFmt = "0.0%";
});

const tot1 = ws1.addRow([
  "合计", "二期 A 类外包材合计", tSku, tAmt, tGenSku, tGenAmt, tCusAmt, tAmt > 0 ? tGenAmt / tAmt : 0,
  `通用部分占 ${(tGenAmt / tAmt * 100).toFixed(1)}%（年化约 ¥${(tGenAmt * 2 / 10000).toFixed(1)}万）`,
]);
styleRow(tot1, false, true);
[3, 4, 5, 6, 7, 8].forEach((c) => (tot1.getCell(c).alignment = { vertical: "middle", horizontal: "right" }));
[4, 6, 7].forEach((c) => (tot1.getCell(c).numFmt = "#,##0.00"));
tot1.getCell(8).numFmt = "0.0%";

ws1.columns = [
  { width: 10 }, { width: 20 }, { width: 11 }, { width: 16 }, { width: 14 },
  { width: 16 }, { width: 16 }, { width: 13 }, { width: 42 },
];

// ---------- Sheet 2: 主力封装通用单耗基准(待确认) ----------
const ws2 = wb.addWorksheet("主力封装单耗基准(待确认)", { views: [{ state: "frozen", ySplit: 3 }] });
ws2.mergeCells("A1:L1");
ws2.getCell("A1").value = "主力封装「二期通用外包材」每 1K 理论单耗基准表（供包装部 / 工程部核对确认）";
ws2.getCell("A1").font = { name: "PingFang SC", size: 13, bold: true, color: { argb: "111827" } };
ws2.getRow(1).height = 28;

ws2.mergeCells("A2:L2");
ws2.getCell("A2").value = "说明：以下理论单耗按「1 盘装 1 袋 + 1 根保护带 + 1 包干燥剂 + 1 片温湿度卡」推算；⚠️ N209000003 温湿度卡系统按「罐」计，需包装部确认每罐片数（如 250片/罐）后换算！";
ws2.getCell("A2").font = { name: "PingFang SC", size: 9, color: { argb: COLORS.warnText } };
ws2.getRow(2).height = 20;

styleHeader(
  ws2.addRow([
    "主力封装", "卷盘规格", "每盘装数\n(K/盘)", "防静电铝箔袋\n(料号 / 每1K用量)",
    "黑色保护带\n(料号 / 每1K用量)", "干燥剂\n(料号 / 每1K用量)",
    "温湿度卡\n(片/K, 需换算罐/K)", "中性内盒\n(料号 / 盒装数)", "中性外箱\n(料号 / 箱装数)",
    "气泡棉/海绵条\n(建议口径)", "包装部核对结论\n(一致 / 需改)", "备注 / 依据",
  ]),
  34
);

const pkgBenchmarks = [
  [
    "TO-252", "13×16mm 蓝/黑盘", "2.5K",
    "N208000003 (400×440)\n0.400 个/K",
    "N211000006 (1×16×1080)\n0.400 根/K",
    "N209000004 (10g)\n0.400 包/K",
    "N209000003 (按罐)\n0.400 片/K (待除片/罐)",
    "N205000035 中性-252内盒\n5K/盒 (0.200/K)",
    "N204000041 中性-252外箱\n25K/箱 (0.040/K)",
    "N211000001 / 海绵条\n按箱填隙(待确认)",
    "", "已核对工艺卡 TK-OEM-2315 (2.5K盘/5K盒/25K箱)",
  ],
  [
    "PDFN5×6", "13×12mm 蓝盘", "5K (或4K)",
    "N208000003 (400×440)\n0.200 个/K (5K盘)",
    "N211000008 (1×12×1080)\n0.200 根/K (5K盘)",
    "N209000004 (10g)\n0.200 包/K",
    "N209000003 (按罐)\n0.200 片/K (待除片/罐)",
    "N205000004 或 252内盒\n待确认每盒盘数",
    "N204000004 或 252外箱\n待确认每箱盒数",
    "气泡棉 / 海绵条\n待确认",
    "", "4K 盘机型按 0.250/K 对应调整",
  ],
  [
    "PDFN3×3", "13×12mm 蓝盘", "5K (或3K)",
    "N208000003 (400×440)\n0.200 个/K (5K盘)",
    "N211000008 (1×12×1080)\n0.200 根/K (5K盘)",
    "N209000004 (10g)\n0.200 包/K",
    "N209000003 (按罐)\n0.200 片/K (待除片/罐)",
    "待确认中性内盒料号与盘数",
    "待确认中性外箱料号与盒数",
    "气泡棉 / 海绵条\n待确认",
    "", "3K 盘机型按 0.333/K 对应调整",
  ],
  [
    "TOLL", "13×24mm 蓝盘", "2K",
    "N208000003 (400×440)\n0.500 个/K",
    "N211000013 (1×24.5×1300)\n0.500 根/K",
    "N209000004 (10g)\n0.500 包/K",
    "N209000003 (按罐)\n0.500 片/K (待除片/罐)",
    "N205000039 中性内盒(TOLL)\n2K/盒 (0.500/K)",
    "N204002044 中性外箱(TOLL)\n10K/箱 (0.100/K)",
    "按需填隙(待确认)",
    "", "已核对工程部 TOLL 10KK 目标表",
  ],
  [
    "SOT-23 / 3L / 5L / 6L", "7×8mm 蓝盘", "3K",
    "N208000002 (230×250)\n待确认(是否每盘装袋)",
    "N211000005 (1×8.4×602)\n0.333 根/K",
    "N209000002 (5g)\n待确认(MSL1或3)",
    "待确认(7寸盘是否放卡)",
    "N205000007 内盒(塑封)\n待确认盘/盒(如10盘=30K)",
    "N204000006 外箱(塑封)\n待确认盒/箱(如4盒=120K)",
    "N205000028 内卡\n+ 海绵条(待确认)",
    "", "需确认 7 寸小信号是否抽真空/放干燥剂",
  ],
  [
    "SOD-123 / 323 / 523", "7×8mm 蓝盘", "3K (或5K/8K/10K)",
    "N208000002 (230×250)\n按盘装数 1/盘装K",
    "N211000005 (1×8.4×602)\n按盘装数 1/盘装K",
    "N209000002 (5g)\n待确认",
    "待确认(7寸盘是否放卡)",
    "N205000007 内盒(塑封)\n按盘装数推算",
    "N204000006 外箱(塑封)\n按盒装数推算",
    "N205000028 内卡\n+ 海绵条(待确认)",
    "", "5K/8K/10K 盘按实际盘装数折算",
  ],
  [
    "DFN1006", "7×8mm 蓝盘", "10K",
    "N208000002 (230×250)\n0.100 个/K",
    "N211000005 (1×8.4×602)\n0.100 根/K",
    "N209000002 (5g)\n待确认",
    "待确认",
    "N205000007 内盒(塑封)\n待确认盘/盒",
    "N204000006 外箱(塑封)\n待确认盒/箱",
    "海绵条(待确认)",
    "", "10K/盘单耗极低，精度 4 位完全够用",
  ],
  [
    "LL-34 (玻封)", "7×8mm 蓝盘", "2.5K / 3K / 5K",
    "视客户/常规不抽真空\n(待玻封确认)",
    "N211000005 (1×8.4×602)\n按盘装数",
    "常规不放(待确认)",
    "常规不放(待确认)",
    "N205000003 中性内盒(玻封)\n待确认盘/盒",
    "N204000002 中性外箱(玻封)\n待确认盒/箱",
    "海绵条(待确认)",
    "", "玻封中性盒/箱近6月领用 ¥1.74 万",
  ],
  [
    "LL-41 (玻封)", "13×12mm 蓝盘", "5K",
    "视客户/常规不抽真空\n(待玻封确认)",
    "N211000008 (1×12×1080)\n0.200 根/K",
    "常规不放(待确认)",
    "常规不放(待确认)",
    "N205000004 5K内盒(1W)\n待确认",
    "N204000004 中性外箱(50K)\n0.020 个/K",
    "海绵条(待确认)",
    "", "1W 50K 装中性外箱近6月领用 1,900 个",
  ],
];

pkgBenchmarks.forEach((rowVals, idx) => {
  const r = ws2.addRow(rowVals);
  styleRow(r, idx % 2 === 1, false);
  r.height = 34;
  r.eachCell((c) => {
    c.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  });
  r.getCell(1).font = { name: "PingFang SC", size: 10, bold: true, color: { argb: "111827" } };
  r.getCell(3).alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  r.getCell(11).fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.blueFill } };
});

ws2.columns = [
  { width: 18 }, { width: 15 }, { width: 13 }, { width: 22 }, { width: 23 }, { width: 18 },
  { width: 22 }, { width: 23 }, { width: 23 }, { width: 18 }, { width: 16 }, { width: 28 },
];

// ---------- Sheet 3: 通用外包材 SKU 明细 ----------
const ws3 = wb.addWorksheet("通用外包材SKU明细", { views: [{ state: "frozen", ySplit: 1 }] });
styleHeader(
  ws3.addRow([
    "物料组", "大类名称", "物料编码", "物料名称", "规格型号", "单位",
    "6个月领用次数", "6个月领用总量", "6个月领用金额(¥)", "参考均价(¥)", "重点注意事项",
  ])
);

genericItems.forEach((x, idx) => {
  let note = "";
  if (x.num === "N209000003") note = "⚠️ 系统单位按「罐」计量（25罐/箱），入BOM必须除以每罐片数！";
  else if (x.num === "N208000006") note = "按包（100个/包）计量，样品袋可不入量产BOM";
  else if (x.amt < 1000) note = "半年金额 < ¥1,000，低价值可暂不入BOM";

  const r = ws3.addRow([
    x.grpNo, x.grpName, x.num, x.name, x.spec, x.unit,
    x.cnt, x.qty, x.amt, x.avgPrice, note,
  ]);
  styleRow(r, idx % 2 === 1, false);
  r.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
  r.getCell(6).alignment = { vertical: "middle", horizontal: "center" };
  [7, 8, 9, 10].forEach((c) => (r.getCell(c).alignment = { vertical: "middle", horizontal: "right" }));
  r.getCell(8).numFmt = "#,##0.00";
  r.getCell(9).numFmt = "#,##0.00";
  r.getCell(10).numFmt = "#,##0.0000";
  if (x.num === "N209000003") {
    r.getCell(11).fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.warnFill } };
    r.getCell(11).font = { name: "PingFang SC", size: 10, bold: true, color: { argb: COLORS.warnText } };
  }
});

ws3.columns = [
  { width: 9 }, { width: 14 }, { width: 14 }, { width: 28 }, { width: 34 }, { width: 7 },
  { width: 13 }, { width: 14 }, { width: 16 }, { width: 13 }, { width: 42 },
];

// ---------- Sheet 4: 客户定制箱盒清单 ----------
const ws4 = wb.addWorksheet("客户定制箱盒(留二期后半段)", { views: [{ state: "frozen", ySplit: 1 }] });
styleHeader(
  ws4.addRow([
    "物料组", "大类名称", "物料编码", "物料名称", "规格型号", "单位",
    "6个月领用次数", "6个月领用总量", "6个月领用金额(¥)", "参考均价(¥)",
  ])
);

customItems.forEach((x, idx) => {
  const r = ws4.addRow([
    x.grpNo, x.grpName, x.num, x.name, x.spec, x.unit, x.cnt, x.qty, x.amt, x.avgPrice,
  ]);
  styleRow(r, idx % 2 === 1, false);
  r.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
  r.getCell(6).alignment = { vertical: "middle", horizontal: "center" };
  [7, 8, 9, 10].forEach((c) => (r.getCell(c).alignment = { vertical: "middle", horizontal: "right" }));
  r.getCell(8).numFmt = "#,##0.00";
  r.getCell(9).numFmt = "#,##0.00";
  r.getCell(10).numFmt = "#,##0.0000";
});

ws4.columns = [
  { width: 9 }, { width: 14 }, { width: 14 }, { width: 28 }, { width: 34 }, { width: 7 },
  { width: 13 }, { width: 14 }, { width: 16 }, { width: 13 },
];

const outPath = path.resolve(process.cwd(), "output", "2026-12-27_二期A类通用外包材单耗基准表.xlsx");
await wb.xlsx.writeFile(outPath);

console.log("\n========================================================");
console.log(`✅ 二期通用外包材单耗基准表已生成: ${outPath}`);
console.log(`  活跃外包材合计: ${tSku} SKU | 6个月 ¥${tAmt.toFixed(2)}`);
console.log(`  其中通用/中性:  ${tGenSku} SKU | 6个月 ¥${tGenAmt.toFixed(2)} (${(tGenAmt / tAmt * 100).toFixed(1)}%)`);
console.log(`  其中客户定制:   ${customItems.length} SKU | 6个月 ¥${tCusAmt.toFixed(2)} (${(tCusAmt / tAmt * 100).toFixed(1)}%)`);
console.log("========================================================");
