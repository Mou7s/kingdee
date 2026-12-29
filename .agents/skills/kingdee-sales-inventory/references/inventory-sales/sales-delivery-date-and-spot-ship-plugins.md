# 销售订单交期试算与现货直发、PMC 改期插件

本篇汇总销售订单（`SAL_SaleOrder`，扩展 ID `69908226-8196-4f5a-b1a5-5b135f6c1172`）的四个 BOSIDE IronPython 插件。插件源码是当前事实，本文只做挂载与核对索引；复用前先读对应脚本顶部挂载说明，并对目标单据重新查询当前状态。

## 目录

- [插件清单与挂载位置](#插件清单与挂载位置)
- [现货直发三件套流转](#现货直发三件套流转)
- [PMC 改期方案 X 流转](#pmc-改期方案-x-流转)
- [交期试算工作日历口径](#交期试算工作日历口径)
- [核对方法](#核对方法)

## 插件清单与挂载位置

| 脚本 | 类型 | 挂载 | 作用 |
|---|---|---|---|
| `scripts/tools/sal_order_delivery_sim.py` | 表单插件 `SaleOrderDeliverySim` | 销售订单 → 批量编辑字段属性 → 表单插件 | 交期试算 v3：一键正排纯只读弹窗，已支持工厂工作日历与多 BOM 逐版对比；另含 `AfterBindData` 解锁逻辑 |
| `scripts/tools/sal_order_spot_ship_guard.py` | 服务插件 `SpotShipStockGuard` | 操作列表 → `Submit` → 服务插件 | 勾选「是否现货直发」时校验直发仓净可直发库存，不足直接拦截提交 |
| `scripts/tools/sal_order_date_change_tracker.py` | 服务插件 `DateChangeTracker` | 操作列表 → `Save` → 服务插件 | 按单据状态感知 PMC 建议交期并置位 `F_UNW_ISDATECHANGED` |
| `scripts/tools/sal_order_pmc_date_apply.py` | 服务插件 `ApplyPmcSuggestedDate` | 操作列表 → `Audit` → 服务插件 | 审核事务内把 `F_UNW_Date_re5` 原子回写正式要货日期与交货计划 |
| `scripts/tools/prd_mo_block_spot_ship_so.py` | 服务插件 | 生产订单保存 | 拦截关联已勾现货直发的销售订单生成生产订单 |

章节对应：现货直发校验与试算仓口径见「现货直发三件套流转」与「交期试算工作日历口径」；改期以 `F_UNW_Date_re5`、`F_UNW_ISDATECHANGED` 两字段为准。

## 现货直发三件套流转

1. 销售在销售订单表头勾选「是否现货直发」`F_UNW_ISSPOTSHIP` 后提交，触发 `SpotShipStockGuard`（`Submit`）。
2. 校验的可售仓 v3 起为：成品仓 `CTK10/CTK11/CTK12/CTK13/CTK20` + 半成品仓 `CTK09` + 原材料/芯片仓 `CTK01/CTK02/CTK08/CK003`，走良品可用 `KCZT01_SYS`；不良品仓 `CTK16` 兼容 `KCZT08_SYS`。因此委外蓝膜芯片等芯片/原材料直接外销也可走现货直发校验。早先口径只有 4 个成品仓，复用时以当前脚本常量为准。
3. 净可直发库存 = 上述仓可用量，再扣两类虚拟在途占用：近 14 天已审核未关闭的发货通知单剩余未出库量、其他已提交/已审核且未下推发货通知单的现货直发订单剩余量。任一物料净可直发小于订单合计需求即报错拦截，并提示取消勾选、改走 PMC 交期评审。
4. 交期试算的成品/原材料仓口径与此对齐（v3 起同为上述 10 仓），命中现存即提示可现货直发；丝印/批号匹配仍需人工复核。
5. 生产订单保存防呆 `prd_mo_block_spot_ship_so.py` 拦截关联已勾现货直发的销售订单，强制先反审核取消勾选并改排产要货日期后再走 PMC 评审。

## PMC 改期方案 X 流转

方案 X 的核心是「改期只走建议列，正式要货日期只在审核通过瞬间被改」，驳回天然零撤销。

1. PMC 在节点 33「交期评审」只填写分录空闲列 `F_UNW_Date_re5`（改名「PMC建议交期」），不直接改正式要货日期 `FDeliveryDate`。
2. `DateChangeTracker`（`Save`，`BeforeExecuteOperationTransaction`）按状态分流：
   - 非审核中（A/Z/D）保存：清空每行旧建议交期并把 `F_UNW_ISDATECHANGED` 置 False；
   - 审核中（B）保存：任意一行建议交期非空且不同于要货日期即置 `F_UNW_ISDATECHANGED=True`（流向节点 34 跟单确认），全部为空保持 False（流向节点 15 绿色通道自动审核）。
3. 交期试算插件的 `AfterBindData` 在审核中（B）且停留在节点 33 时，自动解锁 `F_UNW_Date_re5` 与保存按钮，方便 PMC 填写后点保存触发第 2 步置位。
4. 跟单在节点 34 对照原要货日期与 PMC 建议交期：不同意则驳回/终止，正式要货日期未被触碰；同意则点审批同意触发 `Audit`。
5. `ApplyPmcSuggestedDate`（`Audit`，`EndOperationTransaction`）在审核同一数据库事务内，将非空 `F_UNW_DATE_RE5` 原子覆写到 `T_SAL_ORDERENTRY_D.FDELIVERYDATE` 及交货计划 `T_SAL_ORDERENTRYDELIPLAN(FDELIVERYDATE, FPLANDELIVERYDATE)`，保证审后单轨制供 MRP 与生产订单使用。

边界：不要在 PMC 评审阶段直接编辑 `FDeliveryDate`，否则绕过建议列与驳回零撤销设计；跟单确认通过前，正式要货日期应保持原值。

## 交期试算工作日历口径

v3 起交期试算的提前期全部按工作日顺延（成品封测、委外划片 5 天、采购提前期），在途 PO 到货日或 0 天提前期落休息日时顺延到下一工作日。

- 优先取金蝶工厂工作日历 `T_ENG_WORKCAL` / `T_ENG_WORKCALDATA`（`FISWORKTIME='0'` 为休息日，纯 KSQL 无 WITH CTE）。已维护休息日时，覆盖期内严格以金蝶日历为准。
- 金蝶日历暂未维护休息日（0 天）或日期超出日历最大日期时，兜底跳过全部周日 + 2027 年国家法定节假日（内置清单，13 天法定日，不含调休）。金蝶 WTC000001 维护好休息日后自动无缝切换，不需改插件。

复用注意：2027 兜底清单只到 2027 年；跨年试算或金蝶日历覆盖期外，需先确认兜底口径是否仍适用，不要把清单当长期默认值。

## 核对方法

- 查插件是否生效：BOSIDE 销售订单扩展下对应操作/表单插件是否已粘贴保存，并用一张测试单走提交/保存/审核各触发一次，不能只看脚本存在。
- 查改期结果：审核前后对比 `T_SAL_ORDERENTRY.F_UNW_DATE_RE5`、`T_SAL_ORDERENTRY_D.FDELIVERYDATE` 与交货计划的交期是否一致；驳回单的正式要货日期应未变。
- 查现货直发：命中拦截时按提示物料与仓现存、两类占用复算净可直发，不要只看账面现存就断言可直发。
- 查审批流「PMC自动审核」未自动通过（要求人工点两次「审批同意」）：核对 `T_WF_PROCDEF.FDEFINITIONXML` 流程属性三项开关——`<AutoExecuteSponsor>True</AutoExecuteSponsor>`（与发起人相同，仅作用于第一节点如绿色通道）和 `<AutoExecuteOperation>True</AutoExecuteOperation>`（关联操作节点自动执行，仅作配合开关）**不足以**触发 `33 → 48`（参与者为 `WF.PreviousApprover`）的自动审核，还必须开启 `<AutoExecute>True</AutoExecute>`（相邻节点参与人相同自动执行）。排查时按 `T_WF_APPROVALITEM.FAUTOMATIC` 核实（`1`=自动，`0`=人工），同时核对 `T_WF_PROCINST.FVERSIONID`——金蝶在途实例锁死发起时的旧版本，改流程前发起的旧单仍会走旧逻辑要求点两次，仅改后新发起的单据生效。2026-12-24 已实测新版本补开 `<AutoExecute>True</AutoExecute>` 后（未另开多人相同自动审批），`33 → 48` 即按 `FAUTOMATIC=1` 0 秒自动完成 `Audit` 并变为已审核（日志：`自动审批成功。操作编码：Audit。`）；若个别终审节点仍退回人工，先查 `FVERSIONID` 是否旧版，再查单据交互弹窗。
- 易变信息（仓清单、法定节假日清单、日历覆盖期）复用前重新读脚本常量与金蝶日历，不沿用本文的旧口径。
