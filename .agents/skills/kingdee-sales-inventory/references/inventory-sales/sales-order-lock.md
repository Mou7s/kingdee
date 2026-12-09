# 销售订单锁库（SAL_SaleOrder，替代已撤销的发货通知单锁库）

2026-09-03 实证：业务真实锁库动作在**销售订单**分录（`T_SAL_ORDERENTRY.FLOCKFLAG/FLOCKQTY`），
不是发货通知单。商务员A手工锁 `FLOCKQTY=通知单数量`（如 XSDD034350/50K 中锁 20 给 FHTZD056589）。
发货通知单 `FLockStockFlag` 前台无按钮，此前自动任务锁错单据，已撤销并解开 14 单。

## 字段（ExecuteBillQuery 已验）

- `SAL_SaleOrder` 查询键 `FLOCKFLAG`（布尔，返回 true/false）、`FLOCKQTY`（数量）。
- 注意 `FEntryID` 不能直接做查询键（报“属性没有找到映射”），Save 分录键仍用 `FEntryID`。

## 写路径约束（XSDD035285/035298/035301 实测，均未留下修改）

1. **有下游一律不许反审核**：`UnAudit` 报“订单已有下游单据关联，不允许反审核”。
   下游检查不要只看通知单，要同时查出库（`T_SAL_OUTSTOCKENTRY.FSRCENTRYID`）。
2. **已审核单可直接 Save**（无需反审核）：`Save SAL_SaleOrder { NeedUpDateFields:[FLOCKFLAG,FLOCKQTY],
   IsDeleteEntry:false, Model:{FID, FEntity:[{FEntryID, FLOCKFLAG:true, FLOCKQTY:qty}] } }`，
   成功后无需 Submit/Audit（本来就是 C）。
3. **价格来源检查交互放行（2026-12-01 实证更新）**：2026-09-03 仅传 `ValidateFlag:false` 被“存在记录不符合价格来源检查控制条件”拦住；2026-12-01 实证改用原始 `DynamicFormService.Save` 传入布尔值 `IgnoreWarn: true`、`IgnoreInterationFlag: true`、`IgnoreInteractionFlag: true` 及 `InterationFlags/InteractionFlags: "SAL_CHECKPRICESOURCEFB"`、`NeedUpDateFields: ["FSaleOrderEntry", "FLockFlag", "FLockQty"]`、`Model: { FID, FSaleOrderEntry: [{ FEntryID, FLockFlag: true, FLockQty: qty }] }`，**可对已审核销售订单直接锁库，且系统会同步生成真实 `PLN_RESERVELINK` 预留记录**（回查 `SAL_SaleOrder.FLockFlag=true/FLockQty` 与 `PLN_RESERVELINK` 均落地）。但同路径传 `FLockFlag: false, FLockQty: 0` **不能解锁**，解锁仍须走前端按钮。
4. 按钮位置已由用户截图确认：**销售订单列表工具栏 `锁库▼`（锁库/解锁/锁库查询/锁库设置）**。

## 按钮后端取证（同会话，结论：无专用接口）

- 公网（官方 OpenAPI ApiDoc、博客、k3cloud SDK）只有 Save/Submit/Audit 等通用接口，
  没有锁库按钮对应的专用 WebAPI。
- `T_STK_LOCKSTOCK` 全账套空表：按钮只写订单分录 `FLOCKFLAG/FLOCKQTY`，不写锁库台账。
- 价格来源检查三单全拦（XSDD035285/035298/035301），属系统性校验；
  所有失败的 Save/UnAudit 均不落库，可放心用新单做探测（探完回查确认原样）。
- 给用户的三条路：继续手工锁 / 只读待锁清单每日推送（不碰写接口） / 找实施顾问开放接口或放行检查。

## ExcuteOperation 探查（同会话，结论：锁库无 Web 服务，不要重探）

- 用户纠正“不用调 save 端口，是另外的”后确认：`k3cloud.js` 已封装
  `executeOperation(formId, opNumber, data)`（`DynamicFormService.ExcuteOperation`，注意官方拼写少个 e）。
- 安全探测法：`data: { Ids: '0' }`（无效单号，零风险）。回音语义已验：
  “销售订单没有此接口”= 操作名不存在；“operationId=N's service interface not found”=
  操作存在但未发布 Web 服务（`Close`→18，`Reserve`→5013）；`Audit`+Ids 0 回空 Errors 即通道正常。
- 锁库候选名全部“没有此接口”：LockStock/Lock/UnLock/StockLock/LockQty/OrderLock/
  SaleLock/LockBill/ReserveStock/Allocate/Occupy/LockEntry/BatchLock。
  `Reserve`（预留）存在但无 Web 服务——前端按钮类操作就没发布，锁库同理调不到。
- `GetFormMetaData` 在本账套直接报 Unknown Error，不能靠它枚举操作。
- 官方手册（销售订单锁库和预留）口径：只能对已审核未执行订单锁库；锁库量自动携带到
  下游通知单/出库单，先出已锁部分，出完自动解锁；已锁订单不许反审核/变更/冻结/关闭；
  库存不足时能否部分锁库看系统参数。

## “订单审核后自动锁库”参数（2026-09-03 用户用官方文章纠正）

- 位置：**单据类型—销售订单—参数设置**，勾选“订单审核后自动锁库”
  （官方知识《销售订单自动锁库》2021-01-15 PT-146866）。
- 教训：此前断言“金蝶标准无此参数”是错的——只查了 `T_BAS_SYSTEMPROFILE`
  （仅有 `MAXLOCKSTOCKLOGID`）和 `T_STK_LOCKSET`（仅 `FLOCKSET=1` 部分锁库策略），
  漏了单据类型参数。以后“有没有某开关”先查单据类型参数设置再下结论。

## 下游关联方向（同会话取证，查下游前必读）

- `T_SAL_DELIVERYNOTICEENTRY_LK` 行长在**下游侧**：`FENTRYID`=通知单分录，
  `FSBILLID/FSID`=上游订单 FID/分录，`FSTABLENAME='T_SAL_ORDERENTRY'`。
  查某订单的通知单下游：`WHERE FSBILLID=<订单FID>`；反向查不到。
- `T_SAL_ORDERENTRY_LK` 本账套是空的，不要用。
- `T_SAL_DELIVERYNOTICEENTRY.FSRCBILLNO/FORDERNO` 不可靠（有下游也可能查空）。
- 出库直连查 `T_SAL_OUTSTOCKENTRY.FSRCENTRYID`。

## 入库单反审核被锁库拦截排查（2026-12-01 实证）

- **盲区**：查 `STK_Inventory` 排查锁库时，销售订单锁库在即时库存表里 **`FLockQty` / `FBaseLockQty` 仍为 `0`**，实际体现为 **`FBaseQty > FAVBQty`（可用量被占满为 0）**；精准定位锁库来源应同时查 `PLN_RESERVELINK`（`FDemandFormId/FDemandBillNo`）与 `SAL_SaleOrder`（`FLockQty > 0`）。
- **负库存与锁库叠加**：若入库单反审核报 `AbstractInteractionResult：更新库存出现异常情况，更新库存不成功！`，即使临时通过最小 `Save BD_STOCK {FStockId, FAllowMinusQty:true}` 放开仓负库存并传 `IgnoreWarn/IgnoreInterationFlag:true`、`InterationFlags:"STK_InvCheckResult"`，**已被销售订单锁库的行仍会被硬拦**（前端明细提示“库存被锁库，出现负库存，库存更新不成功”）。
- **标准解阻顺序**：前端对阻塞的销售订单临时点 `锁库▼ → 解锁` → `BD_STOCK` 临时 `FAllowMinusQty=true` → `UnAudit`（带 `STK_InvCheckResult`）→ `Save` → `Submit` → `Audit` → `finally` 立即还原 `BD_STOCK.FAllowMinusQty=false` → 前端重新锁库与关账。
