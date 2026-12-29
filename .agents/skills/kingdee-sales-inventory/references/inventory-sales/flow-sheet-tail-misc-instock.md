# 流程单尾盘、余盘补做其他入库

## 适用
手工 SOD 流程单尾盘/余盘需要补做其他入库（`STK_MISCELLANEOUS`，单据类型 `QTRKD01_SYS`）。先核对“照片—工号—物料—数量—是否已入”，再决定新建或修正。

## 关键原则

- 按每张照片分别记录：手写工号、产品型号、红签（白底红边标签）、白标（二维码标准标签）、分档、测试栏整盘与尾数、不良数。
- **冲突时以用户明确口径为准**。常见冲突：红签与白标工号/型号不同、照片型号与工序计划产品不同、测试栏与红签数量不同。未确认的行单列，不猜。
- 白标上的 5000 是标准盘量，不等于本次实收量；尾数看测试栏“尾数”或红签。
- 同一工号可能有多个分档（如 1.3–1.6 与 1.6–1.8），不能在备注里混写；每一档单独核数。
- 用 `SFC_OperationPlanning` 查工序计划，再关联 `PRD_MO` 分录和 `PRD_INSTOCK` 原生产入库；按工号查 `STK_MISCELLANEOUS` 分录备注排除已入。
- 其他入库写入前核实物料档案的 `MaterialStock` 仓库/仓位（常用 `CTK11` OEM 成品仓、仓位 `8`）、批号 `1` 和可用状态 `KCZT01_SYS`。
- 不良品不入良品仓；如需入不良品仓，用 `CTK16` + `KCZT08_SYS`，不混入良品行。

## 修正已审核其他入库单的错误行

已审核单据不能直接删分录，标准流程：

1. 完整 `View` 备份原单，守卫待删分录的 `Id`、物料、数量、备注。
2. `unAuditBill(FORM, [FID])`。
3. `saveBill(FORM, { FID, FEntity: 保留行.map(e => ({ FEntryID: e.Id })) }, ["FEntity"], null, true)`，`IsDeleteEntry=true` 只保留原分录 ID。
4. 保存后回查：分录数减一、保留行物料/数量/备注未变、待删行消失。
5. `submitBill` → `auditBill` → 回查状态 C 与行数；随后对即时库存做前后汇总核对。
6. 若需要补正确行，另建新单走 Save→Submit→Audit，不复用已审核单。

## 新单写入字段（尾盘入库）

- 表头：`FBillTypeID: QTRKD01_SYS`、`FStockOrgId: 100`、`FStockDirect: GENERAL`、`FDate`、`FDEPTID: BM000014`、`FOwnerTypeIdHead: BD_OwnerOrg`、`FOwnerIdHead: 100`。
- 分录：`FMATERIALID`、`FUnitID: K`、`FSTOCKID`、`FStockLocId: { FSTOCKLOCID__FF100011: { FNumber: "8" } }`、`FQty`（K，粒数÷1000）、`FSTOCKSTATUSID`、`FLOT: 1`、`FOWNERTYPEID: BD_OwnerOrg`、`FOWNERID: 100`、`FKEEPERTYPEID: BD_KeeperOrg`、`FKEEPERID: 100`、`FEntryNote`。
- **备注长度上限**：表头 `FNOTE` / 分录 `FEntryNote` 实测上限为 **50 字符**（超长会在 Save 时直接拦截报“字段‘备注’的输入长度超出限定范围（0,50）”，不产生孤儿单）。
- 保存后逐行校验数量四舍五入到粒一致，审核后按物料汇总库存增量（同料多行合并、已删行扣回）。

## 2026-12-22 验证

- 第二批 10 行：`QTRK001387` 已审核，16.606K；删除 `QTRK001386` 第 8 行（TX087456 1.3–1.6，2.744K），并单独入 TX087456 1.6–1.8（1.096K）。
- `QTRK001387` 各项库存增量与预期一致，`NBM0760050` 净变化 +2.081K（+3.729+1.096−2.744）。
- 复用前须重新查询当天的物料、订单和库存，不沿用历史仓位与数量。
