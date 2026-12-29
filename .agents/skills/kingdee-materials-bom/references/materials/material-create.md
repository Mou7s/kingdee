# 建料（BD_MATERIAL）参考

## 目录

- 稳定工具
- 老脚本为何坏了（勿再踩）
- Save 报文字段映射（已用 View 对照现役物料验证）
- 10103 晶粒组裸三极管芯片
- 本账套分类约定
- DynamicFormService.View 参数坑
- 实证记录
- 自制/代工成品：`create_material_idm.js` 通用用法
- 规格里的印字段从哪来
- 组模板案例备查（原 SKILL.md 正文，按主题归档）
- 建料组模板与客户专属口径（原 SKILL.md「建物料」正文归档，2026-09-18 迁移）
- 104 线材组（10401 金线 / 10402 合金线 / 10403 铜线 / 10404 金钯铜线 / 10405 铝线）
- 办公/会议类设备落组：`401 办公用品`（费用） vs `GB001 电脑手机`（资产）


## 稳定工具

### 408 采购费用类维修物料建料（2026-11-04）

根据同类现役物料 `N408000050`（下模型腔维修（2个位置） SOT23-27R）新建通用的 `N408000053`，名称 `下模型腔维修`，规格 `SOT23-27R`。
- **业务属性**：分组 `408`（采购费用），存货类别 `CHLB13_SYS`（维修费），ERP分类 `11`（费用类，`FIsPurchase=true, FIsInventory=false, FIsSale=false, FIsAsset=false, FIsProduce=false`），单位 `Pcs`，税率 `SL02_SYS`（13%专票），默认仓库 `CTK05`，批号管理启用。
- **子实体写入机制**：若初次 Save 带有 `NeedUpDateFields`，可能导致 `SubHeadEntity` 子实体（如 `FErpClsID`、`FIsInventory`、`FStockId`）未正确持久化而回落为外购（ERP1）及原材料类别；正确做法是获取 `MaterialBase[0].Id` 与 `MaterialStock[0].Id` 作为 `FEntryId`，不传 `NeedUpDateFields` 进行完整模型 Save，一并携带顶层 `FCategoryID: {FNumber: "CHLB13_SYS"}` 与子实体字段，即可一次性全量落库。
- **回查结果**：经 Submit、Audit 以及独立 View 和 ExecuteBillQuery 回查，物料状态为 C/A，除编码与名称外，所有基础、库存、销售、采购页签字段与模板 `N408000050` 100% 对齐。证据：`scripts/scratch/2026-11/create_n408000053.js`、`scripts/scratch/2026-11/verify_final.js`、`output/N408000053-verified.json`。


### 捷捷自制特定印字 SOD-123 稳压管（2026-11-03）

江苏捷捷微电采购合同（`JJ261103-01`）订购 `BZT52C16-M` 75K（SOD-123 编带 3K盘），合同要求印章见右图（订单备注 `WK.`），与现有常规无点丝印料号 `NAZ0030138`（`SOD-123/3K盘/无/WK`）区分，新建自制客户特定印字料号。
用户确认采用方案 B（名称带指定丝印、规格第四段注明指定丝印）：新建 `NAZ0030914` 名称 `TKBZT52C16-M（指定丝印）`，规格 `SOD-123/3K盘/无/指定丝印`。分组 `AZ003`，存货类别 `CHLB05_SYS`，ERP `2`（自制），单位 `K`，税率 `SL02_SYS`，默认仓/领料仓 `CTK10` + 仓位 `100033`，启用批号管理且规则 `PHBM004`，完工超短收率 500/5，计划策略 1。经实时基准模板 `NAZ0030913` 对齐比对、dry-run、Save、Submit、Audit 及独立 View 与 ExecuteBillQuery 回查，物料状态为 C/A，除编码/名称/规格外的全部业务与库存属性字段 100% 对齐。未创建成品 BOM。证据：`scripts/scratch/2026-11/create_bzt52c16_custom.js`、`output/bzt52c16-custom-NAZ0030914-verified.json`。编号与状态为当次记录，复用前重查。

### 截图建料的型号前缀与印字列（2026-10-22）

截图型号与历史同族名称前缀不一致时，历史惯例仅作为建议依据，不自动加前缀，也不因用户询问原因就认定用户已否定前缀；以用户最后明确确认的名称和包装执行。印字栏中的 `DC（居中）（D下面带点）` 是丝印和位置要求，不是物料分组；分组按实时同族资料核对。

本次用户最终确认自产、TK开头、3K盘：新建 `NAZ0030913 TKMMSZ4695`，规格 `SOD-123/3K盘/无/一条阴极线（居左） DC（居中）（D下面带点）`。实时模板 `NAZ0030253`，AZ003/ERP2/CHLB05_SYS/K/CTK10+100033，完整库存属性集合含批号影响成本 true；列表及 View 回查 C/A，所列模板字段与库存属性比对一致。未建成品 BOM。证据：用户截图及最终确认、`scripts/scratch/2026-10/create-mmsz4695.js`、`output/mmsz4695-created-20261022.json`；编号、状态及模板配置仅为当次验证，复用前重查。


### 成品库存属性的批号影响出库成本（2026-10-13）

建料后模板比对须包含 `MaterialInvPty`，不能只查批号管理开关。AKT3407 实证：`create_material_idm.js` 新建的 `NBM0060031` 批号管理已启用，但库存属性批号项 `IsAffectCost=false`；同组样板 `NBM0060030` 为 true，其余业务页签一致。此差异不能推广为全库默认设置，须实时对照所选模板。

本账套实时 `T_META_OBJECTTYPE.FKERNELXML`（BD_MATERIAL）确认库存属性实体键 `FEntityInvPty`，主键 `FEntryID`，影响出库成本字段 `FIsAffectCost`；View 集合为 `MaterialInvPty`，批号项 `InvPtyId.Number='04'`。仅在所选模板明确要求时，读取新料主档和批号分录内码、核对前值后反审核，最小 Save `{IsDeleteEntry:false,Model:{FMATERIALID,FEntityInvPty:[{FEntryID,FIsAffectCost:true}]}}`，保存后 View 确认字段生效，再提交审核并独立回查全部页签。不得按模板调整已有历史业务物料。

本次 `NBM0060031` 已补齐 true，恢复 C/未禁用；证据为 `scripts/scratch/2026-10/akt3407-cost-template.js` 的 dry-run、执行及实时 View。复用前重新查询状态、前值和模板，不照搬脚本固定对象。

2026-10-14 增量验证：此漏项也发生于 `create_wafer_material.js` 建出的客供晶圆与蓝膜片，不能只对成品检查。19N10/120N10 成品 `NBM0760214/215` 与 6FL2016N 蓝膜/晶圆 `N102012356/357` 均先实查所选模板批号属性为 true，再按上述最小字段流程补齐并恢复 C/A；所列模板字段比对无差异，不能据此声称所有未列字段完全一致。证据：`scripts/scratch/2026-10/finish-19n10-120n10-cost.js`、`output/19n10-120n10-cost-verified-20261014.json`。6FL2016N 对应19N10、芯片客供由本次用户确认；120N10 晶圆型号待确认，未建其晶圆对；蓝膜 BOM `N102012356_V1.0` 已验证父356→子357、1:1 K、0-lm、C/A。两款成品 BOM 虽已获授权，但材料/用量/工艺适配未确定，尚未建立；每盘数量未确认，成品规格仅保留 `PDFN5X6-8/白板`，不将模板5K盘写成已确认要求。状态与编号为当次证据，复用前重查。

2026-10-16 新建时一次写入验证：新增物料的 Save 模型可用 `FEntityInvPty`，按库存属性编码 `FInvPtyId.FNumber` 指定 `FIsEnable/FIsAffectPrice/FIsAffectPlan/FIsAffectCost`，不携带模板分录内码。AKG6N028GL 成品 `NBM0760216`、AK60SG4D2-C 蓝膜/晶圆 `N102012364/365` 已在首次 Save 写入批号项 `04` 的 `FIsAffectCost=true`，最终 View 验证三条均 true、C/A，无需事后反审核。这是本次建料参数，不授权改动历史同族；同族模板的批号规则和仓位仍按实时资料核对。证据：`scripts/scratch/2026-10/akg6n028gl-product.js`、`scripts/scratch/2026-10/akg6n028gl-wafer.js`、`output/akg6n028gl-source/final-*.json`。该产品资料仅写编带卷装；此前擅自在正式规格写入“（盘装数量待确认）”的处理已于2026-10-16被用户明确否定，不得作为建料方法复用。用户随后要求“删掉先”，按实时原值守卫删除该括号内容，保留编带卷装及其余规格；蓝膜 BOM `N102012364_V1.0` 已列表/View 双查父364→子365、1:1 K、0-lm、C/A。状态仅为当次结果。

2026-11-11 外购 `D` 段同步补齐：实测 `DS030`（外购肖特基 `SMC`）组内 `NDS0300001`~`NDS0300028` 共 28 条有效标准样板均为 `BatchRule=PHBM004` 且库存属性批号项 `04` 的 `IsAffectCost=true`，而此前 `scripts/tools/create_external_material.js` 未传 `FEntityInvPty` 会导致新建外购料落成 `IsAffectCost=false`。已更新 `create_external_material.js` 在首次 Save 默认一并写入 `FEntityInvPty`（`01 仓库`、`02 仓位`[随 `--bin` 启用]、`04 批号` 启用且 `FIsAffectCost=true`，如需模板例外可传 `--no-batch-affect-cost`），并在 View 回查打印批号影响成本状态。本次经用户确认新建 `NDS0300030`（名称 `SS34`，规格 `SMC`，分组 `DS030`），与样板 `NDS0300028` 执行 `material_template_diff.js` 逐项及库存属性比对 0 差异（状态 `C/A`，内码 `951364`）。证据：`output/nds0300030-ss34-smc-verified-20261111.json`。

### 自制成品建对应外购料号的规格简化与跨组占号核对（2026-11-16 用户明确口径）

- **规格写法口径**：基于现役自制/代工成品（截图通常带 `封装/盘装/档位/丝印` 四段式长规格）另建对应外购料号时，外购料号规格默认**只写封装**（如 `PDFN3X3`、`TO-252`），不照抄自产编带盘装与周期码/无卤点后缀（仅在用户明确要求以丝印区分时保留）。
- **全库统计验证（2026-11-16 快照）**：实查 `DM*` 有效物料 203 条中 162 条（79.8%）仅写封装（2026 年以来 66 条中 48 条/72.7%）；2026-08 以来全 `D*` 外协成品 107 条中 94 条（87.9%）仅写封装。即使个别分组内既有旧料（如 `DM072` 的 `NDM0720001`/`NDM0720002`）历史写了四段式，新建对应外购料仍优先提议仅写封装并由用户确认；若全库已存在同系列去前缀外购料（如名称 `50P02D33` 的 `NDM0720002`），须在建料前查明差异及历史使用并交用户决定是否另建。
- **分组与跨组占号提醒**：`DM`（外协 MOSFET）下无 `DM075`，PDFN3X3-8L 对应现有分组 `DM072`（`DFN3*3-8L`）；且 `NDM0720003` 已被占用在 `DM013`（`CTKD20N20`），取号必须同时按 `FNumber like 'NDM072%'` 排序查重，不能仅凭 `DM072` 组内最大号顺延。
- **本次实证落库**：按用户确认使用 `create_external_material.js` 新建 `NDM0720004`（`CTK50P02D33` / `PDFN3X3` / `DM072`，对应自制 `NAM0750003`，内码 `951520`）。经 `ExecuteBillQuery` 列表与 `View` 独立回查，状态 `C/A`、`ERP 1`、`CHLB09_SYS`、`K`、`CTK13/100042`、`PHBM004`、批号影响成本 `true`，与同组样板 `NDM0720002` 逐项比对 0 差异、与 `NDM0130026` 仅分组不同。证据：`output/ndm0720004-ctk50p02d33-verified-20261116.json`。

2026-11-12 自制/代工成品工具同步补齐：`scripts/tools/create_material_idm.js` 此前同样未传 `FEntityInvPty`，会导致新建成品库存属性批号项 `04` 的 `IsAffectCost` 落成 `false`（偏离 `BM007` 等现役样板的 `true`）。已更新 `create_material_idm.js` 在首次 Save 默认写入 `FEntityInvPty`（`01 仓库`、`02 仓位`[随 `place > 0` 启用]、`04 批号` 启用且 `FIsAffectCost=true`，例外可传 `--no-batch-affect-cost`）、`SubHeadEntity5.FIsMainPrd=true` 及空仓位省略守卫。新建 `NBM0070073`（`TPM60V4PS3L 单芯`，`SOT23-3L/3K盘/无/KM`，生产车间 `BM000005`）与同组样板 `NBM0070072` 执行 `material_template_diff.js` 比对 0 差异（状态 `C/A`，内码 `951426`）。证据：`output/nbm0070073-tpm60v4ps3l-verified-20261112.json`。

### TPM20P7S3L-23M / TPE50AB4WT 截图与图纸核对（2026-10-31）

- 用户两张订单截图：BOM版本分别TPM20P7S3L-23M、TPE50AB4WT，包装均3,000；丝印分别20P7C、50B。PDF装配图确认第一款单芯，xls的D2=2及双Die打线图确认第二款双芯。不能将xls的“单芯划”误判为成品单芯；该字段说明划片方式。截图明确丝印优先于封装图内通用旧标记（xls图片另有B）。
- PDF明确晶圆JY-MR20P23R-1207，文字Die Size 986×686um（With 60um SL），本次用0.986*0.686（含划片道60um）；局部Die示意尺寸不是该明确含划片道尺寸的替代值。
- W33E4J存在0.3*0.3与0.6*0.3两组，按本次xls C4=300μm x 300μm、两颗单Die图及单芯划要求，复用N102010139/140（0.3*0.3）及已核对0-lm、1:1 K、C/A的N102010139_V1.1，不因为截图“2片、89.5K/PCS”就选连划0.6*0.3或改历史尺寸。xls另列划片道50um但没有说明尺寸是否包含，本次未擅改现有规格或补划片道备注。
- 已新建NBM0070072 TPM20P7S3L-23M 单芯（SOT23-3L/3K盘/无/20P7C）、NBE0050039 TPE50AB4WT 双芯（SOD523/3K盘/无/50B）；N102012404/405为JY-MR20P23R-1207-L/裸名，10201组，同族模板N102012340/341。新增蓝膜BOM404→405、1:1 K、0-lm。六条物料（含复用两条）与两张相关蓝膜BOM在本次核对均C/A，复用前重查。
- 新建成品实时模板NBM0070005与NBE0050038的默认仓/领料仓分别CTK11+100048、CTK11+100047，批号规则PHBM004，完整库存属性及所列业务字段比对通过；不能推广为所有型号默认值。
- 来源：用户PDF、xls及两张订单截图；脚本scripts/scratch/2026-10/create-tpm-tpe-20261031.js；output/tpm-tpe-source/保留转读xlsx、图片、模板与新料回查。未创建成品BOM。

### 晶圆与蓝膜成对建料的完成条件（2026-10-13 用户修正）

建料形成晶圆片与对应蓝膜片完整对时（含补齐缺少的一半），必须一并检查、复用或新建蓝膜 BOM，无需另行询问。蓝膜为父项、对应晶圆为子项，1:1 K，新建分组 `0-lm`；按父项查询任意分组查重，已有正确且已审核、未禁用 BOM 时不重复建。具体预检、保存审核及列表/View 回查见 `assembly-spec-to-material.md`「蓝膜 BOM」与 `lm-bom-parent-requirements.md`。只有物料保存审核成功而 BOM 未完成时，不得报告整项完成。成品 BOM 仍须用户单独要求。依据：2026-10-13 用户明确要求「如果建了晶圆和蓝膜，就去建蓝膜 BOM」，替代此前需另行要求蓝膜 BOM 的规定。

### 客户订单截图同时有产品编号与 BOM 版本（2026-10-09 用户纠正）

本类截图建成品时，型号取「BOM版本」列的完整文字，不取「产品编号」列；截图换行须拼回完整型号。2026-10-21起新建NB名称还必须按已确认芯数加单芯/双芯，详见material-scope-invariants.md；本节2026-10-09“不自行追加单芯”的历史约定已被该后续要求取代，不得用于省略新建名称芯数。丝印独立用于规格第四段，不能用成品名称替代丝印。此口径适用于本类资料，不覆盖用户另行明确指定名称的请求。

本次核验：`NBM0090078` 名称由 `D44A-SOT23-6` 改为 `TPM20V9NS6`；`NBM0130252` 由 `30P10-TO252` 改为 `TPM30P10K3`；`NBM0130253` 由 `60N04B-BLANK` 改为 `TPM4060NK3`。仅改名称，经反审核、最小 Save、提交、审核和列表/View 双查，三条均为 C，规格和各业务页签逐项比对未变。丝印分别保留 D44A、用户确认的 U30P10、白板。PDF 标题与截图 BOM 版本不一致时，记录差异；本次名称以用户明确指定的截图列为准。

用户随后明确要求蓝膜 BOM：先按父项查任意分组，已有且父子项/1:1/K/审核状态正确就复用，不重复建。本次三张 `N102012340_V1.0`、`N102012342_V1.0`、`N102012344_V1.0` 已存在且回查正确。证据为本次三张订单截图、用户纠正及 `scripts/scratch/2026-10/rename_tpm_finished.js`、`verify_tpm_boms.js` 的实时输出；上述状态仅为当次记录，复用前重新查询。

`scripts/tools/create_material.js`（2026-08-22 新建，替代 `scripts/bun_test/create_material.js` / `create_duxin.js`）。

```bash
cd <REPO_ROOT>
# dry-run 预览（默认，不写库）
bun scripts/tools/create_material.js -- --number N401000288 --name "品牌BC168/300s 标签打印机" --spec "300dpi 热转印标签打印机"
# 真实写入
bun scripts/tools/create_material.js -- ... --apply
```

参数：`--number`（必填）`--name`（必填）`--spec` `--group`（默认 401）`--unit`（默认 Pcs）`--category`（默认 CHLB08_SYS 办公材料）`--tax`（默认 SL02_SYS 13%）`--erp`（默认 1 外购；资产类用 10）。流程：重码预检 → Save → Submit → Audit → 回查。

**已验证注意：** `FCategoryID` 是物料主表字段，必须放在 Save 的 `Model` 顶层；若错误放入 `FMaterialBase`，接口可能返回保存成功并审核成功，但实际类别会落到默认值（例如 `CHLB01_SYS 原材料`）。每次建料后必须用 `DynamicFormService.View` 独立核对 `MaterialBase[].CategoryID`，不能只看脚本的成功输出。

**新建类别字段的更新清单：** 实测新建请求即使把 `FCategoryID:{FNumber:"..."}` 放在 `Model` 顶层，`NeedUpDateFields:[]` 仍可能保存成功却采用分组默认类别。新建时把 `FCategoryID` 明确列入 `NeedUpDateFields`，保存后先用 `View` 核对 `MaterialBase[0].CategoryID.Number`；若类别不符，在提交/审核前用 `Model:{FMATERIALID,FCategoryID:{FNumber:"..."}}` 与 `NeedUpDateFields:["FCategoryID"]` 修正并再次回查。类别核对通过后再提交、审核。

**根字段与子实体分步保存（2026-09-24 BQ013 成品实证）：** 若新建 Save 的 `NeedUpDateFields` 非空，不能只列 `FCategoryID`；本次只列类别时 `FMaterialGroup.Number` 未进入校验模型，触发分组条件表达式错误。首轮至少显式列出 `FNumber/FName/FSpecification/FMaterialGroup/FBaseUnitId/FCategoryID`。首轮返回成功也不代表库存、生产等子实体字段已落值：按 `View` 读取各分录的 `Id`，用 `SubHeadEntity`…`SubHeadEntity5` 分别携带对应 `FEntryId` 补齐字段；本次未在这类补齐请求中设置 `NeedUpDateFields`。补齐子实体后，再单独用 `NeedUpDateFields:["FCategoryID"]` 保存主表类别，因为子实体补齐会使类别回到分组默认值。最终先 `View` 对照所有页签，类别及属性通过后再 Submit→Audit，最后用 `View` 与 `ExecuteBillQuery` 双查状态和关键字段。不要把本次现象推定为接口保证；以逐字段回查为准。

**主档 ID 与页签分录 ID 不能混用（2026-09-29 N406000403 实证）：** `View` 顶层 `d.Id` 是物料主档 ID，保存页签时 `Model.FMATERIALID` 必须传它；`MaterialBase[0].Id`、`MaterialStock[0].Id` 等是各页签的分录 ID，分别传给对应 `SubHeadEntity*.FEntryId`。本次将分录 ID `134093` 误传为 `FMATERIALID`，接口报物料主档不存在；改用顶层主档 ID `907692` 后页签保存及后续审核通过。

**局部 `Save` 改子实体与库存属性坑（2026-12-12~14 实证）：**
- 局部更新销售/生产等页签字段（如 `SubHeadEntity2.FIsReturn`、`SubHeadEntity5.FPickBinId`）时，`NeedUpDateFields` **必须同时包含子实体键名**（如 `["SubHeadEntity2","FIsReturn","SubHeadEntity5","FPickStockId","FPickBinId"]`），仅列叶子字段会返回成功但静默不生效；且 `FStockPlaceId` / `FPickBinId` 须传整数仓位内码。
- 修改库存属性 `FEntityInvPty`（如将批号 `04` 的 `FIsAffectCost` 改为 `true`）时，须传 `IsDeleteEntry: "false"`、在 `NeedUpDateFields` 中包含 `"FEntityInvPty"` 并传入完整 5 行库存属性集合，否则可能报 `序列不包含任何元素`。
- **`B` 系 OEM 成品用 `create_material_idm.js` 防偏离**：该脚本默认 `CTK10 / 100034 / short=5`（面向 `A` 系自制）；建 `B` 系（如 `BM013`）须显式对齐 `CTK11 / 100051 / --short 10`，建后必跑 `material_template_diff.js` 校验 0 差异。
- **`11101` 吸嘴/瓷嘴（GR 系列）模板口径**：`FErpClsID=1`（外购）、`FCategoryID=CHLB02_SYS`、`Pcs`、`SL02_SYS`、`CTK01` + 默认仓位/领料仓位 `100006`、启用批号 `PHBM004` 且批号影响成本 `true`、`FIsSale=false`、`FIsReturn=true`、`FPlanningStrategy=2`（复用前仍以同组最新物料实时 `View` 核对为准）。

**单位注意：** 账套中的 `ge（个）` 可能是辅助单位，不能同时作为基本、库存、采购和销售单位；零星件通常使用现有同类的 `Pcs` 作为系统基本单位，并在业务说明中标注按“个”计量。不要把用户口语单位直接当作内部编码，先用 View 对照同类物料。


### 编带反编加工料号：编码段与物料分组分开核对（2026-10-12 用户纠正）

用户说“NC 分组”时，先实时查询物料分组与现役编码；本次实际分组为 C（编带加工），常见编码为 NCE003（SOD-123）、NCE004（SOD-323）、NCE006（SOT-23）、NCE013（TO-252）。同组亦有 NC000000xx，不能只因该段近期新增就默认顺延，必须将 NCE 按封装分段的现役规则一并展示；新封装编码段无现役样板时，结合其他产品组验证封装段并交用户确认，不把推断当既定规则。

本次 NC00000010/11 已建为 PDFN5X6 加工前/后，用户指出应考虑 NCE 编码。实时查询 AM076/BM076 支持 PDFN5X6 封装段 076，NCE076 段当次为空；NCE0760001/2 仅为建议更正值，尚未获确认或执行更名。后续须重新查当前编码、状态与目标占用。证据：本次用户纠正、WebAPI C 组全量查询，以及 scripts/scratch/2026-10/create_nc_pdfn5x6.js、finish_nc_pdfn5x6.js。

### 反编加工前后名称与 BOM 方向核对（2026-10-13）

解释加工方向时，以生产订单产品编码、BOM 父项及子项编码交叉核对，不能只看名称或 BOM 编号。BOM 父项代表产出，子项代表耗用；BOM 名称中的“加工后”不表示领加工后物料。

当日 WebAPI 列表及 View 验证：PDFN5X6 的 NC00000011_V1.0 为父项 NC00000011（加工后）、子项 NC00000010（加工前），1:1；LL-34 的 NC00000005_V1.0 为父项 05（加工后）、子项 04（加工前），1:1。LL-41 的 NC00000007_V1.0 为父项 07、子项 06，1:1，但两个物料名称均标“加工前”；生产订单 FG260108001 的产品为 07，BOM 为 NC00000007_V1.0。这是名称与结构角色不一致的已验证事实，07 应为加工后属于待实物流向确认的推断，不能直接改名。此次未核对生产领料及入库实际流水；复用前重新查询，用户确认具体对象与目标后才可修正。

同日后续实时复查：NC00000007 名称已变为“反编加工LL-41 (加工后）”，说明前述双加工前名称是较早快照，不能继续当当前事实。销售 XSDD036410 与生产 MO261009007 均使用 07，生产选 07_V1.0。PDFN5 销售 XSDD036525 与生产 MO261012028 均使用 10（加工前），生产 BOM 为空，数量 5 K；若交付目标为反编加工后的产品，销售和生产产品应对应 11，不能仅补选 11 的 BOM。未验证该订单领料、汇报、入库、发货链，未执行业务修改。

2026-10-13 入库链补证：WebAPI 查询 NC00000006/07/10/11 的生产入库，返回31行，全部为07（LL-41加工后）；最近 SCRK261010050 / MO260929018，24.165 K，CTK11 OEM成品仓，批号1，View确认来源工序汇报 GXHB560462。PDFN5X6 新工单 MO261013027 的产品为11，5 K，BOM NC00000011_V1.1，默认CTK11/100112（PDFN5X6成品仓），当时未入库。工单关联文件 TK-IDM-1392 / CAM021N06NM-HHWA1，备注“反编加工 参考客供样品 印字排版对应字母改成：SEM/60GN180H/2638”。回答标签问题须区分内部入库标识、客户包装标签与器件印字；上述备注只证明印字要求，不证明包装标签型号或打印模板。未查到客户标签样板时不得将文件名称、印字或通用加工料名擅自认定为客户标签型号。证据脚本 scripts/scratch/2026-10/probe_reverse_instock.js；复用须实时重查。

## 老脚本为何坏了（勿再踩）

`scripts/bun_test/create_material.js`、`create_duxin.js` 第 1 行 `import ... from './k3cloud.js'` 指向同目录文件——不存在（客户端在仓库根），一跑就 `Cannot find module`。且写死编码/无 dry-run/无预检。**历史脚本只能参考报文结构，不能直接跑。**

## Save 报文字段映射（已用 View 对照现役物料验证）

| 报文键 | 含义 | 本账套取值 |
|---|---|---|
| `FCreateOrgId`/`FUseOrgId` | 创建/使用组织 | `{FNumber:"100"}` |
| `FNumber` | 编码 | 见下方编码段 |
| `FName` / `FSpecification` | 名称/规格 | 规格可为空格 `" "` |
| `FBaseUnitId` | 基本单位 | `{FNumber:"Pcs"}` 等 |
| `FMaterialGroup` | 物料分组 | `{FNumber:"401"}` |
| `SubHeadEntity.FErpClsID` | ERP分类/物料属性 | `1`=外购，`10`=资产；使用标准 SubHeadEntity 保存 |
| `FCategoryID` | 存货类别（物料主表字段） | 如 `CHLB08_SYS`；必须放在 Model 顶层 |
| `SubHeadEntity.FTaxRateId` | 税率 | `SL02_SYS`=13%专票 |
| `SubHeadEntity1.FStoreUnitID` | 库存单位 | 同基本单位 |
| `SubHeadEntity1.FIsBatchManage` | 批号管理 | `N101/N102` 与外购 N 前缀（NDM/NDA/NDS/NDZ/NDE…）一律 `true`，漏传会建出 `false` |
| `SubHeadEntity1.FStockId` + `.FStockPlaceId` | 默认仓库/仓位 | 仓位传**数值 ID**（如 CTK13→100042）；启用仓位仓只传仓库会静默留空默认仓位 |
| `SubHeadEntity3.*` | 采购单位/价格单位 | 同基本单位 |
| `SubHeadEntity5.*` | 生产/BOM 单位、默认生产车间、领料仓 | `FBOMUnitId` 同基本单位；成品 `FWorkShopId:{FNumber: /\bLL-/i.test(spec) ? "BM000015" : "BM000005"}`（玻封部/塑封部；按词边界/前缀匹配 `LL-`，严禁用 `includes("LL-")` 以防误伤 `TOLL-8L` 等塑封规格）；`FPickStockId:{FNumber:...}` + `FPickBinId:<数值ID>` |

### 新建带仓位仓库的专用报文（已验证，无需 FEntryId）

通用 `create_material.js` 传不了仓位。目标仓启用仓位（如 CTK13）时用专用脚本 Save，新建报文直接写数值 ID，**不需要 `FEntryId`**（修改已有物料才需要，写法见 `scripts/cases/restore_material_stock.js`）：

```js
SubHeadEntity1: { FStoreUnitID:{FNumber:"K"}, FIsBatchManage:true,
                  FStockId:{FNumber:"CTK13"}, FStockPlaceId:100042 },
SubHeadEntity5: { FBOMUnitId:{FNumber:"K"},
                  FPickStockId:{FNumber:"CTK13"}, FPickBinId:100042 },
```

回查两项都应为该数值：`MaterialStock[0].StockPlaceId_Id`、`MaterialProduce[0].PickBinId_Id`。

**空仓位须省略字段（2026-10-13 实证）**：模板 View 的仓位 ID 为 0 表示未设仓位，新建 Save 应省略 `FStockPlaceId`、`FPickBinId`，不要显式传 0。本次按 `N409000086` 黄色地板胶模板建 `N409000107 地板胶 / 黄黑`，显式传 `FStockPlaceId:0` 被字段解析拒绝（`BD_FLEXVALUESDETAIL` 中 ID=0 不存在）；再次实时查重后省略两项，保存、提交、审核成功，列表及 View 确认 C/A、CTK06、仓位仍为 0。适用模板及目标状态复用前须重查；证据见 `scripts/scratch/2026-10/create_yellow_black_floor_tape.js` 与当次接口返回。

**车间 5S 定位胶带等批量建档（2026-10-17 实证）**：测试分选联络单 12 项车间定位胶带/斑马胶带/纳米胶落入 `409 杂项/厂务` 组，模板全同 `N409000107`（`CHLB08_SYS / ERP1 外购 / Pcs / 购是·存是·销否·产否 / 批号否 / CTK06 费用仓且省略空仓位 / 计划1 / SL02_SYS`）。编码从 `N409000108` 至 `N409000119` 连续分配；同名「定位胶带」依不同颜色尺寸规格独立建档。首次 Save 模型完整传入并包含 `FCategoryID:{FNumber:"CHLB08_SYS"}`，若类别被分组默认覆盖则补传类别更新，Submit→Audit 均一次成功。独立 ExecuteBillQuery 及 View 逐条核对 12 条均为 C/A。证据：`scripts/scratch/2026-10/create_5s_tapes.js`、`output/tape-materials-20261017/verified_materials.json`。


### 存否类（维修/费用）不能用通用脚本

通用 `create_material.js` 把 `SubHeadEntity.FIsInventory` 硬编码为 `true` 且无开关，维修/费用类模板（购是**存否**销否产否，如 303/40799/408）用它建会静默建成存是。必须用专用报文显式写 `SubHeadEntity:{FIsInventory:false, FIsSale:false, FIsProduce:false, FIsPurchase:true}`，其余照同组姐妹料逐字段抄（`FIsBatchManage` 按姐妹料实测值，不按分组惯例推断——408 姐妹料为 `true` 而 303 与 40799 样板为 `false`；408 默认仓 `CTK05`，40799 默认仓 `CTK06`），`FCategoryID` 照旧放 Model 顶层，保存后独立 View 核对 `IsInventory=false`。

**模具维修双分组口径与实证（2026-10-16）**：模具相关维修在账套中存在两套分组：`40799 维修费用`（早期与大件维修多用，如 `N407990001` 下模型腔条、`N407990033` 传送桥维修）与 `408 采购费用`（近期模具维修多用，如 `N408000050` 下模型腔维修）。建料前向用户确认落组；2026-10-16 用户确认 27R 模具维修采用 `40799`。新建 `N407990034 27R上模上端头档条维修`（规格 `524-MC-011`）与 `N407990035 27R下模下端头档条维修`（规格 `524-MC-012`），下模名称经用户确认去除输入中的偶发空格与上模对称；两料均为 `40799 / CHLB13_SYS / ERP11 / Pcs / 购是·存否·销否·产否 / 批号否 / CTK06 / 计划1 / SL02_SYS`，Save 必须省略空仓位 `FStockPlaceId` 与 `FPickBinId`（显式写 0 会被 `FLEXVALUESDETAIL` 拦截）。审核后独立 View 与 BillQuery 双查全一致且同组 diff 完全对齐。证据：`scripts/scratch/2026-10/create_dangtiao_repair.js`、`output/mould-repair-20261016/verified.json`。

## 10103 晶粒组裸三极管芯片

封装规格书标题、正文明确给出芯片型号与 Die Size，用户要求建立这些芯片时，建裸晶粒物料到 `10103 晶粒`。规格书中的「推荐封装形式/推荐成品型号」只是芯片用途信息，不能据此另建封装成品或 BOM。

**同一份管芯规格书也可能按成品型号建 `10104 自采塑封` 成对（含蓝膜 BOM），且两种形态可并存**（2026-10-16 AF3CG062A1N 用户选 10104）：本节的 10103 口径只在用户确认为玻封用晶粒时适用；资料本身不能判定形态，拿不准就问用户，按 `10104-chip-die-spec-lookup.md` §6 走 10104。

按当前账套同组模板（`N101030363`、`N101030464`）建档：`CHLB01_SYS / ERP1 / K / 购是·存是·销否·产否·委外否 / 批号是 + PHBM004 / 默认仓与领料仓 CTK02 + 仓位 100008 / 超收短收 0/0 / 计划策略 1 + EOQ 1 / WLDSFL01_SYS + SL02_SYS`。名称采用芯片类型与完整型号；Die Size 从 μm 换算为 mm，文件明确写出划片道宽度时，规格加 `（含划片道{宽度}um）`。

编码按 `FMaterialGroup.FNumber='10103'`、`FNumber like 'N10103%'` 并以 `OrderString:'FNumber DESC'` 取最大值后顺延；候选号仍需精确查重。首次 Save 需提交完整物料模型且不带非空 `NeedUpDateFields`：带该清单时，库存分录的 `FIsBatchManage=true` 在本次实测未进入服务端校验，`N101031005` 被「N101 原材料必须启用批号管理」拦截，回查没有留下记录。移除清单、重新预检后，同一模型通过保存；保存后立即用 View 核对批号开关、类别及各页签字段，再 Submit→Audit，并用 View + ExecuteBillQuery 双查。若类别不符，按上文类别修正步骤在审核前修正。

2026-09-28 实测落库：

| 料号 | 名称 | 规格 |
|---|---|---|
| `N101031005` | 三极管芯片AF3DG046A1N | `0.46*0.46（含划片道46um）` |
| `N101031006` | 三极管芯片AF3DM110A4G | `1.10*1.10（含划片道50um）` |
| `N101031007` | 开关三极管芯片AF3DG046B1N | `0.46*0.46（含划片道46um）` |
| `N101031008` | 三极管芯片AF3DG062A1N | `0.62*0.62（含划片道46um）` |

## 本账套分类约定

**CTKL 系 TOLL-8L 外购（2026-10-09 实证）**：用户明确外购时，现役同族 `NDY1010016 CTKL046N10N` 在 DY101，不按 CTK 前缀推自制 AM 或代工 BM077。本次 `NDY1010018 CTK420N10TOL`、`NDY1010019 CTKL015N11N` 按同族建，规格 TOLL-8L；模板 CHLB09_SYS/ERP1/K/购存销是产否、PHBM004、默认与领料仓 CTK13/100042、超短收0/0。名称以用户明确输入为准，本次首款 PDF 标题 CTKT420N10TOL 与用户名称不同，已说明并采用 CTK420N10TOL。复用前重新查同族及编号水位；证据见 `scripts/scratch/2026-10/preflight_ctk_toll.js`、`verify_ctk_toll.js`，使用现有 create_external_material.js 默认预览及显式 --apply。

- **编码段**：`N + 分组 + 流水号`；办公用品组最新编码用 `FilterString: "FNumber like 'N401000%'"` 按 `FNumber DESC` 取最大值 +1（注意 `N401010xxx` 是另一子段，别混）。老物料无 N 前缀（如 `401000027`），新料一律带 N。
- **打印机/办公设备**：分组 `401 办公用品`，存货类别 `CHLB08_SYS 办公材料`，外购，Pcs。命名风格「品牌+型号 + 类型」，如「爱普生LQ-735KII 针式打印机」「HP 打印机」。
- 存货类别速查：`CHLB01_SYS` 原材料 / `02` 辅料 / `03` 自制半成品 / `04` 委外半成品 / `05` 产成品 / `07` 资产 / `08` 办公材料 / `09` 库存商品 / `10` 设备配件 / `11` 制造费用-气体 / `12` 制造费用-机物料消耗 / `13` 维修费 / `14` 劳保用品 / `15` 福利费 / `16` 低值易耗品 / `17` 玻封电镀费 / `18` 废料（`06` 服务已禁用）。新建物料时「物料属性 (`FErpClsID`) + 存货类别 (`FCategoryID`)」与三类采购订单（标准/费用/资产）的对应规范见 [物料分类核对参考](material-classification.md#物料属性与存货类别采购订单类型的对应规范2026-11-09)。

## DynamicFormService.View 参数坑

- 正确格式是**顶层 `formid`** + `data:{Number}` 或 `data:{Id}`：
  ```js
  await c.post("DynamicFormService.View", { formid: "BD_MATERIAL", data: { Number: "N401000263" } });
  ```
  把 `FormId` 写进 `data` 里会报「表单标识为空」。
- 返回结构在 `Result.Result`，字段名不带 F 前缀（`Number`/`Name`/`MaterialBase[]`/`MaterialStock[]`…）；引用字段同时给 `_Id` 和完整对象。建料前想抄某颗料的配置，用 View 拉它最准。
- `MaterialBase[0]` 可读 `BaseUnitId.Number`；布尔标志批量核对用 `executeBillQuery` 的 `FIsPurchase/FIsInventory/FIsSale/FIsProduce/FIsBatchManage` 更直接。**`MaterialProduce[0]` 的存在只说明配了生产领料仓/仓位，不代表 `FIsProduce=true`**（DI071 全组 `FIsProduce=false` 且每条都有该行）。
- `View` 引用对象的编码键并不统一：2026-09-29 实测 `MaterialBase[0].TaxType` 使用 `FNumber`，而 `CategoryID`、`BaseUnitId`、`TaxRateId` 使用 `Number`。快照比较器应同时识别 `Number` 与 `FNumber`，避免把正确的税种值误判为字段缺失。

## 实证记录

- 2026-08-22：dry-run 实测通过（N401000288 品牌BC168/300s 标签打印机）；老流程曾于 2026-06-13 成功建成 N405010036 镀锌铁皮（已审核 C），证明 Save→Submit→Audit 链路有效。

## 自制/代工成品：`create_material_idm.js` 通用用法

默认模板是 AD004（SOD-323 开关管），但参数可覆盖，能建任意自制成品组（ERP2 + CHLB05_SYS + 购否·存是·销是·产是 + 批号是 + 双仓位 + 完工超短收率一次写全）：

```bash
bun scripts/tools/create_material_idm.js --number NAS0050041 --name "TK1SS388" \
  --spec "SOD-523/8K盘/无/S3" --group AS005 --stock CTK10 --place 100035 \
  --unit K --category CHLB05_SYS --erp 2 --allow-same-name    # 加 --apply 才写库
```

已验证模板（除分组与仓/仓位外其余全同）：

| 组 | 业务 | 模板 |
|---|---|---|
| `AS005` SOD-523 自制成品 | 二极管/开关管 | `CHLB05_SYS / ERP2 / K / 购否·存是·销是·产是 / 批号是 PHBM004 / 默认仓 CTK10+仓位 100035 / 领料仓同仓同仓位 / 超收500·短收5 / 计划策略1 / 主产品是` |
| `AI008` SOT23-5L 自制IC成品 | IC 电源/充电管理等 | 同上（2026-11-11 通过 `GroupSave` 在 `AI` 下新建 `AI008 SOT23-5L`），仓/仓位 `CTK10 + 100036`（`SOT-23成品仓`），生产车间 `BM000005`（塑封部），库存属性批号项 `04` 的 `FIsAffectCost=true` |
| `AM077` TOLL 自制成品 | `CTKGH*TOL` 系 MOSFET | 同上，仓/仓位 `CTK10 + 100115`（编号 `25=TOLL成品仓`），生产车间 `BM000005`（塑封部）；见 2026-11-10 `NAM0770001 CTKGH320N10TOL` 实证 |
| `BM013` TO-252 代工成品 | AP*D 系 | 同上，仓/仓位改 `CTK11 + 100051` |

坑：

- `get(flag, dflt)` 取**第一个**匹配的 flag：参数里写两次 `--number` 时用前一个，预检随即报「编码已被占用」终止；看到预检失败先核参数回显那几行，不要当成编码真被占用。
- 同型号不同盘装（3K盘/8K盘）或不同印字必然同名，需 `--allow-same-name`；脚本仍会拦编码占用与「同分组内规格完全相同」。
- 建成后与**同组最新样板**做一次逐字段 diff（除编码/名称/规格外应全等），比逐项肉眼核对快且不漏字段。

## 规格里的印字段从哪来

同批资料里**同型号的其它封装条目**是最强依据：同一批建的 PDFN5X6 条目写成 `PDFN5X6/5K盘/无/AP80P10NF+RC1+客户周期码`，则 TO-252 那条也应带档位码 `Logo+AP80P10D+RC1+客户年记周记`，不能照本组历史通行写法省掉 `RC1`。候选列 2~3 个让用户拍板后再写入；用户选定后按选定写法一次写全。

**2026-11-19 用户明确纠正**：AP 系丝印中位于型号与客户周期码之间的非固定位置代码（如 `RN6` 这一位置）不是固定丝印，后续新建默认**不写入**规格型号；上文 `RC1` 案例仅为历史快照，现行口径见 `material-scope-invariants.md`。

## 组模板案例备查（原 SKILL.md 正文，按主题归档）

### `11102「劈刀」` 组（焊线机劈刀/导线槽/切刀/导线器）模板（2026-09-17 实证）

`CHLB02_SYS / ERP1 外购 / 单位 Pcs / 购是·存是·销否·产否·委外否 / 批号是 PHBM004 / 默认仓 CTK01+仓位 100006 / 领料仓 CTK01+100006 / 超收0·短收0 / 计划策略1 EOQ1 / SL02_SYS`；编号 `N11102xxxx` 顺延。命名两套并存且必须问用户：`导线槽` 类（OE7200-xx 系）现役一律叫「铝带导线槽」、规格 `{a}*{b} mil (OE7200-{a}*{b})`；`劈刀` 类叫「劈刀/免清洗劈刀/免清洗铝带劈刀」、规格直接写型号（`175-15MIL`、`463-40*4`、`2MIL`）；`导线器` 系规格 `OE7200-{n}MIL`。用户把多段词连写（部件名 + 尺寸 + 另一部件名 + 型号，如劈刀/20*4/导线槽/OE7200-20*4）时，先问“这是一条还是两条”再建，不要自行合并成一条名称或一条规格；确认后各占一条、名称与规格各归哪一边。**分组名窄于组内容，被质疑时用数据自证，不要改料**：`111` 生产耗材下只有 `11101 吸嘴 / 11102 劈刀 / 11103 清模胶 / 11104 蓝膜 / 11105 顶针 / 11106 点胶头/蘸胶头` 六个子组，导线槽/导线器/切刀历史上全在 `11102 劈刀`；用户问“导线槽为什么也在劈刀组”时，回答方式是列出分组树各子组的物料数 + 现役同类料的分组号与分组名两列（`FMaterialGroup.FNumber,FName` 一起查），并给“保持 / 新建独立组（需 SQL 写授权）/ 挪哪些料”三选项，不要因为组名与业务名不符就把料搬到别的组。建后逐字段与同组样板（如 N111020066）比对：销售页签 `IsReturn` 新料默认 true、样板为 false，`销否` 料也要改齐（unAudit → `Save {FMATERIALID, SubHeadEntity2:{FEntryId: MaterialSale[0].Id, FIsReturn:false}}` → Submit → Audit）。

### `30108 测试分选`（设备备件）模板与默认仓（2026-09-18 DVI线实证）

全组 259 条：`CHLB10_SYS 设备配件 / ERP1 外购 / Pcs / 购是·存是·销否·产否 / 批号否 / 计划策略1 / 税率 SL02_SYS`（销否 257 条、计划策略 1 全部）。**默认仓以 `CTK05 设备配件仓` 为当前口径**（156 条），`CTK03 辅材仓` 100 条为历史口径；最近 12 条 `N301080149-160` 全为 `CTK05`。样板：`N301080160 卷盘机标签定位光纤 / FU-34`。编号 `N30108xxxx` 顺延（`FNumber like 'N30108%'` 取最大 + 精确查占用）。线材类规格照同组短格式（`N301030271 HDMI线` 规格写「条」、`N301030237 电脑VGA数据线` 同理），电商截图的店铺/价格/优惠/购买数量都不写进主数据。

### 30105 模压传感器/开关类外购件模板（原 SKILL.md「建料脚本与查询坑」归档）

- **30105 模压传感器/开关类外购件模板**：对标 `N301050028 磁感应器 D-A93`（也有 N301050104 激光传感器等）：`CHLB10_SYS 设备配件 / ERP1 外购 / Pcs / 购是存是销否产否 / 批号否 / 默认仓 CTK03`（默认仓位为空 `StockPlaceId_Id=0`，即使 CTK03 已启用仓位管理也不硬塞）。同系列 EE-SPY 光电传感器历史上分散在 30103 固晶（EE-SPY302）与 30108 测试分选（EE-SPY402），新料分组必须问用户实际使用工序，不能按系列默认。


## 建料组模板与客户专属口径（原 SKILL.md「建物料」正文归档，2026-09-18 迁移）

归档原因：SKILL.md 触及 10 万字符上限。本节为逐条原文，未被改写；正文只留一行指针。
查法：`rg "<关键词>" references/materials/material-create.md`。

### AP 系代工成品分组与规格写法

**2026-10-09 BM076 AP 系仓位更新**：实时同族双芯模板 `NBM0760203 AP50H03BNF` 默认仓/领料仓均为 `CTK11/100112`，超短收 500/5；本次 `NBM0760210 AP25G10NF` 依此新建，业务页签逐项比对一致。下文及历史参考中的 `CTK10/100037` 仅为历史记录，不作为当前 AP 系固定默认。新料必须实时 View 同族样板。截图明确的 RC8、Logo+APM 和左下角点均保留在丝印规格，2641 用客户周期码占位；名称按用户给出的型号原文，不自行追加结构后缀。双芯结构在封测表中独立核对。本次两组晶圆对及其蓝膜 BOM 已存在，任意分组按父项反查后复用。证据：本次资料与 `scripts/scratch/2026-10/probe_ap25_template.js`、`verify_ap25.js`、`verify_ap25_lm.js`。

- **AP 系代工成品分组与规格写法（2026-09-10 复验）**：`AP…D` 系 TO-252 代工成品全部在 `BM013`（60+ 条：`CHLB05_SYS/ERP2/K/CTK11+100051/批号是`，规格 `TO-252/2.5K盘/无/Logo+APxxx+客户年记周记`）；`AP…DF` 系 PDFN3X3-8L 在 `BM075`（规格 `PDFN3X3/5K盘/无/APxxx+客户周期码`）；PDFN5X6-8L 在 `BM076`；自制对应 `AM013/AM075`（一律 `CTK*` 命名）。封测规范/送货单写“代工产品、不为销售产品”时**不能**据此把 `FIsSale` 改成 `false`——同组现役全部为 `true`，改 false 即偏离模板。收到“封测规范 + 晶圆规格书”时**先查 `APM*` 晶圆对**：`APM50P04C-12`(`N102012076/077`)、`APM15N10A-12`(`N102010433/434`) 均已存在（旧 `10201` 组、`CTK04/100015`、`C/A`），只补成品，不重复建晶圆。**同理先查非 APM 前缀的晶圆**：`APMT16K0P10C12MB` 已存在（`N102011795` 晶圆 / `N102011796` 蓝膜，旧 10201，规格只写 `2.390*1.690`），收到 AP30P10D 资料时只建成品；查询要同时按 `FName like '%晶圆型号%'` 和核心型号段（如 `%APMK1K52%`）两路精确核对。

### SYT（客户A1）PDFN3*3 归 BQ007，不是 BM075

- **SYT（客户A1）`SYT*X3` 系 PDFN3*3 成品归 `BQ007`（不是 `BM075`）**：模板 `CHLB05_SYS/ERP2/K/购否存是销是产是/批号是 PHBM004/仓 CTK11+仓位 100045/领料同/超短收 500·5`，规格 `PDFN3X3/5K盘/无/{型号}+客户周期码`；对应客供晶圆（如 `ALE1041`）走旧 `10201` 组，用 `CTK01+100001` / `CTK04+100015` 且批号规则要传 `PHBM004`（注：自 2026-11-17 起 `102011/102012` 也已统一改回模板 B `100001/100015 + PHBM004`）。详见 `references/materials/syt-pdfn3x3-ale-wafer-pattern.md`。

### 客户G（GOSTONE）GN 系 PDFN5x6 工程批

- **客户G（GOSTONE）GN 系 PDFN5x6 工程批**：资料 = 客户「外协加工单（工程批）`CGNPI00xxx`」+「`(AWS-CTK){型号}_{晶圆}_PDFN5060_日期.xlsx`」工艺包，建 `{晶圆}-L`/`{晶圆}`/`{型号} 单芯` 三条 + 蓝膜 BOM（工程批只建 1 条成品，丝印逐片不同也共用）。成品 `BM076`、规格 `PDFN5060/5K盘/无/GSBxx+客户周期码`，默认仓/领料仓 **`CTK11`+仓位 `100051`**（不能取组内众数 `CTK10/100037`——同客户 `NBM0760183 GN319A-R` 的实际生产入库全在 CTK11/100051，定仓前先查 `T_PRD_INSTOCKENTRY` 实际入库仓）。晶圆对走 `102012`/`102011`（同族 `PD618` 已如此）。加工单/AWS/Final Test 三处丝印写法常互相矛盾，必须逐条列出让用户拍板。详见 `references/materials/gostone-gn-pdfn5060-pattern.md`。

### APMG 系封测规范三件套

- **APMG 系（客户Y）封测规范三件套**：`{型号}封测规范.xlsx`（封装）+ `{晶圆型号}.pdf`（die）= 成品 + 客供晶圆对 3 条。成品 `AP…D` 走 `BM013`、名称 `{型号} 单芯`、规格 `TO-252/2.5K盘/无/Logo+{型号}+客户年记周记`（规范里的“需要分档/丝印按分档打印”**不写进规格**，用户已确认）；晶圆对分组随族变——APMG 最近几对已从旧 `10201` 改为 `-L`→`102012` / 裸名→`102011`，判定看同族**最近完整对**，`-L` 取较小号且两条连号共用 `N10201` 段（`102012` 类别 `CHLB04_SYS`+ERP3+委外是+`IsMainPrd true`，`102011` 类别 `CHLB01_SYS`+ERP1+委外否；仓 CTK01 / CTK04。注：早期曾试行仓位 0 规则留空的模板 A 口径已于 2026-11-17 经用户明确约定作废，历史 118 条含 APMG/APMT 等全部改回仓位 `100001/100015 + PHBM004` 模板 B）。建完补蓝膜 BOM（分 `0-lm`、1:1、单位 K）；`ENG_BOM` 的 View 键区分大小写（2026-12-22 实测 `GROUP`/`TreeEntity[].NUMERATOR`，全大写 `TREEENTITY` 取不到分录）。模板与落库记录见 `references/materials/apmg-to252-wafer-pair.md`。

### 封测规范到物料清单（封装型号↔晶圆映射全流程）

- **封测规范到物料清单**：收到“封测规范 + 晶圆规格书”时，先逐套建立映射“封装产品型号 ↔ 晶圆型号”，分别精确查产品、晶圆和 `-L` 蓝膜片；已有晶圆对不重复建立，缺失时按 `102011 N客供晶圆片` + `102012 N客供蓝膜片` 成对补建。晶圆对的料号必须先以 `-L`、晶圆两项精确查重，再按当前最近完整对提出候选，并在每个候选编号上做最终精确占用检查；`N10201` 前缀检索可能受返回行数截断，不能以列表中的表面最大值推下一个编号。成对料号按 `-L` 在前、晶圆在后连续分配，不能按分组末尾推导 `N102011xxx/N102012xxx`。封装形式对应的产品分组必须实查：`PDFN5X6-8L` 当前以 `BM076 PDFN5X6-8L (CHLB05_SYS/ERP2/CTK10/批号是/计划1)` 为加工产品模板（`*N03NF/*N04NF/AP系` 均在此，规格 `PDFN5X6/5K盘/无/型号+客户周期码`），与 `AM076` 自制 `CTK*` 模板区分；`PDFN3X3` 以 `AM075` 为自制模板、`BM075 (CHLB05_SYS/ERP2/CTK10仓位100079/批号是/计划1)` 为代工模板，规格 `PDFN3X3/5K盘/无/型号+客户周期码`；`HCD` 系两边并存（`HCD010P03L/HCD090P10L` 在AM075，`HCD006P02L/HCD245N15L` 在BM075），名称无 `CTK` 前缀不能定组，必须问用户自制还是代工；`TO-252` 以 `BQ013/BM013 (CTK11)` 为代工模板、`AM013` 为自制模板。文件中的“代工/不作为销售产品/仅第三方唬”说明不能未经确认覆盖同组销售标志——本账套现役 BM076/BQ013 代工成品均为 `FIsSale=true`，擅自改 `false` 会偏离模板。晶圆规格按 `Die Size` 直接换算 `µm→mm` 并保留划片道备注，如 `1982*1381µm → 1.982*1.381（含划片道60um）`、`1650*1100µm → 1.650*1.100（含划片道60um）`，不写入 PAD/金属厚度/胶水/焊线。产品名称按“型号 + 单芯/双芯”取自封测结构，规格只保留封装、盘装、丝印/周期码等同组短格式。四类物料逐条 Save → Submit → Audit 后，都要独立 View 回查分组、类别、属性、单位、仓库、计划和状态。可参考 `references/materials/package-diagram-material-boundary.md`，TO-252/BQ013 及 CRMTL 成对晶圆见 `references/materials/crm-wafer-to252-pattern.md`，PDFN5X6/BM076 及 AP* 系列见 `references/materials/bm076-pdfn5x6-ap-series-pattern.md`，SJD/SI系TO-252成品+异名晶圆见 `references/materials/sjd-si-to252-sjm-pattern.md`，MKD系TO-252三件套见 `references/materials/mkd-si-to252-batch.md`。

### 成对物料（-L / 不带 -L）

- **成对物料（`-L` / 不带 `-L`）**：部分芯片类物料按账套惯例必须建成两条，名称分别带 `-L` 和不带 `-L`，规格通常相同；只有用户明确说两条都建时才扩展为成对。不能因同一分组或同一规格就假设两条属性相同：分别从最接近的现有成员核对 ERP 分类、存货类别及采购/库存/生产标志。以 10104 JXW 稳压管为例，带 `-L` 的同类记录实测可为 ERP `3` + `CHLB04_SYS`，不带 `-L` 的可为 ERP `1` + `CHLB01_SYS`；开关管 `BAS21S-L JXW / BAS21S JXW`（规格取 `芯片型号 0.28*0.28`、前型号后尺寸）同为此分化模板，其余均相同（单位 `K`、仓 `CTK01`、仓位 `0`、批号是、购是存是销是产否）。同名可横跨成品与芯片两域：`BAV21W/BAV21WS` 成品在 `BD003/BD004` 存在，不代表 `10104` 芯片已建，查重必须按域分别下结论；两条均需核对并启用批号管理。反例是 10104 的 `MOS3407A / MOS3407A-L`：两条均为 `CHLB01_SYS` + ERP `1`，不能把 JXW 的差异规则泛化到所有芯片对。HXC 主芯片封装图的成对建料核对细节见 `references/materials/hxc-chip-pair-rules.md`。**用户断言「这个物料只有 `-L`（蓝膜片）料号，再建一个晶圆片」时，先按型号主段（如 `FName like '%SBD10510%'`）扫全库再回答**：同一颗晶圆常同时有新旧两对（新 `N10201xxxx` 连号对 + 旧 `102010xxx`/`102020xxx`），只看 `-L` 那一条就动手必造重码。成对已在就回「已存在」+ 料号/规格/分组/状态/建档时间表，**不做任何写入**，再问用户真正的现象（哪张单/哪道工序不对），不要顺着错误前提建料。

### 车规 Fiem 批量建料（AD- 前缀与禁用复用）

- **车规 Fiem 批量建料（AD- / 3.0 前缀与禁用复用）**：截图中 `AD-MBR2060 / AD-CTKD100N10 / AD-3.0SMDJ22CA / AD-SMCJ18CA / AD-TKMN0100` 的 `AD-` 为车规系列前缀、用户已明确 **建料时 `FName` 保留 `AD-`**（如 `AD-3.0SMDJ22CA` 不去前缀），`3.0` 表示 3000W 功率不能省略；`AD-3.0SMDJ22CA` 实为 `3000W SMCG`（规格书 `AD-SMDJSeries AEC-Q101 SMCG 7.10×6.50`），与已有 `NDA0300115 SMDJ22CA SMC` 是同名异封装——`SMCG` 在 `DA030 SMC` 下无活跃 N 料需新建（`SMCG` 全库 0 条），应建 `AD-3.0SMDJ22CA SMCG`；如 `DA` 下无 `SMDJ` 分组则新建 `DA031 SMDJ`（见下）。`TO-220F` 与 `TO-220AC/AB` 是不同封装，`MBR2060CT/FCT` 仅有 AC/AB，TO-220F 需按 `DS070/DM070 TO-220F` 新建；`TKMN0100 SOT-23` 的车规版为 `2-TKMN0100 NDM0060021`，不带 `2-` 的 `TKMN0100 SOT-23 DM006` 无活跃 N 料需新建；`CTKAUD50N10V / CTKD100N10 / CTKD50N10` 均无现役需新建，`CTKD30P06` 已有 `NDM0130013 (DM013)`、`SMDJ22CA SMC` 已有 `NDA0300115 (DA030)` 应去重；`SMCJ18CA` 仅有禁用 `DA0300025`，需新建 `NDA0300126`。整批先逐行精确查重（精确 `FName` 含 `AD-`、`*like %本体%*`、`Specification like %封装%`，并区分 `SMC` vs `SMCG`），再按同分组模板定组（TO-252 走 `DM013 CHLB09_SYS/ERP1/CTK13`、TO-220F 走 `DS070/DM070`、SMC/SMCG 走 `DA030` 或新建 `DA031 SMDJ`、SOT-23 走 `DM006`），不直接沿用截图数量/价格。详见 `references/materials/fiem-automotive-batch.md`。

### B(OEM成品) 按产品类型分组

- **B(OEM成品)按产品类型分组（2026-09-01 纠正，2026-09-02 复验）**：`B` 下按产品类型细分 `BD(二极管-开关管)/BE(ESD管)/BI(IC)/BM(MOSFET)/BQ(其他)/BS(肖特基)/BT(三极管)/BZ(稳压管)`，不能按封装或 `"SOT-23"` 推分组。`BAT` 系实测属 `BS肖特基`（如 `BS0060001 BAT54 单芯 SOT-23(6R)`→`NBS0060001 BAT64-04 单芯` 已按此纠正），`BAS/BAV` 属 `BD`，`AP` 系 MOSFET 归 `BM`（如 `BM013 TO-252`、`BM076 PDFN5X6-8L`），TVS `SMDJ/SMCJ` 归 `DA030 SMC`/`DA031 SMCG`（`AD-SMDJ` `3000W SMCG` 全库曾 `0` 条，需新建 `DA031 SMCG`）。截图层次以 `B(OEM成品)` 为准，建料前必须先定产品类型大类再定封装子分组，错误示例：`BAT64-04` 误放 `BE006` 已于本会话纠正为 `BS006`。同封装不同后缀同组：工单写 `SOT23-6` 按 `BM009 SOT23-6L` 建（`NBM0090077 H5119G` 已验），不再另建 `SOT23-6` 组；但同型号在 `BE009` 已有无丝印主档时（如 `NBE0090030 H5119L / SOT23-6L/3K盘`），是否另建 `BM009` 带丝印成品必须问用户，用户选复用即停，不擅自建带丝印变体。**车规 `AD-` 前缀（`AD-3.0SMDJ22CA`/`AD-TKMN0100`）用户已明确保留**，建料时 `FName` 保留 `AD-`，查重含 `AD-`；`3.0` 表示3000W不可省。

### 旧 10201 组晶圆仍算存在，丝印不同则问

- **旧 `10201` 组晶圆仍算存在，丝印不同则问**：`N102012155/156`、`N102011582/583`、`N102010461/462` 等虽在旧 `10201 客供晶圆片和蓝膜片` 组（非 `102011/102012`），仍视为已建，不得重复建同名晶圆；成品丝印不同（如现有 `Logo+年记周记` vs 工单 `RAT1 2636`）视为不同成品候选，先问用户沿用还是新建。
- 分类核对案例与查询要点见 `references/materials/material-classification.md`。
- 取某物料真实存储值：`post("DynamicFormService.View", { formid, data: { Number } })` —— **formid 在顶层**，写进 data 里会报「表单标识为空」；返回结构是 Master+子实体数组，不是 FXXX 字段名。**View 里没有 `SubHeadEntity`（那只是 Save 报文键）**：回查存货类别/ERP 用 `MaterialBase[0].CategoryID.Number` / `.ErpClsID`，购/存/销标志用 `MaterialBase[0].IsPurchase/IsInventory/IsSale`，是否生产不能看 `MaterialProduce[0]` 数组长度（凡配了生产领料仓/仓位，View 里该数组就有 1 行，`FIsProduce=false` 也如此）——用 `executeBillQuery` 查 `FIsProduce`；批号/默认仓库/默认仓位用 `MaterialStock[0].IsBatchManage` / `.StockId.Number` / `.StockPlaceId_Id`；生产领料默认仓位用 `MaterialProduce[0].PickBinId_Id`。按 Save 键名取到 `undefined` 说明路径错了、先打顶层 keys 确认，不要当成数据缺失。**写逐字段 diff 探针时按 `r.MaterialBase[0][k]` 取值**：子实体是数组，写成 `r.MaterialBase[k]` 会让整列静默变 `undefined`（不报错），看起来像这些字段根本不存在；`executeBillQuery` 同理按返回数组的列下标取值，不支持 `as` 别名。

### BM075 代工成品模板

**2026-10-09 AP 系仓位实时更新**：同族 `NBM0750081 AP45P06DF` 的默认仓及领料仓均为 `CTK11/100113`，批号规则 PHBM004、超短收 500/5；本次 `NBM0750083 AP75N02DF` 按该模板新建。下文 `CTK10/100079` 是历史验证口径，不再作为 AP 系新料固定默认值；必须重新 View 同族现役样板。证据：`scripts/scratch/2026-10/probe_ap75_template.js` 实时输出。对应晶圆 `N102012107/108` 和蓝膜 BOM `N102012107_V1.0` 已存在，先按型号和父项查重再复用，不因收到新文件重复建。规格 `PDFN3X3/5K盘/无/AP75N02DF+RAP2+客户周期码` 的 RAP2 来自本次用户截图；2638 是当批周期码，不写成固定主数据。

- **组内按客户族分多套默认仓与规格封装段写法，定仓/定规格取同族最近样板，不取组内众数（2026-09-22 客户S SEM40GN50D3 实证）**：`BM075` 内 AP 系（`NBM0750070-0077` 等）用 `CTK10 + 仓位 100079`、规格封装段写 `PDFN3X3`；客户S `SEM40GN*` 系（同族模板 `NBM0750069 SEM40GN45D3 单芯`，本次 `NBM0750079 SEM40GN50D3 单芯`）用 `CTK11 + 仓位 100051`（默认仓与生产领料仓同），规格首段照客户封装形式原文写 `PDFN3.3*3.3-8/5K盘/无/SEM 40GNxx+客户周期码`，不改写成组内 `PDFN3X3` 短式。两套仓在同一分组并存且都对——建料前先按客户/型号族找到最近同族样板 `View` 取仓、仓位与规格写法，不能按「BM075 默认 CTK10/100079」一句套全组。两套其余字段一致：`CHLB05_SYS / ERP2 / K / 购否存是销是产是 / 批号是 PHBM004 / 超收500 短收5 / 计划策略1`；建后与同族样板逐字段 diff（只许编码/名称/规格不同）。

- **BM075 代工成品模板（2026-09-15 AP20G02DF 实证，全组 43 条 SQL 统计）**：`CHLB05_SYS/ERP2/K/购否存是销是产是`，默认仓 `CTK10`；默认仓位与领料仓位必须用 `100079`(PDFN3X3成品仓)——早期 24 条用 `100037`(DFN1006成品仓) 属历史偏离，最近 7 条（`NBM0750070-0076`）仓位对但漏了批号规则与完工超短收率，**新建按组多数口径一次写全 `FBatchRuleID PHBM004` + 超收 `500` / 短收 `5`**，回查这四项（`StockPlaceId_Id`/`PickBinId_Id`/`BatchRuleID.Number`/超短收率）。双芯合封命名沿用同系列写法 `型号 (双芯合封）`（半角左括号 + 全角右括号，见 `NBM0750003 AP20G02CDF (双芯合封）`），规格 `PDFN3X3/5K盘/无/型号+客户周期码`；同系列旧写法 `PDFN3*3-8L/双芯合封`（`NBM0750072 AP4608A`）不要再沿用。已有 `NBM0750077 AP20G02DF (双芯合封）`；晶圆 `APM13N02B-8`(`N102010461-L`/`N102010462`)、`APM10P02A-8`(`N102011582`/`N102011583`) 均已存在，只补成品。**晶圆对已建 ≠ 蓝膜 BOM 已建，且“缺 BOM”必须按任意分组判断（2026-09-15 批量实证）**：10201/10202 组共有 895 条现役 `-L` 蓝膜片，其中 119 条确实没有 BOM。**判定前不要只查 `FGroup.FNumber='0-lm'`**——历史蓝膜 BOM 挂在旧分组 `lm（旧）` 下，只查 `0-lm` 会把 108 条已有 BOM 误报为缺失（本次先踩坑，候选从 227 降到 119）；正确做法是按父项 `FMaterialId.FNumber in (...)` 批量反查任意分组的 BOM。补建口径：分组 `0-lm`、父项 `-L`、子项同名不带 `-L`、1:1、单位 `K`（子项内码 `FUNITID=111290`），Save→Submit→Audit 后回查 `DocumentStatus=C`、`GROUP.Number=0-lm`、`NUMERATOR/DENOMINATOR=1/1`。**按名称去 `-L` 找子项时必须优先选“已审核未禁用”的伙伴**：同一名称常同时存在 N 料与禁用旧料，用 Name→料号 map 会因后写覆盖而取到禁用那颗（`JMT4036AJ-L` 误取禁用的 `N102011746`，正确是 `N102011689`）；若唯一的同名不带 `-L` 伙伴是禁用状态（如 `N102010582 JY-MR40P21R-2015-L` 只有禁用的 `102010360`），停手报业务确认，不自建。批量脚本 `scripts/scratch/2026-09/batch_create_lm_bom.js`（dry-run 默认、`--offset/--limit` 分片、`--apply`），117 条实测 40 条/25 秒，日志写 `output/lm_bom_batch/`。

### 自制 IDM SOT-23（AD006/AD027）模板

- **自制 IDM SOT-23（`AD006`=(6R) / `AD027`=(27R)，二极管-开关管）模板（2026-09-16 TKBAV70 实证）**：两组口径完全一致——`CHLB05_SYS / ERP2 / 单位 K / 购否·存是·销是·产是 / 批号是+PHBM004 / 仓 CTK10+仓位 100036 / 领料仓 CTK10+100036 / 超收500·短收5 / 计划策略1 / SL02_SYS`，编号 `NAD006xxxx`/`NAD027xxxx` 各自顺延；名称只写型号（如 `TKBAV70`，不带单/双芯后缀），规格四段为 `封装/盘装/档或“无”/印字(+点位说明)`。**印字同型号可多套并存，必须逐字查规格**：`TKBAV70` 有 `A4`、`A4 首字母A下方带点`、`A4 首字母下有一点`、`A4 A字有点与字重叠 首字母下有一点`，新增 `KL3 首字母下方带点` 前要按印字串（`%KL3%`）查重。点位说明的中文写法不统一（`首字母下方带点`/`首字母下方加点`/`首字母下有一点`/`首字下方带无卤点`），沿用与目标型号最接近的现役写法并让用户确认；这类自制料的印字只写在规格文本里，**不启用辅助属性值**（`T_BD_MATERIALAUXPTY` 无启用行，也不用建印字值池）。**同型号同名是常态，建料脚本必须放行名称重复**：`create_material_idm.js` 默认把 `FName` 命中当预检失败，建 AD006/AD027 同型号新印字前要加 `--allow-same-name`（只拦编码占用；同分组同规格仍只提示、由用户确认）。执行前按 `FNumber like 'NAD027%'` 取段内最大号顺延（缺号不补）；**同型号同规格若已存在现役料（如 `NAD0270016` 与后来经用户确认新建的 `NAD0270100` 规格一字不差），必须先报“已有现役料 + 业务量”再用 `clarify` 让用户选复用还是仍新建**，确认后才写，建后与样板逐字段比对（AD027 全字段一致：CHLB05_SYS/ERP2/K/购否存是销是产是/批号是 PHBM004/CTK10+100036/超500短5/计划1）。

- **自产建料查同款与「指定丝印」命名口径（2026-11-13 `NAD0270103` 实证）**：查同款现役物料以判定分组或参考模板时，**不参考无 `N` 前缀的历史老料号**（2026-11-13 用户明确要求），以 `FNumber LIKE 'N%'` 的现役已审核未禁用物料为准（例如 `TESDB24T2B` 的无 `N` 老料 `AE0270009` 在 `AE027`，而现役 `N` 料 `NAE0060009`/`NAD0270098` 均在 `AD027`，故归 `AD027`）。自产“指定丝印”成品名称按近期口径写 `{型号}（指定丝印）`（如 `TESDB24T2B（指定丝印）`），规格第四段写 `指定丝印`（`SOT-23(27R)/3K盘/无/指定丝印`），并同步写入默认生产车间 `BM000005`（塑封部）与批号影响出库成本 `true`。本次通过 `create_material_idm.js` 建成 `NAD0270103`（`Id=951484`），与 `NAD0270102` 执行 `material_template_diff.js` 逐字段及库存属性比对一致，双通道回查为 `C/A`；证据见 `output/nad0270103-tesdb24t2b-verified-20261113.json`。

### 301 设备备件子组必须列全

**按实际使用工序定组（2026-10-13 用户纠正）**：成型凹模、轨道镶件不能仅凭名称或 ED 图号系列归入冲切。同类凹模在冲切和测试分选均有现役样板；用户确认 `SOD123成型凹模 / 700ED040`（用户随后纠正原口述图号 300ED040）、`轨道镶件 / 705ED531` 用于测试分选，应归 `30108`。用途未明确且存在跨组样板时，先确认工序再写入，不把相似名称当作用途证据。已误建且无业务引用时，按本节跨组纠错流程撤销旧料并按目标组模板重建；已有引用时停止删除并报告。

- **`301 设备备件` 子组必须列全（`30101` 委外维修配件 / `30103` 固晶 / `30104` 焊线 / `30105` 模压 / `30107` 冲切 / `30108` 测试分选 / `30109` 其他 / `30111` 品质部 / `30112` 玻封），且各组模板不统一（2026-09-16 气缸误放 30105 后纠错）**：问用户“装在哪道工序”时要先把这些选项列全（曾因只列 30103/30105/30107/30109 而漏了 `30112 玻封`，导致气缸建错组）。实测差异：`30105 模压/30104 焊线/30109 其他` 为 `CHLB10_SYS/ERP1/Pcs/购是·存是·销否·产否/批号否/仓 CTK03（仓位 0）/计划1/SL02_SYS`；`30112 玻封` 为 **`销是` + 不设默认仓**（15 条 N 料全一致，仓位 0）；`30103 固晶` 又是批号是的另一套。跨组纠错不要只改 `FMaterialGroup`——销售标志/默认仓也会随组变化，直接 `unAudit → Delete → 按目标组模板新建（编号换到目标段）`。

### 设备备件重码预检不能把「同名」当冲突

- **设备备件重码预检不能把“同名”当冲突（2026-09-16 气缸/伸缩波纹管实证）**：`30103/30104/30105/30107/30108/30109` 下同名物料多条并存是常态（如“气缸”现役 9 条，型号各不相同），建料预检只拦**编码被占用**与**名称+规格完全相同**；同名不同规格直接建新条，不要求用户从同名清单里挑。这五组的模板统一为 `CHLB10_SYS / ERP1 / Pcs / 购是·存是·销否·产否 / 批号否 / 仓 CTK03（仓位 0）/ 计划策略1 / 税率 SL02_SYS`；新建时不要传 `FBatchRuleID`（`IsBatchManage=false` 时规则只是壳，新料留空也不影响）。**2026-09-18 复验修正：设备备件类的默认仓近年已由 `CTK03 辅材仓` 改为 `CTK05 设备配件仓`**——`30108 测试分选` 259 条中 `CTK05` 156 条、`CTK03` 100 条（历史），最近 12 条 `N301080149-160` 全为 `CTK05`；`30103 固晶` 的 `N301030271 HDMI线` 也是 `CTK05`。新建前先看该组最近 10 条的实际默认仓，不要照抄旧 CTK03 口径。专用脚本 `scripts/tools/create_equipment_part_material.js`（`--name --spec --group [--number] [--stock] [--unit] [--sale] [--apply]`）：不传 `--number` 时自动按 `N<组号>` 段最大流水 +1 取号，不传 `--stock` 时按该组近 10 条默认仓众数定仓，默认销否/批号否，写入后与同组最近样板逐字段 diff。

**连建多条的取号与回查（30107 冲切实证）**：该脚本每次运行才现取「段内最大号 +1」，所以多条必须**顺序**执行——前一条 `--apply` 落库后，后一条才取得到新号；两次 dry-run 显示同一个候选号是预期现象，不要把第一条 dry-run 预测的号显式传给第二条，更不要并行 `--apply`（两条撞同一编码，第二条在预检报占用终止）。汇总汇报时**逐条**读脚本末尾「除编号/名称/规格外的差异项数」，不要拿最后一条的 0 代表整批。该脚本写死 `SubHeadEntity2.FIsReturn=true`，样板为 false 时 diff 必然报 `SaleIsReturn` 一项差异——销否料按 11102 劈刀先例改齐（`unAudit → Save {FMATERIALID, SubHeadEntity2:{FEntryId, FIsReturn:false}} → Submit → Audit`）或至少如实点明，不要当查询异常，也不要漏报成「差异 0 项」。

**用户给「名称 + 图号 + 材质」时先按图号定位分组与旧料**：`FSpecification like '%<图号>%'` 一步同时拿到目标分组和同图号旧料（旧料规格往往只写图号、名称带供应商前缀，如 `朗诚6M2ED冲胶口凸模A / 6M2ED001` 在 30107 冲切）；带材质的规格（`6M2ED001 F10钨钢`）与只写图号的旧料是不同料，按用户要求新建为 `N<组>顺延` 独立编码，回查汇报时点明旧料未改动，不要因同图号已有旧料就自行改建为复用。

**按先例定组要把依据随结论一起给出**：定组是从先例推断的，建料汇报里直接附上依据表（同图号/同规格族命中的 编码·名称·规格·分组 各行），不要只写「按同组口径」一笔带过。**用户把整批指定到一个工序组时，同名同规格的他组现役料不拦建**：按用户指定组建，回查汇报点明他组同料编码且未改动；同名同规格跨分组并存是该账套的正常口径，不因跨组重复停手，也不删改他组旧料。**1050 框架按材质归组的完整口径**：`10501 铜镀银 / 10502 铁镍 / 10503 镍钯金 / 10504 裸铜`；`10501` 内散落的「裸铜框架KQ/LT」是历史口径，不作归组依据，同规格族先例在 10501 也不能覆盖用户对 10504 的明确指定。

### 客户X（XR）TO-252 代工／客供晶圆

- **客户X（XR）TO-252 代工／客供晶圆**：客户 `CTK000170 深圳市客户X科技有限公司`。晶圆对两条都挂**旧 `10201` 组**（不是 102011/102012），`-L` 在前、裸名在后，编号从共享 `N10201` 段顺延。成品名取委外单的**投产型号**，`-B`＝印章白板、`-Z`＝印字+客户周期码；同一 XR 型号在 `BM013`/`BQ013`/`BI013` 三组并存（模板完全相同，分组只影响编码段），归哪组必须问用户。封测规范的 **Die Size 常只存在图片里**，文本抽取取不到，须渲染 PNG 后再读；规格写 `3.710*3.040（含划片道60um）`。详见 `references/materials/xr-xinrui-to252-pattern.md`。

### LC* 系 TO-252 代工成品归 BI013，不是 BM013

- **`LC*` 系 TO-252 代工成品归 `BI013`（B 段 IC/TO-252），不是 BM013**：2026-09-15 建 `NBI0130077 LC10KN10 单芯` 实测，组内 75 条 N 料口径完全一致——`CHLB05_SYS(241)/ERP2/K/购否·存是·销是·产是/批号是+PHBM004/仓 CTK11(129248)+仓位 100051/领料仓 CTK11+100051/超收500·短收5/计划策略1`。同组现役 `LC30100/LC90P03/LC50P04/LC120P03/WSR*/D*N*` 全在此；`BM013` 是 `AP*D` 系那批，`BQ013` 是 `ASDM*KQ-R` 那批，不能互推。印字段按组内短格式写实际印字+周期码（如印字 `30N10` → `TO-252/2.5K盘/无/30N10+客户周期码`，客户周期码本身只留占位）；名称统一带 ` 单芯`/`双芯` 后缀，必须问用户。通用 `create_material.js` 传不了仓位/批号规则/超短收率，用带 `SubHeadEntity1.FStockPlaceId` + `SubHeadEntity5.FPickBinId/FFinishReceiptOverRate/FFinishReceiptShortRate` 的专用报文。

### ASDM/ASS 系 TO-252 成品归 BQ013，不是 BM013

现行规格口径：客户A客户 PDFN3 成品统一写 `PDFN3.3*3.3-8`；已确认的客户晶圆批次用 `客户晶圆批号` 占位（2026-10-27 用户纠正），下方 Sxx 写法仅是历史取证。具体边界及验证见 [物料主数据字段修改](material-master-data-edits.md#客户A-as-系列规格统一2026-10-24-用户约定)。

- **ASDM/ASS 系（客户A Ascend）TO-252 成品归 `BQ013` 不是 `BM013`**：`ASDM*KQ-R` 单芯全部在 `BQ013`（实测 14 条：`NBQ0130279`…`NBQ0130316`），模板 `CHLB05_SYS/ERP2/K/CTK11+100051/批号是 PHBM004/超收500 短收5/购否存是销是产是`；`AP*D` 系才在 `BM013`，两者不可互推。丝印段两套写法并存（实测 6 条写 `指定丝印`、8 条写 `Logo+Sxx+本体型号+客户周期码`），截图/规范给出具体印章内容时按后者（对照 `NBQ0130282 ASDM100R090NKQ-R → Logo+S10+100R090N+客户周期码`），不确定就问。对应晶圆 `ASS*` 系在 10201 段成对（`N102011996/997`、`N102012008/009` 等），成品与晶圆名完全不同（`ASDM...KQ-R` ↔ `ASS...MA1`），必须分开精确查重。

### 单条「建个自产料号」请求

- **单条「建个自产料号」请求（型号 + 封装，常来自只有名称/规格两列的截图）**：先三路查全库再动手——`FName` 精确、`FName like '%型号%'`、`FSpecification like '%型号%'`，并**按分组分别下结论**：同型号常同时存在自制段（`AM013`/`AE009` 等）与外购段（`DM013`/`DM008` 等）两条不同料号，**外购存在 ≠ 自制已建**，反之自制已在就直接报该料号 + 在用量（近期销售订单、现存量）让用户选复用，不重复建。确需新建时按自产同族口径：编号取 `NAM<组号>` 段最大号+1 并精确查占用，名称**裸型号**（不加“ 单芯”），规格 `{封装}/{盘}/无/{型号}+客户周期码`，模板 `CHLB05_SYS/ERP2/K/购否存是销是产是/批号是 PHBM004/仓 CTK10+仓位（AM013=100039，领料仓同）/超收500·短收20`。**规格里的印字段必须让用户拍板**：同族印字写法多变（`CTKD80N03` 并存 `CTK+D80N03+周期码`/`3080K+周期码`/`55N03K+周期码`/`CTKD80N03+周期码`/`指定丝印`/`白板` 六种），按外购那条的裸 `TO-252` 抄、或自选一种印字，都会建成错的变体——先给参数表 + 2~3 个规格候选做一次性确认，再 `--apply`。`create_am_ctk_batch.js` 是面向 xlsx 对照表的批量工具（名称带“ 单芯”、需再跑 rename），**单条请求不要套它**：照它的 Save 报文写一条 scratch 一次性脚本（裸名、默认 dry-run、`--apply` 才写、正文带编号/名称占用预检），放 `scripts/scratch/YYYY-MM/`。建完除 `executeBillQuery` 查 `FIsProduce/FIsPurchase/FIsInventory/FIsSale` 外，把新料 `View` 与**同组最新样板**做逐字段 diff，差异只剩分录 `Id` 即视为模板一致——比逐项肉眼核对快且不漏字段。

### 外购（D 段）建料：产品类型组 + ND 顺延 + 各组模板

- **外购（D 段）建料：先定产品类型组，再按 `ND + 组号` 顺延（DS003 肖特基 SOD-123 / DB041 KBP 双实证）**：`A*=自制`、`B*=OEM代工`、`D*=外协成品(外购)`，同封装同型号在三段各有独立组号（SOD-123 的 `AS003/BS003/DS003`）。**查重必须按分组分别下结论**：型号在自制段已有（如 `NAS0030012 TKRB160M-60 SOD-123/3K盘/无/76`，AS003 肖特基/ERP2/购否产是/CTK10+100033）**不等于外购款已建**——先报“自制已有哪几条、可否复用”，用户明确要外购再补 D 段一条，两条并存是正常业务口径。D 段组号 = 产品类型字母 + 封装序号（`DS` 肖特基 / `DD` 开关管 / `DZ` 稳压 / `DE` ESD / `DQ` 其它 / `DB` 桥堆…；`003`=SOD-123、`041`=KBP、`047`=KBPC…），查组内现有料用 `FMaterialGroup.FNumber='DS003'` 直接筛（可行；写成 `FMaterialGroup.FNumber as 别名` 才返回整行 undefined）。**D 段外购模板高度统一**，实测 `DS003/DB041` 与 `DM006/DF028/DI071` 同构：`CHLB09_SYS 库存商品 / ERP1 外购 / 单位 K / 购是·存是·销是·产否 / 批号是 + 规则 PHBM004 / 默认仓 CTK13 + 仓位 100042 / 领料仓 CTK13 + 100042 / 计划策略 1 + EOQ 1 / 税率 SL02_SYS + 税种 WLDSFL01_SYS`；编号 `ND` + 组号（`NDS003xxxx`、`NDB041xxxx`），顺延前用 `FNumber like 'ND<组号>%'` + `OrderString: "FNumber DESC"` 取最大并精确检查候选占用。**规格口径按用户一次说清、不照抄自制组**：同组常并存“仅封装”（`NDS0030002 SOD-123`、`NDB0410007 KBP`）与“封装/盘装/丝印+周期码”（`NDS0030004 SOD-123/3K盘/无/SL`）两套写法，用户说“外购料不用加 3K盘/印字”时就写仅封装，不要从自制料把 `SO D-123/3K盘/无/76` 整段搬过来。通用 `create_material.js` 传不了仓位、也不管批号规则，外购 D 段必须用专用报文——仓库已有通用工具 `scripts/tools/create_external_material.js`（`--number --name --spec --group --stock --bin --pick-stock --pick-bin [--erp] [--category] [--unit] [--no-sale] [--over/--short] [--apply]`，默认 dry-run；`--no-sale` 用于销否类（11102 劈刀/备件、401 办公类），漏传会建成销是；Save 即带 `FBatchRuleID:{FNumber:"PHBM004"}` 与两处仓位数值 ID，Submit→Audit 后独立 View 回查）。**TO-252 外购对应 `DM013`（`NDM013xxxx`）**：`NDM0130013 CTKD30P06`、`0021 CTKD100N10`、`0022 CTKD50N10`、`0023 CTKD30P10` 均为 CTK 自研型号的外购款，规格只写 `TO-252`、超短收 `0/0`；`AM013` 是同一型号的自制款，两边并存属正常，用户说“外购”才走 DM013。**TVS（SMC）外购对应 `DA030`（`NDA030xxxx`）**：2026-10-16 全库 139 条 `SMCJ*` 全在 `DA030 SMC`（`SMCJ*/SMDJ*/5.0SMDJ*` 同组），模板同 D 段（`CHLB09_SYS/ERP1/K/购存销是·产否/PHBM004/CTK13+100042/计划1+EOQ1`）。**旧 `DAxxx` 码禁用的型号按同组新建 `NDA` 料处理，不是启用旧码**：`SMCJ18CA` 禁用 `DA0300025` → 2026-08-31 新建 `NDA0300126`；`SMCJ6.0A` 禁用 `DA0300003` → 2026-10-16 新建 `NDA0300127`（`bun scripts/tools/create_external_material.js --number NDA0300127 --name "SMCJ6.0A" --spec "SMC" --group DA030 --stock CTK13 --bin 100042 --pick-stock CTK13 --pick-bin 100042`，仍须先请用户确认分组与规格）。**规格按组惯例只写封装 `SMC`**：来料清单里的「无印字 无色环 100%测试良品 注意黑胶残留」「芯片尺寸 114MIL」等要求不写进 `FSpecification`（2026-10-16 用户确认）；组内 `DA030` 124 条规格无一例外都是 `SMC`，不要照 D 段 `DS026` 的「封装+芯片尺寸MIL」写法外推。逐字段 diff 时勿只镜像 `NDA0300126`（该条批号规则为空，见 `references/materials/ad-smcg-and-external-batch.md`）。

- **DFS（DF-S）桥堆外购归 DB035**：本账套现役同封装桥堆在 `DB035`（分组名 `DFS`），编码段为 `NDB035xxxx`；DF-S/DFS 是封装线索，`DF026` 对应 SMA，不能因型号以 DF 开头或规格含 GPP 就选 DF026。先按产品类型确定 `DB` 桥堆，再用当前账套同封装现役料核实具体组号与编码段，模板按 D 段外购规则逐字段比对。

**2026-09-18 三条外购建料实证（DT023 / DZ004 / DM013 与 D 段其它组同构）**：`create_external_material.js` 直接可用（`--number --name --spec --group --stock CTK13 --bin 100042`，其余默认即模板）：`CHLB09_SYS 库存商品 / ERP1 外购 / K / 购是·存是·销是·产否 / 批号是 + PHBM004 / 默认仓 CTK13 + 仓位 100042 / 领料仓同 / 计划策略 1 + EOQ 1 / SL02_SYS`，超短收 `0/0`。三组建档并逐字段 diff 同组样板（只差编码/名称/规格）：`NDT0230031 CXT5551 SOT-89`（DT023 三极管）、`NDZ0040062 TKBZT52B75S SOD-323`（DZ004 稳压）、`NDM0130025 CTKD10N10 TO-252`（DM013 MOSFET；组内另有 `CTKD100N10`，两者不同料）。**同名/近名并存是常态，不要用「已有近似料」拦新建**：`TKCXT5551`（NDT0230006，采购 20 行、销售订单 18 行在用）与裸名 `CXT5551` 按用户明确选择并存；`TKBZT52B75S` 全库旧料只有 `AZ0040077`（自制组 AZ004、无 `N` 前缀=旧料、`B` 禁用、零引用），不能当“已有可复用”；DZ004 现役 N 料是裸名 `BZT52BxxS`，带 `TKBZT52BxxS` 的属自制 AZ004（`CHLB05_SYS/ERP2/CTK10+100034/产是`），查重时两段都要查。

**D 段贴片二极管组号按封装递进（2026-09-19 SS515 SMA 实证）**：`DS026 SMA / DS027 SMAF / DS028 SMB / DS029 SMBF / DS030 SMC`（稳压侧同序，如 `DZ004 SOD-323`）。同型号跨封装是不同料号：`SS515` 建 SMA 走 `DS026`（`NDS0260045`），而 `SS515B`(SMB)、`SS5150B`(SMB)、`SS5150C`(SMC) 早已存在——**先把封装定组再查重**，`B/C/F/BF/L/DL` 后缀不是同一颗，不能拿 SMB/SMC 那条当“已有料”。DS026 规格栏主流只写 `SMA`，带盘装/厚度的（`SMA  2K盘`、`SMA  40MIL`、`SMA  C-5K`）算另一条；用户只说“SS515 SMA”时写 `SMA`。编号 `NDS026xxxx` 顺延（本次 044→045），模板同 D 段统一口径。

**目标封装组缺失时用 GroupSave 在对应产品类型父组下新建（2026-12-22 MBRD10200CT TO-252 实证）**：外购 D 段各产品类型段下封装组并不齐全——`DS 肖特基` 原先只有 `DS003/004/006/014/016/017/018/019/020/025/026/027/028/029/030/052/053/054/067/068/070/071/072/073`，没有 `013 TO-252`（而 `AS013/BS013/DM013/DQ013/DT013` 都是 TO-252，说明 `013` 就是 TO-252 的通用封装号）。分组主数据虽无 `BD_MATERIALGROUP` 业务对象，但可用 `DynamicFormService.QueryGroupInfo`（`{data:{FormId:"BD_MATERIAL", GroupFieldKey:"FMaterialGroup"}}`）读全树、用 `DynamicFormService.GroupSave` 新建（`formid:"BD_MATERIAL"`, `data:{GroupFieldKey:"FMaterialGroup", FParentId:<父组FID>, FNumber, FName, FDescription:" "}`），默认 dry-run 并查重同号/同父同名后 `--apply`。本次新建 `DS013 / TO-252`（FID `986212`，父 `DS 肖特基` FID `111543`），随后建成 `NDS0130001 MBRD10200CT / TO-252`（内码 `986213`，`C/A`，`CHLB09_SYS/ERP1/K/CTK13+100042/PHBM004/批号影响成本 true`，与 `NDS0730007`（DS073 MBR10200CT TO-220AB）逐字段 diff 仅分组不同）。证据：`scripts/scratch/2026-12/create_ds013_group.js`、`output/create-ds013-group-2026-12-22.json`、`output/nds0130001-mbrd10200ct-verified-20261222.json`。

**`L` 后缀是同族变体、不是已有料；近似名要先报可疑再取号（2026-12-09 SS54L SMA 实证）**：`SS54L` 只存在于 `DS028 SMB`（`NDS0280031`，采购/销售各 20+ 行在用），SMA 段实际只有 `SS54`（`NDS0260014/0015`，50MIL/60MIL）与 `SS54-DL`（`NDS0260042`，60MIL）——**同型号在别的封装组有料不等于当前封装已建**，仍按目标封装查重。同组曾有一条 `NDS0260046 SS545L`（2026-11-27 建，无库存、仅销售订单 `XSDD038276` 用 2K），全库无任何 `SS545` 型号、疑为 `SS54L` 笔误，但**不解码他人数据**：按用户确认另建 `NDS0260047 SS54L / SMA`（内码 `954126`，与组内样板逐字段一致），不擅自改名 `NDS0260046`。**库存属性批号项 `IsAffectCost` 不能只看单条样板**——DS026 全组 47 条有效料 46 条为 `true`（含本次与 `NDS0260014/0015/0042`），唯一 `false` 的是若拿来当样板的 `NDS0260045`；取模板前按组内分布确认主流值，别照抄唯一的例外。证据：本次实时 WebAPI 查重/分布统计与 `output/`（新建后 View 与 `material_template_diff.js` 比对，仅批号影响成本一处差异且符合主流）。

**定组铁律（外购 SOT-23-5L 归 DI025、自产 IC SOT23-5L 归 BI008 实证）**：

- **第二字母 = 产品类型，与 B 段同名字母一一对应**（`DD` 开关管 / `DE` ESD / `DI` IC / `DM` MOSFET / `DS` 肖特基 / `DT` 三极管 / `DZ` 稳压 / `DB` 桥堆）。外购 IC（充电 IC、运放等）走 `DI`，不能因为「某系列外购料历史多在 DM/DT」就把 IC 塞进 MOSFET/三极管组。
- **封装序号按段独立，不能跨产品类型段套用**：同一个三位号在不同段指不同封装（`008` 在 `DM` 是 SOT23-6L，在 `BE/BI/BQ` 是 SOT23-5L）；外购 `SOT-23-5L` 实测是 **`DI025`**（组内 LM321、LTH7R 座充充电管理 IC 均 ERP1、组名就带连字符）。定组两步查：① `FErpClsID='1' and FSpecification like '%<封装>%'` 找外购同封装现役料所在的组，分组名即封装写法（连字符口径也从这来）；② `FMaterialGroup.FNumber like 'D%'` 看目标产品类型段有没有更贴的组。定组后按 D 段统一模板 `create_external_material.js --stock CTK13 --bin 100042` 建，编号 `N<组号>` 段内取最大顺延并精确查候选占用。

- **自产（A/B 段）镜像同理两步查，且「自产」这个词本身不能定段**：A、B 两段的 ERP 标志实测同为 `2`（购否·存是·销是·产是），用户说「自产/自制」不能直接推 A 段。步骤：① `FErpClsID='2' and FSpecification like '%<封装>%'` 反查自产同封装现役料所在的组，看父组的产品类型字母；② 定 A/B 段看**同型号或同族先例在哪段**（4054 系的 `BI0080001 A4054 单芯` 已在 B 段 → 新 4054 自产跟 `BI008`）；两段都没有先例时列候选让用户拍板，不擅自选段。自产 IC `SOT23-5L` = **`BI008`**，模板 `CHLB05_SYS / ERP2 / 单位 K / 购否·存是·销是·产是 / 批号是+PHBM004 / 默认仓 CTK11+仓位 100048 / 领料仓同 / 超收500·短收5 / 计划策略1+EOQ1 / SL02_SYS`，编号 `N<组号>` 段内顺延；组内名称习惯带「 单芯」，用户明确给出名称时按字面建，汇报里点明与组内命名的差异。分组主数据没有 `BD_MATERIALGROUP` 业务对象，分组树与父组名可读 `DynamicFormService.QueryGroupInfo`（`FormId:"BD_MATERIAL"`, `GroupFieldKey:"FMaterialGroup"`），或用只读 SQL 查 `T_BD_MATERIALGROUP`：号、名分别按 `FID` join 主表与 `_L` 表，`FPARENTID` 指向产品类型父组（`AM/BM=MOSFET`、`DI/BI=IC`、`BE=ESD管`、`BQ=其他`）；缺失子组可用 `DynamicFormService.GroupSave` 新建。
- **规格的封装写法跟着目标组走，不跨组照搬**：同一封装在不同段的组名写法不同——外购 `DI025` 是 `SOT-23-5L`（带连字符），自产 `BI008` 是 `SOT23-5L`（不带）。规格串从**目标组现役料**取；用户口述写法与组内不一致时按组内建，并在汇报里说明这一处差异。
- **外购↔自产互改 = 删除重建，不是改一个 `FErpClsID`**：跨段时存货类别（CHLB09_SYS↔CHLB05_SYS）、购/产标志、默认仓（CTK13↔CTK11）、超短收（0/0↔500/5）全都不同，只改标志会留下一组偏离字段。按跨组纠错口径 `unAudit → Delete → 回查 0 行`，再按目标段模板建**新编码段**的号（原编码作废）；删前按「误建料号的收敛」读当前状态并核引用面。

## 104 线材组（10401 金线 / 10402 合金线 / 10403 铜线 / 10404 金钯铜线 / 10405 铝线）

实测各组模板**逐字段一致**，只有分组与规格写法不同：`CHLB01_SYS 原材料 / ERP1 外购 / 单位 m / 购是·存是·销否·产否 / 批号是 + PHBM004 / 默认仓 CTK01 + 仓位 100003 / 领料仓同 / 超短收 0/0 / 计划策略1 + EOQ1 / SL02_SYS`（样板 `N104010002 金线`、`N104050015 铝带`）。

- 建料命令：`bun scripts/tools/create_leadframe_material.js --number N1040000xx --name 金线 --spec "…" --group 10401 --unit m --place 100003 [--apply]`（脚本默认 购是/存是/销否/产否 + 批号 PHBM004 + 计划1 EOQ1，改 `--group/--unit/--place` 即可套整族）。
- **规格栏历来只写线径**：`0.8MIL(20um)`、`1.0MIL(25um)`、`1.65MIL(42um)`…（10404 只写 `0.8MIL` 不带 um）。线径与现有料重样时（如再有 1.0mil 金线），**把供应商型号写进规格**——否则同名称+规格会撞重；已建 `N104010003 金线 / WS-AU01 25μm/1.0mil`（供应商图纸原文，μ 是真 U+03BC，保存后要用码点回查确认没变 `um`）。
- 125度/盘长写成 `500米/卷`、`50米/卷` 这类后缀只在 `10405 铝线/铝带` 有先例（`104050006 铝线 / 500米/卷`、`N104050030 铝带 / 20*4mil 50米/卷`）；金线/合金线/铜线现役均未写盘长。用户给“金线 + 500米/卷”而图纸只给线径时，先把线径与盘长写法两条都问清再建——线径缺一个就是两种不同的线。

## 办公/会议类设备落组：`401 办公用品`（费用） vs `GB001 电脑手机`（资产）

两组模板差异很大（存货类别/ERP/是否资产/仓库），**不能按“电脑相关就进 GB001”推**：同类品类在两组都有先例——`NGB0010005 无线鼠标`（GB001），而 `N401000149 无线路由器（千兆）`、`N401000132 无线网卡`、`N401000140 电脑电源` 在 401。无法判定时先问用户。

| 组 | 类别/ERP | 购·存·销·产·资产 | 单位 | 批号 | 默认仓 | 计划 | 样板 |
|---|---|---|---|---|---|---|---|
| `401 办公用品` | `CHLB08_SYS`/1 | 是·是·否·否·否 | Pcs（套件用 tao） | 否 | `CTK06`（仓位 0） | 策略1+EOQ1 | `N401000291`、`N401000289` |
| `GB001 电脑手机` | `CHLB07_SYS`/10 | 是·是·否·否·**是** | Pcs（手机用 tai） | 否 | **留空** | 策略2+EOQ1 | `NGB0010011 显示器`、`NGB0010009 电视` |

- 401 建料：`bun scripts/tools/create_material.js --number N401000xxx --name 无线投屏器 --spec "CVTOUCH WT-01" --group 401 --unit Pcs --stock CTK06 --no-sale`（脚本默认已是 `CHLB08_SYS` + `SL02_SYS`）。**`--stock CTK06` 和 `--no-sale` 都必须显式传**：漏传不报错，会建成「默认仓库空（`MaterialStock[0].StockId_Id=0`）+ 允许销售」，与同组现役料不一致（`N401000288 品牌B标签打印机` 就是这样建出来的，只有回查才发现）。实建 `N401000295 无线投屏器 / CVTOUCH WT-01`、`N401000296 无线蓝牙鼠标 / 罗技M240` 均与同组样板（`N401000291`/`N401000269`）逐字段 diff 一致：含仓 CTK06、仓位 0、领料仓 CTK06、计划策略1、EOQ1、超短收 0/0、批号否。
- 取号陷阱：401 下同时存在 `N401000xxx`（办公用品）与 `N401010xxx`（模具/型腔条）两条流水，先确认目标段再取最大号（本次 294→295）；`GB001` 段当时最大 `NGB0010011`。
- **销否料的「退货」须建后改齐（2026-10-16 `N401000303 5口交换机(千兆)` 实证）**：`create_material.js` 的 Save 写死 `SubHeadEntity2.FIsReturn:true`，即使传 `--no-sale`，新料销售页签「退货」仍为 true，与 401 样板（`N401000260`，false）不符。建后 `material_template_diff.js <样板> <新料>` 的唯一差异即此项。修正口径同 11102：先守卫前值（新料 `FIsReturn=true`、样板 false、销售分录 ID 唯一），再 `unAudit → Save{FMATERIALID, SubHeadEntity2:{FEntryId, FIsReturn:false}} → Submit → Audit`，最后 View 回查 C/A 与差异清零。脚本 `scripts/scratch/2026-10/fix-n401000303-isreturn.js`（默认 dry-run）。`create_material.js` 本身未改。
- 名称/规格拆分沿用组内风格：名称=品类（可带括号描述）、规格=品牌+型号（如 `无线路由器（千兆）/ 睿易EG-EW1300G`），不把品牌拼进名称。**品类名称按产品实际规格写，不照抄同组同品牌的历史条目**：罗技鼠标旧条是 `N401000269 USB 无线鼠标 / 罗技牌`，而 M240 是纯蓝牙、不附接收器（官方名「M240 轻音蓝牙鼠标」），新条写成 `无线蓝牙鼠标 / 罗技M240`；建前先核实产品的连接/接口方式（蓝牙/2.4G/有线），规格带上型号，便于同品牌多型号区分。

**直插外购件：DO-35 稳压 = `DZ051`、DO-41 稳压 = `DZ053`（同 `DD051`/`DG053`/`DN051`/`DQ051` 一族），模板与 D 段其它组同构**，`create_external_material.js --group DZ051 --stock CTK13 --bin 100042` 直接可用。**这一族的名称把印字代号写在型号之后，裸名型号通常不存在**：`NDZ0510055 BZX55B3V9 TB`、`NDZ0510019 BZX55C12V BP`、`NDZ0510151 1N5266B TB`。因此按 `FName like '%<型号>%'` 命中后必须**逐条看后缀**再下结论——用户只给型号（如 `BZX55B3V9 DO-35`）时先问印字代号（TB/BP…）再定号，既不能因为“已有该型号”就报停，也不能擅自按裸名建新条（同型号换印字就是另一条料号）。段内编号 `NDZ051xxxx` 顺延（实查最大 `NDZ0510154`，候选 `NDZ0510155` 空闲）；DO-41 那支的批号补齐与 `2EZxxD5` 口径见 `references/materials/material-batch-fix-external.md`。

### 104xx 线材组（金线/合金线/铜线/金钯铜线/铝线）模板与规格写法（2026-09-18 实查）

- 分组树：`104 线材` 下 `10401 金线` / `10402 合金线` / `10403 铜线` / `10404 金钯铜线` / `10405 铝线`（`10603 锡线` 不在 104 下，别归错）。
- 模板（`10401` 四条实测一致，与 `10405` 同）：`CHLB01_SYS 原材料 / ERP1 外购 / 单位 m / 购是·存是·销否·产否 / 批号是 + PHBM004 / 默认仓 CTK01 + 仓位 100003 / 领料仓同 / 超短收 0/0 / 计划1 + EOQ1 / 税率 SL02_SYS`。
- **规格的必填区分项是线径**：`10401` 现役 N 料只有 `N104010001 金线 / 0.8MIL(20um)`、`N104010002 金线 / 1.0MIL(25um)`（后者挂 2 张 BOM 子项 + 2 行 PPBOM，在用；旧料 `104010001/002` 规格同、`C/B`）。只给型号不给线径就建，等于造一条无法领料的料。
- **只给盘长（`500米/卷`）时先问线径再建**：把同组现役两条当候选给用户选，并问清盘长是写进规格还是单独建一条（同线径换盘长按账套惯例是另一条料号）。
- 长度写法的先例只在 `10405`：旧料 `104050006 铝线AL R 6mil / 500米/卷`（规格只写长度）、新料 `N104050030 铝带 / 20*4mil 50米/卷`（尺寸 + 长度）；`10401` 组内无此写法先例，不能自行选一种。
- 候选编码：`10401` 段实查最大为 `N104010002`，`N104010003` 空闲。

### 除胶针（30105 模压）与两条查询坑（2026-09-22 实测）

- **结果**：`N301050121 除胶针 / DEGATE PIN/82982M002`，已 Save→Submit→Audit，状态 `C`、禁用 `A`，内码 `907345`；与样板 `N301050118` 逐字段 diff，差异只有编号/名称/规格/内码。
- **分组要问用户，不能按英文词面自选**：账套里 DEGATE PUNCH/STRIPPER/PUNCH HOLDER 与 28 条“冲胶口凸/凹模”在 `30107 冲切`；`82981M 型腔 / 82983M 排片机` 等 M 系模具件与“切胶刀”在 `30105 模压`；同名近义件“除胶刀 85921D021”在 `30103 固晶`。三个候选都说得通，本次用户拍板归 **30105 模压**。图号全账套（名称/规格/编码三路）0 行，属全新料。
- **30105 模压组模板**：`CHLB10_SYS 设备配件 / ERP1 外购 / 单位 Pcs / 仓 CTK03 辅材仓 / 批号否且无批号规则 / 计划策略 1 + EOQ 1 / 完工超短收 0/0 / SL02_SYS / 购是·存是·销否·产否·资产否`。CTK03 虽 `IsOpenLocation=true`，但同组 116 条现役料的默认仓位与生产领料仓位**全部为 0**，照同组留空，不要填 `FStockPlaceId/FPickBinId`。命令：
  `bun scripts/tools/create_material.js --number N301050121 --name "除胶针" --spec "DEGATE PIN/82982M002" --group 30105 --unit Pcs --category CHLB10_SYS --erp 1 --stock CTK03 --no-sale --apply`
- **坑 1：`lib/k3/index.js` 的 `executeBillQuery(form, keys, filter, top)` 不支持排序**——它把 `OrderString` 固定写成空串，第 5 个入参被静默忽略，传 `"FNumber DESC"` 拿到的反而是升序首行（`N301070001` 被当成“最大号”）。定号排序必须手写 `post("DynamicFormService.ExecuteBillQuery", { data: { …, OrderString: "FNumber DESC" } })`。
- **坑 2：`post()` 的返回可能是裸行数组**——解析写成 `Array.isArray(r) ? r : (r?.Result?.Result ?? r?.Result ?? [])` 才安全；只写 `r.Result.Result` 会让**每条查询都报 0 行**，把“解析错”误判成“料号不存在”。查重全 0 时先拿已知存在的料（如 `FNumber like 'N401000%'`）做对照查询再下结论。

### 新建库存属性须保留完整模板集合（2026-10-16 SMAJ48A）

`NDA0260068 SMAJ48A / SMA` 按实时 `NDA0260016` 外购模板创建。首次 Save 仅传批号 `04` 一行 `FEntityInvPty`，返回「序列不包含任何元素」；编码复查不存在。改为从实时模板 `MaterialInvPty` 映射完整集合（仅编码及 IsEnable/IsAffectPrice/IsAffectPlan/IsAffectCost，不带分录内码），再次预检编码空闲后保存、提交、审核成功。最终列表/View 为 C/A，所列模板字段及库存属性无差异，批号影响成本为 true。不能推断所有表单均有同一要求；建料时优先完整映射所选模板，失败须先查是否落档再修正原因。证据：`scripts/scratch/2026-10/create-smaj48a.js`、`output/smaj48a-verified-20261016.json`。

### 2026-10-20 印刷记录表模板核对

固晶生产记录表旧料401000108已禁用，新建N401000304时实时模板基本单位为Pcs，但采购计价单位为bao（包），发料方式为1；通用脚本默认Pcs/3不等同于原模板。复制此类表单耗材时独立核对PurchasePriceUnitId与IssueType，不因基本单位相同就跳过计价单位。此次按模板补齐后View为C/A；证据output/bonding-record-final-20261020.json。此口径仅为该模板实证，复用前重查，不推广至全部401物料。

### PDFN3X3 加工前后专用料号（2026-10-28）

本次用户确认 NCE0750001/2 编码、AKT3050Q-AASDX 加工前/后名称及两条规格 `PDFN3X3/5K盘/无/白板` 后，通过 WebAPI 创建并提交审核。分组 C；实时模板分别为 NC00000010/11，保留加工前 ERP1/CHLB01_SYS、加工后 ERP2/CHLB05_SYS 及完整库存属性，仓库 CTK11，库存与领料仓位改用实时 PDFN3X3 样板 NBM0750076 验证的 100113。列表与 View 回查两条均 C/A，所列模板字段及库存属性比对通过（允许已确认的仓位差异）。证据：`scripts/scratch/2026-10/create-akt3050q.js`、`output/NCE0750001_created.json`、`output/NCE0750002_created.json`。这是当次验证；后续重查编码占用、模板和状态，不照搬固定对象。

截图只提供品名时，不应把仅有封装的规格作为完整结果；核对每盘数量、包装及印字，缺项先确认。本次两阶段相同的5K盘、白板规格由用户在明确列出的两条完整规格后授权创建，不推广为所有加工前后的默认包装。

2026-10-28 同日后续用户要求删除规格末尾白板：两条均按实时前值守卫、dry-run、UnAudit → 最小 FSpecification Save → Submit → Audit，最终规格为 `PDFN3X3/5K盘/无`，列表/View 均 C/A，所列非目标模板属性无差异。前段四段规格为创建时历史值，以此次后续确认为准；用户说“印字没有”不应永久推广成必须填写“白板”，按最终明确规格执行。证据：`scripts/scratch/2026-10/remove-akt3050-white.js`、`output/NCE0750001-spec-updated-20261028.json`、`output/NCE0750002-spec-updated-20261028.json`。

2026-10-28 最终补充：用户随后要求“无也去掉”，两条规格最终为 `PDFN3X3/5K盘`。按上述最小规格修改流程完成，列表/View 均 C/A，所列非目标属性无差异。此前带 `/无` 的值同样为历史中间值；该对加工料号以此最终口径为准，不强制添加无/白板占位。证据：`scripts/scratch/2026-10/remove-akt3050-none.js`、`output/NCE0750001-spec-final-20261028.json`、`output/NCE0750002-spec-final-20261028.json`。

2026-11-13 起，后续新建 `C 编带加工` 专用料号的统一规范（规格 `封装/盘装`、`FIsSale=true`、`FIsReturn=true`）见 [material-scope-invariants.md](material-scope-invariants.md#c-组编带加工专用料号规格与销售开关统一标准2026-11-13-用户明确约定)。

### 已有物料关闭允许采购、保持未审核（2026-10-29）

用户明确要求NAZ0050092关闭允许采购并反审核、不审核回去。实时C/IsPurchase=true后UnAudit成功D；最小Save传Model.FMATERIALID和SubHeadEntity:{FEntryId,FIsPurchase:false}，IsDeleteEntry=false，NeedUpDateFields=[]。本次NeedUpDateFields仅列FIsPurchase时接口报成功但View/列表仍true；改为空清单后两路均false，状态保持D（重新审核），未Submit/Audit。更新子表字段不得只凭Save成功认定生效；失败后先回读再修正，禁止重复反审核。证据output/naz0050092-disable-purchase-20261029.json与output/naz0050092-disable-purchase-fixed-20261029.json，脚本scripts/scratch/2026-10/disable-purchase-naz0050092.js。

### SOD 封装连接符漏写复核（2026-11-02）

- 用户指出 NBE0050039 的 `SOD523` 应为 `SOD-523`。实时分组 BE005 名称及同组成品规格均支持 `SOD-523`；上方2026-10-31案例中的 `SOD523/3K盘/无/50B` 是错误落库的历史前值，不是现行规格写法范例。应为 `SOD-523/3K盘/无/50B`，用户随后明确要求修改，已通过默认 dry-run、前值守卫及 update_material_spec.js --apply 修正为该目标；View 与 ExecuteBillQuery 双通道回查规格一致、C/A，名称及分组不变。
- 建料时对照已选分组及同组模板检查封装段原始字符串，不能只用去连接符后的归一化匹配认定写法正确；盘装、丝印等其余段保留来源原值。
- 实时扫描规格含 SOD 的3196条物料，以 `SOD` 后直接接数字（可有空白）筛出34条，其中成品1条即 NBE0050039，其余33条是设备配件/夹具/费用等描述，不据此认定封装字段错误或批量改写。该扫描仅覆盖 SOD 连接符问题，不代表全库其他规格无误。证据 output/sod-spec-scan-20261102.json。
- WebAPI CreateDate 为2026-10-31T14:24:02.33；创建账号运维员A。脚本 scripts/scratch/2026-10/create-tpm-tpe-20261031.js 的建料计划写入了同一错误串，结合既有本节2026-10-31案例，确认是当次 Agent 建料遗漏，不仅凭账号推定操作来源。
