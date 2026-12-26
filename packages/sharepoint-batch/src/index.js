/*
 * Opt-in bulk operations over /_api/$batch. The default clients never use this
 * package: one HTTP 200 may carry failed operations, so callers must read every
 * result. A batch is sent once and never retried (ADR 0008).
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** SharePoint Online rejects a change set above this size without running any of it. */
export const BATCH_LIMIT = 1000;

function itemIds(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > BATCH_LIMIT) throw new RangeError(`ids deve ter de 1 a ${BATCH_LIMIT} itens.`);
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1)) throw new TypeError("ids deve conter inteiros positivos.");
  if (new Set(ids).size !== ids.length) throw new TypeError("ids não pode conter duplicatas.");
  return ids;
}

/** JSON body of one answer, after its headers; undefined when there is none. */
function bodyOf(segment) {
  try { return JSON.parse(segment.slice(segment.indexOf("{", segment.search(/\r?\n\r?\n/)), segment.lastIndexOf("}") + 1)); }
  catch { return undefined; }
}

function messageOf(data) {
  const message = (data?.["odata.error"] ?? data?.error)?.message;
  const text = message?.value ?? message;
  return typeof text === "string" ? text.slice(0, 500) : undefined;
}

function itemBodies(bodies) {
  if (!Array.isArray(bodies) || !bodies.length || bodies.length > BATCH_LIMIT) throw new RangeError(`O lote deve ter de 1 a ${BATCH_LIMIT} itens.`);
  if (bodies.some((body) => !body || typeof body !== "object" || Array.isArray(body))) throw new TypeError("Cada item deve ser um objeto.");
  return bodies;
}

const exactEtag = (etag) => typeof etag === "string" && etag.trim() !== "" && etag.trim() !== "*" && !/[\u0000-\u001f\u007f]/.test(etag);

export function createBatchClient({ transport, origin = globalThis.location?.origin } = {}) {
  if (typeof transport?.request !== "function") throw new TypeError("transport.request deve ser uma função.");
  if (typeof origin !== "string" || !origin.startsWith("https://") || new URL(origin).origin !== origin) {
    throw new TypeError("origin deve ser uma origem https sem caminho.");
  }
  const api = `${transport.webUrl.replace(/\/+$/, "")}/_api`;

  async function send(operations, signal) {
    const batch = `batch_${crypto.randomUUID()}`;
    const changeset = `changeset_${crypto.randomUUID()}`;
    const lines = [`--${batch}`, `Content-Type: multipart/mixed; boundary=${changeset}`, ""];
    for (const { method, path, etag, body } of operations) {
      lines.push(`--${changeset}`, "Content-Type: application/http", "Content-Transfer-Encoding: binary", "",
        `${method} ${origin}${path} HTTP/1.1`, "Accept: application/json;odata=nometadata",
        ...(etag ? [`IF-MATCH: ${etag}`] : []), ...(body ? ["Content-Type: application/json;odata=nometadata"] : []),
        // JSON.stringify escapes line breaks, so a value can never open a new part.
        "", body ? JSON.stringify(body) : "");
    }
    lines.push(`--${changeset}--`, `--${batch}--`, "");
    const { data } = await transport.request(`${api}/$batch`, {
      method: "POST", body: lines.join("\r\n"), signal, responseType: "binary",
      headers: { "Content-Type": `multipart/mixed; boundary=${batch}` }
    });
    const text = new TextDecoder().decode(data ?? new Uint8Array());
    const heads = [...text.matchAll(/^HTTP\/\d(?:\.\d)? (\d{3})/gm)];
    if (heads.length !== operations.length) {
      // Results are positional: without one per operation nothing can be attributed.
      const error = new Error(`O lote retornou ${heads.length} respostas para ${operations.length} operações. Confira antes de repetir.`);
      error.code = "invalid-response";
      throw error;
    }
    return heads.map((head, index) => {
      const status = Number(head[1]);
      const data = bodyOf(text.slice(head.index, heads[index + 1]?.index));
      if (status >= 200 && status < 300) return { ok: true, status, data };
      const message = messageOf(data);
      return { ok: false, status, ...(message ? { message } : {}) };
    });
  }

  const listPath = (listId) => {
    if (typeof listId !== "string" || !GUID.test(listId)) throw new TypeError("listId deve ser um GUID.");
    return `${api}/web/lists(guid'${listId}')`;
  };
  const report = ({ data: _data, ...result }) => result;

  return Object.freeze({
    /** Results in the order of `bodies`. `id` is null when a created item came back without identity. */
    async createItems(listId, bodies, { signal } = {}) {
      const path = `${listPath(listId)}/items?$select=Id`;
      const results = await send(itemBodies(bodies).map((body) => ({ method: "POST", path, body })), signal);
      return results.map((result) => ({ ...(result.ok ? { id: Number.isSafeInteger(result.data?.Id) ? result.data.Id : null } : {}), ...report(result) }));
    },
    /** `changes`: [{ id, etag, body }]. The exact ETag of every item is required. */
    async updateItems(listId, changes, { signal } = {}) {
      const list = listPath(listId);
      const ids = itemIds(changes?.map?.((change) => change?.id));
      itemBodies(changes.map((change) => change.body));
      if (!changes.every((change) => exactEtag(change.etag))) throw new TypeError("A ETag exata é obrigatória para alterar.");
      const results = await send(changes.map(({ id, etag, body }) => ({ method: "MERGE", path: `${list}/items(${id})`, etag: etag.trim(), body })), signal);
      return results.map((result, index) => ({ id: ids[index], ...report(result) }));
    },
    /** PERMANENT: skips the recycle bin and ignores item versions (If-Match: *). Resolves even when some items fail. */
    async deleteItems(listId, ids, { signal } = {}) {
      const list = listPath(listId);
      const results = await send(itemIds(ids).map((id) => ({ method: "DELETE", path: `${list}/items(${id})`, etag: "*" })), signal);
      return results.map((result, index) => ({ id: ids[index], ...report(result) }));
    }
  });
}
