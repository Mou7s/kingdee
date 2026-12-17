# -*- coding: utf-8 -*-
"""
生产订单保存防呆：禁止关联「是否现货直发=是」的销售订单生成生产订单（BOSIDE 服务插件）

挂载位置：
  BOSIDE -> 生产制造 > 生产管理 > 生产订单（扩展 ID: e06699e2-4cea-4d30-8b87-1d8c3be4f69d）
  -> 批量编辑字段属性 -> 操作列表 -> Save(保存) -> 服务插件 -> 注册 Python 插件

校验规则：
  保存生产订单（无论下推、变更还是手工关联）时，检查明细行关联的源销售订单
  （SaleOrderId / SaleOrderNo，或 SrcBillType='SAL_SaleOrder' 时的 SrcBillId / SrcBillNo）：
  - 若源销售订单的 F_UNW_ISSPOTSHIP = '1'（勾选了「是否现货直发」），直接报错拦截保存；
  - 强制要求先反审核销售订单、取消勾选「是否现货直发」、修改排产要货日期后重新提交走 PMC 评审。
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


def OnPreparePropertys(e):
    e.FieldKeys.Add("FSaleOrderId")
    e.FieldKeys.Add("FSaleOrderNo")
    e.FieldKeys.Add("FSrcBillType")
    e.FieldKeys.Add("FSrcBillId")
    e.FieldKeys.Add("FSrcBillNo")


def BeforeExecuteOperationTransaction(e):
    if e.SelectedRows is None or e.SelectedRows.Count == 0:
        return

    so_ids = set()
    so_nos = set()

    for row_obj in e.SelectedRows:
        bill = row_obj.DataEntity
        if bill is None:
            continue
        entries = bill["TreeEntity"]
        if entries is None or entries.Count == 0:
            continue
        for ent in entries:
            try:
                sid = int(ent["SaleOrderId"] or 0)
                if sid > 0:
                    so_ids.add(sid)
            except:
                pass
            try:
                sno = unicode(ent["SaleOrderNo"] or "").strip()
                if sno:
                    so_nos.add(sno)
            except:
                pass
            try:
                src_type = str(ent["SrcBillType"] or "")
                if src_type == "SAL_SaleOrder":
                    src_id = int(ent["SrcBillId"] or 0)
                    if src_id > 0:
                        so_ids.add(src_id)
                    src_no = unicode(ent["SrcBillNo"] or "").strip()
                    if src_no:
                        so_nos.add(src_no)
            except:
                pass

    if not so_ids and not so_nos:
        return

    conds = []
    if so_ids:
        conds.append("FID IN (%s)" % ",".join([str(x) for x in so_ids]))
    if so_nos:
        safe_nos = ["N'%s'" % x.replace("'", "''") for x in so_nos]
        conds.append("FBILLNO IN (%s)" % ",".join(safe_nos))

    sql = (
        "SELECT DISTINCT FBILLNO FROM T_SAL_ORDER "
        "WHERE F_UNW_ISSPOTSHIP = '1' AND (%s)" % " OR ".join(conds)
    )
    ds = DBUtils.ExecuteDataSet(this.Context, sql)
    blocked = []
    if ds is not None and ds.Tables.Count > 0:
        for dr in ds.Tables[0].Rows:
            blocked.append(unicode(dr["FBILLNO"]))

    if blocked:
        msg = (
            u"禁止生成生产订单：源销售订单【%s】已勾选「是否现货直发」，未经过 PMC 交期评审！\n\n"
            u"若现货已被其他订单占用、需要改走车间排产，请按以下步骤处理：\n"
            u"1. 先将上述销售订单「反审核」；\n"
            u"2. 取消勾选表头「是否现货直发」，并将「要货日期」修改为合理排产交期；\n"
            u"3. 重新「提交」等待 PMC 交期评审通过后，再下推生产订单。"
        ) % u"、".join(blocked)
        raise KDBusinessException("MO_BLOCK_SPOT_SHIP_SO", msg)
