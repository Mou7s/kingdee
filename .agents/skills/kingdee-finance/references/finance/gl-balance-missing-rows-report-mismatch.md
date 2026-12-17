# 科目余额表与明细账不一致：余额行缺失排查

适用：科目余额表显示某科目/核算维度有余额，但明细账（凭证）已平；或余额表期末与明细账累计不符。
典型成因是 `T_GL_BALANCE` 某期间的行缺失（底层恢复、余额表重建、异常中断），本文记录定位与修复口径。

## 一、先确认报表取数逻辑

科目余额表（`GL_RPT_AccountBalance`，插件 `Kingdee.K3.FIN.GL.App.Report.AccountBalanceService`）按
**起始期间期初 + 区间内各期余额行借方 − 贷方** 计算期末，不是直接取末期的 `FENDBALANCE`。

因此某期余额行缺失时，会漏掉该期发生额，而后续期间的期初/期末链仍然正确（它们的期初已包含缺失期影响），
于是表现为“余额表有余额、明细账已平”。

## 二、只读定位步骤

1. 查凭证净额（明细账口径）：

```sql
SELECT e.FDETAILID, SUM(e.FDEBIT) AS DB, SUM(e.FCREDIT) AS CR
FROM T_GL_VOUCHERENTRY e JOIN T_GL_VOUCHER v ON v.FVOUCHERID=e.FVOUCHERID
WHERE e.FACCOUNTID=@acct GROUP BY e.FDETAILID;
```

2. 查余额表现状（注意币别行）：

```sql
SELECT FCURRENCYID, FDETAILID, FBEGINBALANCE, FDEBIT, FCREDIT, FENDBALANCE
FROM T_GL_BALANCE
WHERE FACCOUNTID=@acct AND FYEARPERIOD=@p;
```

3. 按报表口径模拟，复现前端数字：

```sql
-- 期初取起始期间行（无行按 0），再加区间内全部行的借-贷
SELECT FDETAILID, FCURRENCYID,
       SUM(CASE WHEN FYEARPERIOD=@start THEN FBEGINBALANCE ELSE 0 END) + SUM(FDEBIT) - SUM(FCREDIT) AS CALC_END,
       MAX(CASE WHEN FYEARPERIOD=@end THEN FENDBALANCE END) AS STORED_END
FROM T_GL_BALANCE
WHERE FACCOUNTID=@acct AND FCURRENCYID=0 AND FYEARPERIOD BETWEEN @start AND @end
GROUP BY FDETAILID, FCURRENCYID;
```

`CALC_END` 与截图一致、`STORED_END` 为 0，即坐实缺行。

4. 找缺失行：本期有凭证但余额表无对应键（含 `FDETAILID=0` 账户级行），并核对
   「上期期末 + 本期发生 = 下期期初」是否成立。成立说明只需补本期行，不必重算后续期间。
5. 结转行也要补：上期期末或下期期初非零、但本期无行的维度（即使本期无发生额）应补零发生额的结转行；
   该类缺行不影响跨区间报表的累计期末（无发生额），但单期报表会显示为空。
6. 若「上期期末 + 本期发生」≠「下期期初」，说明缺口不是凭证产生（常见于余额导入/调整直接写入），
   不能凭凭证补行；须找恢复前的余额数据核对，工具会以“衔接异常”拒绝写入。

## 三、币别行口径（易错）

- `FCURRENCYID=0`：综合本位币行，`FDEBIT/FCREDIT` 取凭证`FAMOUNT`（本位币）之和；
- `FCURRENCYID=1..n`：原币行，`FDEBITFOR/FCREDITFOR` 取凭证 `FDEBIT/FCREDIT`（原币），
  `FDEBIT/FCREDIT` 取本位币；
- 账户级行（`FDETAILID=0`）是该科目全部维度发生额的合计，即使没有 `FDETAILID=0` 的凭证分录也要补；
- 是否需要某币别行，按该科目相邻期间实际存在的币别集合判定，不要一律补 0/1（外币科目常见 0/7）。
- `FYTDDEBIT/CREDIT`：优先用「下期 FYTD − 下期发生额」，否则「上期 FYTD + 本期发生额」；原币累计列同理。

## 四、修复选项

1. 定向补行：`bun scripts/tools/rebuild_gl_missing_balance_rows.js --period YYYYMM [--account 科目编码]`
   默认只读并输出预案；`--apply` 单事务插入，`NOT EXISTS` 防重，逐行校验前后期衔接。
2. 官方流程：反结账至该期 → 反过账 → 重新过账 → 重新结账；影响后续所有期间，需停业窗口与成本模块协调。
3. 临时规避：报表起始期间改到缺口之后的首个完整期间（如缺口在 2025.11，则从 2025.12 起查）。

## 五、验证与边界

- 补行后重新 dry-run 应为 0；报表口径期末与存储期末一致；试算平衡借贷相等；前端重新生成报表核对。
- 由余额导入/调整直接写入的行（无凭证）不能由凭证推导，需用恢复前余额数据核对；
  `T_GL_BALANCE_100087` 等按账簿备份表可能保留痕迹，但符号与列口径未验证，不能直接当补行数据源。
- 只补「本期有凭证且缺行」的键；其他期间是否有同类缺口，按同样方法逐期比对，不要批量类推。

## 六、恢复后常见伴随问题

1. **余额链断点**：用 `LAG(FENDBALANCE)` 按（科目, 维度, 币别）排序，比较本期 `FBEGINBALANCE`
   与上期 `FENDBALANCE`。断点说明两侧来自不同恢复来源，不能只补缺行；先判定哪一侧正确。
2. **重复结转损益凭证**：同一期间可能出现两张金额完全相同、均由 GL 系统生成的结转凭证
   （后一张 `FCREATEDATE` 晚于业务期，例如 2026-05 重新生成 2025-01 的结转）。
   余额表只计一套、明细账重复统计，表现为明细账是余额表的两倍；需财务确认后作废/删除重复凭证，
   不能靠补余额行解决。
3. **冻结期/历史期余额与凭证发生额不一致**：先按「逐键发生额 = 凭证」核对本期，再按余额链核对跨期；
   两类问题分开处理，不要混用补行。
