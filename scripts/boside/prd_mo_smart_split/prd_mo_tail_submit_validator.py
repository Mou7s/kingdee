# -*- coding: utf-8 -*-
"""
PRD_MO（生产订单）服务插件：提交 30% 小尾数硬拦截（兜底防呆）
挂载位置：BOSIDE -> 生产订单(PRD_MO) -> 操作列表 -> Submit(提交) -> 服务插件（Python插件）
规则：同张生产订单、同一物料拆成 >= 2 行时，任一行数量低于该封装标准批的合并红线（默认 30%），
      直接报错拦截提交，防止手工拆单漏合并小尾数。
配置来源：基础管理 -> 辅助资料 -> 封装拆单标准（FNUMBER = 'MO_PKG_SPLIT'）
"""

import clr
clr.AddReference("System")
clr.AddReference("System.Data")
clr.AddReference("Kingdee.BOS")
clr.AddReference("Kingdee.BOS.Core")
clr.AddReference("Kingdee.BOS.App")

from System import Decimal, Math
from Kingdee.BOS.App.Data import DBUtils

DEFAULT_MERGE_RATE = Decimal(0.30)


def OnPreparePropertys(e):
    e.FieldKeys.Add("FMaterialId")
    e.FieldKeys.Add("FQty")
    e.FieldKeys.Add("FSeq")


def _load_pkg_rules(ctx):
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
        if "/" in desc:
            parts = desc.split("/")
            try:
                std_qty = Decimal.Parse(parts[0].strip())
                if len(parts) >= 2 and parts[1].strip():
                    rate = Decimal.Parse(parts[1].strip()) / Decimal(100)
            except:
                std_qty = None
        if std_qty is None and "=" in val:
            try:
                std_qty = Decimal.Parse(val.split("=")[-1].strip())
            except:
                std_qty = None
        if pkg and std_qty is not None and std_qty > Decimal(0):
            rules[pkg.upper()] = (pkg, std_qty, rate)
    return rules


def _match_pkg_rule(spec, rules):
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


def BeforeExecuteOperationTransaction(e):
    if e.SelectedRows is None or e.SelectedRows.Count == 0:
        return

    rules = _load_pkg_rules(this.Context)
    errors = []

    for srow in e.SelectedRows:
        bill = srow.DataEntity
        if bill is None:
            continue
        bill_no = str(bill["BillNo"] or "")
        entries = bill["TreeEntity"]
        if entries is None or entries.Count < 2:
            continue

        # 按同一物料分组检查多行拆单
        by_mat = {}
        for row in entries:
            mat = row["MaterialId"]
            if mat is None:
                continue
            mat_id = str(mat["Id"])
            mat_no = str(mat["Number"] or "")
            spec = str(mat["Specification"] or "")
            qty = Decimal.Parse(str(row["Qty"] or "0"))
            seq = int(row["Seq"] or 0)
            if mat_id not in by_mat:
                by_mat[mat_id] = {"mat_no": mat_no, "spec": spec, "rows": []}
            by_mat[mat_id]["rows"].append((seq, qty))

        for mat_id, info in by_mat.items():
            mat_rows = info["rows"]
            if len(mat_rows) < 2:
                continue

            hit = _match_pkg_rule(info["spec"], rules)
            if hit is not None:
                pkg_name, std_qty, merge_rate = hit
            else:
                # 未配置封装时，兜底取同单同物料最大行数量作标准批，红线默认 30%
                pkg_name = str(info["spec"]).split("/")[0].strip() or info["mat_no"]
                std_qty = max([q for _, q in mat_rows])
                merge_rate = DEFAULT_MERGE_RATE

            if std_qty <= Decimal(0):
                continue

            min_allowed = Math.Round(std_qty * merge_rate, 3)
            pct_int = int(merge_rate * Decimal(100))

            for seq, qty in mat_rows:
                if Decimal(0) < qty <= min_allowed:
                    suggest_merged = Math.Round(std_qty + qty, 3)
                    errors.append(
                        "单据【{0}】第 {1} 行物料 {2}（封装 {3}）数量 {4}K ≤ 标准整批({5}K)的 {6}%（{7}K），"
                        "请合并至上一行（建议 {8}K）或使用【智能拆单】后再提交！".format(
                            bill_no, seq, info["mat_no"], pkg_name,
                            qty, std_qty, pct_int, min_allowed, suggest_merged
                        )
                    )

    if len(errors) > 0:
        raise Exception("\n".join(errors))
