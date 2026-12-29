import mssql from "mssql";
import {
  K3_DB_HOST,
  K3_DB_PORT,
  K3_DB_HOST_OPENP2P,
  K3_DB_PORT_OPENP2P,
  K3_DB_HOST_EXTRANET,
  K3_DB_PORT_EXTRANET,
  K3_DB_USER,
  K3_DB_PASS,
  K3_DB_NAME,
} from "../../k3cloud.js";

/**
 * 构造金蝶 SQL Server 候选端点列表（内网优先、外网自动回退）。
 *
 * 注意：不用裸 TCP 探测，因为本机开启 Clash TUN / Meta 虚拟网卡时会对不可达局域网 IP
 * 秒回假 TCP 握手；必须走真实 TDS 登录握手，失败后再回退下一个端点。
 *
 * @param {object} [overrides]
 * @returns {Array<{ mode: string, server: string, port: number, connectionTimeout: number }>}
 */
export function getK3DbCandidates(overrides = {}) {
  const {
    server,
    port,
    intranetTimeout = 2500,
    openp2pTimeout = 5000,
    connectionTimeout = 10000,
    intranetHost = K3_DB_HOST,
    intranetPort = K3_DB_PORT,
    openp2pHost = K3_DB_HOST_OPENP2P,
    openp2pPort = K3_DB_PORT_OPENP2P,
    extranetHost = K3_DB_HOST_EXTRANET,
    extranetPort = K3_DB_PORT_EXTRANET,
  } = overrides;

  if (server) {
    return [{
      mode: "custom",
      server,
      port: Number(port ?? 1433),
      connectionTimeout,
    }];
  }

  const list = [];
  const seen = new Set();
  const push = (mode, host, p, timeout) => {
    const cleanHost = String(host ?? "").trim();
    if (!cleanHost) return;
    const cleanPort = Number(p ?? 1433);
    const key = `${cleanHost}:${cleanPort}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ mode, server: cleanHost, port: cleanPort, connectionTimeout: timeout });
  };

  push("intranet", intranetHost, intranetPort, intranetTimeout);
  push("openp2p", openp2pHost, openp2pPort, openp2pTimeout);
  push("extranet", extranetHost, extranetPort, connectionTimeout);
  return list;
}

/**
 * 连接金蝶 SQL Server（内网优先，失败自动回退外网端点）。
 * 返回已连接的 mssql.ConnectionPool，并在 pool.k3Endpoint 上标注实际命中的端点。
 *
 * @param {object} [overrides]
 * @returns {Promise<mssql.ConnectionPool & { k3Endpoint: { mode: string, server: string, port: number } }>}
 */
export async function connectK3Db(overrides = {}) {
  const {
    user = K3_DB_USER,
    password = K3_DB_PASS,
    database = K3_DB_NAME,
    requestTimeout = 60000,
    options = {},
    poolFactory,
  } = overrides;

  const candidates = getK3DbCandidates(overrides);
  if (!candidates.length) {
    throw new Error("未配置可用的金蝶 SQL Server 端点（K3_DB_HOST / K3_DB_HOST_EXTRANET）。");
  }

  const errors = [];
  for (const cand of candidates) {
    const cfg = {
      server: cand.server,
      port: cand.port,
      user,
      password,
      database,
      connectionTimeout: cand.connectionTimeout,
      requestTimeout,
      options: {
        encrypt: false,
        trustServerCertificate: true,
        ...options,
      },
    };
    const pool = poolFactory ? poolFactory(cfg, cand) : new mssql.ConnectionPool(cfg);
    try {
      await pool.connect();
      pool.k3Endpoint = { mode: cand.mode, server: cand.server, port: cand.port };
      return pool;
    } catch (err) {
      try { await pool.close(); } catch {}
      const code = err?.code || err?.name || "ERROR";
      errors.push(`${cand.mode}(${cand.server}:${cand.port}): ${code} ${err?.message ?? ""}`.trim());
    }
  }

  throw new Error(`金蝶 SQL Server 连接失败，已尝试所有端点：${errors.join(" | ")}`);
}
