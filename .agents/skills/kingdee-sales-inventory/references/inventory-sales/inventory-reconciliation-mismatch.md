# 即时库存与物料收发明细表不一致排查与校对

适用于前端「即时库存明细」仍有余额、但「物料收发明细表」及月结库存结存表（`STK_InvBal` / `T_STK_INVBAL`）结存为 `0`（或两者存在差额）的场景。

## 排查步骤

1. **查实时即时库存与更新时间**：通过 WebAPI `STK_Inventory` 或只读 SQL `T_STK_INVENTORY` 查出目标物料的 `FID`、`FBASEQTY`、库存维度及 `FUPDATETIME`。
2. **核对现存业务单据与月结结存**：
   - 全状态扫描涉及该物料的出入库单据（采购入库/退料、委外/生产领退补料、其他出入库、调拨、受托加工、组装拆卸、盘盈盘亏等），确认是否存在未审核单据或维度差异。
   - 查询 `STK_InvBal` / `T_STK_INVBAL` 确认历史各期月结结存，以及 `T_STK_CLOSEPROFILE` 确认最近一次库存关账日期。
3. **查 `T_STK_INVENTORYLOG` 定位根因**：
   - 按 `FINVENTORYID = <T_STK_INVENTORY.FID>` 倒序/正序查询全部流水（`FUPDATETIME`、`FSOURFORMID`、`FBILLNO`、`FSOURENTRYID`、`FOPERATIONNUMBER`、`FUPDATEBASEQTY`），逐笔累加余额。
   - 重点排查**单据头/分录已从对应业务表删除，但 `T_STK_INVENTORYLOG` 中缺少最后一次 `UnAudit` 回冲、导致单号净变动不为 `0`** 的孤儿流水。
4. **交叉核对关联财务/应付**：按需只读检查 `T_AP_PAYABLE` / `T_AP_PAYABLEENTRY` 等，确认账务侧无残留脏单。

## 标准处理方法（禁止擅自 SQL 改库存）

- 当确认**最近一次库存关账日期的 `T_STK_INVBAL` 结存已正确**，且关账日期之后无异常单据时，**无需库存反关账**，直接使用金蝶前端标准功能 **「库存管理 → 即时库存校对」**：
  1. 勾选目标库存组织；
  2. 在「物料范围」中**仅填写目标物料编码**（避免留空触发全账套校对）；
  3. 点击【校对】，系统会按关账结存与后续单据重算 `T_STK_INVENTORY`，并在 `T_STK_INVENTORYLOG` 写入 `FSOURFORMID = 'StockCheck'` / `FOPERATIONNUMBER = 'StockCheck_Update'` 的冲减流水。
- 若差额发生在最近一次关账日期之前且导致 `T_STK_INVBAL` 本身已错，需先评估业务影响并与财务确认是否反关账后再校对。

## 执行后复查

- 通过 WebAPI `STK_Inventory` 与只读 SQL `T_STK_INVENTORY` 独立回查 `FBaseQty` 已校正，且 `T_STK_INVENTORYLOG` 新增对应的 `StockCheck_Update` 流水。
