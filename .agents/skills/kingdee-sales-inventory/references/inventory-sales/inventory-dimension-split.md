# 即时库存同物料拆行排查

## 适用场景

金蝶即时库存上方汇总显示一个物料总数，但下方明细出现两条或多条相同物料、相同仓库的记录。

## 已验证排查方法

1. 先用 `STK_Inventory` 的 `executeBillQuery` 查询物料、仓库、仓位、批号、库存状态、货主、保管者、单位和 `FBaseQty`。
2. 如果界面可见字段全部相同，不要先判定重复物料；继续检查 `T_STK_INVENTORY` 的隐藏库存维度：`FSTOCKLOCID`、`FAUXPROPID`、`FBOMID`、`FMTONO`、`FPROJECTNO`、`FPRODUCEDATE`、`FEXPIRYDATE`，以及锁定量和可用量。
3. `FPRODUCEDATE` 是重点：一条记录为空、另一条记录有值时，即使截图中的列完全相同，金蝶也可能保留为两条库存记录。
4. 明细数量之和应与上方汇总数量一致；不同 `FID` 是库存记录内码，不是不同物料。
5. 要追溯有生产日期的库存从哪张单据产生，再查 `T_STK_INVENTORYLOG` 或对应入库单；不要直接修改库存表。

## 本账套注意事项

- `STK_Inventory` 在本次核查中不支持 `DynamicFormService.View`；该接口失败不能当作没有库存。
- 字段必须按当前账套元数据验证。本次查询中 `FAvailableQty` 报“元数据中标识不存在”，应改查已验证的 `FBaseQty`/底层库存字段，不要盲用历史字段清单。

## 本次实测样例（用于方法验证）

物料 `N204000032` 在同仓有两条记录：`2840` 与 `160`。所有截图可见维度相同；底层 `T_STK_INVENTORY` 中 `FPRODUCEDATE` 分别为空和有值，因此上方汇总为 `3000`、下方拆成两行。该样例只证明排查方法，不应作为以后业务数据使用。

## 未启用保质期物料带 `FPRODUCEDATE` 库存的出库排查与 WebAPI 做法（2026-12-01 验证）

- **典型现象**：物料未启用保质期管理（`FIsKFPeriod = false`），但历史退料/复制单据把精确到毫秒的 `FPRODUCEDATE` 写进了 `T_STK_INVENTORY`（且 `FEXPIRYDATE = NULL`）。前端手工新建其他出库单无法录生产日期，只能扣 `FPRODUCEDATE IS NULL` 的行，表现为“即时库存有数但出不了”。
- **前端标准做法**：复制历史同维度已审其他出库单改日期与数量，或在新增单据分录中通过【即时库存】带回对应行。
- **WebAPI `STK_MisDelivery` 保存与审核坑位**：
  1. 默认 `ValidateFlag: true` 传 `FProduceDate` 会报「没有启用保质期管理，不允许录入生产日期和有效期至」；
  2. 仅传 `ValidateFlag: false` 保存时，金蝶会自动把 `FExpiryDate` 算成等于 `FProduceDate`，导致后续 `Audit` 匹配不到 `FEXPIRYDATE IS NULL` 的库存行而报 `AbstractInteractionResult: 更新库存出现异常情况，更新库存不成功！`；
  3. **已验证解法**：保存后（处于草稿/重新审核态）再调用一次 `DynamicFormService.Save`，传 `NeedUpDateFields: ["FEntity", "FExpiryDate"]`、`IsEntryBatchFill: false`、`ValidateFlag: false`，分录传 `{ FEntryID, FExpiryDate: "" }`（注意须为空字符串 `""`，传 `null` 不会清空），即可将 `FExpiryDate` 清为 `NULL` 且保留精确 `FProduceDate`，随后 `Submit` + `Audit` 正常扣减目标库存。
  4. 审核后务必独立回查单据状态与 `STK_Inventory` 余额，确认目标行精准扣减、无负库存。

## 批量清洗“未启用保质期却带精确 `FPRODUCEDATE`”库存的零成本做法（2026-12-09 实测）

- **常见源头**：前台做退料方向（`FStockDirect = RETURN`）的 `STK_MisDelivery` 时，系统可能将建单精确时间戳写入 `FPRODUCEDATE`（即使物料 `FIsKFPeriod = false`），导致后续手工领料/补料提交时触发保质期校验报错。可通过 `T_STK_INVENTORYLOG` 按 `FINVENTORYID` 取最早 `FUPDATETIME` 溯源。
- **已验证不可行 / 有风险的方案**：
  - `STK_StatusConvert`（形态转换单）：实测会截断 `FProduceDate` 的时分秒为 `00:00:00`（匹配不到带毫秒的原库存行），且自动将转换前（`A`）的 `FProduceDate` 复制到转换后（`B`），无法洗空。
  - `STK_MisDelivery`（出库）+ `STK_MISCELLANEOUS`（其他入库）：其他入库若按 0 单价入账，在加权平均法下会稀释当月材料均价，且两单凭证难以自动抵消。
- **推荐标准方案（零成本影响）**：同期间、同部门做一对 `STK_MisDelivery`（`GENERAL` 普通出库 + `RETURN` 退料红字）：
  1. `GENERAL` 单：用 SQL `CONVERT(varchar(23), inv.FPRODUCEDATE, 126)` 取精确毫秒时间，`ValidateFlag: false` 保存后清空自动带出的 `FExpiryDate: ""`，再 `Submit` + `Audit` 出清带日期库存行；
  2. `RETURN` 单：不传 `FProduceDate`/`FExpiryDate`，以 `ValidateFlag: true` 保存（原仓库、原仓位弹性域、原批号、原数量），核查保存后两日期字段为空再 `Submit` + `Audit` 退回；
  3. **成本原理**：存货核算（`T_HS_OUTINSTOCKSEQ`）中，`RETURN` 方向其他出库属于红字发出（`FOUTINSTOCKTYPE = 6`），与 `GENERAL` 同样按当月加权发出单价自动计价、不参与入库均价计算；同月同部门一正一负，数量、单价、金额严格抵消为 0。
  4. 执行前须校验 `FLOCKQTY = 0`、无额外辅助属性/BOM/MTO 维度，先单行实测再批量执行，完成后通过数据库和 WebAPI 独立复查剩余异常行数为 0 且无负库存。
