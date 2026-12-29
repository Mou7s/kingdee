# 员工主数据（员工 / BD_Empinfo）查询与部门职位关联

## 目录

- 触发条件
- 已验证事实（2026-09 实测）
- 部门 / 职位的正确取法（只读 SQL）
- 稳定工具
- 坑
- 验证方法
- 新增员工（写操作）
- 员工删除与替换姓名
- 用户（账号）与员工的关联
- 新增登录用户、分配角色与设置密码（2026-11-09 实证）


## 触发条件

- 用户要「员工列表」「查某员工」「某人是哪个部门/什么职位」；
- 需要把业务员/制单人/员工账号映射到员工主数据。

## 已验证事实（2026-09 实测）

- **员工基础资料的表单 ID 是 `BD_Empinfo`**（显示名「员工」）。
  - `BD_STAFF`、`HR_EMPINFO`、`BD_EmpinfoBank`、`BD_EmpInfo` 作为 FormId 一律报「业务对象不存在」（`BD_EmpInfo` 仅大小写不同能命中）。
  - 数据主表是 `T_HR_EMPINFO`（注意：不是 `T_BD_EMPINFO_N735`，那张常为 0 行；`T_BD_STAFF` 是任职/职员表，用于关联部门职位）。
- `executeBillQuery("BD_Empinfo", ...)` 实测**可用**的字段键：
  `FID`、`FNumber`、`FName`、`FStaffNumber`、`FStaffId`、`FPersonId`、`FPostId`、`FForbidStatus`、`FDocumentStatus`、`FCreateOrgId`、`FUseOrgId`、`FIsHR`、`FPostId.FName`。
- **这些字段不存在**（会报「元数据中标识为 X 的字段不存在」，别再试）：
  `FDeptId` / `FDEPTID` / `FDeptID` / `FDepartment` / `FDepartmentId` / `FDeptNumber` / `FPosition` / `FPostName` / `FPostNumber` / `FStartDate` / `FEndDate` / `FEMPINFOID` / `FPersonType` / `FGender`。
- **部门、职位不在员工表单上**，表单上的 `FPostId` 也常为 0，不能当职位用。它们挂在任职（职员）记录上，必须经 `FStaffId` 关联。

## 部门 / 职位的正确取法（只读 SQL）

```sql
SELECT s.FSTAFFID, d.FNAME AS FDEPTNAME, p.FNAME AS FPOSTNAME
FROM T_BD_STAFF s
LEFT JOIN T_BD_DEPARTMENT_L d ON d.FDEPTID = s.FDEPTID AND d.FLOCALEID = 2052
LEFT JOIN T_ORG_POST_L    p ON p.FPOSTID = s.FPOSTID AND p.FLOCALEID = 2052
WHERE s.FSTAFFID IN (...)
```

- 多语言名称列（`FNAME`）必须带 `FLOCALEID = 2052`（简体中文），否则可能取到空名或其它语言。
- 关联键：员工 `FStaffId` = `T_BD_STAFF.FSTAFFID`；部门 `FDEPTID` → `T_BD_DEPARTMENT_L`；职位 `FPOSTID` → `T_ORG_POST_L`。
- 员工无任职记录时部门/职位为空，不是查询失败。

## 稳定工具

`scripts/tools/list_employees.js`（`bun run list-employees`）：

```
bun scripts/tools/list_employees.js                 # 全部员工
bun scripts/tools/list_employees.js --active        # 仅未禁用
bun scripts/tools/list_employees.js --dept=总经办    # 按部门名筛选
bun scripts/tools/list_employees.js --csv=output/employees.csv
```

身份字段走 WebAPI（受登录用户数据权限约束），部门/职位走数据库只读关联；库不可达时自动降级为 `-`，列表仍可出。

## 坑

- **`DynamicFormService.GetFormMetaData` 在本环境返回非 JSON**（`Failed to parse JSON`），不能用来探测表单/字段；探测直接用 `ExecuteBillQuery` 传 `FieldKeys`（先用单字段 `FID` 试表单是否存在，再逐字段验证键）。
- **`FForbidStatus` 取值**：`A` = 正常，`B` = 禁用。`FDocumentStatus` 用 `lib/k3/status.js` 的 `DOC_STATUS_SHORT`（`C` = 已审核）。
- 元数据表 `T_META_OBJECTTYPE` 没有表单名/字段名列；表单中文名在 `T_META_OBJECTTYPE_L`（`WHERE FID=... AND FLOCALEID=2052`），字段列表需靠 `ExecuteBillQuery` 实测。
- 同一姓名可能对应多名员工（重入职、同名），清单里出现重复姓名要作为「需确认」列出，不要擅自合并或判定为脏数据。

## 验证方法

- 员工行数与 `T_HR_EMPINFO` 行数应一致（2026-09 为 310；`T_BD_STAFF` 为 298，两者不一致是正常的——并非每个员工都有任职记录）。
- 随机取一条：`WebAPI` 的 `FStaffId` 应能在 `T_BD_STAFF.FSTAFFID` 命中，且部门/职位名非空。

## 新增员工（写操作）

工具：`scripts/tools/create_employee.js`（默认 dry-run，`--apply` 才写入；`--no-audit` 只存草稿）。

```
bun scripts/tools/create_employee.js --name 梁小春 --dept 测试分选 --post 生产员 --join-date 2026-09-26
bun scripts/tools/create_employee.js --name ... --dept BM000014 --post GW000046 --join-date 2026-09-26 --apply
```

关键点（2026-09 实测成功，YG00074）：

- **部门/职位必须写进分录 `FPostEntity`**，只写表头会建出「没有任职记录」的员工（列表里显示无部门）。分录字段键：`FPost`(职位)、`FPostDept`(部门)、`FStaffStartDate`、`FIsFirstPost`、`FWorkOrgId`。**注意是 `FPost` 不是 `FPostId`**（表头另有同名 `FPostId`，容易混）。
- 分录实体键从元数据 `T_META_OBJECTTYPE.FKERNELXML` 的 `OperationObjectKey` 确认：`FPostEntity`。
- **编码自动取号**：规则 `YG`+5 位，计数器在 `T_BAS_BILLCODES.FNUMMAX`（`FRULEID` 见 `T_BAS_BILLCODERULE` 中 `FBILLFORMID='BD_Empinfo'`）。Save **不要传 `FNumber`**，否则可能与自动号冲突；若此前有操作手工传入过 `FNumber` 导致 `T_BAS_BILLCODES.FNUMMAX` 落后于实际最大 `YG` 编号（2026-11-19 实证：`YG00083` 已被占用而 `FNUMMAX` 仍为 82），首次不传 `FNumber` 保存会报编码重复并将 `FNUMMAX` 推进 +1（推进至 83），只读核对 `T_BAS_BILLCODES` 与最大编号后再次不传 `FNumber` 保存即可取到下一空闲号（`YG00084`），无需手工指定 `FNumber` 或 SQL 改计数器。
- 流程：`Save` → `Submit` → `Audit`。Save 成功后必须独立 `View` 回查 `PostEntity` 的部门/职位/开始日期，确认写对了再提交审核；不确定就停在草稿。
- 保存后 Save 响应里的 `DocumentStatus` 是 `undefined`，要另用 `View`/`ExecuteBillQuery` 读状态。
- 建员工前先按 `FName` 查重；同名重入职属正常现象，但需人工确认后再建。

## 员工删除与替换姓名

- 用户要求「删除旧员工，再将另一员工改为旧姓名」时，先按编码和 FID 唯一锁定两条记录，读取姓名、状态、人员、任职与账号联系对象；默认 dry-run。账号显示名不等于绑定员工姓名。
- 删除必须走 WebAPI；引用校验失败就停止后续改名，不得自动删除任职、改绑账号或通过 SQL 绕过。删除引用对象需要另行明确业务范围。
- 2026-10-14 实证：TK0023 刘晓丽（FID 128595，D）删除被「员工任岗信息（标识：BD_NEWSTAFF）」引用阻止；TK0218 刘阳锐（FID 132840，C）未改名。用户 TK00472 显示名刘晓丽，联系对象为 TK0218 对应人员 132841。以上为当日状态，复用前重新查询。
- 证据：`output/employee-replace-name-2026-10-14.json`；探测脚本 `scripts/scratch/2026-10/employee-replace-name.js`。失败后独立查询两条员工，确认原姓名和状态仍在；本次未验证员工改名 Save 是否可用，不将其写成已验证流程。
- 同日后续经用户同意保留旧档：实时前值已变为 TK0023「刘晓丽（旧」（C/A）、TK0218「刘晓丽」（C/A），按当前前值重新 dry-run；员工最小字段 `Save({FID,FName}, ['FName'])` 和 `forbidBill` 实测成功，回查 TK0023 为「刘晓丽（旧档）」C/B，TK0218 为「刘晓丽」C/A。证据 `output/employee-retire-rename-2026-10-14.json`。保留旧档可避免删除历史引用；改名可能影响历史单据显示姓名，执行前说明。已审核员工此次直接改名保留 C 状态，无需预先反审核；其他环境仍须实时验证。

## 用户（账号）与员工的关联

- **不要用 `T_SEC_USER.FEMPID` 或 `T_HR_EMPINFO.FUserId`**：本账套实测这两列**全为空**（112 个用户 0 个填 `FEMPID`，311 个员工 0 个填 `FUserId`），据此判断会得出「没有关联」的错误结论。
- **真实链路是「用户 → 人员 → 员工」**：
  `T_SEC_USER.FLINKOBJECT`（用户表单的「联系对象」）→ `T_BD_PERSON.FPERSONID` → `T_HR_EMPINFO.FPERSONID`。
  注意人员表主键列是 **`FPERSONID` 不是 `FID`**（`T_BD_PERSON.FID` 与联系对象对不上）。
- 官方视图 **`V_BAS_USERPERSONINFO`** 直接给出用户↔人员映射（`fuserid` / `fusername` / `FUSERACCOUNT` / `FLINKOBJECT` / `FPERSONID` / `fpersonnum`），优先用它。

```sql
SELECT u.FUSERACCOUNT, u.FNAME AS 用户名,
       e.FNUMBER AS 员工编码, el.FNAME AS 员工姓名
FROM T_SEC_USER u
JOIN T_HR_EMPINFO e      ON e.FPERSONID = TRY_CAST(u.FLINKOBJECT AS INT)
LEFT JOIN T_HR_EMPINFO_L el ON el.FID = e.FID AND el.FLOCALEID = 2052;
```

- 员工姓名在 `T_HR_EMPINFO_L`，**`T_HR_EMPINFO` 本身没有 `FNAME` 列**（直接 `WHERE FNAME=...` 会报列名无效）。
- 覆盖情况（2026-09 本账套）：112 个用户，81 个有联系对象且都能落到员工；其余 31 个是系统/部门共享账号（Administrator、Guest、attendance、kingdee、固晶一部/二部、焊线、测试分选2 等），本就没有对应员工。
- **新增员工不会自动生成登录账号**：建员工只创建人员/员工记录，账号要在「用户」里另建并把「联系对象」指到该人员。
- **用户显示名与关联员工姓名可能不一致**（实测登录账号「管理员A」的联系对象指向员工「运维员A」TK0006）。排查账号权限/数据范围时，以 `FLINKOBJECT` 关联到的**员工**为准，不要把用户显示名当成员工姓名；遇到不一致要作为「需用户确认」列出。

### 修改用户的联系对象（把账号绑到某个员工）

- 表单 FormId = **`SEC_User`**（`SEC_USER` 也可用）；联系对象字段 = `FLinkObject`，**带的是员工编码**。
- 更新只改联系对象（不要碰用户名/密码/角色）：

```js
await api.saveBill("SEC_User",
  { FUserID: <用户内码>, FLinkObject: { FNumber: "<员工编码>" } },
  ["FLinkObject"], ["FUserID", "FUserAccount", "FLinkObject"]);
```

保存后必须 `viewBill("SEC_User", <用户内码>)` 回查 `FLinkObject.Number` 是否为目标编码。

- **元数据校验「该联系对象已经使用过，不能再选用」**：一个员工只能被一个账号绑定。改绑前要想清楚——旧员工会被解绑而**变成没有账号**，要提醒用户（本账套实测账号 `TK02126` 由「戴昌喜」改绑到「童炜城」后，戴昌喜即无账号）。
- **释放已绑定员工的联系对象（2026-11-26 实证）**：`SEC_User` 元数据（`T_META_OBJECTTYPE`）中**不存在 `Delete` 删除操作**（调用 `deleteBill("SEC_User", ...)` 返回「用户没有此接口」），仅支持 `Disable` / `Enable`。若需停用旧账号并将该员工改绑到另一接替账号，可先对旧账号调用 `SEC_User` `Save` 传 `{ FUserID, FLinkObject: { FNumber: "" }, FAppGroup: "" }`（`NeedUpDateFields: ["FLinkObject", "FAppGroup"]`）清空联系对象与 `Pro` 许可分组，再执行 `Disable` 禁用旧账号，随后即可将接替账号的 `FName` 与 `FLinkObject` 改绑到该员工。注意：若接替账号的角色在客户主档上挂有按绑定员工过滤的数据规则（如 `6ad1dacd4b5a62`），改绑员工后须同步核对并迁移原离职员工名下客户的「跟单员」字段，否则新绑定的员工登录后无法看到原员工名下客户。
- 工具：`scripts/tools/rebind_user_link.js`（默认 dry-run，`--apply` 才写）：`--account TK02126 --employee YG00075`。
- **不要用 SQL 直接改 `T_SEC_USER`**：属于用户/权限数据，走 WebAPI `DynamicFormService.Save`。
- 若"改成他自己"但系统里根本没有该员工/人员（如「童炜城」），说明 HR 档案缺失：先用 `create_employee.js` 建档，再改绑；不要凭用户名臆测绑定对象。

### 改用户显示名（让用户名和绑定员工一致）

- 显示名字段 = **`FName`**（单语，列 `T_SEC_USER.FNAME`；`T_SEC_USER_L` 里没有名称列）。**登录账号是 `FUserAccount`，与显示名无关**，只改显示名不影响登录。
- 与绑定方向要分清：**绑定错了**改 `FLinkObject`（见上一节）；**绑定正确但名字旧了**改 `FName`。

```js
await api.saveBill("SEC_User", { FUserID: <内码>, FName: "<新显示名>" }, ["FName"],
  ["FUserID", "FUserAccount", "FName", "FLinkObject"]);
```

- 工具：`scripts/tools/rename_user_display.js`（默认 dry-run）：`--account TK2869 --name 运维员A`。
- 改的若是**当前登录账号自己**的显示名，保存后会话仍可用（实测 OK）；仍建议改完用 `viewBill` 回查。

### 禁用 / 反禁用用户（2026-10-16 实证）

- 用户禁用**不是** `forbidBill("SEC_User", ...)`：`Forbid` 对 SEC_User 返回「用户没有此接口」。元数据（`T_META_OBJECTTYPE.FKERNELXML`）中的操作编码是 `Disable`（界面「禁用」）与 `Enable`（界面「反禁用」）。
- 调用：`api.executeOperation("SEC_User", "Disable", { Ids: "<FUserID>" })`；反禁用同理用 `Enable`。界面提示「该用户将立即注销登录」，禁用会踢出该账号的在线会话。
- 状态字段 `FForbidStatus`：A 启用，B 禁用；`FDisableUserId`/`FDisableTime` 记录操作人与时间，`FEnableUserId` 记录反禁用人。
- 验证：先 `executeBillQuery` 按 `FUserAccount` 唯一锁定 FUserID，`viewBill` 读 `FForbidStatus` 作前值（已为 B 则跳过）；执行后 `viewBill` 回查，并用 `T_SEC_USER` 只读 SQL 核对 `FFORBIDSTATUS`、`FDISABLETIME`。
- 证据与探测脚本：`scripts/scratch/2026-10/forbid-user-fanqi.js`（默认 dry-run，`--apply` 才执行）、`scripts/scratch/2026-10/verify-user-fanqi-db.js`；TK4146 樊奇 2026-10-16 16:17:26 禁用，FDISABLEUSERID=100081。

### 客户上的跟单员字段（2026-10-16 实证）

- 客户主档（`T_BD_CUSTOMER`）有跟单类基础资料字段，取值都是员工内码（`T_HR_EMPINFO.FID`，非用户内码）：`F_UNW_BASE_KYB` 显示名「跟单员」，`F_UNW_BASE_KYB_W5C` 显示名「跟单员1」；东莞账套另有第三个「跟单员2」`F_ADKB_BASE_83G`（`F_ADKB_Base_83g`，见下方 2026-12-21 实证）。均为 int，未填为 0。
- 数据权限规则 `gendan`（跟单只能看到自己负责的客户，`6a5ad27f022535`）的过滤条件同时引用这两个字段（OR 关系）。员工被禁用或换人，都会影响这些客户的跟单可见性。
- 按员工查挂靠客户：`SELECT ... FROM T_BD_CUSTOMER WHERE F_UNW_BASE_KYB_W5C = <员工FID>`（两个字段都要查）。统计前先确认 FID 而非编码。
- 2026-10-16 实测：樊奇（YG00053，FID 830084）为 300 个启用客户的「跟单员1」，「跟单员」字段均不是他；这 300 个客户同时挂的「跟单员」为 494133（叶珊妹）275 个、694540（业务员B）24 个、128630 1 个。当日快照，复用前重查。
- 改客户跟单员属于客户主数据写入，须用户指定目标员工、范围和清空/替换方式后，先 dry-run 再 WebAPI 保存并回查。证据脚本：`scripts/scratch/2026-10/probe-customer-follow-summary.js`。
- **主跟单员撤权先查必填性（2026-12-22）**：实时查询客户及员工内码，核对用户角色、客户查看规则和销售订单客户联动。此次客户扩展元数据 `T_META_OBJECTTYPE.FKERNELXML` 中 `F_UNW_Base_kyb` 的 BaseDataField 标有 `MustInput=1`，跟单员1、2 无此标记。不可将副栏清空方法直接用于主栏。主栏必填时先明确接任人和原副栏处理方式，再反审核。仅撤一家客户的跟单关系不改共享角色。回查三个跟单栏、销售员和审核状态，区分规则核验与账号实测。其他账套或扩展变更后须重查。
- **主跟单换人并清空两副栏（2026-12-23 单户实测）**：明确授权后，按内码核对原三栏，反审核后重读 View 构造完整必填模型。同一次 Save 将 `F_UNW_Base_kyb` 设为接任员工的 `{FStaffNumber}`，`F_UNW_Base_kyb_w5c` 与 `F_ADKB_Base_83g` 都传 `{FStaffNumber: ""}`，`NeedUpDateFields` 只列上述三键。保存后先查主栏员工内码、两副栏内码为 0，再提交审核。独立 WebAPI 查询与数据库只读复查确认两副栏为空、销售员未变且恢复 C/A。
- **2026-10-16 清空已验证的写法（用户授权：清空樊奇在全部客户「跟单员1」上的位置）**：
  - **员工引用只认 `FStaffNumber`**：Save 模型写 `{FStaffNumber: "YG00010"}` 才生效；写 `{FNumber: ...}` 或 `null` 保存返回成功但不落库（静默无效）。清空用 `F_UNW_Base_kyb_w5c: {FStaffNumber: ""}`，`NeedUpDateFields` 必须明确列出该字段（传 `null` 无效）。
  - **不能只发 FID + 字段**：报「收款条件/结算方式/销售组/客户名称/跟单员/客户分组…必填」。须从 View 取值，用 F 键构造完整模型：`FName`、`FShortName`、`FCreateOrgId`、`FUseOrgId`、`FGroup`、`FSALDEPTID`、`FSALGROUPID`、`FSELLER`、`FRECCONDITIONID`、`FSETTLETYPEID`（`{FNumber}`）+ 跟单员 `F_UNW_Base_kyb: {FStaffNumber}`；View 原样回传也会因缺 F 键报必填。
  - **已审核(C)客户**：`unAuditBill` → 重新 View → Save → `submitBill` → `auditBill` → 独立 View 回查。简称校验「必须以 0 开头」在本批 300 条 dry-run 中全部通过。
  - 执行结果：299 条逐条回查通过（试点 CTK000008 另有探针改动，见下），数据库 `F_UNW_BASE_KYB_W5C = 830084` 为 0，基线 300 条的跟单员、销售员、编码、单据 C / 禁用 A 均未变。证据：`output/customer-followup1-clear-baseline-2026-10-16.json`、`output/customer-followup1-clear-log-2026-10-16.json`；脚本 `scripts/scratch/2026-10/clear-customer-followup1.js`（默认 dry-run）、`verify-clear-customer-followup1.js`（只读复核）。
  - 试点 CTK000008 的写法探针曾把其跟单员1临时改为叶珊妹（错误的 `FNumber` 写法后又因 `FStaffNumber` 写入），随后已清空；该客户的探针未逐字段 diff，仅确认跟单员、销售员、状态与基线一致。
- **2026-12-21 佛山补填「跟单员1」实证（不覆盖张怡）**：佛山账套张怡（员工 FID 128639）名下客户 194 家：跟单员=张怡 141 家（其中跟单员1为空 11 家、他人 130 家）、跟单员1=张怡 53 家（跟单员=他人）。按用户确认“新增不替换张怡、只补空位”，只对 11 家空位补 `跟单员1=马智慧`（FStaffNumber `TK4451`，员工 FID 171206）；已改 10 家（CUST0558 试点 + 9 家批量），1 家 `CUST0672`（FID 150458）为禁用客户 `FFORBIDSTATUS=B`，`unAuditBill` 报「数据已禁用，不允许反审核」跳过未改。**关键坑**：`BD_Customer` Save 传 `NeedUpDateFields: ["F_UNW_Base_kyb_w5c"]` 单字段白名单时，其余必填字段会被当成空值报「跟单员/收款条件/结算方式/销售组/客户名称是必填项」；须传 **`NeedUpDateFields: []`**（`IsVerifyBaseDataField: true`、`ValidateFlag: true`）+ 从 View 构造的完整 F 键模型（`FCUSTID`、`FNumber`、`FCreateOrgId`、`FUseOrgId`、`FName`、`FShortName`、`FSALDEPTID`、`FSALGROUPID`、`FSELLER`、`FRECCONDITIONID`、`FSETTLETYPEID`、`FGroup`、`F_UNW_Base_kyb`、`F_UNW_Base_kyb_w5c`，跟单员字段 `{FStaffNumber}`），流程 unAudit → 重新 View → Save → submit → audit → 独立 View 回查，确认跟单员、简称、销售员、销售组、状态未变。脚本 `scripts/scratch/2026-12/set-foshan-followup1-mazhihui.js`（默认 dry-run）；证据 `output/foshan-followup1-mazhihui-2026-12-21.json`、日志 `output/set-foshan-followup1-mazhihui.log`。
- **2026-12-21 佛山替换张艳/石韵寒为马智慧（182 家，成功 181）**：需先把张怡客户里 跟单员/跟单员1 为 张艳(135058)/石韵寒(128633) 的换成马智慧（不覆盖张怡字段）。**新坑**：客户 `CUST0472`（FID 142644）的销售员 `TK0064_GW000057_1`（销售员条目 129191）在 `T_BD_OPERATORENTRY` 为全库唯一禁用条目（`FISUSE='0'`/`FFORBIDDENSTATUS='1'`），反审核后 Save 报「基本信息中的销售员值为【…】不存在」失败；处理脚本应先只读排查并跳过客户销售员被禁用的记录，避免批量中断；已反审核停草稿的须 `submitBill`+`auditBill` 恢复原状态（字段未改）。最终张怡 194 家中 191 家挂马智慧；剩余 3 家：CUST0129 跟单员1=陈秋伶（不在替换名单）、CUST0472（销售员禁用受阻）、CUST0672（禁用客户）。非张怡客户中 58 家仍挂张艳/石韵寒未动。脚本 `scripts/scratch/2026-12/replace-zhangyan-shiyunhan-with-mazhihui.js`（默认 dry-run，内置禁用销售员跳过）；证据 `output/foshan-replace-zhangyan-shiyunhan-mazhihui-2026-12-21.json`、日志 `output/replace-zhangyan-shiyunhan-mazhihui.log` / `...-rest.log`。
- **2026-12-21 佛山 CUST0129 艾莱卡 跟单员1 陈秋伶→马智慧**：用户确认陈秋伶不再跟该客户，把 `CUST0129`（FID 133690，深圳艾莱卡电子科技有限公司）的 `F_UNW_BASE_KYB_W5C` 从 陈秋伶(TK03772/170969) 改为 马智慧(TK4451/171206)，跟单员仍为张怡(TK0069/128639)；走 unAudit→View→Save(`NeedUpDateFields: []`)→submit→audit→回查，状态 C/A、简称/销售员/销售组未变。张怡 194 家中 192 家挂马智慧（跟单员 52 + 跟单员1 140），仅剩 CUST0472（销售员禁用）与 CUST0672（客户禁用）两家未挂；陈秋伶在佛山还剩 1 家 CUST0457 佛山市通科电子有限公司（本公司客户，跟单员=陈秋伶、跟单员1=110376），非张怡客户未动。脚本 `scripts/scratch/2026-12/set-ailaika-followup1-mazhihui.js`（默认 dry-run）；证据 `output/foshan-ailaika-followup1-mazhihui-2026-12-21.json`。
- **2026-12-21 东莞补填「跟单员2」实证（第三跟单字段）**：东莞账套客户表单不止两个跟单字段，还有第三个「跟单员2」`F_ADKB_Base_83g`（列 `F_ADKB_BASE_83G`，值同样是员工内码；`viewBill` 返回 `F_ADKB_Base_83g` / `F_ADKB_Base_83g_Id`）。该字段不在 `BD_Customer` 主元数据 XML 中，而在扩展元数据对象 `T_META_OBJECTTYPE` FID `26bc3a8c-b3b3-4f5d-b2ba-1addd50d8636`（`<Name>跟单员2</Name><Key>F_ADKB_Base_83g</Key>`）；查询「客户全部跟单字段」时须按列名 `%KYB%` / 元数据搜「跟单」双查，不能只按 `F_UNW_BASE_KYB` 前缀判断。本次用户要求把 `CTK000030`（FID 133323，常州广达电子有限公司）的跟单员设为徐金婷（员工 `YG00090`/FID 986068，用户 `TK4452`），因跟单员=张怡(TK0069/128639)、跟单员1=陈秋伶(YG00017/527116) 均占用，按用户提示改走空的跟单员2：走 unAudit→重新 View→Save(`NeedUpDateFields: []`、`IsVerifyBaseDataField: true`、`ValidateFlag: true`，完整 F 键模型并带 `F_ADKB_Base_83g: {FStaffNumber:"YG00090"}`，其余两跟单字段按 View 原值回传)→submit→audit，View/列表/数据库三路回查跟单员2=986068、其余字段与 C/A 状态未变。脚本 `scripts/scratch/2026-12/set-changzhou-guangda-followup2-xujinting.js`（默认 dry-run）；证据 `output/dongguan-changzhou-guangda-followup2-xujinting-2026-12-21.json`。后续验证发现仅设跟单员2 不足以保存销售订单：OEM跟单(855125) 在销售订单 SAL_SaleOrder 保存时挂的客户范围联动仍是旧规则 SJGLYHSQ（只认 销售员/跟单员/跟单员1），已按用户选定方案把该角色销售订单联动改为已含跟单员2的 FOLLOW_CUSTOMER_UNION_V1（与客户查看规则一致），详见 `permission-data-scope-investigation.md`「跟单员2（F_ADKB_Base_83g）与销售订单保存客户范围联动（2026-12-21）」，脚本 `scripts/scratch/2026-12/set-oem-follow-saleorder-link-union.js`、证据 `output/set-oem-follow-saleorder-link-union-2026-12-21.json`。
- **2026-12-22 东莞龙露名下客户补「跟单员2」马智慧（228/238 家）**：跟单龙露（TK03897/用户 693811，注意同名已禁用员工 828839/YG00048 不是她，TK03897 绑员工 694540/YG00025）让马智慧（TK4451/986064）接手入单。龙露名下共 238 家（跟单员 145 / 跟单员1 130），跟单员2 空 237 家；按「保留龙露、补空位」给 228 家补 `F_ADKB_Base_83g=马智慧`，逐家 unAudit→View→Save(`NeedUpDateFields: []`)→submit→audit→View 回查 + SQL 复核，龙露原跟单字段/简称/销售员/销售组/状态未变。**未完成 10 家**：①8 家历史简称非 `0` 开头（CTK000460/CTK000792/CTK000804/CTK000812/CTK000841/CTK000865/CTK000869/CTK000908），保存校验「客户简称必须以 0 开头」拒绝，改名属业务变更未擅动，需用户确认；②CTK000712 跟单员=龙露、跟单员1=陈秋伶、跟单员2=徐金婷，三槽位全占无法再加；③CTK001040 状态 D（重新审核）跳过未改。**同批** 把共享角色 `666737 跟单` 在 `SAL_SaleOrder` 的 BD_Customer 联动由 SJGLYHSQ→FOLLOW_CUSTOMER_UNION_V1（否则跟单员2 能看客户但入单保存仍卡），并刷新在用成员缓存，详见 `permission-data-scope-investigation.md`。脚本 `scripts/scratch/2026-12/grant-longlu-follow2-mazhihui-20261222.js`、`verify-longlu-follow2-mazhihui-20261222.js`、`set-follow-role-saleorder-link-union.js`（均默认 dry-run）；证据 `output/grant-longlu-follow2-mazhihui-2026-12-22.json`、`output/set-follow-role-saleorder-link-union-2026-12-22.json`。
- **2026-12-22 东莞按清单批量补「跟单员2」徐金婷（52 家）**：陈秋伶（YG00017/527116）微信发来 `客户列表.xlsx`（53 家，企业微信缓存路径含绿盾密文，先解密），要求「这些客户放权限给金婷，我的也留着」。核对 53 家均为陈秋伶在跟单员(22)/跟单员1(31)，无禁用/未审核；跟单员2 仅 CTK000030 昨日已设徐金婷，其余 52 家为 0；陈秋伶与徐金婷均持 `855125 OEM跟单`，其 BD_Customer 查看规则已是含跟单员2的 `6ad1dacd4b5a62`（FOLLOW_CUSTOMER_UNION_V1），销售订单联动 12-21 已同规则，故只需补空位、无需改角色/规则、无需刷新用户缓存。沿用「完整 F 键模型 + `NeedUpDateFields: []` + unAudit→View→Save→submit→audit→三路回查」流程逐家写 52 家，全部成功；SQL 独立核对清单 53 家跟单员2=986068、陈秋伶仍在跟单员/跟单员1、状态 C/A，另 2 家陈秋伶名下未列清单客户（CTK000589、CTK001033，跟单员1=唐菲）未动。脚本 `scripts/scratch/2026-12/grant-customer-follow-to-xujinting-20261222.js`（默认 dry-run，读解密后 xlsx 并对编码/名称/状态/前值做守卫）；证据 `output/grant-customer-follow-xujinting-2026-12-22.json`、日志 `output/grant-customer-follow-xujinting-2026-12-22.log`。共享角色数据字段改动无需保存用户；若目标角色客户查看或单据联动不含跟单员2，须先按 `permission-data-scope-investigation.md` 核对规则再补字段。

### 查用户最后登录时间

- 登录明细在 **`T_BAS_USERLOGINRECORD`**（`FUSERID` / `FDATETIME` / `FCLIENTIP` / `FCLIENTTYPE` / `FGATEWAYIP` / `FCOMPUTERNAME` / `FLOGINRESULTTYPE`）。取某用户的最后登录：

```sql
SELECT TOP 3 FUSERID, CONVERT(varchar(19), FDATETIME, 120) AS 时间, FCLIENTIP, FLOGINRESULTTYPE
FROM T_BAS_USERLOGINRECORD WHERE FUSERID=<内码> ORDER BY FDATETIME DESC;
```

- **`T_SEC_USER.FLOGINCOUNT` 不可信**：实测账号 `TK03525` 有 265 条登录记录，但 `FLOGINCOUNT=0`。判定"多久没登录"只认 `T_BAS_USERLOGINRECORD`。
- `T_SEC_USERLOGINSITUATION`（`FUSERID`/`FDATETIME`）保存每个用户的最后登录时刻，可作交叉印证；`T_BAS_USERLOGINSTATISTICS`（登录/登出会话）可能为空，不必依赖。
- `FDATETIME` 的时钟与服务器 `GETDATE()` 一致（用同库最近登录的 Top 值校准时区，别用驱动返回的 `Z` 直接当 UTC）。

### 查用户所属用户组与角色

- **用户组**（部门性质的"组"）：`T_SEC_USER.FPRIMARYGROUP` → `T_SEC_USERGROUP_L.FNAME`（`FLOCALEID=2052`）。本账套 14 个：销售部/财务部/总经办/玻封部/PMC/品质部/工程部/采购部/生产部/仓库/人事部/一部/二部/三部。
- **角色**：用 `T_SEC_ROLEUSER`（`FUSERID` + `FROLEID`）→ `T_SEC_ROLE_L.FNAME`。
  **不要用 `T_SEC_USERROLEMAP`**：它的键是 `FENTITYID`，实测按用户内码查不到该用户的角色。
- 用户组与角色是两套独立的东西，回答"这账号归哪个组/有哪些权限"要分别查。

#### 移除单一用户的角色分配（2026-10-15 实测）

- 分清“移除某用户的角色分配”和“删除角色定义”；前者可从角色表单 `SEC_KDRoles` 的用户关系分录保存，不调用角色Delete，不写SQL。
- 先实时View用户和角色，按用户ID/账号/姓名及角色ID/编码锁定；核对角色全部用户、用户全部组织与角色，默认dry-run。角色表单主键是 `FRoleID`，用户关系实体 `FEntityUser`，分录主键 `FEntityID`，View中对应 `RoleUser[].Id`。
- 当目标用户在该角色中唯一且明确授权移除时，`Model:{FRoleID:角色内码,FEntityUser:保留分录.map(x=>({FEntityID:x.Id}))}`，`NeedUpDateFields:['FEntityUser']`、`IsDeleteEntry:true`，保留其他用户原分录主键；只传已有主键避免重新解析其他用户（可能已禁用）。不改变角色编码、类型、属性、定义或其他用户关联。
- `SEC_KDRoles`标准Save服务会同步用户组织角色映射，本次已通过独立View用户/角色以及 `T_SEC_ROLEUSER`、`T_SEC_USERORG`、`T_SEC_USERROLEMAP`复查。必须确认仅移除目标配对，其余用户与角色分录原值保留、用户组织范围与许可分组未变。
- 用户侧嵌套模型 `SEC_User/FOrgInfo/FRoleInfo` 本次先返回成功但关联不变，空更新白名单重试后又对所有原角色报“不存在”；原因尚未完整验证，不作为可用方案。不要把保存成功当成移除成功；失败脚本 `scripts/scratch/2026-10/remove-sunmengyu-warehouse-role.js` 已拦截apply。
- 成功案例：业务员ATK03775仅移除仓管员SCM06_SYS，保留其余5角色，其他12个账号的仓管员关联不变。脚本 `scripts/scratch/2026-10/remove-sunmengyu-warehouse-via-role.js` 默认dry-run；证据 `output/sunmengyu-remove-warehouse-via-role-before/save/after-2026-10-15.json`（三个独立文件）。人数与角色是当日快照，复用重新查询。
- **清空角色全部成员（使其 0 人使用，保留角色定义，2026-11-12 实证）**：对 `SEC_KDRoles` 直接传空 `FEntityUser: []` 会对唯一成员返回假成功而不清除（见同目录 `permission-data-scope-investigation.md`）。当待清空角色包含多名启用及已禁用成员时，采用两步法：① 先用 `SEC_KDRoles` Save（`NeedUpDateFields: ['FEntityUser']`, `IsDeleteEntry: true`）仅保留 1 名启用成员的原 `{ FEntityID }`，一次性移除其余全部启用及禁用成员；② 再对该最后 1 名启用成员调用 `SEC_User` Save（`FOrgInfo` 仅带原 `{ FEntityID }`，`FRoleInfo` 仅保留除目标角色外的原 `{ FDetailID }`，`NeedUpDateFields: []`, `IsDeleteEntry: true`）移除最后一条关联。执行后双通道复查 `SEC_KDRoles` View、`T_SEC_ROLEUSER` 与 `T_SEC_USERROLEMAP` 均为 0 行且无孤儿映射残留。

### 用户许可分组（是不是"专业应用组"）

- **这不是角色权限，是许可（计费）分组**：用户表单里的字段名就叫「**许可分组**」(`FAppGroup` / 列 `T_SEC_USER.FAPPGROUP`)。
- 取值是许可分组的枚举（`T_META_FORMENUM` FID `20ac82c5-a441-457e-8651-2de5d6da088a`），其中：
  - `Pro` → **专业应用组**
  - `All` → **全员应用组**
  - 其余是各云/模块代码（MFG、SCM、PLM、BOS、CRM…）
- **枚举项的中文名在 `T_META_FORMENUMITEM_L.FCAPTION`（`FLOCALEID=2052`），不是 `FNAME`**；关联键是 `FENUMID`（不是 `FID`）。用 `T_META_FORMENUMITEM.FID='<枚举FID>'` 取项，再 join `_L` 拿 caption。
- 本账套实测（2026-09，112 用户）：`Pro`／专业应用组 50 个；`FAPPGROUP` 为空 59 个（即**不在专业应用组**）；未设置 3 个（系统账号）。**为空 ≠ Pro**，判断"在不在专业应用组"只看是不是 `Pro`。
- 常见误判：把用户的 `FPRIMARYGROUP`（用户组，部门性质）或角色当成许可分组。三者是不同字段。
- **数许可占用与查许可总量（2026-11-30 实证更新）**：
  - **已用数量**：直接按当前账套实时查询 `T_SEC_USER` 与 WebAPI `SEC_User` 中 `FAPPGROUP='Pro'` 的用户（通常关注启用 `FFORBIDSTATUS='A'`，并核对是否有禁用仍挂 `Pro` 的账号）。`FISREGISTER` 是云通行证绑定状态，**不是**许可计数口径。
  - **许可总量（WebAPI 直查）**：数据库 `T_SEC_REGUSER` 为空、`T_BAS_TENANTREGUSER.FREGUSER` 为加密 image，直接查库确实拿不到总量；但无需仅依赖管理中心界面或 `.lic` 文件——登录后调用 WebAPI `LicService.GetLicenseItems`（入参 `{}`，或 `CommonDataService.GetLicenseItems`）即可实时返回所有许可组及模块的 `Id / Type / Name / Quantity / Isbought`（其中 `Id="Pro"` 对应专业应用组配额，`Id="BOS_Integration"` 对应融合开发配额）；调用 `LicService.GetLicenseType` 还可获取许可类型、到期日及服务期。配额与占用均为实时快照，复用前须重新查询。
- **一台服务器可能有多个数据中心（账套）**：`sys.databases` 里每个 `AIS*` 是一个账套，各自有独立的 `T_SEC_USER`；许可是否跨账套共用要以管理中心为准，别只数当前库。（2026-09 本服务器：`<K3_MAIN_DB>`=本账套 112 用户/Pro 50；`<K3_SUB_DB>` 另一账套 92 用户/Pro 73 但仅 19 正常。）









### 部门用户组须包含递归子组（2026-10-15纠正）

- 查询销售部不得仅按用户组名称等于销售部筛选。用户截图及实时表结构确认：T_SEC_USERGROUP.FID为主键、FPARENTID为父组，销售部111710/001下有一部598585/0011、二部598586/0012、三部598587/0013。按FPARENTID递归取全部子组后联接T_SEC_USER.FPRIMARYGROUP，默认FAPPGROUP=Pro。此层级和ID为当日快照，复用须重新查询。部门子组与业务员销售组须分开。
- 当日完整销售部专业应用组为15人，父组10人之外补入陶葆、刘晓丽、张怡、叶珊妹、刘栋梁。此前10人汇总和XLSX范围不完整，不得继续当全销售部结果使用；旧文件未自动覆写。新证据output/sales-department-descendants-permissions-2026-10-15.json，脚本scripts/scratch/2026-10/sales-descendants-customer-permissions.js。15人角色View与T_SEC_ROLEUSER一致，客户主档均有查看授权且未查到名称字段禁止；具体可见集合仍须目标账号验证运行时规则。

### 修改用户部门分组（2026-10-15 实证）

- 用户明确给出人员与目标部门后，修改的是 `SEC_User.FPRIMARYGROUP`，不是业务员销售组、角色或许可分组。先按姓名唯一定位账号，再 View 核对；目标组从 `T_SEC_USERGROUP` / `_L` 实时核对编码、名称和父组。
- 元数据 `SEC_User` 的 GroupField 明确 Key/PropertyName 为 `FPRIMARYGROUP`、关联表为 `T_SEC_USERGROUP`。最小保存已验证：`saveBill('SEC_User', { FUserID: id, FPRIMARYGROUP: { FID: groupId } }, ['FPRIMARYGROUP'], ['FUserID','FPRIMARYGROUP'])`；View 回查 `FPRIMARYGROUP_Id` 与 `FPRIMARYGROUP.Number`，再用数据库只读独立核对。
- 默认 dry-run；已是目标值直接跳过。批处理中如返回“使用业务单据：用户…业务操作冲突，请稍候再使用”，立即停止，先只读盘点已成功及未改对象，请占用者保存并关闭对应用户编辑窗口，不清锁、不用 SQL 绕过、不盲目重试。恢复前重新查询，跳过已完成对象。
- 当日案例：刘栋梁 TK01304 从跟单组移至国内部成功；陶葆 TK00338 原已在国内部；随后刘晓丽 TK00472 因 Administrator 编辑冲突未保存，后续三人未执行。此为部分完成快照，不代表后续状态。证据：`scripts/scratch/2026-10/change-six-user-departments.js`、`output/user-department-2026-10-15-apply.json`；复用须重查。不得把完整 SEC_User View 写入日志或工件，只记录本次必要字段。
- 同日续办结果：用户关闭刘晓丽编辑窗口后，重新 dry-run 与实时前值核对，再执行剩余四人保存成功。WebAPI View 与数据库独立回查全部六人：国内部为刘栋梁、刘晓丽、陶葆、沈君梅，国际部为宋金梅、覃琼燕。最终证据 `output/user-department-2026-10-15-verified.json`；上条部分完成记录保留为历史过程。

## 新增登录用户、分配角色与设置密码（2026-11-09 实证）

1. **先建员工再建用户**：新增员工（`BD_Empinfo`）不会自动生成 `SEC_User` 登录账号；先用 `scripts/tools/create_employee.js` 创建并审核员工，取得员工编码（如 `YG00082`）与人员内码（`FPERSONID`）。
2. **新建 `SEC_User` 基础模型**：
   - 必填与常用字段：`FUserAccount`（登录账号，如 `TK4441`）、`FName`（用户名称）、`FType: "1"`、`FUserType: "1"`、`FPRIMARYGROUP: { FID: <用户组内码> }`、`FLinkObject: { FNumber: "<员工编码>" }`、`FOrgId: { FNumber: "100" }`、`FAppGroup: "Pro"`（专业应用组）。
   - **嵌套角色分录限制**：新建 `SEC_User` 时即便传入 `FOrgInfo[].FRoleInfo`，标准 `DynamicFormService.Save` 只生成组织行（`T_SEC_USERORG`），不会写入角色映射（`T_SEC_ROLEUSER` 与 `T_SEC_USERROLEMAP` 均为空）。不要假设用户侧嵌套角色分录在新建时生效。
3. **通过 `SEC_KDRoles` 追加用户的正确写法**：
   - 表单 `SEC_KDRoles` 的 `Save` 服务插件会按传入的 `FEntityUser` 完整重建该角色在 `T_SEC_ROLEUSER` 和 `T_SEC_USERROLEMAP` 的映射。
   - **关键坑**：追加新用户时，保留的既有成员分录必须**同时携带分录主键与用户内码** `{ FEntityID: u.Id, FUserId: { FUserID: Number(u.UserId_Id) } }`，并且 `NeedUpDateFields: []`、`IsDeleteEntry: false`、`Model` 带上 `FRoleID` 与 `FNumber`。若旧分录只传 `{ FEntityID: u.Id }` 而不传 `FUserId`，服务插件会将旧分录的 `FUserId` 当作 0 跳过，导致新用户也无法落入 `T_SEC_ROLEUSER`（与移除单一用户时 `IsDeleteEntry: true` 的行为不同）。
4. **设置用户密码（`SEC_ResetPassword`）**：
    - `SEC_User` 的 `UserManagePlugIn.BeforeSave` 在编辑已有用户时会将 `FPassword` 清空；本账套 `SEC_PasswordPolicy` 默认密码为 `888888`（要求长度 ≥ 6 且含数字）。
    - **新建账号不自动等于默认密码（2026-12-21 马智慧 TK4451 实证）**：新建 `SEC_User` 后库内密码字段非空（64 位哈希、盐 36 位），但用默认 `888888` 登录实测失败；不能凭字段非空认定密码已设为默认。交付前必须用 `SEC_ResetPassword` 按下述模型显式重置为目标密码，再 `ValidateUser` 实测登录成功才算可用。重置模型同下，`FMemo` 取 View 的 `Salt`（36 位）。
    - 需要指定密码（如 `123456`）时，先从 `T_SEC_USER.FMEMO`（或 `SEC_User` View 的 `Salt`）读取用户的盐值，再调用 `DynamicFormService.Save` 保存表单 `SEC_ResetPassword`，模型为 `{ FUserID: <用户内码>, FNewPassword: "<新密码>", FConfirmPassword: "<新密码>", FMemo: "<Salt>" }`。
    - 保存后用新账号与新密码调用 `AuthService.ValidateUser` 实测登录（注意 `K3CloudWebAPI` 构造函数不接收参数，实测时实例化后设置 `api.username` 与 `api.password` 再调 `login()`）。
    - **建 Pro 账号前先核许可余量，满额先腾名额（2026-12-21 实证）**：专业应用组总量用 `LicService.GetLicenseItems`（`Id="Pro"` 的 `Quantity`）与 `T_SEC_USER` 中 `FAPPGROUP='Pro'` 计数双核；2026-12-21 为 50/50 已满。腾名额经用户确认后，对闲置账号（`T_BAS_USERLOGINRECORD` 最后登录最久者）用 `SEC_User Save {FUserID, FAppGroup:''}`、`NeedUpDateFields=['FAppGroup']` 移出专业组（账号仍启用、角色不变），回读许可组为空/空格且计数复核后再给新账号建 `FAppGroup='Pro'`；禁止直接 SQL 改 `FAPPGROUP`、禁止未经确认停用在用账号。
5. **刷新权限缓存**：分配角色后，按现行约定调用 `SEC_User` 保存 `{ FUserID: <用户内码> }`（`NeedUpDateFields: []`、`IsDeleteEntry: false`）。
6. **新建岗位（`HR_ORG_HRPOST`）与追加销售员及销售组（`BD_Operator`）（2026-11-09 实证）**：
   - **新建岗位**：表单 `HR_ORG_HRPOST`（主表 `T_ORG_POST`、子头 `T_ORG_HRPOST`），Save 模型带 `FCreateOrgId: { FNumber: "100" }`、`FUseOrgId: { FNumber: "100" }`、`FNumber`（如 `GW000064`）、`FName`、`FDept: { FNumber: "<部门编码>" }`、`FEffectDate`、`FLapseDate: "9999-12-31"`、`FHRPostSubHead: { FLEADERPOST: false }`，保存后调用 `submitBill` + `auditBill` 审核生效。
   - **追加销售员与所属销售组（`BD_Operator`）**：
     - 销售员（`FOPERATORTYPE='XSY'`）在 `BD_Operator` 中是表头主键 `FOperatorId = 100003` 的单体单据，分录键 `FEntity`（View 为 `BD_OPERATORENTRY`），业务组子单据体键 `FBD_OPERATORDETAILS`（View 为 `BD_OPERATORDETAILS`，底层表 `T_BD_OPERATORDETAILS` 的主键列是 `FSUBENTRYID`）。
     - **关键坑 1（表头主键键名）**：`BD_Operator` 的表头主键字段键名是 **`FOperatorId`**，不是 `FID`！若在 `Model` 中误传 `FID: 100003`，WebAPI 会忽略 `FID` 并新建一张多余的 `T_BD_OPERATOR` 表头记录。
     - **关键坑 2（保留既有分录避免触发多默认业务组校验报错）**：`BD_Operator` 中部分历史业务员分录无默认业务组，若在追加新业务员时重传既有分录的 `FBD_OPERATORDETAILS` 子表，会触发系统校验报错 `默认业务组只能有一个！`。正确做法是：对既有分录**仅传 `{ FEntryID: e.Id }`**（不重传字段与子表），仅对新增行传入完整分录 `{ FOperatorType_ETY: "XSY", FBizOrgId: { FNumber: "100" }, FStaffId: { FSTAFFID: <任岗FSTAFFID> }, FNumber: "<员工编码>_<岗位编码>_1", FName: "<姓名>", FIsUse: true, FForbiddenStatus: "0", FBD_OPERATORDETAILS: [{ FOperatorGroupId: { FNumber: "<销售组编码>" }, FIsDefault: true/false }, ...] }`，且顶层设置 `NeedUpDateFields: []`、`IsDeleteEntry: false`、`IsVerifyBaseDataField: false`。
   - **批量同步 `SEC_FuncPermissionInfo` 的 `FEntityBaseDataPer` 坑**：底层表 `T_SEC_FUNCPERBASEDATARULEENTRY.FSTATUS` 是 `CHAR(1)`，通过 WebAPI 保存 `FEntityBaseDataPer` 时**不要传布尔值 `FStatus: true/false`**（会被序列化为 4 字符导致 SQL 截断报错），仅传 `{ FBaseDataObjectTypeID: { FID: "<基础资料对象ID>" }, FDataRuleID: "<规则ID>" }` 即可。
7. **证据**：
   - 2026-11-09 新建员工唐菲（`YG00082`，`FID=938882`）与账号 `TK4441`（`FUserID=938886`），分配 `OEM跟单 (855125)` 与 `全员角色 (110)`，替换周雪菲名下 5 家客户跟单员并禁用 `TK4370`。原脚本 `scripts/scratch/2026-11/create-user-tangfei.js` 等与对应 `output/` 证据在 2026-12-21 复查时已不在仓库，仅作历史记录，复用按本节 1~5 步重新实施。
    - 2026-11-09 新建内贸部岗位 `销售助理 (GW000064, FPOSTID=938922)`、员工 `周慧琳 (YG00083, FID=938923, FSTAFFID=938925)`，加入 `BD_Operator (100003)` 销售员（`FEntryID=938931`）并关联 4 个国内销售组（`TK001/TK002/TK006/TK010`），创建用户 `TK4204 (FUserID=938932)` 与独立角色 `国内销售助理 (DOM_SALES_ASSIST_V1, FROLEID=938933)`（同步 117 个普通对象权限并绑定 `XSGLY` 可看所属组客户规则）。原脚本与证据在 2026-12-21 复查时已不在仓库，仅作历史记录，复用按本节步骤重新实施。
    - 2026-12-21 新建跟单员马智慧：先腾专业名额（叶家富 TK0409 移出 Pro，见上），员工 `YG00089/FID 986064`（内贸部 BM000017、跟单文员 GW000057）、用户 `TK4451/FUserID 986067`（跟单组 0013、Pro、联系对象 YG00089），分配全员 110、跟单 666737、跟单限制 933909（照现役龙露 TK03897 同款），重置默认密码 888888 并实测登录通过；脚本 `scripts/scratch/2026-12/remove-yejiafu-pro.js`、`create-user-mazhihui.js`、`assign-follow-roles-mazhihui.js`、`reset-tk4451-password.js`；证据 `output/create-user-mazhihui-tk4451-2026-12-21.json`。客户跟单员指派未做，复用前重查。
    - 2026-12-21 佛山通科账套（数据中心 002，独立账号库）新建 `TK4451/FUserID 171204` 马智慧：该账套与东莞账套账号不通用（东莞的 TK4451 在佛山不存在，佛山 `TK2869` 登录密码也与东莞 `k3cloud.local.json` 不同，需实时验证）。按张怡 `TK03047` 同款配置：用户组销售部 `001`（111710）、`FAppGroup=Pro`，逐一复制张怡 10 个角色 `[10044,40002,40003,40004,134208,142476,145640,147855,148785,170954]`（`SEC_KDRoles` 追加保留原分录主键与 `FUserId`），`SEC_ResetPassword` 重置 888888 并新会话 `ValidateUser` 实测通过；佛山 Pro 许可计数 37→38（总量 50）。脚本 `scripts/scratch/2026-12/create-user-tk4451-foshan.js`（默认 dry-run）、`verify-tk4451-foshan.js`；证据 `output/create-user-tk4451-foshan-2026-12-21.json`。
    - 2026-12-21 佛山补建马智慧员工档案并绑定联系对象：佛山 `BD_Empinfo` 无编码规则，`Save` 必须同时传 `FNumber` 和 **`FStaffNumber`**（否则报“员工编号是必填项”，东莞工具 `create_employee.js` 的模型未带此字段不适用于佛山），员工编号沿用 `TK4451`（同账号）。模型：`FCreateOrgId/FUseOrgId/FWorkOrgId {FNumber:"100"}`、`FNumber/FStaffNumber "TK4451"`、`FName "马智慧"`、`FJoinDate "2026-12-21"`、`FPostEntity [{FPost:{FNumber:"GW000057"}, FPostDept:{FNumber:"BM000017"}, FStaffStartDate:"2026-12-21", FIsFirstPost:true}]`；Save→提交→审核后得 `FID=171206`、`FSTAFFID=171208`、`FPERSONID=171207`、C/A，任职内贸部 BM000017/跟单文员 GW000057。随后 `SEC_User Save {FUserID:171204, FLinkObject:{FNumber:"TK4451"}}`、`NeedUpDateFields:["FLinkObject"]` 绑定，View 回读 `FLinkObject.Number="TK4451"`、`FLinkObject_Id=171207`，数据库 `T_SEC_USER.FLINKOBJECT=171207`（存人员内码，与张怡 128837 一致），无其他账号占用同联系对象。脚本 `scripts/scratch/2026-12/create-employee-tk4451-foshan.js`（默认 dry-run）、`verify-employee-tk4451-foshan.js`；证据 `output/create-employee-tk4451-foshan-2026-12-21.json`。
    - 2026-12-21 东莞+佛山建 `TK4452` 徐金婷（OEM跟单）：东莞走 `create_employee.js`（自动编号 `YG00090/FID 986068`，内贸部/跟单文员）；用户 `FUserID 986071`、用户组 `oem事业部 0015`（932555）、`Pro`，角色照李银兰/陈秋伶 6 个 `[110,145640,147855,172802,481674,855125(OEM跟单)]`，重置 888888 登录通过；Pro 原 50/50 满，经用户确认将袁光声 TK4377 移出 Pro（`SEC_User Save {FUserID:952928,FAppGroup:''}`）腾名额，账号仍启用、角色不变。佛山无 OEM跟单 角色，经用户确认按张怡/马智慧同款 10 角色，员工（FNumber/FStaffNumber `TK4452`，内贸部/跟单文员）`FID 171209`、用户 `FUserID 171212`（销售部 001、Pro），登录 888888 通过。**踩坑**：佛山 `SEC_User` View 的字段键是 `DocumentStatus`/`ForbidStatus`（不是 `FDocumentStatus`/`FForbidStatus`），`BD_Empinfo` 同样；脚本回查必须兼容两种键名，否则会误判状态并中断。脚本 `scripts/scratch/2026-12/remove-tk4377-pro.js`、`create-user-tk4452-dongguan.js`、`create-tk4452-foshan.js`（均默认 dry-run）、`verify-tk4452-both.js`；证据 `output/create-tk4452-xujinting-2026-12-21.json`。
