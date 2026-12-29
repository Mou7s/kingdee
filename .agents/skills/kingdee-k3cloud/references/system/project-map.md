# kingdee/ project map (本账套 K3 Cloud)

Root: `<REPO_ROOT>`

## 目录

- [Layout](#layout)
- [package.json scripts](#packagejson-scripts)
- [专项修复脚本与 BOSIDE 插件](#专项修复脚本与-boside-插件)
- [Client API surface](#client-api-surface-libk3indexjs--k3cloudjs)
- [参考与辅助工具治理](#参考与辅助工具治理2026-11-08-更新)

## Layout

```text
kingdee/
├── AGENTS.md                 # hard rules (AP_PAYABLE, SQL ban, 写操作与调查方法)
├── README.md                 # 快速开始、稳定入口、目录与技能导航
├── k3cloud.local.example.json # 连接凭据配置模板（本地复制为 k3cloud.local.json，gitignore 忽略）
├── k3cloud.js / k3_utils.js  # WebAPI client + DB constants / 基础工具（根级兼容入口）
├── login_k3cloud.js          # connectivity smoke test
├── lib/k3/                   # 新脚本优先使用的统一导入面
│   ├── index.js              # 统一导出 K3CloudWebAPI、connectK3Db、K3_DB_*、FORMS、状态枚举与工具函数
│   ├── db.js                 # SQL Server 连接封装（内网 → OpenP2P → 外网自动回退）
│   ├── forms.js              # 常用业务对象 FormId 常量
│   └── status.js             # 单据/工序/业务状态枚举映射
├── scripts/
│   ├── boside/               # BOSIDE 专项插件套件与挂载文档（按功能分目录，纳入 Git）
│   ├── tools/                # 稳定可复用的 CLI 与辅助工具（纳入 Git）
│   ├── tests/                # 本地安全与技能合规测试（不连接账套，纳入 Git）
│   ├── cases/                # 固定单号、固定期间与历史修复脚本（本地保留，gitignore）
│   ├── bun_test/             # 旧环境历史脚本（本地保留，gitignore）
│   └── scratch/YYYY-MM/      # 一次性探测与临时脚本（本地保留，gitignore）
├── .agents/
│   ├── skills/               # 8 个公开领域技能（SKILL.md + 通用 references/，纳入 Git）
│   └── private/              # 公司特定业务档案、晶圆配对模式与原始未脱敏案例（本地保留，gitignore）
├── input/  output/           # 外部输入对账单 / 运行输出、备份与归档（本地保留，gitignore）
└── package.json
```

## package.json scripts

| npm/bun script | Purpose |
|----------------|---------|
| `bun run login` | WebAPI login smoke test（只读验证连接） |
| `bun run search-bill -- <no>` | 跨采购、应付、生产、工序、销售、库存等表单查单 |
| `bun run list-employees` | 员工主数据列表查询（只读） |
| `bun run create-employee` | 新增员工主数据（默认 dry-run，`--apply` 执行） |
| `bun run rebind-user-link` | 用户与员工联系对象重绑（默认 dry-run） |
| `bun run rename-user-display` | 修改用户显示名称与部门（默认 dry-run） |
| `bun run delete-sfc -- <MO>` | 删除指定生产订单下的工序计划（默认 dry-run，`--apply` 执行） |
| `bun run unfreeze-customer -- <code>` | 客户解冻（默认 dry-run，`--apply` 执行） |
| `bun run uncancel-report -- <billNo>` | 工序汇报单反作废（默认 dry-run，`--apply` 执行） |
| `bun run auto-lock-dn` | 发货通知单自动锁库（默认 dry-run，`--apply` 执行） |
| `bun run check-patch` | 打补丁前采集版本/补丁记录/单据量基线（只读） |
| `bun run verify-patch` | 打补丁后与基线对比核验（只读） |
| `bun run backup-foshan` | 查看/创建分厂账套每日完整备份作业（默认 dry-run） |
| `bun run optimize-backup` | 查看/执行备份体系优化作业（默认 dry-run） |
| `bun run test:safety` | `AP_PAYABLE` 客户端安全拦截与发送路径单测 |

## 专项修复脚本与 BOSIDE 插件

除 `package.json` 稳定入口外，`scripts/tools/` 还维护以下专项运维脚本与 BOSIDE IronPython 插件（写入类脚本均默认只读 / dry-run，显式 `--apply` 需先核对预案并取得明确授权）：

| 文件 | 类型 | 说明 |
|------|------|------|
| `scripts/tools/rebuild_gl_missing_balance_rows.js` | Bun 运维脚本 | 总账余额表（`T_GL_BALANCE`）缺失余额行补算与前后期衔接校验（默认只读，`--apply` 写入） |
| `scripts/tools/repair_outstock_missing_entries.js` | Bun 运维脚本 | 销售出库单主表分录缺失按库存流水与 `_F` 财务行重建修复（默认 dry-run，`--apply` 写入） |
| `scripts/tools/sal_order_delivery_sim.py` | BOSIDE 表单插件 | 销售订单「交期试算」一键正排 v3（纯只读，支持多 BOM 逐版并行正排对比 + 工厂工作日历，金蝶日历为空时兜底跳过周日与 2027 法定节假日；`AfterBindData` 在审核中且节点 33 时解锁 PMC建议交期与保存按钮） |
| `scripts/tools/sal_order_spot_ship_guard.py` | BOSIDE 服务插件 | 销售订单「是否现货直发」提交防呆校验 v3（可售仓扩至成品仓 CTK10/11/12/13/20 + 半成品仓 CTK09 + 原材料/芯片仓 CTK01/02/08/CK003，扣减近 14 天发货通知单及未下推现货直发订单占用） |
| `scripts/tools/sal_order_date_change_tracker.py` | BOSIDE 服务插件 | 销售订单「PMC建议交期」改期标记感知（Save 挂载；草稿保存清零建议交期与 `F_UNW_ISDATECHANGED`，审核中保存则按是否填了不同于要货日期的建议交期置位） |
| `scripts/tools/sal_order_pmc_date_apply.py` | BOSIDE 服务插件 | 销售订单审核时原子应用 PMC 建议交期（Audit 挂载，在审核事务内把 `F_UNW_Date_re5` 回写要货日期与交货计划） |
| `scripts/tools/prd_mo_block_spot_ship_so.py` | BOSIDE 服务插件 | 生产订单保存防呆：拦截关联「是否现货直发=是」销售订单生成生产订单 |
| `scripts/tools/sal_order_default_packtype.py` | BOSIDE 表单插件 | 销售订单默认包装方式自动带出插件 |
| `scripts/tools/sync_so_note_to_mo_sfc.py` | BOSIDE 服务插件 | 销售订单明细备注跨单同步至关联生产订单与工序计划 |
| `scripts/tools/operation_pick_page_guard.py` | BOSIDE 列表插件 | 工序领料平台整页误全选防呆保护 |
| `scripts/boside/prd_mo_smart_split/` | BOSIDE 表单+服务插件 | 生产订单一键智能拆单（`prd_mo_smart_split_form_plugin.py`）与 Submit 30% 小尾数硬拦截（`prd_mo_tail_submit_validator.py`），配置读取辅助资料 `MO_PKG_SPLIT`，挂载步骤见同目录 `README.md` |
| `scripts/tools/setup_mo_pkg_split_assistant.js` | Bun 运维脚本 | 初始化/维护辅助资料类别 `MO_PKG_SPLIT`（封装拆单标准，含 17 条封装标准整批与红线；默认 dry-run，`--apply` 执行） |
| `scripts/tools/pur_po_require_req_guard.py` | BOSIDE 服务插件 | 采购订单强制关联已审核采购申请单防呆（Save/Submit/Audit 挂载，仅对限制角色生效，拦截无源单、换料与超量采购） |
| `scripts/tools/pur_req_forbid_creator_guard.py` | BOSIDE 服务插件 | 采购申请单禁止受控角色创建/修改/提交/审核双保险拦截（Save/Submit/Audit 挂载） |
| `scripts/tools/setup_po_req_guard_role.js` | Bun 运维脚本 | 创建/绑定「限制_仅按申购单采购」角色并刷新受影响用户权限缓存（默认 dry-run，`--apply` 执行） |
| `scripts/tools/export_phase2_outer_pkg_baseline.js` | Bun 只读报表 | 导出二期 A 类通用外包材（204/205/208/209/211）6 个月领用单耗基准表 Excel（纯 WebAPI 只读查询） |
| `scripts/tools/report_bclass_aux_variance.js` | Bun 只读报表 | 导出 B 类辅料月度及近 3 月滚动累计节超报表 Excel（`--month=YYYY-MM`，纯 WebAPI 只读查询） |

## Client API surface (`lib/k3/index.js` / `k3cloud.js`)

Common methods used in-session:

- `login()` — probe intranet then extranet, `AuthService.ValidateUser`
- `executeBillQuery(formId, fieldKeys, filterString, topRowCount)`
- `viewBill(formId, billId)`
- `saveBill` / `submitBill` / `auditBill` / `unAuditBill` / `deleteBill` (plus ops as defined in file)

Service URL pattern:

`{baseUrl}/Kingdee.BOS.WebApi.ServicesStub.{ServiceName}.common.kdsvc`

## Connectivity proof (verified 2026-08)

- Login OK → 示例电子有限公司 / 管理员A / ~9.0.280.x
- `executeBillQuery("BD_MATERIAL", ...)` returns real material rows
- `PRD_PickMtrl` 今日领料可查（需 `OrderString`/`FDate` 过滤，否则默认最旧单）— 见 `../kingdee-production/references/production/production-forms.md`

## Client note: ordered queries

`K3CloudWebAPI.executeBillQuery` 不暴露 `OrderString`。要「最近/按日」用：

```js
await client.post("DynamicFormService.ExecuteBillQuery", {
  data: { FormId, FieldKeys, FilterString, OrderString, TopRowCount, StartRow, Limit },
});
```

## Do not duplicate in chat

Credentials and DB passwords live in local untracked `k3cloud.local.json` (loaded by `k3cloud.js` and re-exported via `lib/k3/index.js`). Point to field names (`K3_USERNAME`, `K3_BASE_URL`, `K3_DB_HOST`, …) when debugging; never paste real secrets or private host IPs into messages, scripts, or public skills.

## 参考与辅助工具治理（2026-11-08 更新）

现行公开参考按领域归属到各技能的 `references/` 下（`materials/`、`customers/`、`inventory-sales/`、`production/`、`procurement/`、`finance/`、`system/`）；公司特定业务档案与旧入口摘录保存在 `.agents/private/<skill>/`（含各私有目录 `INDEX.md`）。目录是检索分类，不授予执行权限。案例仍在所属领域，保留日期、原对象和证据；不能把案例目标值当成通用默认值。

四个通用技能辅助脚本位于仓库 `scripts/tools/`：`material_template_diff.js`、`probe_fieldkeys.js`、`verify_kdpkg_packages.ps1`、`md_to_docx.py`。命令在仓库根执行，不依赖技能工作目录。模板比对只覆盖投影字段和库存属性，缺值是未验证；探针不注入 FID，非明确候选字段错误时停止；补丁核对会创建临时提取目录但不修改源包；文档转换依赖 python-docx，交付仍需布局与内容核对。

本地回归：`bun test ./scripts/tests/skill_helpers.test.js ./scripts/tests/audit_skills.test.js`。模拟 API 验证不等于真实账套字段验证；测试报告必须区分本地与实时结果。
