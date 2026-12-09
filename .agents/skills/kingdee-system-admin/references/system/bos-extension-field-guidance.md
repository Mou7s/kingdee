# BOS 标准单据扩展与字段可编辑性（销售订单加字段 / 已审核后可改）

## 目录

- 业务目标（2026-09-04）
- 已验证事实
- 已证伪的猜测（不要再试）
- 可靠做法（反向照抄已有字段）
- 已验证的后半程（同会话继续，拖拽+枚举新建）
- 字段灰掉 / 审核后仍可改：先定位是哪一层锁的，再动手
- 状态锁定性（第 ① 层）的步骤
- 「不符合条件不给保存」= 给操作挂校验规则（单据合法性校验）
- 如何确定用户截图里的某一列是哪个字段（界面列 ↔ 字段标识）


- 生产订单自定义字段发现（2026-10-10）
- 科目（`BD_Account`）审核服务插件：新增 `5101.*` 自动同步至费用引入方案（2026-11-10 端到端实测）
- 销售订单明细备注跨单同步服务插件（`SAL_SaleOrder` → `PRD_MO` / `SFC_OperationPlanning`，2026-11-17 实测）
- 自定义基础资料/单据 BOSIDE 运维与 WebAPI 协作要点（2026-11-20 实测）
- 下拉列表（`ComboField`）必填未设默认值却自动填第一项的引擎机制（2026-12-08 实测）


## 业务目标（2026-09-04）
- `SAL_SaleOrder` 销售订单明细加一列选项：`1 CTK标 / 2 非CTK标`（如下拉列表）。
- 位置：扩展对象树 `销售订单 > 订单明细`，即 `FSaleOrderEntry / T_SAL_ORDERENTRY`，与已有 `OEM印字、生产回复交期、海关编码、芯片批号` 同一实体。

## 已验证事实
- 右侧扩展对象树中 `订单明细` 下已有历史自定义字段，新列加在该节点下是正确的。
- 左侧工具箱 `通用` 页签全是界面控件（分组标题/标签/按钮等），加字段要用 `常规` 页签的字段类型。
- 唯一与本案完全同类的公开案例：`lanrenka《金蝶云星空扩展标准单据》`——在《其他入库单》加【售后类型】下拉列表，步骤只有大纲（引入业务对象→扩展→加业务逻辑→签入），无按钮级细节。

## 已证伪的猜测（不要再试）
- 右键 `订单明细` → 只有 `Collapse / Full Collapse`，无新建入口。
- 右下 `属性` 栏左上角图标的作用取决于当前选中节点；选中 `页签-FTab1` 等 UI 控件时点它，加不了扩展字段。
- 未确认签出/编辑状态前，不要断言“点某某图标就能建”。

## 可靠做法（反向照抄已有字段）
1. 左键单击选中扩展树里已有的同类字段（如 `OEM印字`）。
2. 截图其 `属性` 栏：标识（如 `F_xxx`）、字段类型（下拉列表/枚举/文本）、枚举值/默认值、是否必录/显示。
3. 新字段照抄该类型；如下拉列表则枚举值设为 `1 CTK标、2 非CTK标`，默认空。
4. 确认顶层工具栏签出状态（未签出先签出），再谈保存/签入/发布与单据显示列配置。
5. 手工 BOS 操作一次只给一步，等用户截图再给下一步；猜错一次就直说收回，不要连猜。

## 已验证的后半程（同会话继续，拖拽+枚举新建）
- 新字段入口已验证：从左侧工具箱把字段控件（如下拉列表/选择）直接拖到中间`明细信息`表格的表头区域松开，即新增一列（本案自动标识 `F_ADKB_Combo_qtr`，名称/标题默认为“下拉列表”，需后续改名）。
- 下拉列绑定枚举：点右下属性中`枚举类型 (none)` → 弹出`枚举列表` → 点`新增` → 进入`枚举编辑`对话框。
- `枚举类型`为空存不上：必须先填（如 `CTK标识`）；再点两次`新增行`填两行（本案实填 `CTK/1、非CTK/2`，与最初口径“CTK标/非CTK标”差一个“标”字，定稿前必须跟用户确认命名）。
- 点左下`自动生成序号`使序号为 1、2 → `保存并关闭` → 回枚举列表选中该枚举 → 回字段属性确认绑定，再改列的名称/标题，最后谈保存/签入/发布。
- 教训：本会话连续两次凭印象猜按钮入口（右键菜单、属性栏图标）都被用户纠正（“点这个根本没有”“搞个毛线”）；BOS 按钮级步骤一律按当前截图的实际选中节点和控件状态走，不凭印象指路。

## 字段灰掉 / 审核后仍可改：先定位是哪一层锁的，再动手

**锁定有四层，厂商图文与多数网文只讲第一层；照抄它指路会白跑一趟**（本会话即如此：按网文让用户点「状态列表 → 已审核 → 字段控制」，那一行本来就**没勾**）。先只读元数据定位，再给用户步骤。

| 层 | 位置（BOS 设计器） | 管什么 |
|---|---|---|
| ① 状态列表的字段控制 | 「单据状态」字段属性 →「状态列表」→ 点中某状态（Z/A/B/C/D）→ 下方「字段控制」页签 → 该字段的「字段锁定」 | 该状态下能否编辑；默认常把已审核全锁死，但**不必然** |
| ② 实体服务规则 | 单据头 / 单据体的「实体服务规则」集合里 `锁定字段`(ActionId 8) / `解锁字段`(ActionId 26) 服务 | 条件成立时锁/解锁；**下推携带类锁定通常在②** |
| ③ 字段自身「锁定性」 | 字段属性 →「锁定性」 | 新增锁定 / 修改锁定 |
| ④ 单据类型字段属性 | 单据类型 → 布局（新增时不可维护 / 修改时不可维护） | 在 BOS 设置上再收紧（只收不放） |

只读定位（元数据在 `T_META_OBJECTTYPE`，`FID` 就是表单标识，**该表没有 `FNUMBER`/`FNAME`/`FFORMID`/`FTYPE`**）：

```sql
SELECT FID, FBASEOBJECTID, FINHERITPATH, FDEVTYPE, LEN(CAST(FKERNELXML AS NVARCHAR(MAX))) AS XMLLEN
FROM T_META_OBJECTTYPE WHERE FID='SAL_OUTSTOCK' OR FBASEOBJECTID='SAL_OUTSTOCK' ORDER BY XMLLEN DESC;
```

取 `CAST(FKERNELXML AS NVARCHAR(MAX))` 后在 JS 里按关键字切片（只打命中处前后几百字符，整份几十万字符不要输出）：

- ① `<StatusItem action=...>` → `<FieldControlItem><FieldKey>Fxxx</FieldKey><IsControl>False</IsControl>`；带 `<OperationerKey>FApproverID` 的那条就是「已审核」，`IsControl=False` = 不锁定。
- ② `<EntityServiceRule>` 块 → 读 `<Description>` / `<PreCondition>`，以及 `<WhenTrueBusinessServices>` 里的 `<ActionId>8</ActionId>`（锁定字段）/ `26`（解锁字段）和它锁的字段标识（`<Parameters>`）。
- 字段三元组：`<Key>` = 字段标识、`<PropertyName>` = View 键、`<FieldName>` = 物理列、`<EntityKey>` = 所属实体。

（`mssql.query(sql, [params])` 传参会报 `Must declare the scalar variable`，要用 `new mssql.Request().input(...)`；库内查到的 GUID 可直接内联拼接。）

改动只能在**扩展单据**里做（改不动就说明要签出基础对象）；改的是账套元数据、对全部用户生效，标准产品元数据还可能被升级补丁覆盖——先讲清代价，并优先给用户「只改这一张单就反审核→改→重新提交审核」的选项。

## 状态锁定性（第 ① 层）的步骤

1. 有 BOS 权限的账号登录**金蝶云星空集成开发平台（BOSIDE）**（独立客户端，一般装在实施/IT 机器上）。
2. 进入对应子系统（如 `供应链 > 销售管理`），找到目标单据：未扩展过先右键「扩展」；**已有自定义字段的标准单据（本账套如销售出库单带 `F_UNW_*`/`F_KD_*`）说明早已扩展，直接双击打开改，不要再扩展一次**。
3. `编辑 > 批量编辑字段属性` → 选中「单据状态」字段 → 打开其「状态列表」属性。
4. 在状态列表里点中「已审核」行 → 下方「字段控制」页签 → 找到目标字段（注意区分**单据头**与**单据体**下的同名字段）→ 取消「字段锁定」。
5. 保存（Ctrl+S），有「发布」提示就发布；**关闭并重新打开单据**（元数据重载）后生效。
6. 前台效果：已审核单据可点「修改」改该字段并直接「保存」，**单据状态保持「已审核」，不需要反审核**。

边界（必须先讲清）：

- 只对**无业务校验的自由文本/说明字段**可靠（备注、车号、实际称重…）。数量、单价、金额、物料、客户、仓库这类前后关联字段即使取消锁定，服务端插件仍会拦或改出账实不符——不要顺手放开。
- 改的是**账套元数据**，对该单据所有用户、所有记录生效；生产账套先在一张单上验证。
- **启用了工作流/审批流的单据，节点属性里还有一份字段锁定设置**，要一并核对；工作流场景下还需用户有对应权限。
- 同一张单可能有多个状态字段（单据状态 / 关闭状态 / 作废状态），各有独立状态列表，都要检查。
- 备选路径只有「反审核 → 改 → 保存 → 提交 → 审核」。但它不是默认答案：**已下推下游的单常被拒**（如销售出库分录 `RowARStatus='C'`、`SumInvoicedQty` 已满，反审核报「已有下游单据关联，不允许反审核」）。长期要反复改的字段才走元数据放开，且**先按上面的只读查询确认是哪一层在锁**——锁定来自②时，改①不会有任何效果。
- 回复「某个字段怎么设置才能审核后改」时：给「机制 + 入口步骤 + 边界 + 备选路径」，末尾问一句是否要按截图一步步带；不要只答「反审核后再改」。

### 案例：销售出库单「明细备注」灰掉，不是状态列表锁的（实测）

- 明细备注 = **`FEntrynote`**（`EntityKey=FENTITY`、物理列 `T_SAL_OUTSTOCKENTRY.FNOTE`、`PropertyName=Note`）；表头备注 = `FNote`（物理列 `T_SAL_OUTSTOCK.FNOTE`）。两者 `View` 里都叫 `Note`。
- 元数据里「审核中」「已审核」两个状态项对 `FEntrynote` 都是 `IsControl=False`（**没锁**）——用户在「状态列表 → 已审核 → 字段控制」看到那一行本来就没勾，白跑一趟。
- 真正锁它的是**单据体的实体服务规则**：描述「携带销售订单、发货通知单非空备注到出库单，则锁定出库单备注字段」，条件 `ISDRAW()=1 AND (FSrcType='SAL_SaleOrder' OR FSrcType='SAL_DELIVERYNOTICE') AND FEntrynote<>' ' AND FEntrynote<>''`，成立时 `ActionId 8 锁定字段(备注)` 参数 `FEntrynote`，不成立时 `ActionId 26 解锁字段`。
- 结论：**从上游下推且备注非空的销售出库单，备注一律灰掉，与是否已审核无关**（反审核到 `D` 也照样灰）。要放开只能在扩展/签出基础对象后删或改这条规则；先讲清「放弃备注与上游一致的防呆」这一代价，并优先给「只改这一张单」的路径。

指路规矩（本会话被用户当场纠正）：**先读元数据定位是哪一层，再给步骤**；一次只给一个动作、等用户回截图再给下一步；步骤要带可核对锚点——属性名 + 值形态（「状态列表」的值显示为 `(Collection)`）+ 字段标识 + **当前必须选中哪个对象**（不选中「单据状态」字段就没有「状态列表」属性；状态列表里不先点中某状态行，下方「字段控制」就是空的，用户会以为「没有」）。用户说「没有啊」时先看他的截图/问清他看到什么，不要重复念同一步。

## 「不符合条件不给保存」= 给操作挂校验规则（单据合法性校验）

**校验规则挂在「操作」上，不在字段上**（基础资料与单据同理）：

1. `批量编辑字段属性` → 左侧点 **`表单属性`** → 右侧点 **`操作列表`**(Collection)。
2. 在操作列表里搜到目标操作（如 **`保存`** / `Save`）→ 选中 → 点右侧 **「修改」**。
3. 操作编辑窗口 → **「其他控制」**页签 → **「校验规则」** → **「新增」** → 选服务 **「单据合法性校验」**。
4. 填 **校验表达式** + **提示信息** + **「校验表达式为真时提示」**，确定后保存设计器、重开客户端验证。

**勾选语义**（最容易搞反）：勾上 = 表达式为真时报错阻止；不勾 = 表达式为假时报错阻止。惯用写法是「表达式写允许条件 + 不勾」。

例：客户简称必须 0 开头 —— 表达式 `LEFT(FShortName,1) = '0'`（等价 `FShortName like '0%'`）、提示「客户简称必须以 0 开头」、**不勾**「为真时提示」。

- 表达式用**字段标识**（客户简称 = `FShortName`），标识取值先按元数据 `<Key>` 或 `executeBillQuery` 核实，不要按界面标题推。`LEFT/RIGHT/MID/LEN/ISNULL` 与 `like` 均可用。
- **空值会落进「不满足」分支**：要允许留空就写成 `ISNULL(FShortName,'') = '' OR LEFT(FShortName,1) = '0'`。

**上线前必须先量化影响面**（回答这类需求时主动做，不要等用户问）：

- 校验挂在 `保存` 操作上 → **新增和修改都拦**；前端手工、WebAPI `Save`、本仓库批量脚本与第三方同步一律被拦（会打断已有的批量改名/同步作业）。先跑只读统计存量影响面，例：本账套客户（审核状态）1019 家，其中 875 家简称以 `0` 开头、**144 家不是**——规则一生效，这 144 家以后改任何字段保存都会被拦。客户简称另有外贸 `-W` 后缀批次的存量，属同一批受影响对象。
- **标准产品没有「只校验新增」的开关**：要精确只拦新增只能写插件（`BeforeSave` 里判断 `this.View.OpenParameter.Status == OperationStatus.ADDNEW`），这属二开范围；否则先清理存量再上规则。
- 回退方式：删掉该条校验规则即可；优先加在扩展里，并先在测试账套拿一条验证（填违规值报错、填合规值能存）。

## 如何确定用户截图里的某一列是哪个字段（界面列 ↔ 字段标识）

**不要相信 vision/OCR 读出的表头文字来定案**——同一张 K3 界面截图，vision 两次给出不同列名（把宽列中间的标题错位、漏读），据此下结论必错。可靠三步：

1. 按截图里的单号 `executeBillQuery` 取 `FID`，再 `viewBill` 打印**表头与分录的全部键**（`Object.keys`）与**每行的非空值**。
2. 用 `RapidOCR`（`python` 环境已装 `rapidocr_onnxruntime` + `cv2`）跑整图，输出每段文字 box 的左上坐标 → 表头行按 y 聚集，得到各列标题与 x 坐标。
3. 定位列区间：取表头行的主色，找与该色差 >25 的**单像素竖线**即列分隔线；把 OCR 出的值坐标与区间对齐。K3 宽列表头文字可能居中、数据值左对齐，**所以「值在哪一列」只看值的 x 落在哪个区间，不要用列头文字位置或列序推**。

硬判据：**物理列的取值与截图那一列逐行对得上**——把分录表整行取回来（`SELECT *` 后在 JS 里逐列扫值，不要一列一条查询），看哪个列的值等于截图里的值。**不要用 `View` 的键反推字段标识**：`View` 的键是元数据的 `<PropertyName>`，同一表单的表头与分录可以共用同一个 `PropertyName`（如 `Note`），到底是 `FNote` 还是 `FEntrynote` 只能读元数据 `<Key>` 定案。另外 `View` 的值可能落后于库（截图发生在修改前、或字段是下推携带值），**以物理列 + 元数据为准**；`executeBillQuery` 的 FieldKeys 用字段标识且带 `F` 前缀，与 `View` 的键两套不通用。

### 本账套销售出库单（`SAL_OUTSTOCK`）字段实况（2026-09-18 实测）
- 表头备注 `FNote`（物理列 `T_SAL_OUTSTOCK.FNOTE`）与分录备注 `FEntrynote`（`PropertyName=Note`、`EntityKey=FENTITY`、物理列 `T_SAL_OUTSTOCKENTRY.FNOTE`）**共用同一个 `PropertyName`**，所以 `View` 里两处都叫 `Note`：回复「哪个备注」必须指明是单据体那个（字段标识 `FEntrynote`），别改错。
- 分录（`SAL_OUTSTOCKENTRY`）实测键：`Seq/MaterialID/UnitID/MustQty/RealQty/StockID/StockLocID/Lot/Lot_Text/Note/SoorDerno/SrcBillNo/SOEntryId/MTO NO 等`，价格在 `Price/TaxPrice/Amount/AllAmount`，下推状态在 `RowARStatus/SumInvoicedQty/ARJoinQty`。
- 该单据**已扩展**：表头自定义 `F_UNW_PrintTimes_qtr`(打印次数)、`F_UNW_Qty_83g`、`F_KD_price`、`FGYDATE`、`FSALECHANNEL`、`LogisticsNos`；分录自定义 `F_UNW_Text_83g`、`F_UNW_Text_o54`、`F_UNW_Picture_tzk`。界面上的「快递单号/客户订单号」等列可能就是这些自定义字段（标题可自定义，不能按标识推标题）。

## 生产订单自定义字段发现（2026-10-10）

用户确认生产订单含自建字段。只读取 `FID='PRD_MO'` 的标准内核会漏项；须查询 `FBASEOBJECTID='PRD_MO'` 的扩展，再递归查扩展 FID 的派生对象，或按 `FINHERITPATH` 的完整标识边界匹配，避免混入 `PRD_MOChange`、`PRD_MORPT`。提取字段的 `Name/Key/EntityKey/PropertyName/FieldName`，不要只认 `F_UNW_` 前缀，也不要因无物理列排除基础资料属性字段。

本次只读元数据验证：扩展 `ce87fab9-bb1a-4a33-875f-dd13758c65ce` 有16项字段定义，二次扩展 `e06699e2-4cea-4d30-8b87-1d8c3be4f69d` 有19项。包括工序计划号 `F_gongxuhao`、待结案 `F_isend`、测试分选数 `F_cefx_number`、芯片批号 `F_ADKB_MOPARTNO`、计划回复交期 `F_ADKB_PlanResponseDate1`、计划备注 `F_ADKB_PlanMemo`；以上六项及部分 UNW 字段已通过真实 PRD_MO 列表查询验证。元数据存在不证明当前布局可见或字段由哪位人员创建；使用前重新查询，不把历史样例值当现值。

### 计划回复交期：字段更新与反写（2026-10-10 配置取证）

当前 PRD_MO 二次扩展中，`F_ADKB_PlanResponseDate1` 的 UpdateActions（ActionId 6）将当前编辑值同步至 `FPlanFinishDate` 和 `F_UNW_Date_ca9`，无前置条件；三个 Raise* 均为 DisableRaise。另有计划完工时间同步至 `F_UNW_Date_qtr`（本单发货日期）及 `F_UNW_Date_ca9` 的旧动作，但明确 `IsForbidden=True`，不能当作有效级联。

反写须查 `T_BF_WRITEBACKRULE.FKERNELXML` 与 `T_BF_WRITEBACKRULECUST`，不能用 `T_META_WRITEBACKFIELD` 无结果断言没有规则。实时规则 `014daa81-a65c-4be2-bacd-e42bd0ad4181`「生产订单反写销售订单-生产回复交期」：SourceFormId=SAL_SaleOrder、TargetFormId=PRD_MO（上下游术语，不等于写入方向），Save 触发，条件 `FSrcBillType == 'SAL_SaleOrder' And FPlanFinishDate <> FPlanStartDate`；Formula=`F_ADKB_PlanResponseDate1`，SourceCommitFieldKey=`F_UNW_Date_qtr`，Cover 覆盖，Fallback=ClearValue；客户配置 FFORBIDSTATUS=A。销售订单扩展确认该目标字段名称为「生产回复交期」。生产单自身同名 Key `F_UNW_Date_qtr` 是「发货日期」，跨表单不能混淆。

本次只读取配置，未编辑保存业务单据，未实测空值、条件失效回退及多张生产订单覆盖顺序。复用前重新取配置；接口 Save 是否执行客户端字段更新不可由配置存在直接推定。

## 科目（`BD_Account`）审核服务插件：新增 `5101.*` 自动同步至费用引入方案（2026-11-10 端到端实测）

- **背景与原因**：`CB_EXPENSEIMPSOLUTION`（费用引入方案）的「总账科目（`FACCOUNTID`）」为多选基础资料字段（`MulBaseDataField`，物理子表 `T_CB_EXPENSEIMPSLUACCT`，分录实体标识 `FEntity` / `EXPENSEIMPSLUENTRY`），存储具体科目的 `FACCTID` 清单而非编码前缀。在 `BD_Account` 新增 `5101.*`（制造费用）下级科目时，标准系统不会自动将其加入已审核的费用引入方案。
- **BOS IronPython 客户端预检与服务端执行三大坑（2026-11-10 实测验证）**：
  1. **客户端缺少服务端 DLL vs 服务端函数内禁止 `from ... import *`**：
     - 在 BOSIDE 客户端编写「服务插件（OperationServicePlugIn）」Python 脚本并点击「确定」时，客户端 IronPython 会在本地执行模块顶层语句做语法预检。客户端目录不含服务端专用的 `Kingdee.BOS.App.dll`、`Kingdee.BOS.ServiceHelper.dll`，若在顶层裸写 `clr.AddReference('Kingdee.BOS.App')` 会弹窗报错 `Could not add reference to assembly ...`。
     - **但绝不能将 `clr.AddReference` 与 `from ... import *` 放进 `def EndOperationTransaction(e):` 函数体内**！在函数体内执行 `from ... import *` 会导致服务端 IronPython 解释器在运行时抛出 `System.ArgumentOutOfRangeException: 索引超出范围。必须为非负值并小于集合大小。参数名: index`。
     - **可靠写法**：在模块顶层用 `try: ... except: pass` 包裹服务端专用程序集的加载与导入（`Kingdee.BOS.App`、`Kingdee.BOS.Contracts`、`Kingdee.BOS.ServiceHelper`）；同时注意 `DynamicObject` 所在的真实命名空间为 `from Kingdee.BOS.Orm.DataEntity import *`（而非 `Kingdee.BOS.DataEntity.DynamicObject`，否则在 `try` 块中抛 `ImportError` 会跳过后续的 `from Kingdee.BOS.ServiceHelper import *`）。
  2. **`from Kingdee.BOS import *` 覆盖泛型 `List` 的坑**：
     - `Kingdee.BOS` 命名空间下存在子命名空间 `Kingdee.BOS.List`。若先写 `from System.Collections.Generic import List` 再写 `from Kingdee.BOS import *`，`List` 会被覆盖为命名空间对象（`namespace#`），导致后续调用 `List[object]()` 报错 `Microsoft.Scripting.ArgumentTypeException: expected str, got type` / `got namespace#`。
     - **可靠写法**：`from System.Collections.Generic import List` **必须放在 `from Kingdee.BOS import *` 之后**。
  3. **`T_CB_EXPENSEIMPSLUENTRY.FEXPENSEITEMID` 外键与序列名注意事项**：
     - `T_CB_EXPENSEIMPSLUENTRY.FEXPENSEITEMID`（如 `150505` `CI001 制造费用`）关联的是费用项目表 `T_BD_EXPENSE`，而非成本项目表 `T_HS_COSTITEM`；在 SQL 中直接按 `s.FNUMBER = 'SCFYYRFA0002' AND e.FENTRYID = 100003` 定位目标分录最为稳妥。
     - `DBServiceHelper.GetSequenceInt32(this.Context, tableName, count)` 的第二个参数传入表名时系统会自动加上 `Z_` 前缀，因此对 `T_CB_EXPENSEIMPSLUACCT` 应传 `"CB_EXPENSEIMPSLUACCT"` 或 `"T_CB_EXPENSEIMPSLUACCT"`（传 `"Z_CB_EXPENSEIMPSLUACCT"` 会访问 `Z_Z_CB_EXPENSEIMPSLUACCT`）。
     - 通过 WebAPI `Save` 更新 `CB_EXPENSEIMPSOLUTION` 的单据体分录时，分录实体 Key 为 `FEntity`（主键字段 `FEntryID`），而非 `View` 返回的 `EXPENSEIMPSLUENTRY`。
- **已验证落库元数据（2026-11-10）**：
  - 扩展对象 `FID='a982ba3a-9d03-4d3d-bf23-024c20ff11ae'`（`FBASEOBJECTID='BD_Account'`，`FDEVTYPE=2`），在操作 `Audit`（`oid='ad221364-f04e-4b31-8a69-debd8f5066bc'`）的 `<ServicePlugins>` 下注册 Python 插件 `自动同步5101科目至费用引入方案`（`PlugInType=1`）。
  - 端到端实测：新建临时科目 `5101.98`（启用 `HSWD03_SYS` 部门维度）并调用 `Audit`，插件自动将 `SCFYYRFA0002`（`FIMPSLUID=154955`、`FENTRYID=100003`）反审核、追加 `5101.98`、保存、提交并重审恢复 `DocumentStatus='C'`；验证后已将临时科目从 `SCFYYRFA0002` 移除并删除测试科目，账套恢复 31 个科目的清洁基线。

## 销售订单明细备注跨单同步服务插件（`SAL_SaleOrder` → `PRD_MO` / `SFC_OperationPlanning`，2026-11-17 实测）

- **BOSIDE「插件配置信息」UI 操作坑**：在操作编辑 → 「其他控制」 → 「服务插件」弹出的「插件配置信息」表格中，选中已有标准插件行时，右侧 `注册Python脚本` 按钮保持灰显；必须**选中表格最底部的 `*` 空白新行**，`注册Python脚本` 才会高亮激活。粘贴保存后，BOSIDE 元数据 XML 中会过滤顶部 docstring 与部分行内 `#` 注释，不影响编译执行。
- **已审核下游直接保存可行性**：`SAL_SaleOrder`（扩展 `69908226-8196-4f5a-b1a5-5b135f6c1172`）的 `Save` 操作挂载 Python 服务插件（`PlugInType=1`，候选源码见 `scripts/tools/sync_so_note_to_mo_sfc.py`）后，已实测验证完整事务钩子与跨单写回路径：
  1. `OnPreparePropertys` 注册 `FBillNo`、`FDocumentStatus`、`FEntryNote`；`BeginOperationTransaction` 在保存写入提交前按线程 ID 读取 `T_SAL_ORDERENTRY.FNOTE` 旧值；`EndOperationTransaction` 仅对 `_norm(old) != _norm(new)` 的既有分录触发下游查询，未变更保存及未改备注的分录不会误触发下游写操作。
  2. **前置解锁生效后无需反审核下游**：在 BOSIDE 分别对 `PRD_MO`（扩展 `e06699e2`）与 `SFC_OperationPlanning`（扩展 `b6654973`）放开目标字段的状态锁定（`IsControl=False`，且库表 `T_SFC_OPERPLANNING.F_UNW_TEXT_QTR` 已扩至 `nvarchar(2000)`）后，插件在服务端调用 `MetaDataServiceHelper.Load` + `BusinessDataServiceHelper.LoadSingle` + `BusinessDataServiceHelper.Save` 可直接保存已审核（`C`）的 `PRD_MO`（实测覆盖业务状态 `4 开工` 与 `5 完工` 分录的 `F_UNW_Text_qtr1`）与已审核 `SFC_OperationPlanning`（`F_UNW_Text_qtr` 与多语言 `Description`），同步写入 `OperateResult` 提示。
  3. **多语言字段 `FDescription` 赋值要点**：`SFC_OperationPlanning` 的表头备注 `FDescription`（`PropertyName=Description`）为 `LocaleValue` 多语言对象，须读取 `lv = sfc_obj["Description"]`（为空时 `LocaleValue()`）后设置 `lv[2052] = new_raw`，不能直接赋字符串。
  4. **WebAPI 局部修改销售订单分录备注写法**：在 `DynamicFormService.Save` 传 `NeedUpDateFields: ["FEntryNote"]`、`IsDeleteEntry: false`、`Model: { FID, FSaleOrderEntry: [{ FEntryID, FEntryNote }] }`，实测在已审核（`C`）状态可仅修改指定分录备注且保留其余分录数量与内容不变。
- **未测覆盖范围**：本次在受控真实订单分录上验证了「无变更保存」「首次改字触发同步」「二次改字覆盖同步并还原」，未单独消耗正式流水号执行 `FID=0` 新建订单保存；代码逻辑已按 `eid > 0` 过滤新建行，仍建议后续关注新单建单场景的表现与潜在长备注超 255 字符边界（当前 `T_SAL_ORDERENTRY.FNOTE` 与 `T_SFC_OPERPLANNING_L.FDESCRIPTION` 均为 `nvarchar(255)`）。

## 自定义基础资料/单据 BOSIDE 运维与 WebAPI 协作要点（2026-11-20 实测）

1. **BOSIDE 与 WebAPI 同账号会话互斥（`403 NO01`）**：同账号经 `AuthService.ValidateUser` 登录 WebAPI 会踢出正在运行的 BOSIDE 会话；BOSIDE 打开期间自动化脚本须切换使用独立管理员账号（`K3_ADMIN_USERNAME`）。
2. **V9.0 BOSIDE 云账号交互登录限制**：`Kingdee.BOS.IDE.exe` V9.0 在入口强制禁用无界面 `NoUILogin` 并走 `frmCloudLogin`，且当服务端 `isAllowCloudIDE=False` 时无网页设计器，须由人工完成云账号交互登录，严禁绕过认证。
3. **受组织控制策略管理的自定义基础资料 WebAPI 保存前置**：启用基础资料组织控制并绑定权限对象后，未获该权限对象授权的非管理员调用 WebAPI `Save` 会报「使用组织/创建组织是必填项」；应以 `Administrator` 执行初始化写入，或先经 `SEC_FuncPermissionInfo` 赋权并重存 `SEC_User` 刷新缓存。
4. **BOSIDE 自定义对象标准收尾清单**：保存建表后必须执行 `编辑(E) → 权限控制设置 → 初始化权限对象 → 操作权限控制 → 自动匹配` 并再次保存；发布到主控台须同时勾选 `桌面端` 与 `浏览器`（`T_META_CONSOLEDETAIL.FSTATUS='1'` 且 `FHTMLSTATUS='1'`，否则 Web HTML5 端不显示）；最后全部签入。

## 下拉列表（`ComboField`）必填未设默认值却自动填第一项的引擎机制（2026-12-08 实测）

排查“下拉列表字段没有配置默认值，但新增单据时界面却默认填了第一项”时，**绝不能只查 `<DefValue>`、单据类型字段控制、用户参数或 SQL `DEFAULT` 就断言“没有默认值”**。

- **已验证引擎规则（`Kingdee.BOS.Core.dll`）**：
  - `ComboField` 元数据存在属性 **`MustInputDefNull`（`Int32`，默认值 `0`）**，对应 BOSIDE 字段属性 **「必录显示空白行」**（说明：“必录的前提下，可以设置下拉列表为空，强制手动选值”）。
  - 服务端 `AbstractDefaultValueCalculator.ApplyNomalMustInputFieldDefaultValue` 在单据初始化/新增行时，若下拉字段同时满足 **`<MustInput>1</MustInput>`（必录）**、**无 `<DefValue>`**、且 **`MustInputDefNull = 0`（XML 中未显式配置 `<MustInputDefNull>1</MustInputDefNull>`）**，引擎会自动读取绑定枚举中有效项按 `FSEQ` 排序的**第一项（`Items[0].Value.Trim()`）**并调用 `IDynamicFormModel.SetValue` 预填。
- **排查核对要点**：
  1. 读取 `T_META_OBJECTTYPE.FKERNELXML` 中该 `<ComboField>` 完整节点，同时检查 `<DefValue>`、`<MustInput>` 与 `<MustInputDefNull>` 三个节点；缺省 `<MustInputDefNull>` 等价于 `0`，与 `<MustInput>1</MustInput>` 组合即触发自动填首项。
  2. 同步查 `T_META_FORMENUMITEM` 的 `FSEQ` 顺序与 `FINVALID` 状态，确认排序第一的有效枚举项。
  3. 若需同时排查历史变更与非元数据来源，可一并查 `T_BAS_USERPARAMETER`、`T_BAS_FORMPARAMETER`、`T_BAS_BILLTYPEFLDCTL`、`T_BAS_IMPORTTEMPLATESETS` 及操作日志 `T_BAS_OPERATELOGBK`。
- **治理路径**：
  - 希望强制人工选择、不自动带第一项：在 BOSIDE 中勾选该下拉字段的 **「必录显示空白行」（`<MustInputDefNull>1</MustInputDefNull>`）**。
  - 希望按单据类型区分默认值（如某单据类型默认选第 2 项）：在单据类型字段控制（`T_BAS_BILLTYPEFLDCTL`）或 BOS 中为目标单据类型显式配置对应默认值。
- **V9.0.434.12+ 补丁保存旧扩展表单避坑（2026-12-08 实测）**：
  - 补丁在 `MetadataService.SaveForIDEV9` 中新增 `ValidatePyScriptSecurity`（内置 41 个禁止类型黑名单，防范 IronPython RCE/勒索风险），保存含既有 Python 插件的扩展表单时会全量复检。
  - 若旧 Python 插件引用了 `System.Threading.Thread`（如 `Thread.CurrentThread.ManagedThreadId`），会报 `Python 插件脚本中引用了被禁止的不安全类型，保存被拒绝`；可删除 `from System.Threading import Thread` 并改用 `Environment.CurrentManagedThreadId`（`Environment` 在 `from System import *` 中且不在黑名单内）通过校验。
