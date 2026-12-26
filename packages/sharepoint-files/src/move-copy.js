/*
 * Server-side copy/move over SP.MoveCopyUtil: no content download, no retry.
 * `from` and `to` are server-relative *decoded* paths, so '#' and '%' are
 * ordinary name characters here.
 */

function safePath(value, name) {
  if (typeof value !== "string" || !value.startsWith("/") || /[\\?\u0000-\u001f\u007f]/.test(value)) {
    throw new TypeError(`${name} deve ser um caminho server-relative seguro.`);
  }
  let decoded = value;
  let previous;
  do {
    previous = decoded;
    decoded = decoded.replace(/%([\da-f]{2})/gi, (_match, hex) => String.fromCharCode(parseInt(hex, 16)));
  } while (decoded !== previous);
  // Empty segments cover '//' (protocol-relative) and trailing slashes.
  if (value.slice(1).split("/").includes("") || decoded.split(/[\\/]/).some((part) => part === "." || part === "..")) {
    throw new TypeError(`${name} não pode conter segmentos vazios ou traversal.`);
  }
  return value;
}

function webRoot(value, name) {
  if (value === "" || value === "/") return "";
  return safePath(typeof value === "string" ? value.replace(/\/$/, "") : value, name);
}

const below = (path, parent) => path.toLowerCase().startsWith(`${parent.toLowerCase()}/`);

export function createMoveCopyClient({ transport, origin = globalThis.location?.origin, allowedWebUrls } = {}) {
  if (!transport || typeof transport.request !== "function") throw new TypeError("transport.request deve ser uma função.");
  if (typeof origin !== "string" || !origin.startsWith("https://") || new URL(origin).origin !== origin) {
    throw new TypeError("origin deve ser uma origem https sem caminho.");
  }
  const site = webRoot(transport.webUrl, "transport.webUrl");
  if (allowedWebUrls !== undefined && !Array.isArray(allowedWebUrls)) throw new TypeError("allowedWebUrls deve ser um array de URLs server-relative.");
  const allowed = (allowedWebUrls ?? [site]).map((url) => webRoot(url, "allowedWebUrls"));
  const webRoots = new Set([site, ...allowed].map((url) => url.toLowerCase()));

  const operation = (method, isFile) => async ({ from, to, overwrite = false, keepBoth = false, signal } = {}) => {
    safePath(from, "from");
    safePath(to, "to");
    if (!below(from, site)) throw new TypeError("from deve estar dentro do site atual.");
    if (!allowed.some((web) => below(to, web))) throw new TypeError("to deve estar dentro de um site permitido.");
    if (webRoots.has(from.toLowerCase()) || webRoots.has(to.toLowerCase())) throw new TypeError("from e to não podem ser a raiz de um site.");
    if (from.toLowerCase() === to.toLowerCase()) throw new TypeError("from e to devem ser diferentes.");
    if (!isFile && below(to, from)) throw new TypeError("uma pasta não pode ser copiada ou movida para dentro dela mesma.");
    if (!isFile && overwrite) throw new TypeError("overwrite é aceito somente para arquivos.");
    if (overwrite && keepBoth) throw new TypeError("overwrite e keepBoth são mutuamente exclusivos.");

    const body = {
      srcPath: { DecodedUrl: `${origin}${from}` },
      destPath: { DecodedUrl: `${origin}${to}` },
      options: { KeepBoth: keepBoth === true, ResetAuthorAndCreatedOnCopy: false, ShouldBypassSharedLocks: false }
    };
    if (isFile) body.overwrite = overwrite === true;
    const response = await transport.request(`${site}/_api/SP.MoveCopyUtil.${method}()`, { method: "POST", body, signal });
    return { status: response.status, from, to };
  };

  return Object.freeze({
    copyFile: operation("CopyFileByPath", true),
    moveFile: operation("MoveFileByPath", true),
    copyFolder: operation("CopyFolderByPath", false),
    moveFolder: operation("MoveFolderByPath", false)
  });
}
