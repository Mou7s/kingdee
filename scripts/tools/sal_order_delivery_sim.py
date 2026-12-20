# -*- coding: utf-8 -*-
"""
销售订单「交期试算」一键正排表单插件 v3（支持工作日历排除周日与节假日 + 多 BOM 逐版并行正排对比，纯只读查询）

挂载位置：
  BOSIDE -> 供应链 > 销售管理 > 销售订单（扩展 ID: 69908226-8196-4f5a-b1a5-5b135f6c1172）
  -> 批量编辑字段属性 -> 表单属性 -> 表单插件 -> SaleOrderDeliverySim（覆盖粘贴后保存）

v3 升级（2026-12-17）：
  1. 接入金蝶工厂工作日历（T_ENG_WORKCAL / T_ENG_WORKCALDATA，纯 KSQL 无 WITH CTE）；
  2. 若金蝶日历暂未维护休息日（或超出日历覆盖期末），自动启用内置兜底：跳过全部周日 + 2027 国家法定节假日；
     一旦金蝶 WTC000001 维护好休息日，插件自动无缝以金蝶日历为准；
  3. 成品封测提前期、委外划片 5 天、采购提前期全部按工作日顺延；在途 PO 到货日或 0 天提前期落休息日时顺延至下一工作日。

v2 升级（2026-12-16）：
  1. 兼容金蝶 KSQL（全程无 WITH CTE）；
  2. 识别销售订单行当前指定的 BOM版本(FBomId)，并在弹窗中显示 BOM编号 + BOM简称(如 共晶/点胶)；
  3. 遇到「一料多 BOM」（如 113 个点胶 vs 共晶并行料号）时，自动把该成品的全部有效 BOM（最多展示前 6 个，
     必含订单当前版）逐版并行正排，按「最早可交日期」从快到慢并列展示，直接标出哪个版本齐料最快！
"""

import clr

clr.AddReference("System")
clr.AddReference("System.Data")
clr.AddReference("Kingdee.BOS")
clr.AddReference("Kingdee.BOS.Core")
clr.AddReference("Kingdee.BOS.DataEntity")

from System import *
from System.Data import *
from Kingdee.BOS import *
from Kingdee.BOS.Core import *
from Kingdee.BOS.Orm.DataEntity import *
from System.Collections.Generic import List

try:
    clr.AddReference("Kingdee.BOS.ServiceHelper")
    from Kingdee.BOS.ServiceHelper import *
except:
    pass


BUTTON_KEY = "F_UNW_CALCDELIVERY"

MRP_STOCKS = (
    "CK003", "CTK01", "CTK02", "CTK03", "CTK08", "CTK09",
    "CTK10", "CTK11", "CTK12", "CTK13", "CTK20",
)
FG_STOCKS = (
    "CTK10", "CTK11", "CTK12", "CTK13", "CTK20",
    "CTK09", "CTK01", "CTK02", "CTK08", "CK003",
)
MAX_BOMS_SHOW = 6

# 2027 年中国国家法定节假日兜底清单（13天法定日，不含调休；超出金蝶工厂日历覆盖期时启用）
BUILTIN_HOLIDAYS_2027 = set([
    # 元旦 (1天)
    u"2027-01-01",
    # 春节 (除夕至初三，4天)
    u"2027-02-05", u"2027-02-06", u"2027-02-07", u"2027-02-08",
    # 清明 (1天)
    u"2027-04-05",
    # 劳动节 (2天)
    u"2027-05-01", u"2027-05-02",
    # 端午 (1天)
    u"2027-06-09",
    # 中秋 (1天)
    u"2027-09-15",
    # 国庆 (3天)
    u"2027-10-01", u"2027-10-02", u"2027-10-03",
])


def _extract_id(val):
    if val is None or val == DBNull.Value:
        return 0
    try:
        if hasattr(val, "Contains") and val.Contains("Id"):
            return int(val["Id"] or 0)
    except:
        pass
    try:
        return int(val["Id"] or 0)
    except:
        pass
    try:
        return int(val)
    except:
        return 0


def _norm(val):
    if val is None or val == DBNull.Value:
        return u""
    try:
        return unicode(val).strip()
    except:
        return str(val).strip()


def _to_date(val):
    if val is None or val == DBNull.Value:
        return None
    try:
        if isinstance(val, DateTime):
            return val.Date
        return DateTime.Parse(str(val)).Date
    except:
        return None


def _fmt_date(dt):
    if dt is None:
        return u"未填"
    return dt.ToString("yyyy-MM-dd")


def _query_ds(ctx, sql):
    return DBServiceHelper.ExecuteDataSet(ctx, sql)


class WorkCalendar(object):
    """
    工厂工作日历计算器：
    - 若金蝶 T_ENG_WORKCALDATA 已维护休息日(FISWORKTIME='0')，覆盖期内严格以金蝶日历为准；
    - 若金蝶日历暂为空壳(0 天休息日)或日期超出日历最大日期，自动兜底跳过周日 + 2027 法定节假日。
    """

    def __init__(self, k3_off_days, k3_max_day):
        self.k3_off_days = k3_off_days or set()
        self.k3_max_day = k3_max_day
        self.use_k3 = len(self.k3_off_days) > 0

    def is_off_day(self, dt):
        if dt is None:
            return False
        if self.use_k3 and self.k3_max_day is not None and dt <= self.k3_max_day:
            return _fmt_date(dt) in self.k3_off_days
        if dt.DayOfWeek == DayOfWeek.Sunday:
            return True
        return _fmt_date(dt) in BUILTIN_HOLIDAYS_2027

    def next_workday(self, dt):
        cur = dt
        guard = 0
        while self.is_off_day(cur) and guard < 60:
            cur = cur.AddDays(1)
            guard += 1
        return cur

    def add_workdays(self, start_dt, workdays):
        cur = self.next_workday(start_dt)
        days = int(workdays or 0)
        if days <= 0:
            return cur
        added = 0
        guard = 0
        while added < days and guard < 800:
            cur = cur.AddDays(1)
            guard += 1
            if not self.is_off_day(cur):
                added += 1
        return cur


def _load_work_calendar(ctx, org_id, today):
    """
    从金蝶工厂日历加载非工作日与最大覆盖日期（纯 KSQL，无 WITH CTE）。
    """
    k3_off_days = set()
    k3_max_day = None
    start_str = _fmt_date(today)
    end_str = _fmt_date(today.AddDays(400))
    try:
        sql_off = """
SELECT DISTINCT d.FDAY
FROM T_ENG_WORKCALDATA d
WHERE d.FID = (
    SELECT TOP 1 CASE WHEN ISNULL(c.FSTDCALID, 0) > 0 THEN c.FSTDCALID ELSE c.FID END
    FROM T_ENG_WORKCAL c
    WHERE c.FUSEORGID = %d
      AND c.FDOCUMENTSTATUS = 'C'
      AND c.FFORBIDSTATUS = 'A'
    ORDER BY CASE WHEN c.FCALUSERTYPE = 'ORG_Organizations' AND c.FCALUSERID = %d THEN 0 ELSE 1 END,
             c.FID ASC
)
  AND d.FDAY >= '%s'
  AND d.FDAY <= '%s'
  AND d.FISWORKTIME = '0'
ORDER BY d.FDAY ASC
""" % (org_id, org_id, start_str, end_str)
        ds_off = _query_ds(ctx, sql_off)
        if ds_off is not None and ds_off.Tables.Count > 0:
            for dr in ds_off.Tables[0].Rows:
                dt = _to_date(dr["FDAY"])
                if dt is not None:
                    k3_off_days.add(_fmt_date(dt))

        sql_max = """
SELECT MAX(d.FDAY) AS MAX_DAY
FROM T_ENG_WORKCALDATA d
WHERE d.FID = (
    SELECT TOP 1 CASE WHEN ISNULL(c.FSTDCALID, 0) > 0 THEN c.FSTDCALID ELSE c.FID END
    FROM T_ENG_WORKCAL c
    WHERE c.FUSEORGID = %d
      AND c.FDOCUMENTSTATUS = 'C'
      AND c.FFORBIDSTATUS = 'A'
    ORDER BY CASE WHEN c.FCALUSERTYPE = 'ORG_Organizations' AND c.FCALUSERID = %d THEN 0 ELSE 1 END,
             c.FID ASC
)
""" % (org_id, org_id)
        ds_max = _query_ds(ctx, sql_max)
        if ds_max is not None and ds_max.Tables.Count > 0 and ds_max.Tables[0].Rows.Count > 0:
            k3_max_day = _to_date(ds_max.Tables[0].Rows[0]["MAX_DAY"])
    except:
        pass
    return WorkCalendar(k3_off_days, k3_max_day)


def _load_all_valid_boms(ctx, org_id, parent_ids):
    """
    返回 {parent_mat_id: [ {'bom_id': int, 'bom_no': unicode, 'bom_name': unicode, 'children': [(cid, ratio), ...]}, ... ]}
    按 FNUMBER DESC, FID DESC 排序，兼容 KSQL（无 CTE）。
    """
    res = {}
    if not parent_ids:
        return res
    ids_sql = ",".join([str(x) for x in parent_ids])
    sql = """
SELECT b.FMATERIALID AS PARENT_ID,
       b.FID AS BOM_ID,
       b.FNUMBER AS BOM_NO,
       ISNULL(bl.FNAME, '') AS BOM_NAME,
       c.FMATERIALID AS CHILD_ID,
       c.FNUMERATOR,
       c.FDENOMINATOR,
       ISNULL(c.FSCRAPRATE, 0) AS FSCRAPRATE
FROM T_ENG_BOM b
LEFT JOIN T_ENG_BOM_L bl ON bl.FID = b.FID AND bl.FLOCALEID = 2052
JOIN T_ENG_BOMCHILD c ON c.FID = b.FID
WHERE b.FUSEORGID = %d
  AND b.FDOCUMENTSTATUS = 'C'
  AND b.FFORBIDSTATUS = 'A'
  AND b.FMATERIALID IN (%s)
ORDER BY b.FMATERIALID, b.FNUMBER DESC, b.FID DESC, c.FSEQ ASC
""" % (org_id, ids_sql)
    ds = _query_ds(ctx, sql)
    bom_idx = {}
    if ds is not None and ds.Tables.Count > 0:
        for dr in ds.Tables[0].Rows:
            pid = int(dr["PARENT_ID"])
            bid = int(dr["BOM_ID"])
            bno = _norm(dr["BOM_NO"])
            bname = _norm(dr["BOM_NAME"])
            cid = int(dr["CHILD_ID"])
            num = float(dr["FNUMERATOR"] or 0.0)
            den = float(dr["FDENOMINATOR"] or 1.0)
            scrap = float(dr["FSCRAPRATE"] or 0.0)
            if den <= 0.0:
                den = 1.0
            ratio = (num / den) * (1.0 + scrap / 100.0)
            if ratio <= 0.0:
                continue
            key = (pid, bid)
            if key not in bom_idx:
                entry = {"bom_id": bid, "bom_no": bno, "bom_name": bname, "children": []}
                bom_idx[key] = entry
                if pid not in res:
                    res[pid] = []
                res[pid].append(entry)
            bom_idx[key]["children"].append((cid, ratio))
    return res


def _load_mat_info(ctx, org_id, mat_ids):
    info = {}
    if not mat_ids:
        return info
    ids_sql = ",".join([str(x) for x in mat_ids])
    mrp_sql = ",".join(["'%s'" % s for s in MRP_STOCKS])
    fg_sql = ",".join(["'%s'" % s for s in FG_STOCKS])
    sql = """
SELECT
    m.FMATERIALID,
    m.FNUMBER,
    ISNULL(ml.FNAME, '') AS FNAME,
    ISNULL(mb.FERPCLSID, '1') AS FERPCLSID,
    ISNULL(mg.FNUMBER, '') AS GRPNO,
    ISNULL(mp.FFIXLEADTIME, 0) AS LEADTIME,
    ISNULL(inv_mrp.QTY, 0) AS MRP_STK,
    ISNULL(inv_fg.QTY, 0) AS FG_STK
FROM T_BD_MATERIAL m
LEFT JOIN T_BD_MATERIAL_L ml ON ml.FMATERIALID = m.FMATERIALID AND ml.FLOCALEID = 2052
LEFT JOIN T_BD_MATERIALBASE mb ON mb.FMATERIALID = m.FMATERIALID
LEFT JOIN T_BD_MATERIALGROUP mg ON mg.FID = m.FMATERIALGROUP
LEFT JOIN T_BD_MATERIALPLAN mp ON mp.FMATERIALID = m.FMATERIALID
LEFT JOIN (
    SELECT i.FMATERIALID AS FMASTERID,
           SUM(ISNULL(i.FBASEQTY, 0) - ISNULL(i.FBASELOCKQTY, 0)) AS QTY
    FROM T_STK_INVENTORY i
    JOIN T_BD_STOCK st ON st.FSTOCKID = i.FSTOCKID
    JOIN T_BD_STOCKSTATUS ss ON ss.FSTOCKSTATUSID = i.FSTOCKSTATUSID
    WHERE i.FSTOCKORGID = %d AND st.FNUMBER IN (%s) AND ss.FNUMBER = 'KCZT01_SYS'
    GROUP BY i.FMATERIALID
) inv_mrp ON inv_mrp.FMASTERID = m.FMASTERID
LEFT JOIN (
    SELECT i.FMATERIALID AS FMASTERID,
           SUM(ISNULL(i.FBASEQTY, 0) - ISNULL(i.FBASELOCKQTY, 0)) AS QTY
    FROM T_STK_INVENTORY i
    JOIN T_BD_STOCK st ON st.FSTOCKID = i.FSTOCKID
    JOIN T_BD_STOCKSTATUS ss ON ss.FSTOCKSTATUSID = i.FSTOCKSTATUSID
    WHERE i.FSTOCKORGID = %d AND st.FNUMBER IN (%s) AND ss.FNUMBER = 'KCZT01_SYS'
    GROUP BY i.FMATERIALID
) inv_fg ON inv_fg.FMASTERID = m.FMASTERID
WHERE m.FMATERIALID IN (%s)
""" % (org_id, mrp_sql, org_id, fg_sql, ids_sql)
    ds = _query_ds(ctx, sql)
    if ds is not None and ds.Tables.Count > 0:
        for dr in ds.Tables[0].Rows:
            mid = int(dr["FMATERIALID"])
            info[mid] = {
                "id": mid,
                "number": _norm(dr["FNUMBER"]),
                "name": _norm(dr["FNAME"]),
                "erpcls": _norm(dr["FERPCLSID"]),
                "grp": _norm(dr["GRPNO"]),
                "lead": int(dr["LEADTIME"] or 0),
                "mrp_stk": max(0.0, float(dr["MRP_STK"] or 0.0)),
                "fg_stk": max(0.0, float(dr["FG_STK"] or 0.0)),
            }
    return info


def _load_open_pos(ctx, mat_ids):
    res = {}
    if not mat_ids:
        return res
    ids_sql = ",".join([str(x) for x in mat_ids])
    sql = """
SELECT
    e.FMATERIALID,
    d.FDELIVERYDATE,
    (ISNULL(e.FBASEUNITQTY, 0) - ISNULL(er.FBASEJOINQTY, 0)) AS OPEN_QTY
FROM T_PUR_POORDER p
JOIN T_PUR_POORDERENTRY e ON p.FID = e.FID
LEFT JOIN T_PUR_POORDERENTRY_R er ON e.FENTRYID = er.FENTRYID
LEFT JOIN T_PUR_POORDERENTRY_D d ON e.FENTRYID = d.FENTRYID
WHERE p.FDOCUMENTSTATUS = 'C'
  AND p.FCLOSESTATUS = 'A'
  AND e.FMRPCLOSESTATUS = 'A'
  AND e.FMATERIALID IN (%s)
  AND (ISNULL(e.FBASEUNITQTY, 0) - ISNULL(er.FBASEJOINQTY, 0)) > 0
ORDER BY e.FMATERIALID, d.FDELIVERYDATE ASC
""" % ids_sql
    today = DateTime.Today
    ds = _query_ds(ctx, sql)
    if ds is not None and ds.Tables.Count > 0:
        for dr in ds.Tables[0].Rows:
            mid = int(dr["FMATERIALID"])
            qty = float(dr["OPEN_QTY"] or 0.0)
            dt = _to_date(dr["FDELIVERYDATE"])
            if mid not in res:
                res[mid] = {"future": [], "expired_qty": 0.0}
            if dt is not None and dt >= today:
                res[mid]["future"].append((dt, qty))
            else:
                res[mid]["expired_qty"] += qty
    return res


def _calc_node_ready_date(mid, req_qty, depth, today, work_cal, mat_map, all_boms_map, po_map, bottlenecks):
    base_today = work_cal.next_workday(today)
    m = mat_map.get(mid)
    if m is None:
        return base_today

    stk = m["mrp_stk"]
    if stk + 1e-6 >= req_qty:
        return base_today

    shortage = req_qty - stk
    grp = m["grp"]
    erpcls = m["erpcls"]
    lead = m["lead"]

    # 客供原圆片/采购件(102* 且 erpcls='1')：不走自采，提醒确认客户晶圆到厂日
    if grp.startswith(u"102") and erpcls == u"1":
        bottlenecks.append(
            u"    - %s %s【客供晶圆】：需 %.3g，现存 %.3g（请确认客户晶圆到厂日）"
            % (m["number"], m["name"], req_qty, stk)
        )
        return base_today

    # 自制/委外半成品或委外划片蓝膜片(含 10201 客供蓝膜)：若有下级 BOM 则先递归检查子料，再按工作日加本层加工/划片提前期
    if erpcls in (u"2", u"3") and depth < 3:
        sub_latest = base_today
        has_sub_bom = (mid in all_boms_map and len(all_boms_map[mid]) > 0)
        if has_sub_bom:
            sub_bom = all_boms_map[mid][0]
            for cid, ratio in sub_bom["children"]:
                cd = _calc_node_ready_date(
                    cid, shortage * ratio, depth + 1, today, work_cal, mat_map, all_boms_map, po_map, bottlenecks
                )
                if cd > sub_latest:
                    sub_latest = cd
        ready = work_cal.add_workdays(sub_latest, lead)
        if lead > 0 or not has_sub_bom:
            label = u"委外划片" if erpcls == u"3" else u"半成品"
            if grp.startswith(u"102") and not has_sub_bom:
                bottlenecks.append(
                    u"    - %s %s【客供%s，缺 %.3g】：现存 %.3g，划片 %d 工作日 → 最早 %s（请同步确认晶圆到厂日）"
                    % (m["number"], m["name"], label, shortage, stk, lead, _fmt_date(ready))
                )
            else:
                bottlenecks.append(
                    u"    - %s %s（%s，缺 %.3g）：子料 %s 齐 + %s %d 工作日 → %s"
                    % (m["number"], m["name"], label, shortage, _fmt_date(sub_latest), label, lead, _fmt_date(ready))
                )
        return ready

    po_info = po_map.get(mid, {"future": [], "expired_qty": 0.0})
    rem = shortage
    po_cover_dt = base_today
    used_po = 0.0
    for pdt, pqty in po_info["future"]:
        if rem <= 1e-6:
            break
        take = min(rem, pqty)
        rem -= take
        used_po += take
        eff_pdt = work_cal.next_workday(pdt)
        if eff_pdt > po_cover_dt:
            po_cover_dt = eff_pdt

    exp_note = u""
    if po_info["expired_qty"] > 1e-6:
        exp_note = u"（另有过期未更新在途 %.3g 未计入）" % po_info["expired_qty"]

    if rem <= 1e-6:
        bottlenecks.append(
            u"    - %s %s：需 %.3g，现存 %.3g，有效在途 %.3g → 预计 %s 到料%s"
            % (m["number"], m["name"], req_qty, stk, used_po, _fmt_date(po_cover_dt), exp_note)
        )
        return po_cover_dt

    eff_lead = lead if lead > 0 else 15
    lead_note = u"%d工作日" % lead if lead > 0 else u"未维护(暂按15工作日)"
    buy_dt = work_cal.add_workdays(today, eff_lead)
    ready = buy_dt if buy_dt > po_cover_dt else po_cover_dt
    bottlenecks.append(
        u"    - %s %s：需 %.3g，现存 %.3g，有效在途 %.3g → 需新购(%s)最早 %s 到料%s"
        % (m["number"], m["name"], req_qty, stk, used_po, lead_note, _fmt_date(ready), exp_note)
    )
    return ready


def _eval_one_bom(bom, net_fg, fg_lead, today, work_cal, mat_map, all_boms_map, po_map):
    bottlenecks = []
    mat_ready = work_cal.next_workday(today)
    for cid, ratio in bom["children"]:
        cd = _calc_node_ready_date(
            cid, net_fg * ratio, 1, today, work_cal, mat_map, all_boms_map, po_map, bottlenecks
        )
        if cd > mat_ready:
            mat_ready = cd
    earliest = work_cal.add_workdays(mat_ready, fg_lead)
    return {
        "bom_id": bom["bom_id"],
        "bom_no": bom["bom_no"],
        "bom_name": bom["bom_name"],
        "mat_ready": mat_ready,
        "earliest": earliest,
        "bottlenecks": bottlenecks,
    }


def _fmt_verdict(earliest, deliv_dt):
    if deliv_dt is None:
        return u"（未填客户要货日期）"
    if earliest <= deliv_dt:
        return u"✅ 可按期（富裕 %d 天）" % (deliv_dt - earliest).Days
    return u"❌ 偏紧 %d 天（建议改期至 %s）" % ((earliest - deliv_dt).Days, _fmt_date(earliest))


def BarItemClick(e):
    try:
        if e is None or _norm(e.BarItemKey).upper() != BUTTON_KEY:
            return

        org_id = _extract_id(this.Model.GetValue("FSaleOrgId")) or 1
        bill_no = _norm(this.Model.GetValue("FBillNo")) or u"(新建未保存)"
        row_count = this.Model.GetEntryRowCount("FSaleOrderEntry")
        if row_count <= 0:
            this.View.ShowMessage(u"当前销售订单没有明细行，无法试算交期。")
            return

        so_lines = []
        top_mat_ids = set()
        for r in range(row_count):
            mid = _extract_id(this.Model.GetValue("FMaterialId", r))
            if mid <= 0:
                continue
            qty = float(this.Model.GetValue("FBaseUnitQty", r) or this.Model.GetValue("FQty", r) or 0.0)
            if qty <= 0.0:
                continue
            deliv_dt = _to_date(this.Model.GetValue("FDeliveryDate", r))
            bom_id = _extract_id(this.Model.GetValue("FBomId", r))
            so_lines.append((r + 1, mid, qty, deliv_dt, bom_id))
            top_mat_ids.add(mid)

        if not so_lines:
            this.View.ShowMessage(u"未找到有效物料行。")
            return

        # 逐层预加载最多 3 层有效 BOM（顶层保留全部有效 BOM 用于逐版对比）
        all_boms_map = {}
        all_mat_ids = set(top_mat_ids)
        frontier = set(top_mat_ids)
        for level in range(3):
            if not frontier:
                break
            chunk = _load_all_valid_boms(this.Context, org_id, frontier)
            next_frontier = set()
            for pid, boms in chunk.items():
                all_boms_map[pid] = boms
                # 顶层展开全部有效 BOM 的子件；下层仅展开最新 1 版子件控制查询规模
                scan_boms = boms if level == 0 else boms[:1]
                for b in scan_boms:
                    for cid, _ratio in b["children"]:
                        if cid not in all_mat_ids:
                            all_mat_ids.add(cid)
                            next_frontier.add(cid)
            frontier = next_frontier

        mat_map = _load_mat_info(this.Context, org_id, all_mat_ids)
        po_map = _load_open_pos(this.Context, all_mat_ids)

        today = DateTime.Today
        work_cal = _load_work_calendar(this.Context, org_id, today)
        cal_hint = (
            u"已按金蝶工作日历排除周日及节假日"
            if work_cal.use_k3
            else u"已按工作日历排除周日及2027法定节假日（金蝶日历暂未维护休息日，已启用内置兜底）"
        )
        lines_out = [
            u"【销售订单 %s 交期正排试算（基准日：%s）】" % (bill_no, _fmt_date(today)),
            u"※ %s" % cal_hint,
        ]

        for seq, mid, qty, deliv_dt, row_bom_id in so_lines:
            m = mat_map.get(mid)
            if m is None:
                continue
            lines_out.append(u"\n第 %d 行：%s（%s）× %.4g | 客户要货：%s" % (seq, m["number"], m["name"], qty, _fmt_date(deliv_dt)))

            if m["erpcls"] == u"1":
                if m["mrp_stk"] + 1e-6 >= qty:
                    lines_out.append(
                        u"  • ✅ 成品/原材料仓现存 %.4g ≥ 需求 %.4g（外购成品/芯片，可直接现货发运，不占车间产能）"
                        % (m["mrp_stk"], qty)
                    )
                else:
                    lines_out.append(
                        u"  • 属性：外购成品/芯片（成品/原材料仓现存 %.4g，采购周期 %d 工作日）→ 不占车间产能"
                        % (m["mrp_stk"], m["lead"])
                    )
                continue

            if m["fg_stk"] + 1e-6 >= qty:
                lines_out.append(
                    u"  • ✅ 成品/原材料仓现存 %.4g ≥ 需求 %.4g（若丝印/批号匹配可直接现货直发）"
                    % (m["fg_stk"], qty)
                )
                continue

            net_fg = qty - m["fg_stk"]
            fg_lead = m["lead"]
            boms = all_boms_map.get(mid, [])

            if not boms:
                earliest = work_cal.add_workdays(today, fg_lead)
                lines_out.append(u"  • ⚠️ 未查到已审核有效 BOM，仅按成品封测 %d 工作日估算 → %s %s" % (fg_lead, _fmt_date(earliest), _fmt_verdict(earliest, deliv_dt)))
                continue

            # 挑选要展示的 BOM（最多 MAX_BOMS_SHOW 个，确保订单当前指定的 row_bom_id 必在其中）
            cand_boms = list(boms[:MAX_BOMS_SHOW])
            if row_bom_id > 0 and not any(b["bom_id"] == row_bom_id for b in cand_boms):
                for b in boms[MAX_BOMS_SHOW:]:
                    if b["bom_id"] == row_bom_id:
                        cand_boms.append(b)
                        break

            evals = [_eval_one_bom(b, net_fg, fg_lead, today, work_cal, mat_map, all_boms_map, po_map) for b in cand_boms]
            # 按最早可交日期升序排序，同日优先订单当前版
            evals.sort(key=lambda x: (x["earliest"], 0 if x["bom_id"] == row_bom_id else 1))

            if len(boms) == 1:
                ev = evals[0]
                bdesc = u"%s（%s）" % (ev["bom_no"], ev["bom_name"]) if ev["bom_name"] else ev["bom_no"]
                lines_out.append(u"  • 采用 BOM：%s" % bdesc)
                lines_out.append(u"  • 最早可交日期：%s  %s" % (_fmt_date(ev["earliest"]), _fmt_verdict(ev["earliest"], deliv_dt)))
                lines_out.append(u"  • 拆解：成品/原材料仓现存 %.4g，需排产/加工 %.4g；最晚齐料 %s + 封测/加工 %d 工作日" % (m["fg_stk"], net_fg, _fmt_date(ev["mat_ready"]), fg_lead))
                if ev["bottlenecks"]:
                    lines_out.append(u"  • 缺料/关键路径：")
                    lines_out.extend(ev["bottlenecks"])
                else:
                    lines_out.append(u"  • ✅ 全部主辅材现存齐套，今日即可开工！")
            else:
                extra_note = u"（仅展示最新 %d 版）" % len(evals) if len(boms) > len(evals) else u""
                lines_out.append(u"  ⚠️ 该料共有 %d 个有效 BOM%s，按最快交期逐版正排对比（封测周期 %d 工作日）：" % (len(boms), extra_note, fg_lead))
                best = evals[0]
                for idx, ev in enumerate(evals, 1):
                    tag = u"[订单当前]" if ev["bom_id"] == row_bom_id else u"[备选]"
                    bdesc = u"%s（%s）" % (ev["bom_no"], ev["bom_name"]) if ev["bom_name"] else ev["bom_no"]
                    lines_out.append(
                        u"  %d. %s %s → 最早 %s %s"
                        % (idx, tag, bdesc, _fmt_date(ev["earliest"]), _fmt_verdict(ev["earliest"], deliv_dt))
                    )
                    if ev["bottlenecks"]:
                        lines_out.extend(ev["bottlenecks"][:3])
                        if len(ev["bottlenecks"]) > 3:
                            lines_out.append(u"    ...另有 %d 项缺料略" % (len(ev["bottlenecks"]) - 3))
                    else:
                        lines_out.append(u"    - ✅ 全部主辅材现存齐套，今日即可开工")

                if row_bom_id > 0 and best["bom_id"] != row_bom_id:
                    cur_ev = next((x for x in evals if x["bom_id"] == row_bom_id), None)
                    if cur_ev is not None and best["earliest"] < cur_ev["earliest"]:
                        lines_out.append(
                            u"  👉 建议：切换为 %s 可比当前版提前 %d 天（在「物料数据 → BOM版本」切换后 MRP 与生产单将严格按新版算料）！"
                            % (best["bom_no"], (cur_ev["earliest"] - best["earliest"]).Days)
                        )

        this.View.ShowMessage(u"\n".join(lines_out))
    except Exception as ex:
        this.View.ShowMessage(u"交期试算执行异常：" + _norm(ex))


def AfterBindData(e):
    """审核中 (B) 且停在「交期评审」(节点33) 时，自动解锁 PMC建议交期(F_UNW_Date_re5) 与保存按钮。"""
    try:
        doc_status = _norm(this.View.Model.GetValue("FDocumentStatus"))
        if doc_status != u"B":
            return
        bill_id = int(this.View.Model.DataObject["Id"] or 0)
        if bill_id <= 0:
            return
        sql = (
            "SELECT TOP 1 a.FACTIVITYID "
            "FROM T_WF_PIBIMAP m "
            "JOIN T_WF_PROCINST p ON p.FPROCINSTID = m.FPROCINSTID "
            "JOIN T_WF_ACTINST a ON a.FPROCINSTID = p.FPROCINSTID "
            "WHERE m.FOBJECTTYPEID = 'SAL_SaleOrder' "
            "  AND m.FKEYVALUE = '%d' "
            "  AND p.FSTATUS = 2 "
            "  AND a.FSTATUS = 2 "
            "  AND a.FACTIVITYID = 33" % bill_id
        )
        ds = DBServiceHelper.ExecuteDataSet(this.Context, sql)
        if ds is None or ds.Tables.Count == 0 or ds.Tables[0].Rows.Count == 0:
            return
        for fkey in ("F_UNW_Date_re5",):
            try:
                this.View.StyleManager.SetEnabled(fkey, "", True)
            except:
                pass
            try:
                ctrl = this.View.GetControl(fkey)
                if ctrl is not None:
                    ctrl.Enabled = True
            except:
                pass
        try:
            this.View.GetMainBarItem("tbSave").Enabled = True
            this.View.GetMainBarItem("tbSave").Visible = True
        except:
            pass
    except:
        pass
