# 发货通知单锁库状态只读探针（2026-09-03 FHTZD056439 实测）

## 待锁清单（与 ctk 插件 `fetchUnlockedDeliveryNotices` 同口径）

```sql
SELECT h.FID, h.FBILLNO, e.FENTRYID, e.FQTY
FROM T_SAL_DELIVERYNOTICE h
JOIN T_SAL_DELIVERYNOTICEENTRY e ON h.FID = e.FID
WHERE h.FCREATORID = 111677        -- 商务员A
  AND h.FDOCUMENTSTATUS = 'C'
  AND e.FLOCKSTOCKFLAG = '0'
  AND h.FDATE >= DATEADD(day, -2, GETDATE())
ORDER BY h.FID, e.FENTRYID;
```

单据行状态：`FLOCKSTOCKFLAG` / `FLOCKSTOCKBASEQTY` 在 `T_SAL_DELIVERYNOTICEENTRY` 上。

## 下游销售出库关联（2026-12-22 WebAPI 与数据库复核）

查发货通知下推的出库单要从目标出库分录关联表查。T_SAL_DELIVERYNOTICEENTRY_LK 记录通知的上游，不能据其空结果判断没有出库。

```sql
SELECT e.FENTRYID, l.FENTRYID AS OutEntryId, h.FBILLNO, h.FDOCUMENTSTATUS
FROM T_SAL_DELIVERYNOTICEENTRY e
JOIN T_SAL_OUTSTOCKENTRY_LK l ON l.FSBILLID=e.FID AND l.FSID=e.FENTRYID
  AND l.FSTABLENAME='T_SAL_DELIVERYNOTICEENTRY'
LEFT JOIN T_SAL_OUTSTOCKENTRY x ON x.FENTRYID=l.FENTRYID
LEFT JOIN T_SAL_OUTSTOCK h ON h.FID=x.FID
WHERE e.FID=@fid;
```

先用出库 View 的 FEntity_Link 核对来源表和主键。实测已反审核的出库仍占用通知的 JoinOutQty，即使 SumOutQty 为零。确认未实发、无应收和退货、库存已冲回、整单均获授权后，先删出库，复核关联解除及占用释放，再反审核并删除通知。逐步回查，异常即停。最后核对订单 CanOutQty，删除通知会释放可出库量，订单仍可发货。

## 连接坑（mssql/tedious 直连 SQL Server）

- 主机是 IP + `encrypt:true` 时，必须传 `options.serverName`（取 `NUXT_SQLSERVER_K3_TLS_SERVER_NAME`），否则 `Setting the TLS ServerName to an IP address is not permitted`。
- 账号键优先 `TK_SQLSERVER_USERNAME/PASSWORD`（`NUXT_SQLSERVER_K3_USER` 可能为空）。
- 猜列名必先 `INFORMATION_SCHEMA` 核对：`T_BD_MATERIAL` 没有 `FBASEUNITID/FNAME/FSALEUNITID` 这几个直觉列名；`T_SAL_OUTSTOCKENTRY` 没有 `FQTY`。
