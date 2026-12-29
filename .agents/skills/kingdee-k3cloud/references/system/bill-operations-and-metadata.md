# 单据操作元数据（作废 / 反作废 / 反审核）与字段键查法

## 目录

- 1. 先取操作定义，不要猜 opNumber
- 2. 工序汇报单作废 / 反作废（SFC_OperationReport，元数据实测）
- 3. WebAPI 字段键：viewBill 不带 F 前缀，executeBillQuery 带
- 4. 单据类型参数与码值反查（参数在哪、`2` 是什么意思）
- 5. 只读取证助手
- 6. 交付形态
- 7. 已审核销售出库单修改编号
- 8. 支付防重管控与 WebAPI FBillNo 必录规则
- 9. 套打模板定位、配置核对与原始定义提取（只读）


## 1. 先取操作定义，不要猜 opNumber

`executeOperation(formId, opNumber, {Ids})` 的 `opNumber` 必须是表单自己定义的操作编码。账号里每个表单的操作定义存在 `T_META_OBJECTTYPE.FKERNELXML`（xml 列，几十万字符），节点是 `<FormOperation>`：

```sql
-- 只读。FKERNELXML 是 xml 类型，必须先 CONVERT，否则报
-- "Disallowed implicit conversion from data type xml to data type varchar"
SELECT CHARINDEX('<Operation>UnCancel</Operation>', X) AS POS, LEN(X) AS L
FROM (SELECT CONVERT(nvarchar(max), FKERNELXML) AS X FROM T_META_OBJECTTYPE WHERE FID='<FormId>') t;
-- 拿到位置后再切片，别整列拉出来
SELECT SUBSTRING(CONVERT(nvarchar(max), FKERNELXML), <POS-300>, 2400) AS S
FROM T_META_OBJECTTYPE WHERE FID='<FormId>';
```

切出来的节点里有四样东西，都要读：

- `<Operation>` 操作编码（`Cancel` / `UnCancel` / `Audit` / `Push` / `Submit` …）与 `<OperationName>` 中文名；
- `<StatusConvertItem>`：本操作改哪个状态字段、改成什么值（例：作废 `FCancelStatus=B`，反作废 `=A`）；
- `<Validations><ConditionValidation>`：前置条件。`Express` 是判定式，`ErrorWhenExpressIsTrue=True` 表示「表达式为真就报错」，`ErrorMessage` 是界面原文——按它判断当前单据能不能做；
- `<ServicePlugIns><ClassName>`：真正的业务插件名，用来确认这个操作不是空壳。

目标表单自身的差量元数据未命中，不代表操作不存在：须按根 Form 的 `oid` 等继承关系检查基础模板，并考虑操作编码大小写、扩展与删除标记；`FormOperation` 可带属性，匹配应使用 `<FormOperation\b[^>]*>`。只有解析有效操作定义后才能判断配置是否存在。顺着插件类名（如 `OptRpt.Cancel`）也能反查合法操作。

已知坑：`DynamicFormService.GetFormMetaData`（`k3cloud.js` 的 `getFormMetadata`）在本账套返回 `response_error: Unknown Error` / 非 JSON，别在猜字段名或反复重试上耗时间，直接走上面的 SQL 路径。

## 2. 工序汇报单作废 / 反作废（SFC_OperationReport，元数据实测）

| 操作 | opNumber | 状态转换 | 校验 | 插件 |
| --- | --- | --- | --- | --- |
| 作废 | `Cancel` | `FCancelStatus` → `B` | 仅 `FDocumentStatus = 'A' 或 'D'` 允许；已是 `B` 报「已经作废，无需重复作废！」 | `Kingdee.K3.MFG.SFC.App.ServicePlugIn.OptRpt.Cancel` |
| 反作废 | `UnCancel` | `FCancelStatus` → `A` | 仅 `FCancelStatus = 'A'` 时报「未作废的数据不允许反作废！」 | `...ServicePlugIn.OptRpt.UnCancel` |

由此可解释一个常见困惑：作废要求单据处于 `A`/`D`，所以「已作废」的汇报单单据状态常是 `D 重新审核` 而不是 `C`。

反作废**只改 `FCancelStatus`，不动 `FDocumentStatus`**，也不会自动提交/审核。回查后必须明确告诉用户还差哪一步：「仍是 D，要重新计入工序计划台账（`T_SFC_OPERPLANNINGDETAIL_B` 只累计已审核单）需单独 submit + audit」，并问要不要继续，不要顺手替用户做。

稳定入口：`bun run uncancel-report -- <工序汇报单号>`（dry-run）/ `-- --apply`。写操作工具按三段输出：当前状态（逐条 ✔/✗ 并说明为什么跳过）→ 拟执行的调用与预期状态 → 执行后用**独立查询**回查（`executeBillQuery`，必要时补 DB 查询）。接口返回的 `SuccessEntitys` 不算回查证据。

## 3. WebAPI 字段键：viewBill 不带 F 前缀，executeBillQuery 带

删除 BOM 的引用与部分成功边界（2026-10-21 WebAPI 实证）：`ENG_BOM` 可按 `FNumber` 精确定位，生产订单引用可用 `PRD_MO` 的 `FBomId=<BOM FID>` 查询，再 View 核对 `TreeEntity[].BomId_Id/BomId.Number`。草稿生产订单同样可能阻止删除。NAZ0040903_V1.0 被草稿 MO261020005 引用时，UnAudit 成功使 BOM 从 C 变 D，随后 Delete 报被生产订单使用；不能声称操作失败即原状不变。须回查并报告 D，停止，不擅自删除引用订单或重新审核。证据 `output/delete-naz0040903-bom/apply.json`；案例状态复用前重查。

同一张单据两套键名：

- `viewBill(formId, fid)` 返回**业务对象属性名**（无 `F` 前缀）：`Id`、`BillNo`、`DocumentStatus`、`CancelStatus`、`CancelDate`、`CANCELER_Id`、`WorkShopID_Id`。
- `executeBillQuery(formId, "FID,FBillNo,FDocumentStatus,FCancelStatus,...")` 用**字段标识**（带 `F` 前缀），引用表头没有的字段会直接中断整条查询，报 `元数据中标识为 FCancellerId 的字段不存在` / `FMOBillNo 的字段不存在`（`T_SFC_OPTRPT` 表头确实没有生产订单号列）。

所以不要凭中文名直译字段键。要一份准确键名：先 `executeBillQuery` 取 `FID,FBillNo`，再 `viewBill` 打印 `Object.keys()`（表头、第一条分录各一次），确认后再写正式查询。

分录尤其不能照搬：`viewBill` 的分录属性名（如 `ProductEntity` / `STK_ASSEMBLYSUBITEM`）**不等于** `executeBillQuery` 的分录字段键——加不加 `F` 前缀都不是万能解，有的表单分录字段根本没有实体前缀，是平铺的（`FQty`、`FMaterialIDSETY`）。拿到 viewBill 的 keys 后仍要**逐个候选键单独跑一次** `executeBillQuery`：一个错键就中断整条查询，串在一起试会分不清是谁报的错。已实测走平铺键的表单见 `../kingdee-sales-inventory/references/inventory-sales/assembly-bill-audit.md`。

另外 `FMaterialID` / `FMaterialIDSETY` 这类外键列返回**内部 ID** 而不是编码，要按批 `FMaterialID in (...)` join `BD_MATERIAL` 解码（每批 ≤400 个 ID，编码/名称/分组一起取）。

**`executeBillQuery` 封装仅支持 4 个参数（2026-12-27 踩坑实证）**：`k3cloud.js` 中的 `api.executeBillQuery(formId, fieldKeys, filterString, topRowCount)` 底层固定传 `StartRow: 0`、`OrderString: ""`。若多传第 5/6 参数企图翻页或按 `FID DESC` / `FCreateDate DESC` 倒序取最新单据，参数会被静默忽略——不仅会误取建账早期旧单据导致统计结论反转，循环分页还会死循环。需要排序或翻页时，必须直接调用 `api.post("DynamicFormService.ExecuteBillQuery", { data: { FormId, FieldKeys, FilterString, OrderString, TopRowCount: 0, StartRow, Limit } })`，并先打印结果首尾日期核对时间范围。

查库同理：先 `INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='T_XXX'` 列清单，再拼 SELECT——列名猜错会打断整条语句，且 xml 列必须 CONVERT。

## 4. 单据类型参数与码值反查（参数在哪、`2` 是什么意思）

界面「单据类型 → 参数设置」里的开关（结案控制、自动结案、倒冲时机、审核控制…）存在 `T_BAS_BILLTYPE.FPARASETTINGXML`（nvarchar(max)，一段 `<BILLTYPEPARAMODEL>`），键名**不带 F 前缀**：

```sql
-- FBILLTYPEID 是 32 位 hex 字符串，SQL 里必须加引号
SELECT FBILLTYPEID, FNUMBER, FISDEFAULT, FPARASETTINGXML
FROM T_BAS_BILLTYPE WHERE FBILLFORMID='PRD_MO' ORDER BY FISDEFAULT DESC;
```

先整段 dump 到 scratch 文件再本地搜；**中文标签不在这个 XML 里**，在 SQL 里 `CHARINDEX` 中文是白费。

码值 → 中文去**参数设置表单自己的元数据**里反查，不在业务表单本体里：

1. 业务表单 FKERNELXML 里有 `<BillTypePara>MoBillTypeParaSetting</BillTypePara>` 与 `<ParameterObjectId>PRD_MO_BILLPARAM</ParameterObjectId>`——前者就是参数设置表单的 `FID`。
2. `SELECT CONVERT(nvarchar(max),FKERNELXML) FROM T_META_OBJECTTYPE WHERE FID='<那个 FID>'`，读三处成对信息：
   - `<EntityServiceRule>` 的 `PreCondition` + `PreConditionDesc`/`Description` → 直接给「码 → 中文」，如 `FControlStrength = '3'` 配 `控制强度为不控制`、`FControlScope = '1'` 配 `控制范围值为【所有物料】`；
   - `<ConditionValidation>` 的 `Express` + `ErrorMessage` → 校验语义，如 `FControlIntensity='2' AND FControlItem=0` 报 `控制强度为警告时,控制项必选`；
   - 字段定义的 `<Name>` → 参数键的界面中文名（`IsAutoClose` → `生产订单自动结案`）。
3. **不要按官方文档列出的选项顺序去猜枚举**——选项展示顺序不保证等于码值顺序，猜反会把「开着」说成「关着」。只有 `PreCondition` 这种成对证据才算定案，取不到就如实说「只确认了 ≠ 某码」。

## 5. 只读取证助手

一次性调查放 `scripts/scratch/YYYY-MM/`，SQL 助手固定成「只允许 SELECT」：

```js
const forbidden = /\b(insert|update|delete|drop|truncate|alter|create|merge|exec)\b/i;
if (forbidden.test(q)) { console.error("拒绝执行：本工具只允许 SELECT 只读查询。"); process.exit(2); }
```

连接参数从 `k3cloud.js` 导入 `K3_DB_HOST/K3_DB_USER/K3_DB_PASS/K3_DB_NAME`（`mssql`，`options: { trustServerCertificate: true, encrypt: false }`），用完 `pool.close()`。

只读探针的七个通用坑（每次都会撞上几个）：

- **`mssql` 连接配置的键是 `server:` 不是 `host:`**——传 `host` 会在 `new Connection` 抛 `TypeError: The "config.server" property is required`，连接根本没建起来，看起来却像「查询失败」。
- **别对 `FKERNELXML` 这类大 xml 列做全表 `LIKE`**——`WHERE CONVERT(nvarchar(max),FKERNELXML) LIKE '%关键词%'` 要扫上百行 × 几十万字符，直接 `ETIMEOUT: Request failed to complete in 15000ms`。先按 `FID`/主键等值取到那一行再切片；确实要扫就给 `options.requestTimeout`（如 `180000`）。
- **基础资料 ID 列是 32 位 hex 字符串，SQL 里必须加引号**——`WHERE FBILLTYPEID = 00232405fc58…` 报 `Incorrect syntax near '…'`；`FBILLTYPEID`/`FBILLFORMID` 这类不是数值主键。
- 表单中文名不在 `T_META_OBJECTTYPE`（它没有 `FNAME` 列），在 `T_META_OBJECTTYPE_L`：`JOIN ... ON l.FID = t.FID AND l.FLOCALEID = 2052`。
- `sys.extended_properties.ep.value` 是 `sql_variant`，`LIKE` 前必须 `CONVERT(nvarchar(200), ep.value)`，直接 LIKE 报 8116。
- 上亿行的过程表别 `COUNT(*)`，用 `SELECT COALESCE(SUM(row_count),0) FROM sys.dm_db_partition_stats WHERE object_id=OBJECT_ID('<表>') AND index_id IN (0,1)`。
- `_L` 多语言表的 join 键 = 主表的业务主键**列名**（`FCOSTITEMID`/`FCOSTCENTERID`/`FMATERIALID`…），主表可能根本没有 `FID`；永远先 `INFORMATION_SCHEMA.COLUMNS` 查列再拼 join。

## 6. 交付形态

可复用的写操作逻辑放 `scripts/tools/<verb>_<object>.js`：默认 dry-run、显式 `--apply` 才写，dry-run 段要打印「拟执行的调用 + 预期状态」供用户核对。同时在 `package.json` scripts 加短命令，并在 README「稳定入口」表登记两行（dry-run 与 `--apply` 各一行）。收尾 `bun run test:safety` + `git diff --check`。

## 7. 已审核销售出库单修改编号

2026-10-19 实证：用户明确要求仅改四张销售出库单编号中的日期段。`SAL_OUTSTOCK` 在原状态 C 下接受最小 Save：`Model: {FID, FBillNo: newNo}`，`NeedUpDateFields: ['FBillNo']`、`IsDeleteEntry: false`，无需反审核。此结果只覆盖本次账套和四张单，不保证其他单据均允许。

执行前重新按旧编号唯一定位 FID、检查目标编号无重复、View 留存前值；默认 dry-run，明确授权且 `--apply` 后逐单保存。每单独立 View 并按新旧编号查询，核对 FID 不变、旧编号消失、新编号唯一、业务日期及审核状态不变；失败或不确定立即停止。编号日期段与实际出库日期是不同字段，必须先澄清用户目的。

本次四单：TK202609301206→TK202610301206、TK202609281099→TK202610301099、TK202609241030→TK202610301030、TK202610080035→TK202610300035。证据：`output/outstock-rename-1019-1792393496523.json`；执行探针：`scripts/scratch/2026-10/rename_outstock_1019.js`。已确认四单编号、原日期、C 状态；未验证下游单据内冗余源单号是否同步刷新，不据此宣称下游引用全部同步。

### 销售订单删除前检查作废状态（2026-10-21 实证）

- 删除前同时读取 `DocumentStatus`、`CancelStatus`、关闭状态、明细关联数量和上下游；`D` 不能单独证明可删除，关联数量全零也不能排除状态门槛。
- 本次 `SAL_SaleOrder` XSDD034943（FID 145230）为 `DocumentStatus=D`、`CancelStatus=B`、`CloseStatus=A`；标准 Delete 返回「不允许对作废状态的单据进行操作」，独立 View 确认单据仍在。原始快照：`output/sale-order-XSDD034943-before.json`。
- 失败后停止，不扩大删除范围。后续反作废必须先验证该表单的操作定义及授权范围；本次未执行反作废，未验证反作废后可成功删除。以上状态仅为当日证据，复用前重新查询。
- 同日用户明确授权反作废后删除：实时 dry-run 仍为 D/B，`executeOperation('SAL_SaleOrder','UnCancel',{Ids:'145230'})` 被 WebAPI 拒绝，原文「销售订单没有此接口，请通过WebAPI在线参考确认此接口是否存在。」；独立 View 确认仍 D/B，未继续删除。不得把工序汇报的 `UnCancel` 可用性套用于销售订单；该表单内核元数据未命中 `UnCancel`，尚未验证其他有效 WebAPI 路径。当时建议人工反作废属于未充分验证的处理建议，不能据此确认前端已配置该按钮或有效操作。证据：`output/sale-order-XSDD034943-after-uncancel-attempt.json`。

- 同日用户要求联网纠错：金蝶社区原作者示例 https://vip.kingdee.com/article/208898552251089408 使用 `Uncancel`。在相同订单实时 dry-run 后按该编码调用仍返回「销售订单没有此接口」；独立 View 仍 D/B。当前 `SAL_SaleOrder` 差量及其 `BOS_BillModel` 模板均未找到反作废操作定义；已找到销售订单 `Cancel`，其操作类型为状态转换，不能将作废操作当反作废调用。证据：`output/sal-saleorder-kernel.xml`、`output/bos-billmodel-kernel.xml`、`output/sale-order-XSDD034943-after-case-check.json`。结论限于本次两种操作编码和已检查的定义，未证明所有 WebAPI 路径不可用，也未验证前端可直接反作废。若需配置，应在 BOS 的销售订单上核实反作废操作及按钮绑定、状态转换 `FCancelStatus B → A`、前值/权限/校验/插件，并在既有授权范围外的表单配置改动前另行确认。

## 8. 支付防重管控与 WebAPI FBillNo 必录规则

> 核验时间：2026-12-12。依据：金蝶官方知识库《单据防重配置》（`740271001971014400`）、《支付业务规范》（`703180951047624960`）、《异构系统接入规范》（`703317773992324352`）及 V9.0 企业版元数据与只读 SQL 核验。适用于公有云及本地部署企业版/标准版（安装平台整合补丁后生效）。

### 8.1 36 种受控单据分类清单

以下 36 种单据同时受 **`FBillNo`/唯一号 WebAPI 必录管控** 与 **10 分钟重复报文拦截** 约束（销售类如 `SAL_OutStock`/`SAL_DeliveryNotice`、生产类 `PRD_*`/`SFC_*`、其他出库 `STK_MisDelivery`、采购申请 `PUR_Requisition`、成本 `CB_*` 及基础资料 `BD_*` 均不在内）：

- **资金/出纳/银企类（24 种）**：付款单（`AP_PAYBILL`）、付款退款单（`AP_REFUNDBILL`）、收款单（`AR_RECEIVEBILL`）、收款退款单（`AR_REFUNDBILL`）、银行对账单（`CN_BANKACNTSTATE`）、银行转账单（`CN_BANKTRANSBILL`）、应付票据（`CN_BILLPAYABLE`）、应付票据结算单（`CN_BILLPAYSETTLE`）、应收票据、应收票据结算单、现金存取单、内部账户调整单、手工日记账（`CN_JOURNAL`）、付款申请单（`CN_PAYAPPLY`）、应收票据拆分单、资金下拨单、资金调拨单、资金上划单、联动支付单、付款结算单、收款结算单、调拨还款单、银行付款单、接收银行交易明细单据。
- **应收应付类（4 种）**：应付单（`AP_Payable`）、其他应付单（`AP_OtherPayable`）、应收单（`AR_receivable`）、其他应收单（`AR_OtherRecAble`）。
- **费用报销类（4 种）**：费用申请单、出差申请单、费用报销单、差旅费报销单。
- **采购供应链类（4 种）**：采购订单（`PUR_PurchaseOrder`）、收料通知单（`PUR_ReceiveBill`）、采购入库单（`STK_InStock`）、采购退料单（`PUR_MRB`）。

### 8.2 两种合规传值方式（WebAPI 新增受控单据）

到期自动启用“WebAPI必录”后，通过 WebAPI 新增上述 36 种单据必须满足以下二选一，否则留空 `FBillNo` 将被拦截：

1. **方式一（直接传 `FBillNo`）**：在 `DynamicFormService.Save` 的 `Model` 中直接传入第三方系统的唯一单据编号至 `FBillNo`，不依赖星空自动编码。
2. **方式二（保留星空编码规则自增长 `FBillNo`）**：
   - 在 BOS 设计器对应单据的**单据头**新增长度 **≤ 200** 的文本类型自定义字段（API 集成唯一号）；
   - 在 `BOS_PreventDuplicateSubmit`（新增单据防重复配置）中新增一条规则，选择该自定义字段，勾选 **`WebAPI必录`** 与 **`为空不校验`**（避免客户端手工录单留空被拦截）；
   - **保留原预置 `FBillNo` 规则且不勾选 `WebAPI必录`（无需删除）**。

运行时机制要点：仅对开启后首次新增保存的数据做防重校验；保存后修改参照字段会同步更新防重记录表并校验；暂存（`Draft`）时若参照字段非空也会更新防重记录表；规则保存后参照字段锁定不可改，更换须重新新增。无外部系统对接的账套，管理员可在“新增单据防重复配置”列表全选预置单据执行“批量启用WebAPI必录”以消除到期提醒弹窗，不影响客户端手工录单与标准下推。

### 8.3 随补丁即时生效规则（不等 3 个月缓冲期）

- **10 分钟重复报文拦截**：上述 36 种单据 10 分钟内通过 WebAPI 重复提交相同报文，第二次直接拦截；异构集成建议显式开启 `ValidateRepeatJson: true`。
- **核心反写规则禁止禁用**：应收应付保存/审核反写、收付款类反写上游关联金额等预置反写规则禁止禁用。
- **禁止 `IsAutoSubmitAndAudit: true`**：异构/支付相关单据调用 WebAPI `Save` 时禁止开启 `IsAutoSubmitAndAudit: true`（`k3cloud.js` 已对 `AP_PAYABLE` 实施客户端硬拦截）；采购链 API 生成收料/入库/退料时应携带采购订单号及行 ID，优先采用标准 `Push`。

### 8.4 只读核查表

- **防重配置主表**：`T_BOS_PREVENTDPSUBMIT`（多语言表 `T_BOS_PREVENTDPSUBMIT_L`，表单 `BOS_PreventDuplicateSubmit`），可只读核查预置规则（`FISPRESET='1'`）、校验字段（`FVALIDATEFIELD`）、为空不校验（`FNOCHECKEMPTY`）及启用/状态列。
- **自动启用到期日配置**：`T_BAS_MODELEXTSETTINGENTRY`（`FID='687dded33750c8'`），各受控表单对应 `<FormId>.FBILLNO` 的 `FVALUE` 为 `YYYYMMDD` 生效日期。
- **未验证边界**：`BatchSave`、`Push` 及存量局部更新（`FID > 0` 且不修改校验字段）在开启 `WebAPI必录` 后的实际拦截行为，变更前应在测试账套实测确认。

## 9. 套打模板定位、配置核对与原始定义提取（只读）

适用：用户问某单据的套打模板、流程单/流程卡实际模板、纸张布局或字段绑定。先确认表单 ID，不在同名模板之间凭名字认定。

- 用共用 `connectK3Db` 只读核对 `T_META_OBJECTTYPE`（`FMODELTYPEID=600`、`FBASEOBJECTID=目标FormId`）、按 `FID/FLOCALEID` 连接 `T_META_OBJECTTYPE_L`（名称、2052 中文）和 `T_META_NOTEPRINTEXTEND`（启用状态、禁用标记，实测有效记录为 `FSTATUS=1, FDISABLED=0`）。核对 FID、版本、修改时间、XML 长度，多版本及同名跨表单模板分别列出。
- 模板的 `FMODIFYDATE` 是当前元数据修改时间，不是建档时间。需追溯历史时按精确 `FOBJECTID=模板FID` 读取 `T_BAS_METADATALOG` 和 `T_BAS_METADATALOGBK`（实测字段 `FID,FOBJECTID,FTYPE,FUSERID,FCREATETIME,FEDITTYPE,FREMARK`，可按 FID 去重并关联 `T_SEC_USER.FUSERID`），保留最早/最近可查的编辑时间及次数；未经证实的操作类型不得解释成新建，日志缺失时不能推断实际首次建档或最后修改过程。
- 实际用户套打设置：`T_BAS_USERPARAMETER` 中 `FKEY='NotePrintSetup'`、`FPARAMETEROBJID=目标FormId`，`FPARAMETERS` 的 `<Root>` 包装 JSON 数组，其中 `value` 精确匹配对应模板 FID；按配置记录统计引用，不能冒充打印张数或全局默认。若 `T_BOS_PRINTLOG` 有实测日志，按 `FOBJECTTYPEID`、`FTEMPLATEID`、日期核实；日志为空时明确未核实实际打印任务。
- 若专用打印日志为空，仍可查 `T_BAS_OPERATELOG` 与 `T_BAS_OPERATELOGBK`：按明确的 `FDATETIME` 时间窗及 `FOBJECTTYPEID` 过滤（历史表很大，禁止无时间范围扫描），合并后按 `FID` 去重。实测工序计划有「更新打印次数」日志，其 `FDESCRIPTION` 记载原值与新值，`FINTERID` 为单据内码；按增量和唯一单据数统计，套打预览/设置不能直接当作打印。主表 `T_SFC_OPERPLANNING.FPRINTTIMES/FPRINTDATETIME` 可核对累计次数和最近打印日期，不能用于按模板分摊。操作日志若无模板 FID，可按 `FUSERID` 与当前 NotePrintSetup 的 JSON `value`、`templateValue` 精确匹配进行交叉推断，存在多模板或设置改变时不能宣称历史逐笔命中；分别报告直接配置和额外引用、配置账号数、实际操作数与推断限制。
- 定位唯一 FID 后，只读提取 `CONVERT(nvarchar(max),FKERNELXML)`，不读取同表凭据列；模板 XML 根为 `NotePrintMetadata`，其 `Xml` 节点内嵌被转义的 XML 文本，需解包并二次解析为 `DocRoot`。保留原始外层 XML、内层文本、元数据和 SHA-256 于本地忽略的 `output/`，验证两层均可解析且内层字节不被重排。
- 分析 `PrintInfo/PaperSetup`（纸张、方向、边距）、`Report/Page`（宽高、LayoutGrid/DataGrid），`DataSources`、`Data[@dataSource,@bindField]`、`Styles`、`DynamicField` 与 `Code`。区分固定标签、动态公式、条码和图片控件；不要执行模板脚本或输出实际业务数据。元数据提取不等于 BOS 官方可导入包，也不等于真实打印预览。
- 多版本差异应比较实际引用样式而非样式 ID/序列化顺序（将 `styleId` 映射到 `Styles/Style` 内容），再按网格、行列 ID、合并区、控件与绑定字段比较。对 `DynamicField` 不仅比较公式，还核对是否存在实际打印控件的 `Data[@bindField]` 或 `Value[@type=dynamic]` 引用；未绑定的旧公式不等于曾打印该值。区分字段绑定变更、布局迁移、固定标签未改和图片空值占位变化，并明确未进行真实打印。
- 工序计划的客户简称绑定 `FCustId.FShortName` 为空时，先按单据 FID 验证 WebAPI 的 `FCustId.FNumber/FShortName/FDocumentStatus`；全量 SQL 以 `T_SFC_OPERPLANNING.FCUSTID` 左联 `T_BD_CUSTOMER.FCUSTID` 与 `T_BD_CUSTOMER_L`（2052），分别统计未关联客户、失效引用、有客户但简称空、正常四类及审核状态/打印次数。再按 `FMOID/FMOENTRYID` 联 `T_PRD_MOENTRY.FID/FENTRYID`，核实 `FDCUSTID/FSALEORDERID/FSALEORDERNO` 与生产单据类型；非转单或返工等来源无客户可能是正常业务，已审核或打印也不代表必须有客户。上游当前客户不为空但计划为空须追溯变更及转换规则，不能凭当前值补写历史。固定打印值应区分公司批准的工艺标准与实际测量值，未确认字段含义前不自行更改。
- 若 `FSALEORDERNO` 非空，不等于真实销售订单：优先看 `FSRCBILLTYPE` 和销售单号及内码双匹配（预测 `PLN_FORECAST` 也可能占用销售单号字段）。灾后重建疑似表头用同批正常计划对照，检查创建/审核/修改时间完全一致、累计打印为零、工艺资料 `F_UNW_BASE_TZK` 与附件/备注同时缺失；再查日志、工序明细及生产分录状态 `T_PRD_MOENTRY_A.FSTATUS`（4 开工、7 结算）。组合证据支持疑似恢复遗留，但不等于查到原始恢复脚本或原页。优先调查仍开工的计划；按原业务分录和实际工艺版本确认，不因同产品、同 BOM、同路线甚至同生产订单而盲目复制工艺资料（实测同批正常计划可能绑定不同工艺资料版本）。
- 全程不改套打模板、缓存、用户设置或触发打印。需改模板时先让用户确认具体版本、字段及排版，再使用测试环境和官方设计/导入流程验证。

### 套打模板退役：后台能力核实与个案删除边界

- 标准 WebAPI 可用 `ExecuteBillQuery("BOS_PrintTemplate","FID,FName,FBASEOBJECTID","FBASEOBJECTID='目标FormId'",100)` 独立核对模板列表（2026-12-27 实测）。该对象底层为 `V_BOS_PRINTTEMPLATE`，其元数据未声明删除操作；不要直接向通用单据 Delete 接口猜测传参。服务器程序集公开契约存在 `IMetaDataService.Delete(Context,string,ISV)` 和 `MetaDataServiceHelper.Delete(Context,string,ISV)`，但它不是已验证对外开放的 WebAPI，不能使用未验证的开发商上下文或伪造身份。
- 删除元数据默认仍遵守 AGENTS.md 与官方设计器流程。2026-12-27 特定旧模板清理个案中，用户明确拒绝桌面操作并单独确认 SQL 删除例外；**不构成常驻或其他对象、字段、模板的授权**。可参考[金蝶社区套打删除案例](https://vip.kingdee.com/article/532198078531553536)，但不盲用其脚本。该案通过精确 FID、所属 FormId、模型类型 600、2052 名称、版本和当前启用状态核对对象；用户 NotePrintSetup（全局文本 FID）、默认单据类型模板、移动/PDA/打印任务配置、工作流定义 XML、目标表单与扩展 XML、`T_META_OBJECTTYPEREF`、模板缓存/辅助表均未发现引用。超时或未检索的二开代码不能宣称已排除。
- 个案中实时查证主键和关联表、检查触发器/外键；完整备份目标 `T_META_OBJECTTYPE`（XML 按原字节提取、SHA-256、两层解析验证，凭据保持不导出；确认密码字段为空）、`T_META_OBJECTTYPE_L` 与 `T_META_NOTEPRINTEXTEND` 原行和所有保留模板的版本/XML哈希，先仅只读 dry-run，再经用户本次授权执行事务。前值锁和行数守卫确保备份与目标一致，子表按准确 FID 及状态先删除、父表限定模型类型和所属表单；在同一事务校验目标三表均不存在、其余模板版本/哈希/状态完全不变后才提交，否则回滚。独立 SQL 与新登录的 WebAPI `BOS_PrintTemplate` 双回查确认模板列表；不重启 IIS、不全局清缓存、不触发打印，也不修改业务单据。真实前端打印未复测时明确保留该限制。

- 有引用的旧模板不能直接删除。2026-12-27 后续个案（用户明确授权迁移并退役）发现套打设置在 `T_BAS_USERPARAMETER` 除 `FKEY='NotePrintSetup', FPARAMETEROBJID=目标FormId` 外，还存在 `FKEY=''`、`FPARAMETEROBJID` 类似 `NotePrintSetup<数字>` 的配套行。必须按全表精确旧 GUID 搜索，核对同用户、同 JSON 原文的配对关系，不能凭数字后缀猜其他表单；分别统计表单配置数、配套行数与独立账号数。迁移只替换已证实的 JSON `value` 或 `templateValue` 中目标 GUID（包括高级方案），备份完整 XML 原文，逐条守卫 FID、用户、键、表单和前值；验证替换前后解析结构除模板 GUID 外完全相同，其他设置哈希不变。旧模板仍存在时先迁移，确认全表旧 GUID 引用为零，再在同事务删除授权的旧模板定义。若 `T_META_OBJECTTYPECACHE` 有该精确 FID 的派生缓存，查主键、版本、二进制长度及哈希并备份原始字节，经同一退役授权仅清理该 FID 一行；绝不全局清缓存。提交后 SQL 与 WebAPI 独立复查、确认旧配置和旧缓存均为零，与剩余模板原版本/哈希核对；已打开客户端是否缓存旧模板需重新打开页面验证，不承诺实际打印已测。该个案授权不自动扩展到其他模板、用户或元数据。
