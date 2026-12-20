# -*- coding: utf-8 -*-
"""
销售订单「是否现货直发」提交防呆校验 v3（BOSIDE 服务插件）

挂载位置：
  BOSIDE -> 供应链 > 销售管理 > 销售订单（扩展 ID: 69908226-8196-4f5a-b1a5-5b135f6c1172）
  -> 批量编辑字段属性 -> 操作列表 -> Submit(提交) -> 服务插件 -> SpotShipStockGuard

v3 升级（2026-12-17）：
  扩展直发可售仓范围，纳入成品仓(CTK10/11/12/13/20) + 半成品仓(CTK09) + 原材料/芯片仓(CTK01/02/08/CK003)，
  支持委外蓝膜芯片等芯片/原材料直接外销时勾选「是否现货直发」的库存校验。

v2 升级（2026-12-16）：
  在可直发良品仓账面可用库存基础上，动态扣减两类虚拟在途占用：
  1. 近 14 天内已审核未关闭的发货通知单剩余未出库量（避开历史老僵尸发货单）；
  2. 其他已提交/已审核且尚未下推发货通知单的「现货直发」销售订单剩余未出库量（防双卖、零重复扣减）。
  只要存在任意一种自制/委外物料 净可直发库存 < 订单合计需求，直接报错拦截提交。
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


# 需要校验的销售订单单据类型编码
TARGET_BILL_TYPES = set(["XSDD01_SYS", "XSDD03_SYS"])
# 可直发良品仓编码（含成品仓 + 半成品仓 + 原材料/芯片仓，走 KCZT01_SYS 可用；不良品仓 CTK16 兼容 KCZT08_SYS 不良状态）
SPOT_STOCK_NUMBERS = (
    "CTK10", "CTK11", "CTK12", "CTK13", "CTK20",
    "CTK09", "CTK01", "CTK02", "CTK08", "CK003",
)
DEFECTIVE_STOCK_NUMBER = "CTK16"
# 发货通知单占位回溯天数（限定近期，避免历史僵尸未关发货单误杀）
DN_LOOKBACK_DAYS = 14


def OnPreparePropertys(e):
    e.FieldKeys.Add("FBillTypeID")
    e.FieldKeys.Add("FSaleOrgId")
    e.FieldKeys.Add("F_UNW_ISSPOTSHIP")
    e.FieldKeys.Add("FMaterialId")
    e.FieldKeys.Add("FBaseUnitQty")
    e.FieldKeys.Add("FQty")


def BeforeExecuteOperationTransaction(e):
    if e.SelectedRows is None or e.SelectedRows.Count == 0:
        return

    for row_obj in e.SelectedRows:
        bill = row_obj.DataEntity
        if bill is None:
            continue

        # 1. 未勾选「是否现货直发」直接放行（由审批流 005 自动分流）
        is_spot = False
        try:
            is_spot = bool(bill["F_UNW_ISSPOTSHIP"])
        except:
            is_spot = False
        if not is_spot:
            continue

        # 2. 仅针对标准/封测销售订单校验
        bt_num = ""
        try:
            bt = bill["BillTypeId"]
            if bt is not None:
                bt_num = str(bt["Number"] or "")
        except:
            bt_num = ""
        if bt_num not in TARGET_BILL_TYPES:
            continue

        # 3. 汇总整单按物料维度的基本单位需求量
        bill_id = int(bill["Id"] or 0)
        org_id = int(bill["SaleOrgId_Id"] or 1)
        entries = bill["SaleOrderEntry"]
        if entries is None or entries.Count == 0:
            continue

        req_by_mat = {}
        for ent in entries:
            mat_id = int(ent["MaterialId_Id"] or 0)
            if mat_id <= 0:
                continue
            qty = float(ent["BaseUnitQty"] or ent["Qty"] or 0.0)
            if qty <= 0.0:
                continue
            req_by_mat[mat_id] = req_by_mat.get(mat_id, 0.0) + qty

        if not req_by_mat:
            continue

        # 4. 一次 SQL 查物料属性 + 4个成品仓可用库存 - 近14天未出库发货通知 - 其他未下推发货的现货单
        mat_ids_sql = ",".join([str(mid) for mid in req_by_mat.keys()])
        stocks_sql = ",".join(["'%s'" % s for s in SPOT_STOCK_NUMBERS])
        sql = """
SELECT
    m.FMATERIALID,
    m.FNUMBER,
    ISNULL(mb.FISPRODUCE, '0') AS FISPRODUCE,
    ISNULL(mb.FISSUBCONTRACT, '0') AS FISSUBCONTRACT,
    ISNULL(inv.AVAIL_QTY, 0) AS AVAIL_QTY,
    ISNULL(dn.DN_QTY, 0) AS DN_QTY,
    ISNULL(sp.SPOT_QTY, 0) AS SPOT_QTY
FROM T_BD_MATERIAL m
LEFT JOIN T_BD_MATERIALBASE mb ON mb.FMATERIALID = m.FMATERIALID
LEFT JOIN (
    SELECT
        i.FMATERIALID AS FMASTERID,
        SUM(ISNULL(i.FBASEQTY, 0) - ISNULL(i.FBASELOCKQTY, 0)) AS AVAIL_QTY
    FROM T_STK_INVENTORY i
    JOIN T_BD_STOCK st ON st.FSTOCKID = i.FSTOCKID
    JOIN T_BD_STOCKSTATUS ss ON ss.FSTOCKSTATUSID = i.FSTOCKSTATUSID
    WHERE i.FSTOCKORGID = %d
      AND (
          (st.FNUMBER IN (%s) AND ss.FNUMBER = 'KCZT01_SYS')
          OR (st.FNUMBER = '%s' AND ss.FNUMBER IN ('KCZT01_SYS', 'KCZT08_SYS'))
      )
    GROUP BY i.FMATERIALID
) inv ON inv.FMASTERID = m.FMASTERID
LEFT JOIN (
    SELECT
        dne.FMATERIALID,
        SUM(
            CASE
                WHEN ISNULL(dne.FBASEUNITQTY, 0) - ISNULL(dne.FBASESUMOUTQTY, 0) > 0
                THEN ISNULL(dne.FBASEUNITQTY, 0) - ISNULL(dne.FBASESUMOUTQTY, 0)
                ELSE 0
            END
        ) AS DN_QTY
    FROM T_SAL_DELIVERYNOTICE dn
    JOIN T_SAL_DELIVERYNOTICEENTRY dne ON dn.FID = dne.FID
    WHERE dn.FSALEORGID = %d
      AND dn.FDOCUMENTSTATUS = 'C'
      AND dn.FCLOSESTATUS = 'A'
      AND dne.FCLOSESTATUS = 'A'
      AND dn.FDATE >= DATEADD(DAY, -%d, GETDATE())
    GROUP BY dne.FMATERIALID
) dn ON dn.FMATERIALID = m.FMATERIALID
LEFT JOIN (
    SELECT
        soe.FMATERIALID,
        SUM(
            CASE
                WHEN ISNULL(soer.FBASEREMAINDELIQTY, soe.FBASEUNITQTY) < ISNULL(soer.FBASEREMAINOUTQTY, soe.FBASEUNITQTY)
                THEN CASE WHEN ISNULL(soer.FBASEREMAINDELIQTY, soe.FBASEUNITQTY) > 0 THEN ISNULL(soer.FBASEREMAINDELIQTY, soe.FBASEUNITQTY) ELSE 0 END
                ELSE CASE WHEN ISNULL(soer.FBASEREMAINOUTQTY, soe.FBASEUNITQTY) > 0 THEN ISNULL(soer.FBASEREMAINOUTQTY, soe.FBASEUNITQTY) ELSE 0 END
            END
        ) AS SPOT_QTY
    FROM T_SAL_ORDER so
    JOIN T_SAL_ORDERENTRY soe ON so.FID = soe.FID
    LEFT JOIN T_SAL_ORDERENTRY_R soer ON soe.FENTRYID = soer.FENTRYID
    WHERE so.FSALEORGID = %d
      AND so.F_UNW_ISSPOTSHIP = '1'
      AND so.FDOCUMENTSTATUS IN ('B', 'C')
      AND so.FCLOSESTATUS = 'A'
      AND soe.FMRPCLOSESTATUS = 'A'
      AND so.FID <> %d
    GROUP BY soe.FMATERIALID
) sp ON sp.FMATERIALID = m.FMATERIALID
WHERE m.FMATERIALID IN (%s)
""" % (org_id, stocks_sql, DEFECTIVE_STOCK_NUMBER, org_id, DN_LOOKBACK_DAYS, org_id, bill_id, mat_ids_sql)

        ds = DBUtils.ExecuteDataSet(this.Context, sql)
        shortages = []
        if ds is not None and ds.Tables.Count > 0:
            for dr in ds.Tables[0].Rows:
                mid = int(dr["FMATERIALID"])
                mnum = unicode(dr["FNUMBER"])
                is_prod = str(dr["FISPRODUCE"]) == "1"
                is_sub = str(dr["FISSUBCONTRACT"]) == "1"
                if not (is_prod or is_sub):
                    continue
                avail = float(dr["AVAIL_QTY"] or 0.0)
                dn_qty = float(dr["DN_QTY"] or 0.0)
                spot_qty = float(dr["SPOT_QTY"] or 0.0)
                net_avail = avail - dn_qty - spot_qty
                if net_avail < 0.0:
                    net_avail = 0.0
                req = req_by_mat.get(mid, 0.0)
                if net_avail + 1e-6 < req:
                    shortages.append(
                        u"物料 %s（净可直发 %.4g < 需求 %.4g；其中成品/原材料仓现存 %.4g，近%d天未出库发货通知占 %.4g，其他现货单占 %.4g）"
                        % (mnum, net_avail, req, avail, DN_LOOKBACK_DAYS, dn_qty, spot_qty)
                    )

        if shortages:
            msg = (
                u"勾选「是否现货直发」校验不通过：\n"
                + u"\n".join(shortages)
                + u"\n\n请取消勾选「是否现货直发」提交给 PMC 评审交期；"
                + u"若需先发已有现货的物料，请将现货行单独拆单。"
            )
            raise KDBusinessException("SPOT_SHIP_SHORTAGE", msg)
