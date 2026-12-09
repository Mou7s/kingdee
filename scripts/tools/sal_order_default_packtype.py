# -*- coding: utf-8 -*-
"""
销售订单同客户+同物料自动带出最近一次包装类型（BOSIDE 表单插件脚本）

挂载位置：
  BOSIDE -> 供应链 > 销售管理 > 销售订单（现有扩展）
  -> 编辑 > 批量编辑字段属性 -> 表单属性 -> 表单插件 -> 选中最底部 * 空白行 -> 注册Python脚本

规则说明（2026-12-08 确认）：
  1. 监听表头 FCustId（客户）与明细 FMaterialId（物料）的 DataChanged 事件；
  2. 仅当目标行 F_ADKB_Combo_PackType 为空时自动带出，绝不覆盖人工已选值；
  3. 仅参考 2026-12-08 14:20:00 之后创建、状态为审核中(B)/已审核(C)、未作废(A) 且值为有效枚举('1'/'2') 的最近一条同客户+同物料订单明细，避免带出此前系统默认填充的错误 CTK 或脏值；
  4. 符合 K3Cloud V9.0.434.12+ Python 插件安全黑名单校验，且已按 BOSIDE 客户端预检规范隔离服务端程序集导入。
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


# 起算时间：仅参考启用“必录显示空白行”之后人工选择的订单，避开历史系统默认 CTK
CUTOFF_DATE = DateTime(2026, 12, 8, 14, 20, 0)

_QUERY_SQL = """
SELECT TOP 1 e.F_ADKB_COMBO_PACKTYPE
FROM T_SAL_ORDER o
INNER JOIN T_SAL_ORDERENTRY e ON o.FID = e.FID
WHERE o.FCUSTID = @custId
  AND e.FMATERIALID = @matId
  AND o.FID <> @currFid
  AND o.FDOCUMENTSTATUS IN ('B', 'C')
  AND o.FCANCELSTATUS = 'A'
  AND o.FCREATEDATE >= @cutoff
  AND e.F_ADKB_COMBO_PACKTYPE IN ('1', '2')
ORDER BY o.FCREATEDATE DESC, e.FENTRYID DESC
"""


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


def _query_last_pack_type(ctx, cust_id, mat_id, curr_fid):
    if cust_id <= 0 or mat_id <= 0:
        return u""
    params = List[SqlParam]()
    params.Add(SqlParam("@custId", KDDbType.Int64, cust_id))
    params.Add(SqlParam("@matId", KDDbType.Int64, mat_id))
    params.Add(SqlParam("@currFid", KDDbType.Int64, curr_fid))
    params.Add(SqlParam("@cutoff", KDDbType.DateTime, CUTOFF_DATE))
    ds = DBServiceHelper.ExecuteDataSet(ctx, _QUERY_SQL, params)
    if ds is None or ds.Tables.Count == 0 or ds.Tables[0].Rows.Count == 0:
        return u""
    val = _norm(ds.Tables[0].Rows[0][0])
    if val in (u"1", u"2"):
        return val
    return u""


def _try_fill_row(row, cust_id, curr_fid):
    if row is None or row < 0:
        return
    curr_pack = _norm(this.Model.GetValue("F_ADKB_Combo_PackType", row))
    if curr_pack != u"":
        return
    mat_id = _extract_id(this.Model.GetValue("FMaterialId", row))
    if mat_id <= 0:
        return
    last_pack = _query_last_pack_type(this.Context, cust_id, mat_id, curr_fid)
    if last_pack != u"":
        this.Model.SetValue("F_ADKB_Combo_PackType", last_pack, row)


def DataChanged(e):
    try:
        if e is None or e.Field is None:
            return
        field_key = _norm(e.Field.Key).upper()
        if field_key not in (u"FMATERIALID", u"FCUSTID"):
            return

        cust_id = _extract_id(this.Model.GetValue("FCustId"))
        if cust_id <= 0:
            return

        curr_fid = 0
        try:
            curr_fid = int(this.Model.DataObject["Id"] or 0)
        except:
            curr_fid = 0

        if field_key == u"FMATERIALID":
            _try_fill_row(e.Row, cust_id, curr_fid)
        elif field_key == u"FCUSTID":
            row_count = this.Model.GetEntryRowCount("FSaleOrderEntry")
            for r in range(row_count):
                _try_fill_row(r, cust_id, curr_fid)
    except:
        pass
