# 金蝶 K3Cloud 常用表单ID参考

## 目录

- 基础资料
- 生产管理
- 工序管理
- 采购管理
- 销售管理
- 库存管理
- 应收应付
- 委外管理
- 系统

> 从代码库提取，遇到新表单时持续补充。

## 基础资料

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `BD_MATERIAL` | 物料 | |
| `BD_CUSTOMER` | 客户 | |
| `BD_STOCK` | 仓库 | |
| `BD_Empinfo` | 员工 | 2026-09 WebAPI 实测；主表 `T_HR_EMPINFO`，部门经 `FStaffId`→`T_BD_STAFF.FDEPTID` |
| `HR_ORG_HRPOST` | 岗位信息 | 2026-11-09 `QueryBusinessInfo`、Save/Submit/Audit 实测：主表 `T_ORG_POST`（主键 `FPOSTID`），子头 `FHRPostSubHead`（`T_ORG_HRPOST`） |
| `BD_Operator` | 业务员 | 2026-11-09 `QueryBusinessInfo`、View/Save 实测：主表 `T_BD_OPERATOR`（表头主键字段键名 **`FOperatorId`**，其中销售员 `XSY` 为 `100003`），分录 `FEntity`（`T_BD_OPERATORENTRY`），业务组子单据体 `FBD_OPERATORDETAILS`（`T_BD_OPERATORDETAILS`，主键 `FSUBENTRYID`）；追加分录时既有分录仅传 `{FEntryID}` |
| `BD_SUPPLIER` | 供应商 | 大小写不敏感（`BD_Supplier` 同对象）；联系人页签操作受该对象自身 `BD_New_Contact` 等独立权限项控制 |
| `BD_CommonContact` | 联系人 | 2026-11-11 `QueryBusinessInfo`、`ExecuteBillQuery` 及数据库实测：主表 `T_BD_COMMONCONTACT`（主键 `FCONTACTID`，按 `FCompanyType`/`FCompany` 挂靠 `BD_Supplier` 等往来单位），供应商页签联系人同步写入 `t_BD_SupplierContact` |
| `BD_MATERIALSAFESTOCK` | 物料安全库存 | |
| `BD_STOCKMAXMIN` | 仓库最大最小库存 | |
| `BD_STOCKMAXMINSTOCK` | 仓库最大最小库存明细 | |
| `ADKB_Equipment` | 设备台账（自定义基础资料） | 2026-11-20 BOSIDE 与 WebAPI 实测；模型类型 `400`，主表 `T_ADKB_Equipment`，受基础资料组织控制策略与权限对象管控 |
| `ADKB_EquipRepair` | 设备维修单（自定义业务单据） | 2026-11-21 BOSIDE 与 WebAPI 实测；模型类型 `100`，主表 `T_ADKB_EquipRepair`、明细表 `T_ADKB_EquipRepairEntry`（13 表头 + 5 明细自定义字段），权限对象 `6b0149b58a5cab`（22 项） |
| `ADKB_EquipMaint` | 设备保养单（自定义业务单据） | 2026-11-21 BOSIDE 与 WebAPI 实测；模型类型 `100`，主表 `T_ADKB_EquipMaint`、明细表 `T_ADKB_EquipMaintEntry`（10 表头 + 5 明细自定义字段），权限对象 `6b0151578a5ce1`（22 项） |

## 生产管理

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `PRD_MO` | 生产订单 | |
| `PRD_MOChange` | 生产订单变更单 | 2026-08 数据库/API 实测 |
| `PRD_PPBOM` | 生产用料清单 | 不是工序计划！ |
| `PRD_INSTOCK` | 生产入库单 | |
| `PRD_PickMtrl` | 生产领料单 | |
| `PRD_RetStock` | 生产退料单 | 2026-08 数据库/API 实测 |

## 工序管理

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `SFC_OperationPlanning` | 工序计划 | |
| `SFC_OperationReport` | 工序汇报 | |
| `SFC_OPERPROCBALANCE` | 工序结算单 | |
| `SFC_OPERATIONTRANSFER` | 工序转移单 | |
| `SFC_OperOutGroupReceive` | 工序委外集中接收 | 2026-08 实测可用 |
| `SFC_OperOutGroupSend` | 工序委外集中发出 | 2026-08 数据库/API 实测 |
| `SFC_OperationRejects` | 工序异常/不良单 | 2026-08 数据库/API 实测 |
| `SFC_OperPlanning` | 工序计划(别名) | |
| `SFC_OperReport` | 工序汇报(别名) | |
| `SFC_OpPlan` | 工序计划(别名) | |
| `SFC_OpRpt` | 工序汇报(别名) | |
| `SFC_OpTransfer` | 工序转移(别名) | |
| `SFC_WWDD` | 委外订单 | |

## 采购管理

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `PUR_Requisition` | 采购申请单 | 2026-11 数据库/API 实测，前缀 CGSQ |
| `PUR_ReceiveBill` | 采购收料单 | |
| `PUR_PurchaseOrder` | 采购订单 | 2026-08 数据库/API 实测 |
| `PUR_InStock` | 采购入库单 | |
| `PUR_MRB` | 采购退料单 | |
| `PUR_SubContract` | 委外订单 | |
| `PUR_SubContractOrder` | 委外订单 | |
| `PUR_SubReqOrder` | 委外申请单 | |
| `PUR_Instock` | 采购入库单 | |

## 销售管理

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `SAL_OutStock` | 销售出库单 | |
| `SAL_SaleOrder` | 销售订单 | 2026-08 数据库/API 实测 |
| `SAL_DeliveryNotice` | 发货通知单 | |
| `SAL_ReturnStock` | 销售退货单 | |

## 库存管理

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `STK_InStock` | 入库单 | |
| `STK_Miscellaneous` | 其他入库单 | |
| `STK_TransferDirect` | 直接调拨单 | |
| `STK_AssemblyAppEntry` | 组装申请分录 | |
| `STK_SafeStock` | 安全库存 | |

## 应收应付

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `AP_Payable` | 应付单 | ⚠️ 只能Save，不能Submit |
| `AP_Match` | 应付核销单 | 2026-08 数据库/API 实测 |
| `AR_Match` | 应收核销单 | 2026-08 数据库/API 实测 |
| `AP_PayApply` | 付款申请单 | |
| `AP_PayBill` | 付款单 | |
| `AR_Receivable` | 应收单 | |

## 委外管理

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `SUB_REQ` | 委外申请单 | |
| `SUB_PPBOM` | 委外用料清单 | |
| `SUB_ReqChange` | 委外申请变更单 | 2026-08 数据库/API 实测 |
| `SUB_SUBREQORDER` | 委外订单 | 2026-08 数据库/API 实测 |
| `SUB_Delivery` | 委外发货 | |
| `SUB_InStock` | 委外入库 | |
| `SUB_ReceiveBill` | 委外收料单 | |
| `SUB_WWDD` | 委外订单 | |
| `SUB_SUBREQORDER` | 委外订单 | 当前账套可用 |

## 系统

| 表单ID | 说明 | 备注 |
|--------|------|------|
| `BOS_OperateLog` | 操作日志 | |
| `BOS_PermissionItem` | 权限项 | |
| `SEC_FuncPermissionInfo` | 功能权限信息 | 2026-10-15实时元数据与Save/View/数据库验证：角色、对象、FEntityPermission；模型类型100/400/500已成功补权，900/800/220不在当前对象字段可选范围，不能据此宣称全部类型可保存 |
| `SEC_KDRoles` | 角色 | 2026-10-15元数据、Save/View与SQL回查：主键FRoleID，FEntityUser/FEntityID维护用户关联；只移除单人分配可保留其他用户原分录主键保存，不删除角色定义。2026-11-09实证：追加新用户时保留的旧分录须同时带 `FEntityID` 与 `FUserId:{FUserID}`，否则新关联不落库 |
| `SEC_User` | 用户 | 2026-09/2026-11实测：主表 `T_SEC_USER`，主键 `FUserID`，禁用/反禁用操作为 `Disable`/`Enable`；新建时嵌套角色分录不自动落库，须经 `SEC_KDRoles` 分配 |
| `SEC_ResetPassword` | 重置用户密码 | 2026-11-09实测：主表 `T_SEC_USER`，主键 `FUserID`；Save模型 `{FUserID,FNewPassword,FConfirmPassword,FMemo:<Salt>}` |
| `ENG_BOM` | BOM | 分组字段 `FGROUP` 可经 `DynamicFormService.QueryGroupInfo` 查询与 `GroupSave` 新建（2026-11-10 实测） |
| `ENG_Route` | 工艺路线 | 2026-11-10 `QueryBusinessInfo`、`View`、`Save/Submit/Audit` 实测：主表 `T_ENG_ROUTE`（`FID,FNumber,FName,FRouteGroupId,FProDepartmentId,FUnitID`），序列单据体 `FEntity`（`RouteOperSeq` / `T_ENG_ROUTEOPERSEQ`），工序子单据体 `FSubEntity`（`RouteOperDetail` / `T_ENG_ROUTEOPERDETAIL`） |
| `ENG_Substitution` | 替代料 | |
| `ENG_EqumCategory` | 设备类别 | 2026-11-23 `QueryBusinessInfo`、`GroupSave` 与 `Save/Submit/Audit` 实测：主表 `T_ENG_EQUMCATEGORY`，分组 `FGroup`（`T_ENG_EQUMCATEGORYGROUP`）为必填项，无分组时须先调 `DynamicFormService.GroupSave`（`GroupFieldKey: "FGroup"`）建组 |
| `ENG_Equipment` | 设备 | 2026-11-23 标准对象扩展与 `Save/Submit/Audit`/`View` 实测：主表 `T_ENG_EQUIPMENT`（必填 `FName,FCreateOrgId,FUseOrgId,FEffectDate,FExpireDate,FCurrentStatus`，状态枚举 `A=空闲,B=占用,C=加工,D=关机,E=异常停机`）；已扩展 8 个表头字段（`F_ADKB_Model/Brand/Location/AssetNo/Engineer/EnableDate/LastMaintDate/NextMaintDate`）与 2 个子单据体页签（`F_ADKB_RepairEntity`→`T_ADKB_ENG_REPAIR`、`F_ADKB_MaintEntity`→`T_ADKB_ENG_MAINT`），走标准 `SFC` 许可无需融合开发许可 |
| `BAS_WARNSOLUTION` | 预警方案/监控方案 | 2026-10 实测：主表 `T_BAS_WARNSOLUTION`，操作启用 `Enable`、停用 `Disable`，受控字段 `FRun`（1=运行，0=停用） |
| `SEC_SimplePassport` | 第三方系统登录授权（WebAPI AppId/密钥配置） | 2026-11-09 `QueryBusinessInfo`、`ExecuteBillQuery`、`Disable` 及数据库实测：主表 `T_SEC_SIMPLEPASSPORT`（`FID,FAppId,FAppName,FAppSecret,FForbidStatus,FRequireWhiteList,FWhiteList,FEnableAllUser`），用户子表 `T_SEC_SIMPLEPASSPORTUSER`（`FEntity`：`FUserId`）；不支持 `View` 接口；`Disable`/`Enable`/`Save`/`Delete` 写操作受服务端硬性守卫限制，非 `Administrator`（`FUSERID=16394`）调用直接报「只有系统管理员（Administrator）才能使用该功能」 |
| `BOS_PreventDuplicateSubmit` | 新增单据防重复配置 | 2026-12-12 金蝶官方知识库（740271001971014400）与 V9.0 企业版元数据/只读 SQL 核验：主表 `T_BOS_PREVENTDPSUBMIT`（及 `_L`），预置 36 种支付/应收应付/费用/采购链单据防重规则（默认校验字段 `FBillNo`），到期自动开启 `WebAPI必录` 配置见 `T_BAS_MODELEXTSETTINGENTRY`（`FID='687dded33750c8'`）；详见 `bill-operations-and-metadata.md` 第 8 节 |


### 2026-10-30 生产下游查证补充

- `PRD_PickMtrlApp`：生产领料申请单。实时T_META_OBJECTTYPE_L名称与WebAPI ExecuteBillQuery(FMOBillNo)成功验证；本案MO261024014无记录。
- `PRD_FeedMtrl`：生产补料单。同上元数据与WebAPI查询验证，本案无记录。
- `PRD_ReturnMtrl`：生产退料单。同上验证；与PRD_RetStock生产退库单区分，不可用后者替代生产退料排查。来源：`output/mo261024014-cleanup/discovery-forms.json`、`remaining-downstream.json`。

- `CB_ExpenseCollection`：费用归集单；2026-10-31经WebAPI BillQuery/View验证。主键FID、编号FBillNo、期间FYear/FPeriod，View分录ExpenseCollEntry；归集存在不证明产品分配已完成，见cost-accounting-period-probe.md第10节。

### 2026-11-02 流程配置只读发现

- `BOS_ObjectType`：业务对象目录，字段 FID/FName；由权限元数据关联发现并实测查询。
- `wf_Template`：流程配置中心，主键 FTmpID；`WF_Template_Simple` 为简单流程配置，共用配置记录。
- `WF_ProcDefBill`：流程设计中心，主键 FProcDefId；FObjectTypeId 为入口单据。上述均由 QueryBusinessInfo 与 ExecuteBillQuery 验证，模板另以 View 复核；状态枚举与证据见 production/production-forms.md 的 MRP 审批配置核查。

### 2026-11-03 成本核算与分配标准补充

- `CB_EQUIVALCOEFFICIENT`：约当系数维护单。主表 `T_CB_EQUIVALCOEFFICIENT`，分录 `T_CB_EQUCOEFCENTRY`（实体名 `FEntity`），子分录 `T_CB_EQUCOEFCDETAIL`（实体名 `SubEntity`）。字段：成本中心 `FCostCenterID`、产品/物料 `FProductId`、综合系数 `FALLCOEFC`（限定 [0, 100] 百分比）。受当前未关账成本期间严格守卫。
- `CB_COSTCENTER`：成本中心。主表 `T_CB_COSTCENTER`，生产成本中心业务类型 `FBUSINESSTYPE=4`。
- `CB_ALLOCSTANDARDSET`：费用分配标准设置。主表 `T_CB_ALLOCSTANDARDSET`，分录 `T_CB_ALLOCSTANDARDSETENTRY`。预置分配标准：`20174`（完工入库数量）、`20172`（约当产量）、`20170`（约当系数）。


### 成本分配设置补充（2026-11-03，只读元数据）

- `CB_COSTALLOCCRITERIA`：费用分配标准；物理表T_CB_COSTALLOCCRITERIA，FSTANDARDID主键、FEXPRESS公式。已核20172公式为20171期末在产品数量×20170约当系数，不能当完工数量×UPH权重。
- `CB_STANDARDSET`：费用分配标准设置；物理表T_CB_ALLOCSTANDARDSET及T_CB_ALLOCSTANDARDSETENTRY，是否统一设置FALLSET、统一标准FALLSETSTANDARDID；明细成本中心FCOSTCENTERID和标准FSTANDARDID。此处ID/表由数据库元数据核实，保存模型需另查WebAPI元数据。
- `CB_ALLOCSTANDARDDATA` / `CB_ALLOCSTANDARDDATARPT`：自定义费用分配标准值维护，`CB_QUOTAFACTOR`：定额因子；名称与标识来自T_META_OBJECTTYPE及_L中文元数据，本次未验证写入模型。
- `CB_EQUIVALCOEFFICIENT`本次WebAPI查询键为FID,FBillNo,FDocumentStatus,FYear,FPeriod；不能用保存模型中的Year/Period直接作为查询字段。来源output/coefficient-review-20261103/。
- `CB_WIPSTANDARDSET` / `CB_WIPSTANDARDSETREPORT`：在产品分配标准设置；物理表 `T_CB_WIPSTANDARDSET`（表头：`FID,FBILLNO,FACCTGSYSTEMID,FACCTGORGID,FACCTPOLICYID,FDOCUMENTSTATUS,FISWW`）、`T_CB_WIPSTANDARDSETENTRY`（分录 `FCPHSEntity`：`FENTRYID,FID,FCOSTCENTERID,FALLOSTD`）、`T_CB_WIPSTANDARDSETDETAIL`（子分录 `FExpenseEntity`：`FDETAILID,FENTRYID,FEXPID,FEXPALLOSTD,FCOSTITEMID`）。WebAPI `View` 须传内码 `Id`（不支持按 `Number` 查）。来源：2026-11-04 `QueryBusinessInfo`、`View(100003)` 及数据库实测，证据 `output/recover-zcpfp0000004-20261104/`。
