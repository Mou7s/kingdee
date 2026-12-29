# -*- coding: utf-8 -*-
"""
采购申请单禁止受控角色操作服务插件（BOSIDE IronPython，双保险）

作用范围：
  仅对属于限制角色 RESTRICTED_ROLE_NAME（默认：限制_仅按申购单采购）的成员生效。
  与角色显式禁止权限（BOS_NEW / BOS_MODIFY / BOS_SUBMIT / BOS_AUDIT）叠加，
  防止后续误将该账号加入其他通用角色而绕过权限限制。

挂载位置：
  BOSIDE -> 供应链 > 采购管理 > 采购申请单（PUR_Requisition）
  -> 扩展单据 -> 批量编辑字段属性 -> 操作列表：
     - Save（保存） -> 服务插件 -> 注册 Python 插件
     - Submit（提交） -> 服务插件 -> 注册 Python 插件
     - Audit（审核） -> 服务插件 -> 注册 Python 插件

注意：
  本脚本为 IronPython 2.7 语法，禁止使用 f-string、类型注解等 Python 3 专有语法。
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


# 限制角色名称或编码（与 pur_po_require_req_guard.py 保持一致）
RESTRICTED_ROLE_NAME = u"限制_仅按申购单采购"


def _safe_int(val):
    if val is None:
        return 0
    try:
        return int(val)
    except:
        return 0


def _is_user_restricted(user_id):
    if user_id <= 0:
        return False
    role_sql = RESTRICTED_ROLE_NAME.replace("'", "''")
    sql = (
        "SELECT TOP 1 1 AS HIT "
        "FROM T_SEC_ROLEUSER ru "
        "INNER JOIN T_SEC_ROLE r ON r.FROLEID = ru.FROLEID "
        "LEFT JOIN T_SEC_ROLE_L rl ON rl.FROLEID = r.FROLEID AND rl.FLOCALEID = 2052 "
        "WHERE ru.FUSERID = %d "
        "  AND (r.FNUMBER = N'%s' OR rl.FNAME = N'%s')" % (user_id, role_sql, role_sql)
    )
    ds = DBUtils.ExecuteDataSet(this.Context, sql)
    return ds is not None and ds.Tables.Count > 0 and ds.Tables[0].Rows.Count > 0


def BeforeExecuteOperationTransaction(e):
    op_uid = _safe_int(this.Context.UserId)
    if _is_user_restricted(op_uid):
        msg = (
            u"操作被拦截：当前账号属于限制角色【%s】，禁止创建、修改、提交或审核采购申请单！\n"
            u"如需采购，请联系公司业务/计划在系统中创建并审核采购申请单后再下推采购订单。"
        ) % RESTRICTED_ROLE_NAME
        raise KDBusinessException("PUR_REQ_FORBID_RESTRICTED_USER", msg)
