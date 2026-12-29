# kingdee

> 面向 **金蝶 K3 Cloud（星空）** 的 **AI Agent 领域技能工作台** 与 **Bun 运维工具集**。

![Runtime](https://img.shields.io/badge/Runtime-Bun-f9f1e1?logo=bun&logoColor=000)
![Target](https://img.shields.io/badge/ERP-Kingdee%20K3%20Cloud-1f6feb)
![Architecture](https://img.shields.io/badge/Architecture-Agent%20Skills%20%2B%20Dual--Layer-2da44e)
![Safety](https://img.shields.io/badge/Safety-Dry--Run%20%26%20Client%20Guard-d97706)

`kingdee` 将金蝶 K3 Cloud 复杂的表单字段、业务状态机、跨单据链路与运维避坑经验，沉淀为结构化的 **Agent Skills**（`.agents/skills/`）和可复用的 **Bun CLI 工具**。配合客户端硬安全护栏与默认 `dry-run` 机制，让 AI 编程助手（Claude Code、Cursor、Codex、Antigravity 等）和工程师都能**安全、可审计、可复核**地对接真实账套。

---

## 核心特性

- **Agent-First 领域技能体系**：内置 8 大领域技能（`SKILL.md` + `references/`），覆盖通用查单、物料/BOM、生产工序、采购委外、销售库存、财务对账、系统运维与技能合规审计。
- **客户端硬安全护栏**：对财务应付单（`AP_PAYABLE`）的提交/审核在客户端层硬拦截；所有写入工具默认 `dry-run`，显式 `--apply` 才执行；禁止擅自用 SQL 修改正式业务单据。
- **公开方法论 + 私有数据双层架构**：通用工具、表单字典与排障方法论随 Git 公开维护；账套凭据、企业专属业务档案与个案脚本严格隔离在本地 `.gitignore` 层。
- **开箱即用的 Bun 工具链**：内置内/外网自动直连与免代理处理、统一表单/状态常量字典（`lib/k3/`）和 15 个开箱即用的运维命令。

---

## 架构与安全护栏

```mermaid
flowchart TB
    User["工程师 / AI Agent"] --> Rules["AGENTS.md 硬规则"]
    User --> Skills["公开层: .agents/skills/ (8 大领域技能)"]
    User -. 本地可选 .-> Private["私有层: .agents/private/ & scripts/cases/ (.gitignore)"]

    Rules --> CLI["lib/k3/ & scripts/tools/ (默认 dry-run, 显式 --apply)"]
    Skills --> CLI

    CLI --> Guard["k3cloud.js 客户端安全层<br/>• AP_PAYABLE 财务应付禁 Submit/Audit<br/>• 内网直连自动绕过系统代理"]
    Guard --> WebAPI[("金蝶 K3 Cloud WebAPI")]
    CLI -. 只读取证 .-> SQL[("SQL Server 只读诊断")]
```

### 安全边界速览

本仓库面向真实业务账套，所有操作必须遵守 [AGENTS.md](AGENTS.md) 中的硬性规则：

1. **财务应付只存草稿**：`AP_PAYABLE` 按实时 `FSETACCOUNTTYPE` 区分——类型 `3`（财务应付）仅允许 `Save` 草稿，客户端层硬拦截 `Submit`、`Audit` 及工作流操作；仅类型 `2`（暂估应付）可在明确授权下提交审核。
2. **先查后写、默认干跑**：所有写操作工具默认只输出预览（dry-run），仅显式传入 `--apply` 才执行写入，且写入后必须重新查询复核。
3. **禁止擅自 SQL 写入**：SQL 仅用于只读取证，禁止对正式业务表执行 `INSERT` / `UPDATE` / `DELETE`（极少数明确授权的例外及约束详见 [AGENTS.md](AGENTS.md)）。

---

## 与 AI Agent 协作

只要你的 AI 工具支持读取仓库根目录的 `AGENTS.md` 与 `.agents/skills/`（如 Claude Code、Cursor、Codex、Antigravity 等），配置好本地凭据后即可直接用自然语言驱动任务。Agent 会自动按技能路由、先查实时状态、输出影响预览，经你确认后再执行。

| 典型场景 | 你可以这样对 Agent 说 | Agent 会自动执行 |
| --- | --- | --- |
| **跨表单查单** | “查一下 `MO260428041` 的当前状态和关联的工序计划、汇报单” | 路由 `kingdee-k3cloud` / `kingdee-production`，调用只读查询并按 `FID`/`FEntryID` 去重汇总 |
| **阻塞排障** | “这张生产订单为什么无法反审核？帮我定位阻塞的下游单据” | 依据生产订单状态机与工序链路逐层取证，列出阻塞原因与已验证事实 |
| **受控写操作** | “帮我预览解冻客户 `C001` 会改哪些字段，先不要真正执行” | 路由 `kingdee-sales-inventory`，先运行 dry-run 核对唯一对象与前值，等待你的 `--apply` 授权 |
| **财务核对** | “核对这批应付单的 `FSETACCOUNTTYPE`，区分暂估应付和财务应付” | 路由 `kingdee-finance`，实时查询并严格受客户端安全护栏保护 |

> 提示：你可以在本地 `.agents/private/<skill>/` 沉淀自己公司的专属物料规则、对账口径或未脱敏案例（已被 `.gitignore` 忽略），Agent 在排障时会结合公开方法论与你的私有上下文一起工作。

---

## 快速开始

### 1. 环境准备

- 安装 [Bun](https://bun.sh/)
- 具备可访问目标金蝶 K3 Cloud WebAPI 的网络环境与有效账套账号

### 2. 安装与初始化配置

```bash
git clone https://github.com/Mou7s/kingdee.git
cd kingdee
bun install
cp k3cloud.local.example.json k3cloud.local.json
```

编辑 `k3cloud.local.json`（已被 `.gitignore` 忽略，**切勿提交到 Git**），填入你的账套连接信息：

| 配置分组 | 字段 | 说明 |
| --- | --- | --- |
| **WebAPI 连接（必填）** | `K3_BASE_URL`、`K3_BASE_URL_INTRANET`、`K3_DBID`、`K3_USERNAME`、`K3_PASSWORD` | 金蝶外网/内网服务地址（模块加载时会自动将内网主机加入 `NO_PROXY`）、账套 ID、用户名与密码 |
| **SQL 诊断（启动校验非空）** | `K3_DB_HOST`、`K3_DB_USER`、`K3_DB_PASS`、`K3_DB_NAME`、`K3_SQLCMD_HOST`、`K3_FS_DB` | 用于数据库只读排查、补丁核验与备份巡检；**若仅使用 WebAPI**，可先填入任意非空占位值（如 `"unused"`）以通过启动配置检查 |
| **可选项** | `K3_LCID`、`K3_DB_HOST_OPENP2P` / `K3_DB_PORT_OPENP2P`、`K3_DB_HOST_EXTRANET` / `K3_DB_PORT_EXTRANET`、`WFS_DB_*` | 语言代码（默认 `2052`）；SQL Server 远程 OpenP2P 与外网映射回退端点（`connectK3Db` 按内网 → OpenP2P → 外网顺序自动探测）；外部 MySQL 扩展库连接参数（仅特定对账/扩展场景需要） |

### 3. 验证连接与安全护栏

```bash
bun run test:safety                  # 1. 本地验证 AP_PAYABLE 客户端安全拦截（不连真实账套）
bun run login                        # 2. 验证金蝶 WebAPI 登录与连通性（只读）
bun run search-bill -- MO260428041   # 3. 跨表单只读查单示例
```

---

## CLI 工具速查

所有稳定入口均通过 `package.json` 暴露。标有 **dry-run** 的命令默认仅预览影响范围，需显式追加 `--apply` 才会真正执行写入。

### 连接、查单与自检

| 命令 | 说明 | 默认模式 |
| --- | --- | --- |
| `bun run login` | 登录金蝶并验证 WebAPI 连通性 | 只读 |
| `bun run search-bill -- <关键词>` | 跨采购、应付、生产、工序、销售、库存等表单查单 | 只读 |
| `bun run test:safety` | 校验 `AP_PAYABLE` 客户端安全拦截 | 本地测试 |

### 生产与工序

| 命令 | 说明 | 默认模式 |
| --- | --- | --- |
| `bun run delete-sfc -- <生产订单号>` | 预览/删除指定生产订单下的工序计划 | dry-run（`--apply` 执行） |
| `bun run uncancel-report -- <工序汇报单号>` | 预览/执行工序汇报单反作废（`UnCancel`，`B→A`） | dry-run（`--apply` 执行） |

### 销售、库存与客户

| 命令 | 说明 | 默认模式 |
| --- | --- | --- |
| `bun run auto-lock-dn` | 预览/执行发货通知单自动锁库 | dry-run（`--apply` 执行） |
| `bun run unfreeze-customer -- <客户编码>` | 预览/执行客户解冻更新 | dry-run（`--apply` 执行） |

### 用户权限与系统运维

| 命令 | 说明 | 默认模式 |
| --- | --- | --- |
| `bun run list-employees` | 查询员工主数据列表 | 只读 |
| `bun run create-employee` | 预览/新增员工主数据（`BD_Empinfo`） | dry-run（`--apply` 执行） |
| `bun run rebind-user-link` | 预览/执行金蝶用户与员工联系对象重绑 | dry-run（`--apply` 执行） |
| `bun run rename-user-display` | 预览/修改金蝶用户显示名称与部门 | dry-run（`--apply` 执行） |
| `bun run check-patch` | 打补丁前采集版本/补丁记录/单据量基线至 `output/` | 只读 |
| `bun run verify-patch` | 打补丁后与基线对比，逐项判定补丁是否生效 | 只读 |
| `bun run backup-foshan` | 查看/创建分厂账套每日备份作业（含 15 天保留清理） | dry-run（`--apply` 执行） |
| `bun run optimize-backup` | 查看/执行备份体系优化（压缩、清理、system 库与体检） | dry-run（`--apply` 执行） |

---

## 领域技能与参考导航

仓库的知识库统一沉淀在 `.agents/skills/` 下，按领域拆分为 8 个技能模块，每个技能均采用 `SKILL.md`（入口骨架）+ `references/`（详细 SOP 与字段参考）的一层可达结构：

| 领域技能 | 覆盖场景 | 常用参考与 SOP |
| --- | --- | --- |
| **[kingdee-k3cloud](.agents/skills/kingdee-k3cloud/SKILL.md)** | 连接验证、通用查单、表单字段与操作元数据发现 | [项目约定](.agents/skills/kingdee-k3cloud/references/system/project-conventions.md) · [结构与命令地图](.agents/skills/kingdee-k3cloud/references/system/project-map.md) · [常用表单 ID](.agents/skills/kingdee-k3cloud/references/system/k3cloud-form-ids.md) · [常用字段参考](.agents/skills/kingdee-k3cloud/references/system/k3cloud-fields-reference.md) · [通用查单](.agents/skills/kingdee-k3cloud/references/system/search-bill.md) |
| **[kingdee-materials-bom](.agents/skills/kingdee-materials-bom/SKILL.md)** | 建料、改料、晶圆蓝膜配对与 BOM 完整性核对 | [BOM 用量修改与批量更新](.agents/skills/kingdee-materials-bom/references/materials/bom-usage-and-batch-update.md) · [BOM 反审核与删除](.agents/skills/kingdee-materials-bom/references/materials/bom-unaudit-and-delete.md) |
| **[kingdee-production](.agents/skills/kingdee-production/SKILL.md)** | 生产订单、工序计划、工序汇报及转移全链路排查 | [删除工序计划](.agents/skills/kingdee-production/references/production/delete-sfc-plan.md) · [生产订单状态机与反审核](.agents/skills/kingdee-production/references/production/mo-status-machine-and-reverse-audit.md) · [工序超报控制规格](.agents/skills/kingdee-production/references/production/operation-report-over-rate-control.md) · [智能拆单与尾数拦截插件指南](scripts/boside/prd_mo_smart_split/README.md) |
| **[kingdee-procurement](.agents/skills/kingdee-procurement/SKILL.md)** | 采购、委外、受托加工业务辨别与收退料处理 | 见技能内 `references/` |
| **[kingdee-sales-inventory](.agents/skills/kingdee-sales-inventory/SKILL.md)** | 销售链、锁库、库存维度、调拨、客户迁移与解冻 | [客户解冻](.agents/skills/kingdee-sales-inventory/references/customers/customer-unfreeze-by-name.md) · [负库存处理 SOP](.agents/skills/kingdee-sales-inventory/references/inventory-sales/negative-stock-sop.md) · [销售出库与应收一致性](.agents/skills/kingdee-sales-inventory/references/inventory-sales/sales-order-outstock-ar-consistency.md) · [销售订单变更调价同步应收阻塞](.agents/skills/kingdee-sales-inventory/references/inventory-sales/sales-order-change-price-ar-sync-block.md) · [交期试算、现货直发与 PMC 改期插件](.agents/skills/kingdee-sales-inventory/references/inventory-sales/sales-delivery-date-and-spot-ship-plugins.md) · [销售订单列表过滤方案排查与重建](.agents/skills/kingdee-sales-inventory/references/inventory-sales/sales-order-list-filter-scheme.md) · [流程单尾盘补其他入库](.agents/skills/kingdee-sales-inventory/references/inventory-sales/flow-sheet-tail-misc-instock.md) |
| **[kingdee-finance](.agents/skills/kingdee-finance/SKILL.md)** | 应收应付、外发对账、跨月调价、核销与期间成本 | [总账余额表缺失行与报表差异排查](.agents/skills/kingdee-finance/references/finance/gl-balance-missing-rows-report-mismatch.md) · 其余见技能内 `references/` |
| **[kingdee-system-admin](.agents/skills/kingdee-system-admin/SKILL.md)** | 用户权限、数据范围、补丁升级、SQL 备份与二开 | [预置基础资料 1 修改](.agents/skills/kingdee-system-admin/references/system/prebase-data-one-query-update.md) · [企业版 V9.0 补丁升级清单](.agents/skills/kingdee-system-admin/references/system/k3cloud-patch-v9-upgrade.md) · [灾备恢复后排障核查清单](.agents/skills/kingdee-system-admin/references/system/disaster-recovery-post-restore-checklist.md) |
| **[kingdee-skill-maintenance](.agents/skills/kingdee-skill-maintenance/SKILL.md)** | 技能职责整理、参考归属、跨技能引用与选路审计 | 见技能内 `references/` |

---

## 二次开发与目录结构

### 仓库结构（公开层 vs 本地私有层）

```text
├── AGENTS.md                 # Agent 与开发者必须遵守的安全、调查与沉淀硬规则
├── k3cloud.js / k3_utils.js  # K3 Cloud WebAPI 客户端（含安全拦截）与基础工具
├── lib/k3/                   # 统一导出入口、表单 ID（FORMS）与状态常量（DOC_STATUS 等）
├── scripts/
│   ├── boside/               # BOSIDE 专项插件套件与挂载指南（纳入 Git）
│   ├── tools/                # 可复用的通用 CLI 与审计工具（纳入 Git）
│   ├── tests/                # 本地单元测试，不连真实账套（纳入 Git）
│   ├── cases/                # 固定单号/期间的历史修复脚本（本地私有，.gitignore）
│   └── scratch/YYYY-MM/      # 一次性探测脚本与临时产物（本地私有，.gitignore）
├── .agents/
│   ├── skills/               # 公开领域技能与通用参考文档（纳入 Git）
│   └── private/              # 公司专属业务档案与未脱敏案例（本地私有，.gitignore）
├── k3cloud.local.json        # 本地账套凭据（本地私有，.gitignore）
└── input/ & output/          # 对账输入、运行结果与导出工件（本地私有，.gitignore）
```

### 编写新脚本

在 `scripts/tools/` 中编写新脚本时，优先从 `lib/k3/index.js` 导入客户端、表单常量和转义工具，避免重复手写 `FormId` 或手动拼接未转义的过滤条件：

```js
import { K3CloudWebAPI, FORMS, DOC_STATUS_SHORT, escapeK3 } from "../../lib/k3/index.js";

const api = new K3CloudWebAPI();
await api.login();

const billNo = "MO260428041";
const rows = await api.executeBillQuery(
  FORMS.PRD_MO,
  "FID,FBillNo,FDocumentStatus",
  `FBillNo='${escapeK3(billNo)}'`,
);

console.log(rows.map((r) => ({ ...r, statusLabel: DOC_STATUS_SHORT[r.FDocumentStatus] })));
```

---

## 本地检查与技能审计

每次向远程仓库 `git push` 之前，请先同步更新相关文档（`README.md`、`project-map.md` 与 `.agents/skills/` 对应参考文档），并运行以下本地检查（均不连接真实账套）：

```bash
bun run test:safety                         # 客户端 AP_PAYABLE 安全拦截测试
git diff --check                            # 检查空白字符与格式问题
bun scripts/tools/audit_skill_routes.js     # 技能合规与静态选路审计（≤500 行、一层可达、无失效引用）
bun test ./scripts/tests/audit_skills.test.js
```

---

## 参考资料

- [AGENTS.md](AGENTS.md) — 完整安全红线、调查方法与技能沉淀规范
- [金蝶 K3 Cloud 官方 WebAPI 文档](https://openapi.open.kingdee.com/ApiDoc) — 表单、字段与操作语义以实际账套元数据及官方文档为准
