---
name: kingdee-sales-inventory
description: >-
  查询和维护金蝶销售链、锁库、库存、调拨及客户基础资料。用于发货异常、库存维度、客户编码迁移和客户解冻，以及销售订单交期试算、工作日历、现货直发与 PMC 改期。
---

# 金蝶销售、库存与客户

## 任务与完成条件

1. 遵守仓库 `AGENTS.md`。先确定对象、目标、实际物料流向和允许动作，读取当前状态及上下游。
2. 只读取本任务涉及的下列参考。历史案例用于定位，不代替当前查询或本次授权。
3. 写操作默认 dry-run；核对主键、前值和目标值后在授权范围内 apply。失败、部分成功或结果不确定时停止扩散。
4. 独立回查状态、数量、金额和关联；以简体中文区分事实、推断、未完成项，证据写仓库 `output/`。

## 本领域关键判断

核对订单至出库的上下游及库存完整维度。客户解冻只适用 AGENTS.md 明确限定的字段与范围，必须唯一对象、事务前值守卫及数据库/WebAPI 独立复查。

### 流程单尾盘、余盘补做其他入库

- 按照片编号分别记录手写工号、红签、白标、分档、测试栏整盘与尾数。白标标准盘量不能直接当实收量。区分重拍、同工号不同档和合盘，核对实收单位、不良数是否已扣。冲突未解的行单列待确认。
- 用工序计划关联生产订单分录，核对物料、丝印、完工状态和原生产入库明细。按工序计划号和生产订单号分别查其他入库分录备注，核实日期、仓库、数量及状态。原入库尾数相同需核实是否重复，不良品仓同订单记录需分开追溯。
- 按实物流向核实仓库、仓位、批号和单位，交叉检查当前物料档案与同类单据。授权范围内先预演，保存后逐行核对数量、库存维度及追溯备注。审核后按物料和库存维度汇总复查实际增量，同料多行合计比较。
- 验证依据为 2026-12-22 流程单、生产入库、其他入库 View 与即时库存前后查询。复用时重新查数，历史仓位和审核范围不自动沿用。

## 优先阅读

- `references/inventory-sales/sales-order-status-investigation.md`
- `references/inventory-sales/sales-delivery-date-and-spot-ship-plugins.md`
- `references/inventory-sales/inventory-availability-check.md`
- `references/customers/customer-unfreeze-by-name.md`

## 相邻能力

- `../kingdee-k3cloud/SKILL.md` — 金蝶共用查询与连接。按任务需要读取。
- `../kingdee-materials-bom/SKILL.md` — 金蝶物料与 BOM。按任务需要读取。
- `../kingdee-production/SKILL.md` — 金蝶生产与工序。按任务需要读取。
- `../kingdee-procurement/SKILL.md` — 金蝶采购与委外。按任务需要读取。
- `../kingdee-finance/SKILL.md` — 金蝶财务、对账与成本。按任务需要读取。
- `../kingdee-system-admin/SKILL.md` — 金蝶系统、权限与运维。按任务需要读取。

共用接口脚本使用 Bun，从仓库 `lib/k3/index.js` 导入；状态映射见 `lib/k3/status.js`。跨技能 reference 路径相对当前技能根目录，仓库代码路径相对仓库根。

## 参考索引

- `references/customers/customer-auto-numbering.md` — 客户自动编码与流水号校准
- `references/customers/customer-code-migration-group-owner.md` — 客户分组负责人映射核验
- `references/customers/customer-code-migration-recovery.md` — 客户编码批量迁移
- `references/customers/customer-code-migration-runtime.md` — 客户编码迁移运行时经验
- `references/customers/customer-code-migration-stable-mapping.md` — 客户编码迁移
- `references/customers/customer-code-migration.md` — 客户编码迁移通用流程与授权边界
- `references/customers/customer-group-create.md` — 客户分组新建（WebAPI GroupSave）
- `references/customers/customer-group-delete-safety.md` — 空客户分组删除安全核对
- `references/customers/customer-material-mapping-import.md` — 客户物料对应表导入
- `references/customers/customer-payment-shipping-consistency.md` — 客户、收款与出货名称一致性核对
- `references/customers/customer-shortname-operations.md` — 客户简称
- `references/customers/customer-shortname-scheme.md` — 客户简称命名口径
- `references/customers/customer-unfreeze-by-name.md` — 按名称解冻客户
- `references/inventory-sales/delivery-notice-lock-readonly-probes.md` — 发货通知单锁库状态只读探针
- `references/inventory-sales/flow-sheet-tail-misc-instock.md` — 流程单尾盘/余盘补做其他入库与已审核单错误行修正
- `references/inventory-sales/delivery-pack-historical-backfill.md` — 新增包装类型历史补填
- `references/inventory-sales/inventory-availability-check.md` — 发货通知单审核卡「预计可发量不足」排查
- `references/inventory-sales/inventory-dimension-split.md` — 即时库存同物料拆行排查
- `references/inventory-sales/inventory-reconciliation-mismatch.md` — 即时库存与物料收发明细表不一致排查与校对
- `references/inventory-sales/material-safe-stock-check.md` — 物料安全库存核对
- `references/inventory-sales/negative-stock-sop.md` — 负库存处理与 2026-07-08 案例；SQL 写入示例已标为历史禁用，不得直接运行
- `references/inventory-sales/sales-chain-rebuild-verification.md` — 销售链重建后的核验参考
- `references/inventory-sales/sales-delivery-notice-auto-lock.md` — 发货通知单自动锁库
- `references/inventory-sales/sales-delivery-notice-lock-pitfalls.md` — 发货通知单锁坑位
- `references/inventory-sales/sales-delivery-date-and-spot-ship-plugins.md` — 交期试算工作日历、现货直发校验与 PMC 改期方案 X 四插件
- `references/inventory-sales/sales-order-change-payment.md` — 销售订单收款条件变更边界
- `references/inventory-sales/sales-order-change-price-ar-sync-block.md` — 订单变更改单价被下游应收联动条件拦截
- `references/inventory-sales/sales-order-list-filter-scheme.md` — 销售订单列表过滤方案排查、已完结字段口径与重建
- `references/inventory-sales/sales-order-lock.md` — 销售订单锁库
- `references/inventory-sales/sales-order-note-length-fix.md` — 销售订单备注超长导致生产/工序计划保存失败
- `references/inventory-sales/sales-order-outstock-ar-consistency.md` — 订单/出库/应收金额-数量一致性核对
- `references/inventory-sales/sales-order-status-investigation.md` — 销售订单状况排查
- `references/inventory-sales/sales-outstock-ar-link.md` — 销售出库 SAL_OUTSTOCK 下游应收 AR_Receivable 关联排查
- `references/inventory-sales/sales-outstock-view.md` — 销售出库单 SAL_OUTSTOCK 明细查看与状态追溯
- `references/inventory-sales/stockplace-id-resolution.md` — 仓库仓位值集与内码（`FStockPlaceId`）解析
- `references/inventory-sales/warehouse-transfer.md` — 仓库取消与调拨
- `references/inventory-sales/assembly-app-save-structure.md` — 组装拆卸单 `STK_AssembledApp` 写读两侧报文结构
- `references/inventory-sales/assembly-bill-audit.md` — 组装拆卸单滥用诊断与平铺分录字段查询
- `references/inventory-sales/k3-write-timeout-orphan-cleanup.md` — K3 写超时孤儿单清理

## 本地私有档案（不纳入公开 Git）

- `.agents/private/kingdee-sales-inventory/INDEX.md` — CTK 侧载部署配置与历史入口摘录索引，仅供本地环境读取。
