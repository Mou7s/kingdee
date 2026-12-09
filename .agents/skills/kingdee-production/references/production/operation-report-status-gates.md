# 工序汇报下推的状态门槛

适用于从包装入库汇报补做测试/分选汇报时，`DynamicFormService.Push` 被金蝶业务插件拒绝的情况。

## 已验证的行为

- 下推不仅检查前序工序是否有汇报，还检查目标工序分录状态、生产订单状态、作废/汇报方式、工作中心权限等条件。
- 本账套一次实测：`FOperStatus=5` 的测试分选计划可以正常 Push；`FOperStatus=6` 的代表计划被插件拒绝，返回的条件包括“工序计划对应分录状态为下达、开工或完工，且上个工序已经汇报”。
- 项目状态表只可靠记录了 `1–4`；`5/6` 的含义不能仅凭历史脚本或其他单据映射推断。未验证的状态码保持原码展示。

## 处理顺序

1. 先按精确计划号重新查询工序计划和工序汇报的所有状态，确认包装目标数量、前序汇报和当前测试汇报状态。
2. 按 `FOperStatus` 分组；先用一张代表单做标准 Push 探测，不要直接批量。
3. Push 成功的组，按工序汇报补做流程处理；Push 被插件拒绝的组立即停止。
4. 对被拒绝的组，先查标准的状态恢复/业务操作及其影响范围；未得到业务授权前，不反审核、改工序状态、直接 Save 或 SQL 写入来绕过校验。
5. 若 Push 已部分生成草稿，先按返回的真实 FID 逐张 View，确认来源计划和工序；只删除本次生成的非目标空草稿。中断后重新读取 C/A/Z 状态，已完成跳过、已有目标草稿续处理，不重复 Push。

## 记录与验收

记录每组的代表计划号、`FOperStatus` 原码、Push 结果和金蝶原始错误文本。最终验收仍需逐条核对：测试汇报恰有一张且为 `C`、`FQuaQty/FFinishQty` 等于对应包装已审核分录合计、测试台账同步、无本次遗留的 A/Z 空草稿，且包装及其他已有汇报未被修改。

## 扩展规则校验：`FTransInQty > 0` 与漏反写排查（2026-12-08）

- **已验证规则**：本账套 `SFC_OperationPlanning -> SFC_OperationReport` 存在扩展转换规则（`T_META_CONVERTRULE` 重写 `ConvertFilterPolicy`），在基础条件之外额外校验「上个工序已经完成交料」：`t2.FSeq = '1' or FTransInQty > 0 or FProDepartmentId = '<豁免部门ID>'`。当非首道工序且非豁免部门的目标行 `FTransInQty = 0` 时，前端点「下推」会直接报「不符合下推条件」。
- **排查路径**：
  1. 用 `viewBill("SFC_OperationPlanning", fid)` 及数据库只读查询 `T_SFC_OPERPLANNINGDETAIL_B` 核对目标工序的 `FTRANSINQTY/FTRANSINBASEQTY/FTRANSINHEADQTY`、`FTRANSOUTQTY`、`FTRANSSELQTY` 与 `FFINISHLOWERLIMIT`。
  2. 对照 `T_SFC_OPERATIONTRANSFER`（`FDOCUMENTSTATUS='C'`，关联 `_A.FINOPERID` / `_A.FOUTOPERID` 与 `_B.FTRANSFERQTY`）做全量或邻单对账，区分「前序未转移」「转移单未审核」与「已审核转移单但目标行漏反写」。
  3. 若发现已审核转移单而目标行 `FTRANSINQTY = 0`，同时检查 `FFINISHLOWERLIMIT`、`FREALPREPARESTARTTIME` 及相邻物理页，判断是否为灾备补表遗漏导致的静态历史脏数据（区别于数据库持续损坏或业务插件缺陷）。
- **处理边界**：当目标行 `FTRANSINQTY` 已经为 `0` 时，常规“反审核再重新审核转移单”不仅可能被已关账期间（`T_STK_CLOSEPROFILE`）拦截，还会因反审核扣减 `0` 而报错或产生负值；确认属于静态历史脏数据后，须取得用户明确范围授权，按 `AGENTS.md` SQL 写入规范使用默认 dry-run、前值守卫、单事务脚本补齐转入/转出/选单三口径数量及按同工艺路线核对的 `FFINISHLOWERLIMIT` / `FOPERSTATUS`，改后以 DB 与 WebAPI `viewBill` 双重复查。
