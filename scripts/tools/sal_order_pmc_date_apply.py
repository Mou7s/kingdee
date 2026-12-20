# -*- coding: utf-8 -*-
"""
销售订单「审核通过时原子应用 PMC 建议交期」服务插件（BOSIDE 服务插件）

挂载位置：
  BOSIDE -> 供应链 > 销售管理 > 销售订单（扩展 ID: 69908226-8196-4f5a-b1a5-5b135f6c1172）
  -> 批量编辑字段属性 -> 操作列表 -> Audit(审核) -> 服务插件 -> ApplyPmcSuggestedDate

工作机制（方案 X：天然零撤销）：
  1. PMC 在节点 33（交期评审）不直接改正式「要货日期」(FDeliveryDate)，只填写空闲列 F_UNW_Date_re5（改名「PMC建议交期」）；
  2. 跟单在节点 34（跟单确认新交期）同屏左右对比「原要货日期」vs「PMC建议交期」：
     - 若跟单/客户不同意 -> 点「驳回/终止」，正式要货日期从头到尾未被触碰，天然零撤销；
     - 若跟单/客户同意 -> 点「审批同意」触发 Audit，本插件在 Audit 同一数据库事务内（EndOperationTransaction）
       将非空的 F_UNW_DATE_RE5 原子覆写进正式 T_SAL_ORDERENTRY_D.FDELIVERYDATE 及交货计划
       T_SAL_ORDERENTRYDELIPLAN(FDELIVERYDATE, FPLANDELIVERYDATE)，确保审后 100% 单轨制喂给 MRP 与生产订单！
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

try:
    clr.AddReference("Kingdee.BOS.App")
    from Kingdee.BOS.App.Data import *
except:
    pass


def _fmt_dt(val):
    if val is None or val == DBNull.Value:
        return ""
    try:
        return val.ToString("yyyy-MM-dd HH:mm:ss")
    except:
        s = str(val).strip()
        return s[:19] if len(s) >= 19 else s


def EndOperationTransaction(e):
    if e.DataEntitys is None or len(e.DataEntitys) == 0:
        return

    for bill in e.DataEntitys:
        if bill is None:
            continue
        bill_id = 0
        try:
            bill_id = int(bill["Id"] or 0)
        except:
            bill_id = 0
        if bill_id <= 0:
            continue

        sql_q = (
            "SELECT e.FENTRYID, e.F_UNW_DATE_RE5 "
            "FROM T_SAL_ORDERENTRY e "
            "WHERE e.FID = %d AND e.F_UNW_DATE_RE5 IS NOT NULL" % bill_id
        )
        ds = DBUtils.ExecuteDataSet(this.Context, sql_q)
        if ds is None or ds.Tables.Count == 0 or ds.Tables[0].Rows.Count == 0:
            continue

        for dr in ds.Tables[0].Rows:
            eid = int(dr["FENTRYID"] or 0)
            dt_str = _fmt_dt(dr["F_UNW_DATE_RE5"])
            if eid <= 0 or not dt_str:
                continue
            DBUtils.Execute(
                this.Context,
                "UPDATE T_SAL_ORDERENTRY_D SET FDELIVERYDATE = '%s' WHERE FENTRYID = %d"
                % (dt_str, eid),
            )
            DBUtils.Execute(
                this.Context,
                "UPDATE T_SAL_ORDERENTRYDELIPLAN "
                "SET FDELIVERYDATE = '%s', FPLANDELIVERYDATE = '%s' "
                "WHERE FENTRYID = %d"
                % (dt_str, dt_str, eid),
            )
