# -*- coding: utf-8 -*-
"""
销售订单「PMC建议交期自动感知与清零」服务插件 v2（BOSIDE 服务插件）

挂载位置：
  BOSIDE -> 供应链 > 销售管理 > 销售订单（扩展 ID: 69908226-8196-4f5a-b1a5-5b135f6c1172）
  -> 批量编辑字段属性 -> 操作列表 -> Save(保存) -> 服务插件 -> DateChangeTracker

配合方案 X（天然零撤销）：
  1. 当单据处于非审核中状态（新建/草稿 A、暂存 Z、重新审核 D）保存时：
     自动清空每行旧的「PMC建议交期」(F_UNW_Date_re5 = None) 并将隐藏标记 F_UNW_ISDATECHANGED 重置为 False；
  2. 当单据处于审核中状态（B，即 PMC 在节点 33 填写「PMC建议交期」并保存/同意触发提交时保存）：
     检查单据体是否存在任意一行填写了 F_UNW_Date_re5（且与原要货日期不同）：
     - 只要有任意一行填写了新的建议交期 -> 自动置 F_UNW_ISDATECHANGED = True（流向节点 34 跟单确认新交期）；
     - 若全部为空 -> 保持 False（流向节点 15 绿色通道 0 秒自动审核）。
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


FLAG_KEYS = ("F_UNW_ISDATECHANGED", "F_UNW_IsDateChanged")
SUGGEST_KEYS = ("F_UNW_Date_re5", "F_UNW_DATE_RE5")


def _fmt_date(val):
    if val is None or val == DBNull.Value:
        return ""
    try:
        return val.ToString("yyyy-MM-dd")
    except:
        s = str(val).strip()
        return s[:10] if len(s) >= 10 else s


def _set_flag(bill, value):
    for key in FLAG_KEYS:
        try:
            if bill.DynamicObjectType.Properties.Contains(key):
                bill[key] = bool(value)
                return True
        except:
            pass
    return False


def _get_suggest(entry):
    for key in SUGGEST_KEYS:
        try:
            if entry.DynamicObjectType.Properties.Contains(key):
                return entry[key]
        except:
            pass
    return None


def _clear_suggest(entry):
    for key in SUGGEST_KEYS:
        try:
            if entry.DynamicObjectType.Properties.Contains(key):
                entry[key] = None
                return True
        except:
            pass
    return False


def OnPreparePropertys(e):
    e.FieldKeys.Add("FDocumentStatus")
    e.FieldKeys.Add("FDeliveryDate")
    for key in FLAG_KEYS:
        try:
            e.FieldKeys.Add(key)
        except:
            pass
    for key in SUGGEST_KEYS:
        try:
            e.FieldKeys.Add(key)
        except:
            pass


def BeforeExecuteOperationTransaction(e):
    if e.SelectedRows is None or e.SelectedRows.Count == 0:
        return

    for row_obj in e.SelectedRows:
        bill = row_obj.DataEntity
        if bill is None:
            continue

        doc_status = ""
        try:
            doc_status = str(bill["DocumentStatus"] or "").strip()
        except:
            doc_status = ""

        entries = None
        try:
            entries = bill["SaleOrderEntry"]
        except:
            entries = None

        # 非审核中（A/Z/D 等草稿或退回修改保存）：自动清空旧建议交期与改期标记
        if doc_status != "B":
            _set_flag(bill, False)
            if entries is not None:
                for entry in entries:
                    _clear_suggest(entry)
            continue

        # 审核中 (B) 保存：只要任意一行填写了 PMC建议交期 (F_UNW_Date_re5)，即自动置 True
        has_suggest = False
        if entries is not None:
            for entry in entries:
                sug_dt = _fmt_date(_get_suggest(entry))
                if not sug_dt:
                    continue
                orig_dt = ""
                try:
                    orig_dt = _fmt_date(entry["DeliveryDate"])
                except:
                    orig_dt = ""
                if sug_dt != orig_dt:
                    has_suggest = True
                    break

        _set_flag(bill, has_suggest)
