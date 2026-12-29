# -*- coding: utf-8 -*-
"""
采购订单强制关联「采购申请单」服务插件（BOSIDE IronPython）

作用范围：
  仅对属于限制角色 RESTRICTED_ROLE_NAME（默认：限制_仅按申购单采购）的成员生效：
  - 若「当前操作用户」属于该限制角色，或（提交/审核时）「单据创建人」属于该限制角色，则触发校验；
  - 公司其他采购员（杨阳、唐超支、钟剑锋等）完全不受影响。

挂载位置：
  BOSIDE -> 供应链 > 采购管理 > 采购订单（PUR_PurchaseOrder）
  -> 扩展单据 -> 批量编辑字段属性 -> 操作列表：
     - Save（保存） -> 服务插件 -> 注册 Python 插件
     - Submit（提交） -> 服务插件 -> 注册 Python 插件
     - Audit（审核） -> 服务插件 -> 注册 Python 插件

校验规则（标准委外订单 CGDD02_SYS 除外，其余采购订单类型均受控，防止改单据类型绕过）：
  1. 每一行必须通过关联关系（FPOOrderEntry_Link）来自采购申请单（T_PUR_ReqEntry）；
     直接新建、复制、或下推后点「新增行」私加的物料一律拦截。
  2. 源采购申请单必须为「已审核（C）」且未作废，且创建人不能是受控角色成员。
  3. 订单行物料必须与源采购申请单行物料一致（防换料）。
  4. 同一源采购申请单分录下，所有未作废采购订单累计基本单位数量不得超过申请数量（防多买）。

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


# 限制角色名称或编码（匹配 T_SEC_ROLE.FNUMBER 或 T_SEC_ROLE_L.FNAME）
RESTRICTED_ROLE_NAME = u"限制_仅按申购单采购"
# 委外订单单独走委外申请单链路，不按采购申请单拦截
EXEMPT_BILL_TYPES = set(["CGDD02_SYS"])
# 浮点容差
QTY_EPS = 1e-6


def OnPreparePropertys(e):
    e.FieldKeys.Add("FBillTypeID")
    e.FieldKeys.Add("FCreatorId")
    e.FieldKeys.Add("FMaterialId")
    e.FieldKeys.Add("FBaseUnitQty")
    e.FieldKeys.Add("FQty")
    e.FieldKeys.Add("FSrcBillTypeId")
    e.FieldKeys.Add("FSrcBillNo")
    e.FieldKeys.Add("FPOOrderEntry_Link")


def _safe_str(val):
    if val is None:
        return u""
    try:
        return unicode(val).strip()
    except:
        try:
            return str(val).strip()
        except:
            return u""


def _safe_int(val):
    if val is None:
        return 0
    try:
        return int(val)
    except:
        return 0


def _safe_float(val):
    if val is None:
        return 0.0
    try:
        return float(val)
    except:
        return 0.0


def _get_field(obj, keys):
    for k in keys:
        try:
            v = obj[k]
            if v is not None:
                return v
        except:
            pass
    return None


def _load_restricted_user_ids():
    role_sql = RESTRICTED_ROLE_NAME.replace("'", "''")
    sql = (
        "SELECT DISTINCT ru.FUSERID "
        "FROM T_SEC_ROLEUSER ru "
        "INNER JOIN T_SEC_ROLE r ON r.FROLEID = ru.FROLEID "
        "LEFT JOIN T_SEC_ROLE_L rl ON rl.FROLEID = r.FROLEID AND rl.FLOCALEID = 2052 "
        "WHERE r.FNUMBER = N'%s' OR rl.FNAME = N'%s'" % (role_sql, role_sql)
    )
    uids = set()
    ds = DBUtils.ExecuteDataSet(this.Context, sql)
    if ds is not None and ds.Tables.Count > 0:
        for dr in ds.Tables[0].Rows:
            uid = _safe_int(dr["FUSERID"])
            if uid > 0:
                uids.add(uid)
    return uids


def BeforeExecuteOperationTransaction(e):
    if e.SelectedRows is None or e.SelectedRows.Count == 0:
        return

    restricted_uids = _load_restricted_user_ids()
    if not restricted_uids:
        return

    op_uid = _safe_int(this.Context.UserId)
    op_is_restricted = op_uid in restricted_uids

    errors = []

    for row_obj in e.SelectedRows:
        bill = row_obj.DataEntity
        if bill is None:
            continue

        bill_id = _safe_int(_get_field(bill, ["Id"]))
        bill_no = _safe_str(_get_field(bill, ["BillNo"])) or u"（新单据）"
        creator_id = _safe_int(_get_field(bill, ["CreatorId_Id", "FCreatorId_Id"]))
        if creator_id <= 0:
            creator_obj = _get_field(bill, ["CreatorId", "FCreatorId"])
            if creator_obj is not None:
                creator_id = _safe_int(_get_field(creator_obj, ["Id"]))

        # 若操作人不是受控成员，且单据创建人也不是受控成员，则直接放行
        if not op_is_restricted and creator_id not in restricted_uids:
            continue

        # 委外订单放行（独立走 SUB_SUBREQORDER）
        bt_num = u""
        bt_obj = _get_field(bill, ["BillTypeId", "FBillTypeID"])
        if bt_obj is not None:
            bt_num = _safe_str(_get_field(bt_obj, ["Number"]))
        if bt_num in EXEMPT_BILL_TYPES:
            continue

        entries = _get_field(bill, ["POOrderEntry", "FPOOrderEntry"])
        if entries is None or entries.Count == 0:
            continue

        # 按源申购单分录汇总本单需求基本单位数量
        this_bill_qty_by_sid = {}
        entry_info_by_sid = {}
        row_idx = 0

        for ent in entries:
            row_idx += 1
            seq = _safe_int(_get_field(ent, ["Seq"])) or row_idx
            mat_id = _safe_int(_get_field(ent, ["MaterialId_Id", "FMaterialId_Id"]))
            mat_num = u""
            mat_obj = _get_field(ent, ["MaterialId", "FMaterialId"])
            if mat_obj is not None:
                if mat_id <= 0:
                    mat_id = _safe_int(_get_field(mat_obj, ["Id"]))
                mat_num = _safe_str(_get_field(mat_obj, ["Number"]))

            base_qty = _safe_float(_get_field(ent, ["BaseUnitQty", "FBaseUnitQty"]))
            if base_qty <= 0.0:
                base_qty = _safe_float(_get_field(ent, ["Qty", "FQty"]))

            # 读取源单关联实体（防止下推后新增行 / 直接新建 / 修改源单号伪造）
            links = _get_field(ent, ["FPOOrderEntry_Link", "POOrderEntry_Link"])
            src_type = _safe_str(_get_field(ent, ["SrcBillTypeId", "FSrcBillTypeId"]))

            valid_req_sids = []
            if links is not None and links.Count > 0:
                for lk in links:
                    s_table = _safe_str(_get_field(lk, ["STableName", "FSTableName"])).lower()
                    s_id = _safe_int(_get_field(lk, ["SId", "FSId"]))
                    if s_table == "t_pur_reqentry" and s_id > 0:
                        valid_req_sids.append(s_id)

            if not valid_req_sids:
                if src_type and src_type != "PUR_Requisition":
                    errors.append(
                        u"单据【%s】第 %d 行（%s）：源单类型为 %s，受控账号只允许从「采购申请单」下推！"
                        % (bill_no, seq, mat_num or u"未知物料", src_type)
                    )
                else:
                    errors.append(
                        u"单据【%s】第 %d 行（%s）：未关联采购申请单！受控账号禁止手工新增行或无源单采购。"
                        % (bill_no, seq, mat_num or u"未知物料")
                    )
                continue

            if len(valid_req_sids) > 1:
                errors.append(
                    u"单据【%s】第 %d 行（%s）：同时关联了多条采购申请单分录（%s），请逐条下推以便数量核对。"
                    % (bill_no, seq, mat_num or u"未知物料", u",".join([unicode(x) for x in valid_req_sids]))
                )
                continue

            sid = valid_req_sids[0]
            this_bill_qty_by_sid[sid] = this_bill_qty_by_sid.get(sid, 0.0) + base_qty
            if sid not in entry_info_by_sid:
                entry_info_by_sid[sid] = []
            entry_info_by_sid[sid].append((seq, mat_id, mat_num, base_qty))

        if not this_bill_qty_by_sid:
            continue

        # 一次性查询所有源申购单分录信息（状态、创建人、物料、申请数量）
        sids_sql = ",".join([str(x) for x in this_bill_qty_by_sid.keys()])
        req_sql = (
            "SELECT "
            "  re.FENTRYID, r.FBILLNO, r.FDOCUMENTSTATUS, r.FCANCELSTATUS, r.FCREATORID, "
            "  re.FSEQ, re.FMATERIALID, ISNULL(m.FNUMBER, '') AS FMATNO, "
            "  ISNULL(re.FBASEUNITQTY, 0) AS FBASEUNITQTY, ISNULL(re.FREQQTY, 0) AS FREQQTY "
            "FROM T_PUR_REQENTRY re "
            "INNER JOIN T_PUR_REQUISITION r ON r.FID = re.FID "
            "LEFT JOIN T_BD_MATERIAL m ON m.FMATERIALID = re.FMATERIALID "
            "WHERE re.FENTRYID IN (%s)" % sids_sql
        )
        req_map = {}
        ds_req = DBUtils.ExecuteDataSet(this.Context, req_sql)
        if ds_req is not None and ds_req.Tables.Count > 0:
            for dr in ds_req.Tables[0].Rows:
                eid = _safe_int(dr["FENTRYID"])
                req_map[eid] = {
                    "bill_no": _safe_str(dr["FBILLNO"]),
                    "doc_status": _safe_str(dr["FDOCUMENTSTATUS"]),
                    "cancel_status": _safe_str(dr["FCANCELSTATUS"]),
                    "creator_id": _safe_int(dr["FCREATORID"]),
                    "seq": _safe_int(dr["FSEQ"]),
                    "mat_id": _safe_int(dr["FMATERIALID"]),
                    "mat_no": _safe_str(dr["FMATNO"]),
                    "base_qty": _safe_float(dr["FBASEUNITQTY"]),
                    "req_qty": _safe_float(dr["FREQQTY"]),
                }

        # 查询除当前采购单外，所有未作废采购订单对这些源申购单分录的已占用数量
        exclude_sql = ""
        if bill_id > 0:
            exclude_sql = " AND p.FID <> %d " % bill_id
        used_sql = (
            "SELECT lk.FSID, SUM(ISNULL(lk.FBASEUNITQTY, 0)) AS USED_QTY "
            "FROM T_PUR_POORDERENTRY_LK lk "
            "INNER JOIN T_PUR_POORDERENTRY pe ON pe.FENTRYID = lk.FENTRYID "
            "INNER JOIN T_PUR_POORDER p ON p.FID = pe.FID "
            "WHERE lk.FSTABLENAME = 'T_PUR_ReqEntry' "
            "  AND lk.FSID IN (%s) "
            "  AND p.FCANCELSTATUS = 'A' "
            "  %s "
            "GROUP BY lk.FSID" % (sids_sql, exclude_sql)
        )
        used_map = {}
        ds_used = DBUtils.ExecuteDataSet(this.Context, used_sql)
        if ds_used is not None and ds_used.Tables.Count > 0:
            for dr in ds_used.Tables[0].Rows:
                used_map[_safe_int(dr["FSID"])] = _safe_float(dr["USED_QTY"])

        for sid, this_qty in this_bill_qty_by_sid.items():
            req_info = req_map.get(sid)
            row_list = entry_info_by_sid[sid]
            seqs_str = u",".join([unicode(x[0]) for x in row_list])

            if req_info is None:
                errors.append(
                    u"单据【%s】第 %s 行：源采购申请单分录（ID=%d）不存在或已被删除，不允许保存。"
                    % (bill_no, seqs_str, sid)
                )
                continue

            req_desc = u"%s 第 %d 行" % (req_info["bill_no"], req_info["seq"])

            # 2a. 源单必须已审核且未作废
            if req_info["cancel_status"] != "A":
                errors.append(
                    u"单据【%s】第 %s 行：源采购申请单【%s】已作废，不允许下单。"
                    % (bill_no, seqs_str, req_desc)
                )
                continue

            if req_info["doc_status"] != "C":
                errors.append(
                    u"单据【%s】第 %s 行：源采购申请单【%s】尚未审核，请先由公司审核后再下推。"
                    % (bill_no, seqs_str, req_desc)
                )
                continue

            # 2b. 源申购单创建人不能是受控角色成员
            if req_info["creator_id"] in restricted_uids:
                errors.append(
                    u"单据【%s】第 %s 行：源采购申请单【%s】由受控账号自行创建，不允许作为采购依据。"
                    % (bill_no, seqs_str, req_desc)
                )
                continue

            # 3. 物料必须与源申购单一致
            for seq, mat_id, mat_num, _qty in row_list:
                if mat_id != req_info["mat_id"]:
                    errors.append(
                        u"单据【%s】第 %d 行：物料（%s）与源采购申请单【%s】物料（%s）不一致，禁止换料。"
                        % (bill_no, seq, mat_num or unicode(mat_id), req_desc, req_info["mat_no"] or unicode(req_info["mat_id"]))
                    )

            # 4. 累计下单基本单位数量 <= 申请基本单位数量
            limit_qty = req_info["base_qty"] if req_info["base_qty"] > 0.0 else req_info["req_qty"]
            other_used_qty = used_map.get(sid, 0.0)
            total_qty = other_used_qty + this_qty
            if total_qty > limit_qty + QTY_EPS:
                errors.append(
                    u"单据【%s】第 %s 行：物料（%s）超量下单！申购数量 %g，其他订单已下单 %g，本单 %g，合计 %g 超过申购数量 %g。"
                    % (bill_no, seqs_str, req_info["mat_no"], limit_qty, other_used_qty, this_qty, total_qty, limit_qty)
                )

    if errors:
        msg = (
            u"采购订单校验未通过（限制角色：%s）：\n\n%s\n\n"
            u"如确需购买，请先由公司业务/计划在系统创建并审核「采购申请单」，再下推采购订单。"
        ) % (RESTRICTED_ROLE_NAME, u"\n".join([u"• " + x for x in errors]))
        raise KDBusinessException("PO_REQUIRE_REQ_GUARD", msg)
