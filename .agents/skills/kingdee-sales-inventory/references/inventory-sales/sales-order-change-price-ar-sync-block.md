# 销售订单变更改单价：下游应收不满足联动条件

## 何时用

在【销售订单-变更】/【销售订单新变更单】改单价（尤其已发货、已出库的订单）时，审核或生效报：

> 订单变更失败，原因：启用了订单变更联动变更应收单单价，下游应收单不符合可联动变更单价条件（无下游，无发票，无收款，无凭证，未结账的业务应收或暂估应收），请检查重试！

这不是权限或价格来源检查问题，也不是“已发货就不能改”的硬限制。

## 判定依据

- 参数位于销售管理系统参数（`T_BAS_SYSPARAMETER`，`FPARAMETEROBJID='SAL_SystemParameter'`）：
  - `SOChangeSynPrice=True` 才启用联动；
  - `SOChangeSynPriceBill` 列出同步对象，2026-12 实测为
    `SAL_DELIVERYNOTICE,SAL_OUTSTOCK,SAL_RETURNSTOCK,STK_TransferDirect,AR_receivable,SAL_INITOUTSTOCK,SAL_INITRETURNSTOCK`。
- 只改未发货行、或下游应收尚未开票/收款/生成凭证且期间未结账时，变更可以正常审核。
- 已发货本身不是阻断项；阻断来自下游应收是否“干净”。

## 应收“干净”的五个条件（任一不满足即报错）

1. 无下游：暂估应收未被冲回、未转财务应收。查 `T_AR_RECEIVABLEENTRY.FSOURCEBILLNO` 是否指回该应收单号（常见 `ARxxxx-000001` 负数冲回单、转出的 `FSETACCOUNTTYPE=3` 财务应收）。
2. 无发票：分录 `FBUYIVQTY` 未等于数量、`FIVALLAMOUNTFOR` 为 0、`FNOINVOICEQTY` 仍为全部数量。已全开票时 `FBUYIVQTY=数量`、`FNOINVOICEQTY=0`。
3. 无收款：`T_AR_RECEIVEBILLSRCENTRY.FSRCBILLNO` 无该应收单号，核销金额字段为 0。
4. 无凭证：`T_GL_VOUCHERENTRY.FEXPLANATION/FBASEEXPLANATION` 未引用该应收单号且已过账。
5. 未结账：应收单日期所在期间未在 `T_GL_ACCOUNTBOOKCLOSEDATE` 中结账（`FACCOUNTBOOKID` 取目标账簿）。

## 处理路径

1. **不建议**为改一单价格反结账/红冲已开票应收：代价大且破坏账务一致性。已开票、已结账的金额走销售折让、红字发票或应收调整，不走订单变更。
2. 只对未发货行变更，已发货行保留原价。
3. 已发货但应收仍干净（未开票、未收款、无凭证、期间未结账）：正常提交变更即可。
4. 确需让变更单过审且不动应收：只能由系统管理员调整销售管理系统参数，把 `AR_receivable` 移出 `SOChangeSynPriceBill`（或关闭 `SOChangeSynPrice`）。这是全局参数，改后应收单价不会随订单变化，必须另行财务处理，不能按单临时绕过。

## 案例（2026-12-09）

- 变更单 `XSDD031529_V005`（改单价，6 行，状态 B 审核中），源订单 `XSDD031529`（2026-06-08）。
- 6 行经发货通知全部出库：`TK202606241283`（2026-06-24）。
- 出库生成暂估应收 `AR00038567`（`FSETACCOUNTTYPE=2`，2026-06-24，24,150.01 元，14 行，含本单 6 行）。
- 下游已生成：`AR00038567-000001`（-24,150.01，2026-08-01，暂估冲回）与财务应收 `AR00040929`（`FSETACCOUNTTYPE=3`，123,615.55，2026-08-01，合并开票）。
- 分录 `FBUYIVQTY` 全部等于数量、`FNOINVOICEQTY=0`；无收款来源行；2026 年 6 月与 8 月均已结账（2026-12-09 时最大已结账期间为 10 月）。
- 结论：下游、发票、结账三项同时不满足，变更单无法审核；只能走财务折让/重开发票，或放弃改已发货行价格。

## 坑

- 变更单表头 `FORIGINALFID` 可能为空，源订单要从单号后缀（`_V005` → `XSDD031529`）或前端“源单”字段确认，不能只靠该列。
- 出库分录 `_LK.FSID` 不是全局唯一，按订单分录 `FENTRYID` 直接过滤会命中其他单据的同号分录；必须同时限定 `FSTABLENAME='T_SAL_DELIVERYNOTICEENTRY'` 或 `'T_SAL_ORDERENTRY'`，并经发货通知 `FORDERNO/FORDERSEQ` 核对。
- 一张暂估应收常合并多张订单、一张财务应收常合并多张暂估；金额不能用单头总额比对单张订单，要按 `FORDERNUMBER` + 物料 + 数量定位分录。
- 报错只拦应收，但不代表出库单价格联动一定成功；已结账期间的单据改动仍需财务确认。
