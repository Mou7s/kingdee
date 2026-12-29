/**
 * 创建/绑定限制角色「限制_仅按申购单采购」（默认 dry-run，显式 --apply 执行）
 *
 * 用法：
 *   bun scripts/tools/setup_po_req_guard_role.js              # dry-run 预检
 *   bun scripts/tools/setup_po_req_guard_role.js --apply      # 正式执行
 *
 * 注意：
 *   - 仅操作 SEC_KDRoles 与受影响 SEC_User（仅 FUserID 刷缓存），不直接 SQL 写权限表。
 *   - 不导出密码/salt/token 等凭据字段。
 *   - 角色下的「采购申请单」显式禁止权限项（新增/修改/提交/审核）需在前端功能权限分配界面勾选（可选，插件已双保险拦截）。
 */
import { K3CloudWebAPI, connectK3Db, escapeK3 } from "../../lib/k3/index.js";

const apply = process.argv.includes("--apply");
const ROLE_NUMBER = "限制_仅按申购单采购";
const ROLE_NAME = "限制_仅按申购单采购";
const ROLE_DESC = "仅允许按公司已审核采购申请单下推采购订单，禁止手工创建采购申请单及无源单采购（配合 BOSIDE 插件使用）";
const ORG_NUMBER = "100"; // 东莞通科 (FOrgId=1)
const TARGET_USER_ID = 111048; // 谭艳
const TARGET_USER_NAME = "谭艳";

const outDir = `output/setup-po-req-guard-role-${Date.now()}`;
const saveJson = (name, obj) => Bun.write(`${outDir}/${name}.json`, JSON.stringify(obj, null, 2));

const api = new K3CloudWebAPI();
await api.login();

// 1. 前值检查：目标用户 + 原有角色清单
const userView = await api.viewBill("SEC_User", TARGET_USER_ID);
if (!userView || Number(userView.Id) !== TARGET_USER_ID || userView.Name !== TARGET_USER_NAME) {
  throw new Error(`目标用户校验失败: id=${userView?.Id}, name=${userView?.Name}`);
}
const beforeRoles = (userView.Userorg || []).flatMap((o) =>
  (o.EntityRole || []).map((e) => ({
    orgId: Number(o.FOrgID_Id),
    roleId: Number(e.FRoleId_Id),
  }))
).filter((r) => r.roleId > 0);

// 2. 检查限制角色是否已存在
const existingRows = await api.executeBillQuery(
  "SEC_KDRoles",
  "FRoleId,FNumber,FName,FForbidStatus",
  `FNumber = '${escapeK3(ROLE_NUMBER)}' OR FName = '${escapeK3(ROLE_NAME)}'`,
  10
);
const existingRoleId = existingRows?.[0]?.[0] ? Number(existingRows[0][0]) : 0;

// 3. 记录基线快照（脱敏）
const plan = {
  time: new Date().toISOString(),
  mode: apply ? "APPLY" : "DRY-RUN",
  role: {
    number: ROLE_NUMBER,
    name: ROLE_NAME,
    desc: ROLE_DESC,
    orgNumber: ORG_NUMBER,
    existingRoleId,
  },
  targetUser: {
    id: TARGET_USER_ID,
    name: TARGET_USER_NAME,
    account: userView.UserAccount,
    forbidStatus: userView.FForbidStatus,
    beforeRoleIds: [...new Set(beforeRoles.map((r) => r.roleId))].sort((a, b) => a - b),
  },
};
await saveJson("plan", plan);
console.log(JSON.stringify(plan, null, 2));

if (!apply) {
  console.log(`\n[DRY-RUN] 未执行写入。快照已保存至 ${outDir}/plan.json`);
  console.log("确认无误后执行：bun scripts/tools/setup_po_req_guard_role.js --apply");
  process.exit(0);
}

// 4. 创建或更新 SEC_KDRoles
let roleId = existingRoleId;
if (!roleId) {
  const createPayload = {
    formid: "SEC_KDRoles",
    data: {
      NeedUpDateFields: [],
      IsDeleteEntry: false,
      IsVerifyBaseDataField: true,
      ValidateFlag: true,
      IsAutoSubmitAndAudit: false,
      Model: {
        FNumber: ROLE_NUMBER,
        FName: ROLE_NAME,
        FDescription: ROLE_DESC,
        FOrgId: { FNumber: ORG_NUMBER },
        FRoleType: "0",
        FAttribute: "0",
        FIsDefault: false,
        FEntityUser: [{ FUserId: { FUserID: TARGET_USER_ID } }],
      },
    },
  };
  await saveJson("create-role-request", createPayload);
  const res = await api.post("DynamicFormService.Save", createPayload);
  await saveJson("create-role-response", res);
  api.raiseIfError(res);
  roleId = Number(res?.Result?.Id || 0);
  if (!roleId) throw new Error("创建角色返回成功但未获得 RoleId");
  console.log(`已创建角色 ${ROLE_NAME} (FRoleId=${roleId}) 并绑定 ${TARGET_USER_NAME}`);
} else {
  const rv = await api.viewBill("SEC_KDRoles", roleId);
  const alreadyIn = (rv.RoleUser || []).some((u) => Number(u.UserId_Id) === TARGET_USER_ID);
  if (!alreadyIn) {
    const updatePayload = {
      formid: "SEC_KDRoles",
      data: {
        NeedUpDateFields: ["FEntityUser"],
        IsDeleteEntry: false,
        IsVerifyBaseDataField: true,
        ValidateFlag: true,
        IsAutoSubmitAndAudit: false,
        Model: {
          FRoleId: roleId,
          FEntityUser: [{ FUserId: { FUserID: TARGET_USER_ID } }],
        },
      },
    };
    await saveJson("bind-user-request", updatePayload);
    const res = await api.post("DynamicFormService.Save", updatePayload);
    await saveJson("bind-user-response", res);
    api.raiseIfError(res);
    console.log(`已向现有角色 ${ROLE_NAME} (FRoleId=${roleId}) 追加成员 ${TARGET_USER_NAME}`);
  } else {
    console.log(`角色 ${ROLE_NAME} (FRoleId=${roleId}) 已包含 ${TARGET_USER_NAME}，跳过绑定`);
  }
}

// 5. 保存受影响 SEC_User 以刷新权限缓存（遵循 kingdee-system-admin 规则）
const refreshPayload = {
  formid: "SEC_User",
  data: {
    NeedUpDateFields: [],
    IsDeleteEntry: false,
    IsVerifyBaseDataField: true,
    ValidateFlag: true,
    IsAutoSubmitAndAudit: false,
    Model: { FUserID: TARGET_USER_ID },
  },
};
const refreshRes = await api.post("DynamicFormService.Save", refreshPayload);
await saveJson("refresh-user-response", refreshRes);
api.raiseIfError(refreshRes);
console.log(`已刷新用户 ${TARGET_USER_NAME} (FUSERID=${TARGET_USER_ID}) 权限状态`);

// 6. 独立回查：WebAPI + 只读 SQL 双重核对
const afterUserView = await api.viewBill("SEC_User", TARGET_USER_ID);
const afterRoleIds = [...new Set(
  (afterUserView.Userorg || []).flatMap((o) => (o.EntityRole || []).map((e) => Number(e.FRoleId_Id))).filter((x) => x > 0)
)].sort((a, b) => a - b);

const missingOldRoles = plan.targetUser.beforeRoleIds.filter((id) => !afterRoleIds.includes(id));

const db = await connectK3Db();
let sqlVerify;
try {
  const r = await db.query(`
    SELECT r.FROLEID, r.FNUMBER, rl.FNAME, r.FFORBIDSTATUS, ru.FUSERID, u.FNAME AS USERNAME
    FROM T_SEC_ROLE r
    LEFT JOIN T_SEC_ROLE_L rl ON rl.FROLEID = r.FROLEID AND rl.FLOCALEID = 2052
    LEFT JOIN T_SEC_ROLEUSER ru ON ru.FROLEID = r.FROLEID
    LEFT JOIN T_SEC_USER u ON u.FUSERID = ru.FUSERID
    WHERE r.FROLEID = ${roleId}
  `);
  sqlVerify = r.recordset;
} finally {
  await db.close();
}

const verification = {
  roleId,
  beforeRoleIds: plan.targetUser.beforeRoleIds,
  afterRoleIds,
  missingOldRoles,
  newRoleInUser: afterRoleIds.includes(roleId),
  sqlVerify,
};
await saveJson("verification", verification);
console.log("\n=== 独立回查结果 ===");
console.log(JSON.stringify(verification, null, 2));

if (missingOldRoles.length > 0 || !verification.newRoleInUser) {
  throw new Error(`回查异常：missingOldRoles=${JSON.stringify(missingOldRoles)}, newRoleInUser=${verification.newRoleInUser}`);
}
console.log(`\n完成！证据已保存至 ${outDir}/`);
