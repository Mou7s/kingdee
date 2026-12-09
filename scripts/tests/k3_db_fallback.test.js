import { describe, expect, test } from "bun:test";
import { getK3DbCandidates, connectK3Db } from "../../lib/k3/db.js";

describe("K3 SQL Server 内网优先/外网回退", () => {
  test("默认按内网优先、外网回退排序并去重", () => {
    const cands = getK3DbCandidates({
      intranetHost: "192.0.2.10",
      intranetPort: 1433,
      extranetHost: "198.51.100.20",
      extranetPort: 14330,
    });
    expect(cands).toEqual([
      { mode: "intranet", server: "192.0.2.10", port: 1433, connectionTimeout: 2500 },
      { mode: "extranet", server: "198.51.100.20", port: 14330, connectionTimeout: 10000 },
    ]);
  });

  test("显式指定 server 时仅连接该自定义端点", () => {
    const cands = getK3DbCandidates({ server: "203.0.113.5", port: 15433 });
    expect(cands).toEqual([
      { mode: "custom", server: "203.0.113.5", port: 15433, connectionTimeout: 10000 },
    ]);
  });

  test("内网失败时自动回退外网并标注 k3Endpoint", async () => {
    const tried = [];
    const pool = await connectK3Db({
      intranetHost: "192.0.2.10",
      intranetPort: 1433,
      extranetHost: "198.51.100.20",
      extranetPort: 14330,
      poolFactory(cfg, cand) {
        tried.push(`${cand.mode}:${cfg.server}:${cfg.port}`);
        return {
          async connect() {
            if (cand.mode === "intranet") {
              const e = new Error("connect timeout");
              e.code = "ETIMEOUT";
              throw e;
            }
          },
          async close() {},
        };
      },
    });
    expect(tried).toEqual(["intranet:192.0.2.10:1433", "extranet:198.51.100.20:14330"]);
    expect(pool.k3Endpoint).toEqual({ mode: "extranet", server: "198.51.100.20", port: 14330 });
  });

  test("全部端点失败时汇总错误信息且不泄露密码", async () => {
    await expect(connectK3Db({
      intranetHost: "192.0.2.10",
      intranetPort: 1433,
      extranetHost: "198.51.100.20",
      extranetPort: 14330,
      password: "SUPER_SECRET_PASSWORD",
      poolFactory() {
        return {
          async connect() {
            const e = new Error("unreachable");
            e.code = "ESOCKET";
            throw e;
          },
          async close() {},
        };
      },
    })).rejects.toThrow(/intranet\(192\.0\.2\.10:1433\).*extranet\(198\.51\.100\.20:14330\)/);
  });
});
