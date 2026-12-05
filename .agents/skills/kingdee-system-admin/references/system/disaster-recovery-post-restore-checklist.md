# 金蝶云星空 V9.0 灾备重装与底层恢复后核查清单

本参考沉淀金蝶云星空企业版 V9.0 在**重建管理中心、重装应用服务器或执行数据库底层恢复**后常见的隐性排障项与核查方法（仅含脱敏通用方法论；执行任何写操作前须实时查询当前状态并取得明确授权）。

## 目录

- [一、重建管理中心与正式许可生效后](#一重建管理中心与正式许可生效后)
- [二、数据库恢复后的序列与主子表核查](#二数据库恢复后的序列与主子表核查)
- [三、元数据、转换规则与缓存同步](#三元数据转换规则与缓存同步)
- [四、LOB 字段（xml / ntext）与二开插件核查](#四lob-字段xml--ntext与二开插件核查)
- [五、上线前防勒索备份与复核建议](#五上线前防勒索备份与复核建议)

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
