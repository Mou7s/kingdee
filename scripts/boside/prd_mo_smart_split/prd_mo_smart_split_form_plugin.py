# -*- coding: utf-8 -*-
"""
PRD_MO（生产订单）表单插件：一键智能拆单（按封装标准批 + 自动合并小尾数）
挂载位置：BOSIDE -> 生产订单(PRD_MO) -> 表单属性 -> 表单插件（Python插件）
按钮标识：F_ADKB_SmartSplit（建议名称：智能拆单，放在单据体或表头工具栏）
配置来源：基础管理 -> 辅助资料 -> 封装拆单标准（FNUMBER = 'MO_PKG_SPLIT'）
  - FNUMBER      = 封装（匹配物料规格首段，如 TO-252、SOD-123、LL-34）
  - FDESCRIPTION = 标准整批(K)/尾数合并红线(%)，如 13.44/30（留空默认 30%）
"""

import clr
clr.AddReference("System")
clr.AddReference("System.Data")
clr.AddReference("Kingdee.BOS")
clr.AddReference("Kingdee.BOS.Core")
clr.AddReference("Kingdee.BOS.App")

from System import Decimal, Math, Action
from Kingdee.BOS.Core.DynamicForm import MessageBoxOptions, MessageBoxResult
from Kingdee.BOS.App.Data import DBUtils

BTN_KEY = "F_ADKB_SmartSplit"
DEFAULT_MERGE_RATE = Decimal(0.30)


def _load_pkg_rules(ctx):
    """从辅助资料 MO_PKG_SPLIT 读取所有已审核未禁用的封装拆单标准"""
    sql = """
    SELECT e.FNUMBER, l.FDATAVALUE, l.FDESCRIPTION
    FROM T_BAS_ASSISTANTDATA a
    JOIN T_BAS_ASSISTANTDATAENTRY e ON a.FID = e.FID
    JOIN T_BAS_ASSISTANTDATAENTRY_L l ON e.FENTRYID = l.FENTRYID AND l.FLOCALEID = 2052
    WHERE a.FNUMBER = 'MO_PKG_SPLIT'
      AND e.FDOCUMENTSTATUS = 'C'
      AND e.FFORBIDSTATUS = 'A'
    """
    ds = DBUtils.ExecuteDataSet(ctx, sql)
    rules = {}
    if ds is None or ds.Tables.Count == 0:
        return rules
    for row in ds.Tables[0].Rows:
        pkg = str(row["FNUMBER"]).strip()
        desc = str(row["FDESCRIPTION"] or "").strip()
        val = str(row["FDATAVALUE"] or "").strip()
        std_qty = None
        rate = DEFAULT_MERGE_RATE
        # 优先解析备注 "标准批/红线%"，例如 "13.44/30"
        if "/" in desc:
            parts = desc.split("/")
            try:
                std_qty = Decimal.Parse(parts[0].strip())
                if len(parts) >= 2 and parts[1].strip():
                    rate = Decimal.Parse(parts[1].strip()) / Decimal(100)
            except:
                std_qty = None
        # 回退解析名称 "封装=标准批"
        if std_qty is None and "=" in val:
            try:
                std_qty = Decimal.Parse(val.split("=")[-1].strip())
            except:
                std_qty = None
        if pkg and std_qty is not None and std_qty > Decimal(0):
            rules[pkg.upper()] = (pkg, std_qty, rate)
    return rules


def _match_pkg_rule(spec, rules):
    """按物料规格首段匹配封装规则：先精确匹配，再按空格首词匹配（兼容 LL-34 HL 等）"""
    if not spec:
        return None
    first_seg = str(spec).split("/")[0].strip()
    if not first_seg:
        return None
    u = first_seg.upper()
    if u in rules:
        return rules[u]
    head_token = u.split()[0]
    if head_token in rules:
        return rules[head_token]
    return None


def _calc_split_plan(total_qty, std_qty, merge_rate):
    """
    计算智能拆单方案（精确到 3 位小数）：
    返回 (quantities_list, merged_flag, tail_qty)
    约定：第 1 行为尾数行或合并尾数行，后续行为标准整批（与现行流程单 WD_text 口径一致）
    """
    threshold = Math.Round(std_qty * merge_rate, 6)
    if total_qty <= std_qty + threshold:
        return [total_qty], False, Decimal(0)

    n = int(Math.Floor(total_qty / std_qty))
    r = Math.Round(total_qty - Decimal(n) * std_qty, 3)

    if r <= Decimal(0):
        return [std_qty for _ in range(n)], False, Decimal(0)
    elif r <= threshold:
        # 尾数 <= 红线：合并进第 1 行
        first_qty = Math.Round(std_qty + r, 3)
        return [first_qty] + [std_qty for _ in range(n - 1)], True, r
    else:
        # 尾数 > 红线：第 1 行独立尾单，其余 n 行标准整批
        return [r] + [std_qty for _ in range(n)], False, r


def BarItemClick(e):
    if str(e.BarItemKey).upper() != BTN_KEY.upper():
        return

    doc_status = str(this.Model.GetValue("FDocumentStatus") or "")
    if doc_status in ("B", "C"):
        this.View.ShowErrMessage("仅草稿/重新审核状态的生产订单允许执行【智能拆单】！")
        return

    row_idx = this.Model.GetEntryCurrentRowIndex("FTreeEntity")
    if row_idx < 0:
        this.View.ShowErrMessage("请先选中需要拆单的生产订单明细行！")
        return

    mat = this.Model.GetValue("FMaterialId", row_idx)
    if mat is None:
        this.View.ShowErrMessage("当前行未选择物料，无法拆单！")
        return

    raw_qty = this.Model.GetValue("FQty", row_idx)
    total_qty = Decimal.Parse(str(raw_qty or "0"))
    if total_qty <= Decimal(0):
        this.View.ShowErrMessage("当前行数量必须大于 0！")
        return

    spec = ""
    try:
        spec = str(mat["Specification"])
    except:
        spec = ""

    rules = _load_pkg_rules(this.Context)
    hit = _match_pkg_rule(spec, rules)
    if hit is None:
        pkg_txt = str(spec).split("/")[0].strip() if spec else "(空)"
        this.View.ShowErrMessage(
            "未在辅助资料【封装拆单标准(MO_PKG_SPLIT)】中找到封装「{0}」的标准批量，请先维护后再拆单！".format(pkg_txt)
        )
        return

    pkg_name, std_qty, merge_rate = hit
    plan, merged, tail_qty = _calc_split_plan(total_qty, std_qty, merge_rate)

    if len(plan) <= 1:
        this.View.ShowMessage(
            "封装【{0}】标准整批 {1}K（合并红线 {2}%），当前总数 {3}K 无需拆单。".format(
                pkg_name, std_qty, int(merge_rate * Decimal(100)), total_qty
            )
        )
        return

    if merged:
        summary = (
            "封装：{0} | 标准整批：{1}K | 合并红线：{2}%\n"
            "当前总数：{3}K（余数 {4}K ≤ 红线，已自动合并进第 1 行）\n\n"
            "拆单结果（共 {5} 行）：\n"
            "  · 第 1 行：{6}K（含合并尾数）\n"
            "  · 其余 {7} 行：每行 {8}K\n\n"
            "确认执行智能拆单？"
        ).format(
            pkg_name, std_qty, int(merge_rate * Decimal(100)),
            total_qty, tail_qty, len(plan), plan[0], len(plan) - 1, std_qty
        )
    elif tail_qty == Decimal(0):
        summary = (
            "封装：{0} | 标准整批：{1}K\n"
            "当前总数：{2}K（整除，无尾数）\n\n"
            "拆单结果（共 {3} 行）：每行 {4}K\n\n"
            "确认执行智能拆单？"
        ).format(pkg_name, std_qty, total_qty, len(plan), std_qty)
    else:
        summary = (
            "封装：{0} | 标准整批：{1}K | 合并红线：{2}%\n"
            "当前总数：{3}K（余数 {4}K > 红线，独立出尾单）\n\n"
            "拆单结果（共 {5} 行）：\n"
            "  · 第 1 行：{6}K（尾单）\n"
            "  · 其余 {7} 行：每行 {8}K\n\n"
            "确认执行智能拆单？"
        ).format(
            pkg_name, std_qty, int(merge_rate * Decimal(100)),
            total_qty, tail_qty, len(plan), plan[0], len(plan) - 1, std_qty
        )

    def _on_confirm(result):
        if result != MessageBoxResult.OK:
            return
        # 1. 更新当前行为第 1 批数量
        this.Model.SetValue("FQty", plan[0], row_idx)
        this.View.InvokeFieldUpdateService("FQty", row_idx)
        # 2. 复制后续行并赋值标准整批
        for i in range(1, len(plan)):
            target_idx = row_idx + i
            this.Model.CopyEntryRow("FTreeEntity", row_idx, target_idx, True)
            this.Model.SetValue("FQty", plan[i], target_idx)
            this.View.InvokeFieldUpdateService("FQty", target_idx)
        this.View.UpdateView("FTreeEntity")
        this.View.ShowMessage("智能拆单完成，共拆为 {0} 行，请检查后保存提交。".format(len(plan)))

    this.View.ShowMessage(summary, MessageBoxOptions.OKCancel, Action[MessageBoxResult](_on_confirm))
