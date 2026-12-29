# 销售订单列表过滤方案（SAL_SaleOrder）只读排查与重建

用户说「销售订单列表里的 XX 方案不见了 / 已完结订单在哪看 / 前几天都有的」时，按本流程查库取证；不把「没有这个方案」当成用户看错，先查是否被删除。

## 1. 方案存储结构

| 表 | 关键列 |
|---|---|
| `T_BAS_FILTERSCHEME` | `FSCHEMEID`、`FFORMID`（如 `SAL_SaleOrder`）、`FSCHEMENAME`、`FUSERID`、`FISDEFAULT`、`FISSHARE`、`FSHAREUSER`（逗号分隔用户 ID，空=全员）、`FSEQ`、`FISHIDE`、`FSCHEME`（xml） |
| `T_BAS_FILTERSCHEME_L` | `FPKID`、`FSCHEMEID`、`FLOCALEID`(2052)、`FDESCRIPTION` |

- `FSCHEME` 的 `<FilterSetting>` 是 JSON 数组：`FieldName`、`Compare`、`Value`、`Left/Right`(括号)、`Logic`（0=AND，1=OR，连接到下一条）；另有 `<QuickFilterSetting>`、`<ColumnSetting>`、`<StatusFilterSetting>`、`<SortSetting>`。
- 用户可见方案 = 预设（`FUSERID=-1`）+ 本人（`FUSERID=当前用户`）+ 共享（`FISSHARE=1`，`FSHAREUSER` 限制可见人）。用户点用共享方案会在自己名下生成名为 `xxx（某人共享）` 的个人副本。
- 表里没有创建/修改时间列；方案被删是物理删除，`T_BAS_FILTERSCHEME` 和 `_L` 都会消失，没有残留，只能靠操作日志还原线索。

## 2. 谁删了/改了方案：查操作日志

```sql
SELECT CONVERT(varchar(19),l.FDATETIME,120) AS dt, u.FNAME, l.FOBJECTTYPEID, l.FOPERATENAME, l.FINTERID, l.FDESCRIPTION
FROM T_BAS_OPERATELOG l LEFT JOIN T_SEC_USER u ON u.FUSERID=l.FUSERID
WHERE l.FDATETIME >= '2026-12-17'
  AND (l.FOPERATENAME LIKE N'%过滤方案%' OR l.FOBJECTTYPEID='BOS_FilterScheme')
ORDER BY l.FDATETIME;
```

- 删除方案会落两条日志：`BOS_FilterScheme / 删除`（`FINTERID` = 被删 `FSCHEMEID`）和 `SAL_SaleOrder / 删除过滤方案`（描述如 `已完结订单方案删除成功！`）。`FDATETIME` 是服务器本地时间（北京时间），直接看 `CONVERT` 后的串。
- 12-19 下午有一次集中删除（`默认方案`、`待处理的订单`、`已完结订单`、`数量`、`关联生产` 5 个方案，均被物理删除），所以用户说「前几天都有」属实。
- 历史保存/删除在归档表 `T_BAS_OPERATELOGBK`；按 `BOS_FilterScheme` 或 `SAL_SaleOrder` + `FOPERATENAME` 查时注意大表时间跨度。

## 3. 销售订单「已完结/已关闭」字段口径

| 列表字段名 | 字段键 | 位置 | 含义 |
|---|---|---|---|
| 关闭状态 | `FCloseStatus` | 表头 `T_SAL_ORDER.FCLOSESTATUS` | `A` 未关闭 / `B` 已关闭（整单；`FMANUALCLOSE=1` 为手工关闭） |
| 业务关闭 | `FMrpCloseStatus` | 分录 `T_SAL_ORDERENTRY.FMRPCLOSESTATUS` | 行级业务关闭（`B` 已关闭 / `A` 正常），不等于发完货 |
| 剩余未出数量（销售基本） | `FBaseRemainOutQty` | 分录 `T_SAL_ORDERENTRY.FLEFTQTY` 等换算 | `0` 表示该行已发完 |

- 查「已完结 / 以前发过货」用：`剩余未出数量（销售基本）= 0` 或 `关闭状态 = 已关闭`（两者取并集最完整）。
- **不要只用「业务关闭 = 关闭」**：2026-12-21 实测有 6,189 行属于整单已关闭（`FCLOSESTATUS='B'`）且 `FLEFTQTY=0`，但分录 `FMRPCLOSESTATUS='A'`（业务关闭仍为正常），单用业务关闭会漏掉历史单。
- 全库量级（2026-12-21 验证，复用前重查）：已关闭订单约 3.7 万张（分录剩余均为 0）；未关闭但分录剩余全为 0 的约 485 张；未关闭且还有剩余未出的约 771 张。

## 4. 常用 Compare 编码（从方案样本反推，跨表单一致）

| Compare | 含义 | 示例 |
|---|---|---|
| `76` | 等于（数值/文本/日期通用） | `FBaseRemainOutQty = 0`、`FYEAR = 2026` |
| `105` | 等于（下拉/基础资料编码） | `FCloseStatus = B` |
| `106` | 不等于 | `FMrpCloseStatus != B` |
| `21` | 大于 | `FBaseRemainOutQty > 0`（待处理订单） |
| `74` | 等于（布尔） | `F_UNW_ISDATECHANGED = false` |
| `420` | 大于等于（日期） | `FDate >= 2026-12-16` |
| `17` | 包含（文本快捷过滤） | `FMaterialName` 包含 |
| `67` | 等于（快捷过滤基础资料名称） | `FCustId.FName` |

「已完结订单」标准 FilterSetting（可作模板）：
`[{"Left":"","FieldName":"FBaseRemainOutQty","Compare":"76","Value":"0","Right":"","Logic":1},{"Left":"(","FieldName":"FCloseStatus","Compare":"105","Value":"B","Right":"","Logic":0},{"Left":"","FieldName":"FBaseRemainOutQty","Compare":"21","Value":"0","Right":")","Logic":0}]`
等价于 `剩余未出数量 = 0 OR (关闭状态 = 已关闭 AND 剩余未出数量 > 0)`。

## 5. 重建方案（写操作，需先授权）

- `BOS_FilterScheme` 没有可用的 WebAPI 保存接口（2026-12 核查）；只能在前端新建，或经授权用受控 SQL 写 `T_BAS_FILTERSCHEME` + `T_BAS_FILTERSCHEME_L`（同一事务，先确认目标 `FSCHEMEID` 不存在，再插入，并回查）。
- 写之前先确认：建到谁名下（`FUSERID`）、是否共享（`FISSHARE` + `FSHAREUSER`）、`FSEQ` 取当前 `MAX(FSEQ)+1`、`FSCHEME` XML 要复制**现存**方案作模板（`scripts/scratch/2026-12/create_saleorder_filter_schemes.js` 里引用的模板 `670649a4e60191` 已在 12-19 被删，不能直接复用）。
- 不写库的即时替代：让用户先用本人名下已有方案，或选预设的 `Default Scheme`（默认方案，无过滤条件，显示全部），再手动加条件 `关闭状态 = 已关闭` / `剩余未出数量（销售基本）= 0`。
- 证据仅记录日期与范围；具体用户/方案 ID 以实时查询为准，不把 2026-12-21 的 ID 和数量当长期常量。

## 6. 2026-12-21 恢复记录

- 背景：12-19 被集中删除的方案中含「已完结订单」。经用户授权后，按 §5 用受控 SQL 在 `T_BAS_FILTERSCHEME` + `T_BAS_FILTERSCHEME_L` 事务插入重建，方案名 `已完结订单`，归属刘楚歌（`FUSERID=100081`），`FISSHARE=1`、`FSHAREUSER=''`（全员共享），`FSEQ=158`；模板取现存方案「销售发货明细」（`670721aee616e9`），过滤条件沿用已完结口径（`FBaseRemainOutQty=0 OR (FCloseStatus=B AND FBaseRemainOutQty>0)`）。
- 脚本：`scripts/scratch/2026-12/restore_saleorder_completed_scheme.js`（默认 dry-run，`--apply` 执行，含重名/重 ID 守卫、事务与 SQL/WebAPI 双重复查）。
- 同批被删的「默认方案」「待处理的订单」「数量」「关联生产」未恢复，如需要另行授权重建。
