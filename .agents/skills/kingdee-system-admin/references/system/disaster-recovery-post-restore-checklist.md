# 金蝶云星空 V9.0 灾备重装与底层恢复后核查清单

本参考沉淀金蝶云星空企业版 V9.0 在**重建管理中心、重装应用服务器或执行数据库底层恢复**后常见的隐性排障项与核查方法（仅含脱敏通用方法论；执行任何写操作前须实时查询当前状态并取得明确授权）。

## 目录

- [一、重建管理中心与正式许可生效后](#一重建管理中心与正式许可生效后)
- [二、数据库恢复后的序列与主子表核查](#二数据库恢复后的序列与主子表核查)
- [三、元数据、转换规则与缓存同步](#三元数据转换规则与缓存同步)
- [四、LOB 字段（xml / ntext）与二开插件核查](#四lob-字段xml--ntext与二开插件核查)
- [五、上线前防勒索备份与复核建议](#五上线前防勒索备份与复核建议)
- [六、底层页恢复后的全库双向完整性与库存校对](#六底层页恢复后的全库双向完整性与库存校对)
- [七、上线后高频隐性故障、成本维度与 RPO≤30m 备份加固](#七上线后高频隐性故障成本维度与-rpo30m-备份加固)

---

## 一、重建管理中心与正式许可生效后

1. **导入 `.lic` 后仍显示演示版**：导入正式许可后需重启金蝶全部 5 个核心 Windows 服务（`K3CloudGuardService`、`K3CloudJobProcess`、`K3CloudManager`、`K3CloudMQService`、`K3CloudTomcat`）及 IIS（`iisreset`）。
2. **正式许可生效后普通用户提示「没有专业应用组许可」**：
   - 根因：新建管理中心库后，管理中心加密同步表 `T_BAS_TENANTREGUSER.FREGUSER`（二进制加密字段，**禁止 SQL 直写**）尚未包含业务账套中既有用户的许可分组；前端「刷新用户许可」按钮在某些版本下不会重算该加密表。
   - 解决：通过官方 WebAPI 对 `SEC_User` 调用 `DynamicFormService.Save`（仅传 `NeedUpDateFields: ["FAppGroup"]`，先置 `""` 再置回原值如 `"Pro"`；批量脚本注意跳过当前登录账号或放最后），即可触发服务端自动更新 `T_BAS_TENANTREGUSER`。
3. **外部接口 `DBID` 变更**：重建管理中心并重新注册账套后，数据中心 ID（`T_BAS_DATACENTER.FDATACENTERID`）会重新生成，需同步更新外部 WebAPI 客户端配置，否则 `Cloud.log` 会持续记录 `LoginByAppSecret` 失败。

---

## 二、数据库恢复后的序列与主子表核查

1. **共享全局基础资料序列 `Z_BAS_ITEM`（高频漏网）**：
   - 仅按 `Z_* ↔ T_*` 同名一对一校准序列会遗漏非同名共享序列，尤其是 **`Z_BAS_ITEM`**（被批号 `T_BD_LOTMASTER`、物料、客户、供应商、员工、仓库等所有基础资料共用）以及 **`Z_FA_CARD_ASSETID`**（固定资产卡片）。
   - 症状：新增批号/收料单/基础资料时报错 `Violation of PRIMARY KEY constraint 'PK_BD_LOTMASTER'`。
   - 核查：同时核查所有同名 `Z_*` 序列与共享序列（`Z_BAS_ITEM`、`Z_FA_CARD_ASSETID` 等），确保 `IDENT_CURRENT` 严格大于对应表组的最大主键。
2. **员工主职子表 `T_BD_STAFFTEMP`**：
   - 症状：采购申请单等单据新增时无法自动带出「申请人 + 申请部门」，且前端重新绑定用户与员工无效。
   - 根因：`T_HR_EMPINFO` 与 `T_BD_STAFF` 完整，但 `T_BD_STAFFTEMP`（含 `FISFIRSTPOST='1'` 主职标识）缺失对应记录。
   - 核查：比对 `T_HR_EMPINFO` / `T_BD_STAFF`（启用中）与 `T_BD_STAFFTEMP` 是否 1-to-1 完整，并同步核查物料（7 张子表）、客户、供应商、批号的主子表完整性。

---

## 三、元数据、转换规则与缓存同步

1. **BOS 扩展表单与转换规则需成对核查**：
   - 若 `T_META_OBJECTTYPE`（表单扩展）更新到最新日期，但 `T_META_CONVERTRULE`（单据转换规则）滞后，会导致下推时自定义校验字段（如工序数量）未带出而触发误报。
   - 表单扩展 XML 恢复后，须同步比对实体对应的**物理表与关联反写表（含 `*_LK`、子表如 `T_STK_OEMRECEIVEBOM`、`T_PRD_MOENTRY_LK`）**，防止出现 `Invalid column name`。
2. **三层缓存刷新顺序**：
   - 仅回收 IIS 应用程序池（`K3Cloud` / `K3CloudApp`）不会清除数据库级元数据缓存 **`T_META_OBJECTTYPECACHE`**；若更新了 `T_META_OBJECTTYPE` / `T_META_CONVERTRULE` 但 `FVERSION` 未变，需清空 `T_META_OBJECTTYPECACHE` 后再回收应用程序池（注意：回收应用程序池会导致在线用户重新登录，应先与用户确认窗口）。
   - 若客户表等基础资料在补齐自定义字段前曾有用户登录并触发数据权限查询失败，其跨登录复用的权限临时表映射记录（`T_SEC_BASEDATATMPORARYTABLE`）可能保留 0 行结果；清理该映射表并刷新缓存即可恢复列表查询。

---

## 四、LOB 字段（`xml` / `ntext`）与二开插件核查

1. **5 字节空 MS-BINXML 头（`0xDFFF01B004`）**：
   - SQL Server 空 `xml` 在页内编码为 5 字节头 `0xDFFF01B004`。若底层解码将其写成字面字符串 `'0xDFFF01B004'`，会在打开对应表单/视图/过滤方案时触发 `XmlException: 根级别上的数据无效。第 1 行，位置 1`。
   - 核查：扫描全库所有 `xml` 列中 `LEFT(CAST(col AS NVARCHAR(MAX)), 20) LIKE '0xDFFF%'`（重点关注 `T_META_OBJECTTYPEVIEW_L`、`T_BAS_FILTERSCHEME`、`T_BAS_USERPARAMETER`、`T_BAS_METADATALOGBK_L`），精确匹配 `'0xDFFF01B004'` 的可安全还原为空 XML `''`。
2. **离行 `ntext` 字段空值或空串**：
   - **纯界面个人布局缓存**（`T_BAS_FORMPARAMETER.FPARAS`、`T_BAS_USERPARAMETER.FPARAMETERS`）：若为 `NULL`，打开筛选/F7 搜索框会报 `SqlNullValueException: 数据为空。不能对 Null 值调用此方法或属性`；清理 `NULL` 缓存行即可（系统自动使用默认布局并重建）。
   - **系统标准预置配置表**（如 `T_IOS_SOURCECONFIG.FCONFIGVALUE`、`T_PUR_CONFIG`、凭证模板过滤、报表公式等）：若 `ntext` 为空串，单据保存校验（如 `OverOrgAccountService`）会报 `NullReferenceException`；可按精确主键从同版本同补丁的干净库回填标准预置配置（严禁覆盖业务单据、证书或日志表）。
3. **第三方二开 DLL**：
   - 重装标准安装包后，`WebSite\bin\` 不包含自定义二开插件，会报 `未能加载程序集`。可从 `T_META_OBJECTTYPE`（`FDEVTYPE <> 0`）提取全部 `<ClassName>` 并过滤非 `Kingdee.`/`System.` 且未禁用的程序集清单，再与 `WebSite\bin\` 逐一比对补齐。

---

## 五、上线前防勒索备份与复核建议

- **活体冒烟**：上线后用 WebAPI 对全核心业务表单（销售/采购/仓库/生产/工序/委外/应收应付/总账/基础资料）执行 `ExecuteBillQuery` 冒烟，并持续扫描 `WebSite\App_Data\Log\<date>\Cloud.log` 中的 `ERROR` 以提前捕获隐性报错。
- **单向拉模式异地备份**：生产库本机配置每日压缩备份 + `CHECKSUM` + `RESTORE VERIFYONLY`；异地 Linux 备份机采用单向拉取（生产机对备份机**零凭据**）+ 只读文件权限 + 不可变 Btrfs/ZFS 只读快照，防范勒索软件横向加密备份。

---

## 六、底层页恢复后的全库双向完整性与库存校对

当数据库经历头部页损坏（如勒索头部加密后以旧基准库合并恢复）时，常规主表孤儿检查会遗漏多类隐性缺损，须按以下 4 项做全库收口：

1. **全库主子表双向扫描（覆盖非 `*ENTRY` 命名表与全部 `*FIN` 子表）**：
   - 除“有明细无表头”外，必须反向扫描“**有表头无明细**”，且匹配规则须同时覆盖 `*DATA` 主分录表（如 `T_PRD_PICKMTRLDATA`、`T_PRD_FEEDMTRLDATA`）、无 `*ENTRY` 结构的流转表（`T_SFC_OPERATIONTRANSFER` 及 `_A/_B/_C/_D`）以及全部 `T_*FIN` 财务子表。
   - **报表漏单排障经验**：金蝶「物料收发明细表」对采购入库、销售出库、销售退货等单据强关联 `T_*FIN`（如 `T_STK_INSTOCKFIN`、`T_SAL_OUTSTOCKFIN`、`T_SAL_RETURNSTOCKFIN`）。若即时库存与近月流水准确，但拉长起始日期查全历史流水出现负数或少算，优先排查历史单据是否缺失 `T_*FIN`。
   - **变更单继承列核查**：扩展销售订单（`T_SAL_ORDERENTRY`）等单据的自定义字段时，变更单（`T_SAL_XORDERENTRY`）会继承相同字段，须同步核查物理列，防止变更单提交报 `Invalid column name`。
2. **套打模板隐身排查**：
   - 若自定义套打模板在前端套打设置中消失但 `T_META_OBJECTTYPE` 中存在 `FMODELTYPEID=600` 记录，核查多语言表 `T_META_OBJECTTYPE_L` 与套打扩展表 `T_META_NOTEPRINTEXTEND` 是否缺失对应行。
3. **标准「即时库存校对」与死配置排坑**：
   - 若 `T_STK_INVENTORY` 部分数据页受损导致已清零历史物料滞留在旧备份余额（表现为 `T_STK_INVENTORY.FUPDATETIME` 停在旧备份日、但 `T_STK_INVBAL` 最新关账结存与 `T_STK_INVENTORYLOG` 净结余均为 `0`），**禁止直接 SQL 改 `T_STK_INVENTORY`**，应直接在前端执行标准「**即时库存校对**」（若最新关账结存本身准确，无需反关账；可先填单个测试物料验证后再清空物料范围全量执行）。
   - 若「即时库存校对」报 `Invalid object name '<自定义表>'`，核查 `T_BAS_UPDATESTOCKSETTING.FHEADTABLENAME` 是否残留已删除自定义表单的死规则（确认元数据、物理表与 `T_STK_INVENTORYLOG` 均为 `0` 后备份清理即可）。
4. **外部增量同步系统刷新**：
   - 底层补回历史单据主表或分录后，单据 `FModifyDate` / `FApproveDate` 仍为历史日期，依赖时间戳增量的外挂/BI 同步任务不会自动拉取，补库完成后须触发一次**全量同步**。

---

## 七、上线后高频隐性故障、成本维度与 RPO≤30m 备份加固

1. **IIS 进程内存缓存的零停机刷新**：
   - 直接 SQL 修复 `T_META_OBJECTTYPE`（套打模板 `FMODELTYPEID=600`）、`T_SEC_DATARULE`（数据权限规则 XML）或 `T_BAS_BILLCODERULEENTRY`（编码规则）后，IIS 进程内存不会立即失效；工作时间若不宜回收应用程序池，可先清 `T_META_OBJECTTYPECACHE`（针对元数据），再由管理员在前端打开对应规则/模板点击一次「保存」触发零停机缓存刷新。
2. **离行 LOB 空值与基准库新增自定义列回填**：
   - 应收/业务流单据反审核报 `NullReferenceException` 时，核查 `T_BF_INSTANCESNAP.FXMLBODY`（GZip 压缩 `<Sheet>` XML）是否存在 `NULL`；
   - 工序汇报反审核报 `NullReferenceException` 时，核查 `T_SEC_DATARULE.FXML` 是否为空；
   - 销售变更单保存已成功但前端弹空引用，常为 `HighlightChangedFields` 读取历史版本的空 `T_SCM_BILLCHANGEVERSIONS.FJSONDATA` LOB；
   - 若旧基准库合并后历史期间的新增自定义列全空，可按底层页定向扫描回填，但须严格排除并保护上线后新录入或新修改的行。
3. **业务流表 `T_BF_INSTANCE`、归档表 `T_BF_INSTANCEHIS` 与备份表 `T_BF_*BACKUP` 核查**：
   - 汇报/下推报 `构造实体视图DynamicObjectView失败：实体dataEntity不能为空`：核查 `T_BF_INSTANCEENTRY` 对应的 `T_BF_INSTANCE` 表头是否缺失；
   - 反审核/撤销/汇报/下推报 `Violation of PRIMARY KEY constraint 'PK_BF_INSTANCE'`（堆栈含 `BFHisDataRepository.MoveInstToCurrTable`）：除核查当前四表（`T_BF_INSTANCE` / `T_BF_INSTANCEENTRY` / `T_BF_INSTANCEAMOUNT` / `T_BF_INSTANCESNAP`）与归档四表（`T_BF_INSTANCE*HIS`）重叠外，**务必同步核查备份四表**（`T_BF_INSTBACKUP` / `T_BF_INSTENTRYBACKUP` / `T_BF_INSTAMOUNTBACKUP` / `T_BF_SNAPBACKUP`）与当前表、归档表的重叠。即便 `CURR ∩ HIS` 已清零，若 `T_BF_*BACKUP` 仍残留已活跃或已归档的实例，上游单据被追溯时 `MoveInstToCurrTable` 仍会尝试将其 `INSERT` 回当前表而撞 `PK_BF_INSTANCE`。
   - **安全修复顺序（须先只读盘点并取得明确授权）**：
     1. 统计三组四表的全部主键重叠（含子表按 `FINSTANCEID` 关联的孤儿重叠行）；
     2. 检查 `T_BF_INSTENTRYBACKUP` / `T_BF_INSTAMOUNTBACKUP` / `T_BF_SNAPBACKUP` 中是否存在当前表或归档表缺失的路由/金额/快照子行（如有须先合并，避免删丢跟踪链）；
     3. 检查 `T_BF_INSTANCE`（及 `T_BF_INSTANCEHIS`）中是否存在源头单据字段（`FFIRSTFORMID` / `FFIRSTBILLID` / `FFIRSTBILLNO`）为空或 `0` 而 `T_BF_INSTBACKUP` 有值的实例，删除备份行前先按需回填；
     4. 先建备份表留存受影响行，再在单事务（`SET XACT_ABORT ON`）内执行合并、回填与四表去重，执行后通过数据库与 WebAPI 双重回查确认所有重叠归 `0` 且原单据可正常操作。
4. **权限映射表重复行导致倒冲汇报大面积失败**：
   - 工序汇报审核触发自动倒冲时，若 `Cloud.log` 大量报 `dbo.@RoleId_udt1` 主键冲突，核查 `T_SEC_USERROLEMAP` 是否存在重复 `(FENTITYID, FROLEID)` 记录；备份后保留单行去重即可立刻恢复，无需重启 IIS。
5. **编码规则死灰复燃导致生产订单无法开工（`MoToRelease`）**：
   - 合并旧基准库可能复活历史已删的 `T_BAS_BILLCODERULEENTRY` 规则行，导致自动生成工序计划单号时流水撞号；核查同一单据编码规则下是否出现重复/历史规则行与冲突流水计数器，备份清理后同步核查 `Z_SFC_OPTRPTENTRY_A/B/C` 等相关序列。
6. **不限日期全库未结案在制单主子表巡检**：
   - 除近两月外，跨月在制老单（`T_PRD_MOENTRY_A.FSTATUS IN (2, 3, 4, 5)`）需全量核查 `T_PRD_MOENTRY`（注意 `FCOSTRATE = 100`、`FMTONO = ''`）、`T_PRD_MOENTRY_Q` 以及 `T_SFC_OPERPLANNING/_A/SEQ/DETAIL/_A/_B/_C/_D` 完整度。
7. **成本计算单直接材料为 0 与「基本生产成本中心费用未分配完成」**：
   - **区分正常业务与数据缺损**：受托加工/客供料生产订单所领物料单价与金额本就为 `0`，直接材料为 `0` 属正常；若自产订单已审核生产领料/补料单金额大于 `0` 但在成本计算单直接材料为 `0`，优先对比正常行与异常行在 `T_HS_OUTINSTOCKSEQ` 中的 `FPRODUCTDIMEID`。
   - **根因定位（本期维度缺失）**：底层恢复若损毁部分 `IDX_CB_PROORDERDIME` 非聚集索引页，会导致 `T_CB_PROORDERDIME` 缺失部分 `(PO, PRD_MO, FBILLENTRYID, FCOSTCENTERID)` 维度行。出库成本核算查不到维度即写 `FPRODUCTDIMEID = 0`，成本计算跳过该领料/补料行；费用归集表 `T_CB_EXPENSECOLLENTRY` 存在有生产订单号但 `FPRODUCTDIMEID = 0`（或对应 `T_PRD_MOENTRY` 缺失）时，亦会触发对应成本中心「生产费用未分配完成」警告。
   - **根因定位（期初直材/委外费蒸发）**：若成本计算单出现「期初在产品有直接材料/委外加工费，但本期完工与期末在产品均归零」，重点比对 `T_CB_COSTCALEXPENSEDETAIL`（`FENDINITKEY='0'`）与期初明细表 `T_CB_COSTMATTERIAL`（`FENDINITKEY='0'`）按 `FID` 汇总是否一致。若底层页洞导致 `T_CB_COSTMATTERIAL` 缺失整 `FID` 明细行，引擎将无法分配对应期初成本；可结合前期已审核领/补/退料单重建真实子料明细（委外项目按 `FEXPTYPE='2'` 1:1 重建），在单事务内通过 `Z_CB_CostMatterial` 顺序取号补齐并校验两表期初差额精确归 `0.00` 后，再由前端重跑成本计算。
   - **根因定位（`GetTrackBillOfMaterialData` 报 `MERGE` 重复行异常）**：前端成本计算合法性检查提示「成本核算过程中出错」、`Cloud.log` 报错堆栈在 `BusinessDataService.GetTrackBillOfMaterialData` 抛出 `The MERGE statement attempted to UPDATE or DELETE the same row more than once.` 时，排查 `T_SFC_OPERPLANNING.FMONUMBER` 是否存在因底层恢复遗留的空值行；该空值会导致成本计算在 `T_CB_PROORDERDIME` 中为同一 `(FBILLENTRYID, FCOSTCENTERID)` 额外生成 `FPRODUCTNO` 为空的重复维度行，进而在 `T_CB_PROORDERINFO` 当期（`FACCTGID`）形成双 `FID` 触发 `MERGE` 冲突。确认业务明细表（`T_HS_OUTINSTOCKSEQ`、`T_CB_COSTMATTERIAL`、`T_CB_COSTCALEXPENSEDETAIL`、`T_CB_EXPENSECOLLENTRY` 等）未引用该空维度后，备份受影响行并在单事务内补齐 `T_SFC_OPERPLANNING.FMONUMBER`、删除 `T_CB_PROORDERINFO` 与 `T_CB_PROORDERDIME` 中的空单号重复行，完成后做数据库与 WebAPI 双重复查再重跑成本计算。
   - **最小风险修复**：对照 `T_CB_SFCINOUTPUTENTRY`、`T_PRD_PICKMTRLDATA`、`T_PRD_FEEDMTRLDATA` 与 `T_CB_EXPENSECOLLENTRY` 补齐缺失的 `T_CB_PROORDERDIME` 维度行（同步推进 `Z_CB_PROORDERDIME`）及缺失的 `T_PRD_MOENTRY`，**严禁直接修改 `T_HS_OUTINSTOCKSEQ` 或 `T_CB_COSTALLORESULTSEND`**；补齐后由财务在前端按标准流程重跑「出库成本核算 → 成本计算」自动回填。
8. **1 字节 `varchar` 自定义列漏回填与生产订单展示入库数归零**：
   - **自定义列回填解码坑**：底层页批量回填自定义列时，若变长列按 `utf16le` 统一解码，1 字节奇数长度的 `varchar` 枚举列（如单字符下拉枚举）会静默返回空串而被遗漏；扫描与回填脚本须按物理列类型区分 `nvarchar`（`utf16le`）与 `varchar`（单字节 `latin1`），且仅守卫当前空值、绝不覆盖上线后新建或修改行。
   - **生产订单列表「合格品入库数量」为空但「未入库数量」准确**：排查 `T_PRD_MOENTRY_A` 局部数据页重建是否只填了基本单位列（`FSTOCKINQUAQTY`、`FSTOCKINQUASELQTY`）而漏填常用单位展示列（`FSTOCKINQUAAUXQTY`、`FSTOCKINQUASELAUXQTY`）、汇报列（`FREPQUAQTY`/`FREPQUAAUXQTY`）及 `FFINISHDATE`/`FCLOSEDATE`；同时交叉核对 `T_PRD_MOENTRY_Q` 强结标记，确认与已审核生产入库单一致后单事务补齐，无需反审核入库单或生产订单（成本计算取自已审核生产入库单，不受该展示列影响）。
9. **RPO ≤ 30 分钟事务日志防勒索备份架构**：
   - 业务账套采用 SQL Server `FULL` 恢复模式，先做一次非 `COPY_ONLY` 锚点全备建立日志链；
   - 将 `SQLSERVERAGENT` 配置为失败自动重启，新增每 30 分钟一次的事务日志压缩校验备份作业（`COMPRESSION + CHECKSUM + VERIFYONLY` + 7 天轮转）；
   - 异地 Linux 备份机采用用户级常驻定时器（如 `systemd --user` + `Linger=yes`）单向只读拉取日志备份文件并配合只读快照，实现低 RPO 且生产端对备份机零凭据。
